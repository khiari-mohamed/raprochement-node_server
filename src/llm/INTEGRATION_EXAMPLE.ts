/**
 * INTEGRATION EXAMPLE
 * 
 * This file shows how to integrate the LLM service into your existing
 * ReconciliationService. Copy the relevant parts into your actual service.
 */

import { Injectable, Logger } from '@nestjs/common';
import { LlmService } from '../llm/llm.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ReconciliationServiceWithLLM {
  private readonly logger = new Logger('ReconciliationService');

  constructor(
    private prisma: PrismaService,
    private llmService: LlmService, // 🆕 INJECT LLM SERVICE
    // ... your other services
  ) {}

  /**
   * INTEGRATION POINT 1: Enhanced File Upload with LLM Extraction
   */
  async processUploadedFile(fileBuffer: Buffer, fileType: 'bank' | 'accounting') {
    const useLLM = process.env.ENABLE_AI_ASSISTANCE === 'true';

    if (useLLM) {
      try {
        // Try LLM extraction first
        const result = await this.llmService.extractFromPDF(fileBuffer);
        
        this.logger.log(
          `LLM extracted ${result.transactions.length} transactions ` +
          `(confidence: ${(result.metadata.averageConfidence * 100).toFixed(1)}%, ` +
          `cost: $${result.metadata.cost.toFixed(4)})`
        );

        return {
          transactions: result.transactions,
          metadata: {
            extractionMethod: 'llm',
            confidence: result.metadata.averageConfidence,
            warnings: result.metadata.warnings
          }
        };

      } catch (error) {
        this.logger.warn(`LLM extraction failed, falling back to regex: ${error.message}`);
        // Fall through to regex parser below
      }
    }

    // Fallback: Use existing regex parser
    return this.existingRegexParser(fileBuffer, fileType);
  }

  /**
   * INTEGRATION POINT 2: Hybrid Matching Strategy
   */
  async startReconciliation(
    bankFileId: string,
    accountingFileId: string,
    userId: string,
    rules?: any
  ) {
    // Get transactions from database
    const bankTransactions = await this.prisma.bankTransaction.findMany({
      where: { fileId: bankFileId }
    });

    const accountingTransactions = await this.prisma.accountingTransaction.findMany({
      where: { fileId: accountingFileId }
    });

    this.logger.log(
      `Starting reconciliation: ${bankTransactions.length} bank, ` +
      `${accountingTransactions.length} accounting`
    );

    // PHASE 1: Exact Matches (Fast, No Cost)
    const exactMatches = this.findExactMatches(bankTransactions, accountingTransactions);
    this.logger.log(`Phase 1: ${exactMatches.length} exact matches found`);

    // Get unmatched transactions
    const { unmatchedBank, unmatchedAccounting } = this.getUnmatched(
      bankTransactions,
      accountingTransactions,
      exactMatches
    );

    let llmMatches = [];
    let llmMetrics = null;

    // PHASE 2: LLM Matching (Smart, Low Cost)
    if (unmatchedBank.length > 0 && rules?.enable_ai_assistance) {
      try {
        const result = await this.llmService.matchWithLLM(
          unmatchedBank,
          unmatchedAccounting,
          {
            useRAG: true,
            minConfidence: 0.6,
            allowGroupMatching: true
          }
        );

        llmMatches = result.matches;
        llmMetrics = result.metrics;

        this.logger.log(
          `Phase 2: ${llmMatches.length} LLM matches found ` +
          `(confidence: ${(result.metrics.averageConfidence * 100).toFixed(1)}%, ` +
          `cost: $${result.metrics.totalCost.toFixed(4)})`
        );

      } catch (error) {
        this.logger.error(`LLM matching failed: ${error.message}`);
      }
    }

    // Combine all matches
    const allMatches = [...exactMatches, ...llmMatches];

    // Save to database and return results
    return this.saveAndReturnResults(
      bankFileId,
      accountingFileId,
      allMatches,
      llmMetrics
    );
  }

  /**
   * INTEGRATION POINT 3: Learning from User Feedback
   */
  async validateMatch(
    reconciliationId: string,
    matchId: string,
    action: 'approve' | 'reject',
    userId: string,
    correction?: { bankTxId: string; accountingTxId: string }
  ) {
    // Get match details
    const match = await this.prisma.match.findUnique({
      where: { id: matchId },
      include: {
        bankTransaction: true,
        accountingTransaction: true
      }
    });

    if (!match) {
      throw new Error('Match not found');
    }

    // Update match status
    await this.prisma.match.update({
      where: { id: matchId },
      data: {
        status: action === 'approve' ? 'validated' : 'rejected',
        validatedBy: userId,
        validatedAt: new Date()
      }
    });

    // 🆕 LEARN FROM FEEDBACK
    if (match.matchRule === 'llm' || match.matchRule === 'semantic') {
      try {
        await this.llmService.recordFeedback(
          matchId,
          action === 'approve',
          match.bankTransaction,
          match.accountingTransaction,
          correction ? 'User provided correction' : undefined
        );

        this.logger.log(`Recorded LLM feedback for match ${matchId}`);

      } catch (error) {
        this.logger.error(`Failed to record feedback: ${error.message}`);
      }
    }

    return { success: true, matchId, action };
  }

  /**
   * HELPER: Find exact matches (no LLM needed)
   */
  private findExactMatches(bankTxs: any[], accountingTxs: any[]): any[] {
    const matches = [];

    for (const bankTx of bankTxs) {
      for (const accTx of accountingTxs) {
        const amountMatch = Math.abs(bankTx.amount - accTx.amount) < 0.01;
        const dateMatch = this.isSameDay(
          new Date(bankTx.date),
          new Date(accTx.date)
        );

        if (amountMatch && dateMatch) {
          matches.push({
            bankTransactionId: bankTx.id,
            accountingTransactionId: accTx.id,
            rule: 'exact',
            score: 1.0,
            matchType: 'exact'
          });
          break;
        }
      }
    }

    return matches;
  }

  /**
   * HELPER: Get unmatched transactions
   */
  private getUnmatched(bankTxs: any[], accountingTxs: any[], matches: any[]) {
    const matchedBankIds = new Set(matches.map(m => m.bankTransactionId));
    const matchedAccountingIds = new Set(
      matches.flatMap(m => 
        Array.isArray(m.accountingTransactionId) 
          ? m.accountingTransactionId 
          : [m.accountingTransactionId]
      )
    );

    return {
      unmatchedBank: bankTxs.filter(tx => !matchedBankIds.has(tx.id)),
      unmatchedAccounting: accountingTxs.filter(tx => !matchedAccountingIds.has(tx.id))
    };
  }

  /**
   * HELPER: Check if two dates are the same day
   */
  private isSameDay(date1: Date, date2: Date): boolean {
    return (
      date1.getFullYear() === date2.getFullYear() &&
      date1.getMonth() === date2.getMonth() &&
      date1.getDate() === date2.getDate()
    );
  }

  /**
   * HELPER: Save results and return
   */
  private async saveAndReturnResults(
    bankFileId: string,
    accountingFileId: string,
    matches: any[],
    llmMetrics: any
  ) {
    // Create reconciliation job
    const job = await this.prisma.reconciliation.create({
      data: {
        bankFileId,
        accountingFileId,
        status: 'completed',
        matchedCount: matches.length,
        aiAssistedMatches: matches.filter(m => m.rule === 'llm').length,
        // ... other fields
      }
    });

    // Save matches
    for (const match of matches) {
      await this.prisma.match.create({
        data: {
          reconciliationId: job.id,
          bankTransactionId: match.bankTransactionId,
          accountingTransactionId: Array.isArray(match.accountingTransactionId)
            ? match.accountingTransactionId[0]
            : match.accountingTransactionId,
          matchRule: match.rule || match.matchType,
          matchScore: match.score || match.confidence,
          aiConfidence: match.confidence
        }
      });
    }

    return {
      reconciliationId: job.id,
      summary: {
        totalMatches: matches.length,
        exactMatches: matches.filter(m => m.rule === 'exact').length,
        llmMatches: matches.filter(m => m.rule === 'llm').length,
        llmMetrics
      },
      matches
    };
  }

  /**
   * PLACEHOLDER: Your existing regex parser
   */
  private async existingRegexParser(fileBuffer: Buffer, fileType: string) {
    // Your existing implementation
    return { transactions: [], metadata: { extractionMethod: 'regex' } };
  }
}

/**
 * USAGE IN APP MODULE
 * 
 * Add LlmModule to your imports:
 */

/*
import { Module } from '@nestjs/common';
import { LlmModule } from './llm/llm.module';
import { ReconciliationModule } from './reconciliation/reconciliation.module';

@Module({
  imports: [
    LlmModule,  // 🆕 ADD THIS
    ReconciliationModule,
    // ... other modules
  ],
})
export class AppModule {}
*/

/**
 * USAGE IN RECONCILIATION MODULE
 * 
 * Import LlmModule:
 */

/*
import { Module } from '@nestjs/common';
import { LlmModule } from '../llm/llm.module';
import { ReconciliationService } from './reconciliation.service';
import { ReconciliationController } from './reconciliation.controller';

@Module({
  imports: [LlmModule],  // 🆕 ADD THIS
  controllers: [ReconciliationController],
  providers: [ReconciliationService],
})
export class ReconciliationModule {}
*/
