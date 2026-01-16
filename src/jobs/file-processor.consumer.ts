import { Processor, Process } from '@nestjs/bull';
import { Logger } from '@nestjs/common';
import { Job } from 'bull';
import { PrismaService } from '../prisma/prisma.service';
import { AiClientService } from '../ai-client/ai-client.service';
import { ValidationService } from '../validation/validation.service';
import { TunisianBankConfig } from '../utils/tunisian-bank.config';

interface FileProcessingJob {
  fileId: string;
  filePath: string;
  fileType: 'bank' | 'accounting';
  userId: string;
}

@Processor('file-processing')
export class FileProcessorConsumer {
  private readonly logger = new Logger(FileProcessorConsumer.name);

  constructor(
    private prisma: PrismaService,
    private aiClient: AiClientService,
    private validator: ValidationService,
  ) {}

  @Process('parse-file')
  async handleFileProcessing(job: Job<FileProcessingJob>) {
    const { fileId, filePath, fileType, userId } = job.data;
    const startTime = Date.now();

    try {
      this.logger.log(`Processing file ${fileId} (${fileType})`);

      // Update status to processing
      await this.prisma.uploadedFile.update({
        where: { id: fileId },
        data: { status: 'processing' },
      });

      // Step 3: Call Python AI service (rules-first, AI fallback)
      const parseResult = await this.aiClient.parseDocument(filePath, fileType);

      if (!parseResult || parseResult.fallback) {
        throw new Error('AI service failed to parse document');
      }

      // Step 5: Validate data
      const transactions = fileType === 'bank' 
        ? parseResult.transactions 
        : parseResult.entries;

      const normalized = this.normalizeTransactions(transactions, fileType);
      
      // Step 6: Save to PostgreSQL
      const savedCount = await this.saveTransactions(normalized, fileId, fileType);

      // Step 7: Update file status
      await this.prisma.uploadedFile.update({
        where: { id: fileId },
        data: { 
          status: 'completed',
        },
      });

      // Audit log
      await this.logAudit('file_processed', fileId, userId, {
        transactionCount: savedCount,
        confidence: parseResult.confidence,
        processingTime: Date.now() - startTime,
        aiUsed: parseResult.ai_used || false,
      });

      this.logger.log(`File ${fileId} processed: ${savedCount} transactions`);

      return { success: true, transactionCount: savedCount };

    } catch (error) {
      this.logger.error(`File processing failed: ${error.message}`, error.stack);

      await this.prisma.uploadedFile.update({
        where: { id: fileId },
        data: { status: 'failed' },
      });

      await this.logAudit('file_processing_failed', fileId, userId, {
        error: error.message,
        processingTime: Date.now() - startTime,
      });

      throw error;
    }
  }

  private normalizeTransactions(data: any[], fileType: 'bank' | 'accounting'): any[] {
    return data.map(tx => ({
      date: new Date(tx.date),
      amount: TunisianBankConfig.normalizeAmount(tx.amount),
      description: tx.description,
      normalizedDescription: TunisianBankConfig.normalizeDescription(tx.description),
      reference: tx.reference,
      currency: tx.currency || 'TND',
      ...(fileType === 'accounting' && { accountCode: tx.accountCode }),
      ...(fileType === 'bank' && { valueDate: tx.valueDate ? new Date(tx.valueDate) : null }),
    }));
  }

  private async saveTransactions(
    transactions: any[],
    fileId: string,
    fileType: 'bank' | 'accounting',
  ): Promise<number> {
    if (fileType === 'bank') {
      await this.prisma.bankTransaction.createMany({
        data: transactions.map(tx => ({
          ...tx,
          fileId,
          status: 'unmatched',
        })),
      });
    } else {
      await this.prisma.accountingTransaction.createMany({
        data: transactions.map(tx => ({
          ...tx,
          fileId,
          status: 'unmatched',
        })),
      });
    }

    return transactions.length;
  }

  private async logAudit(eventType: string, entityId: string, userId: string, metadata: any) {
    await this.prisma.auditLog.create({
      data: {
        eventType,
        entityType: 'file',
        entityId,
        userId,
        action: 'processed',
        newValues: metadata,
        success: eventType !== 'file_processing_failed',
        executionTimeMs: metadata.processingTime,
        fallbackUsed: metadata.aiUsed === false,
      },
    });
  }
}
