import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MatchingService } from './matching.service';
import { GapCalculatorService } from './gap-calculator.service';
import { ValidationService } from '../validation/validation.service';

export interface ReconciliationRules {
  amount_tolerance: number;
  date_tolerance_days: number;
  fuzzy_date_tolerance_days: number;
  weak_date_tolerance_days: number;
  label_similarity_threshold: number;
  fuzzy_label_threshold: number;
  weak_label_threshold: number;
  enable_group_matching: boolean;
  max_group_size: number;
  enable_ai_assistance: boolean;
}

@Injectable()
export class ReconciliationService {
  constructor(
    private prisma: PrismaService,
    private matchingService: MatchingService,
    private gapCalculator: GapCalculatorService,
    private validator: ValidationService,
  ) {}

  async startReconciliation(
    bankFileId: string,
    accountingFileId: string,
    userId: string,
    rules?: ReconciliationRules,
  ) {
    // Create reconciliation job
    const job = await this.prisma.reconciliation.create({
      data: {
        bankFileId,
        accountingFileId,
        createdBy: userId,
        status: 'processing',
        rulesUsed: (rules || this.getDefaultRules()) as any,
      },
    });

    // Get transactions
    const bankTransactions = await this.prisma.bankTransaction.findMany({
      where: { fileId: bankFileId },
    });

    const accountingEntries = await this.prisma.accountingTransaction.findMany({
      where: { fileId: accountingFileId },
    });

    // Run matching engine
    const result = await this.matchingService.matchTransactions(
      bankTransactions,
      accountingEntries,
    );

    // Calculate gaps
    const gapCalculations = this.gapCalculator.calculateAllGaps(
      bankTransactions,
      accountingEntries,
      result.matches,
      result.suspenseItems,
    );

    // Validate
    const validation = this.validator.validateReconciliation(
      bankTransactions,
      accountingEntries,
      result.matches,
      result.suspenseItems,
    );

    // Calculate AI-assisted matches count
    const aiAssistedCount = result.matches.filter(m => 
      m.rule === 'ai_assisted' || m.rule === 'historical_pattern'
    ).length;

    // Update job with all gap calculations
    await this.prisma.reconciliation.update({
      where: { id: job.id },
      data: {
        status: 'completed',
        matchedCount: result.matches.length,
        suspenseCount: result.suspenseItems.length,
        coverageRatio: gapCalculations.coverageRatio,
        aiAssistedMatches: aiAssistedCount,
        bankTotal: gapCalculations.bankTotal,
        accountingTotal: gapCalculations.accountingTotal,
        initialGap: gapCalculations.initialGap,
        residualGap: gapCalculations.residualGap,
        explainedGap: gapCalculations.explainedGap,
        bankSuspenseTotal: gapCalculations.bankSuspenseTotal,
        accountingSuspenseTotal: gapCalculations.accountingSuspenseTotal,
        coveragePercentage: gapCalculations.coveragePercentage,
      },
    });

    // Save matches
    for (const match of result.matches) {
      await this.prisma.match.create({
        data: {
          reconciliationId: job.id,
          bankTransactionId: match.bankTransactionId,
          accountingTransactionId: match.accountingTransactionId,
          matchRule: match.rule,
          matchScore: match.score,
        },
      });
    }

    // Save suspense items
    console.log(`[SAVE] Saving ${result.suspenseItems.length} suspense items to database...`);
    for (const suspenseItem of result.suspenseItems) {
      await this.prisma.suspenseItem.create({
        data: {
          reconciliationId: job.id,
          transactionId: suspenseItem.transactionId,
          transactionType: suspenseItem.transactionType,
          reason: suspenseItem.reason,
          suggestedCategory: suspenseItem.suggestedCategory,
          suggestedAccount: suspenseItem.suggestedAccount,
          aiConfidence: suspenseItem.aiConfidence,
          status: 'pending',
        },
      });
    }
    console.log(`[SAVE] ✓ Saved ${result.suspenseItems.length} suspense items successfully`);

    return {
      reconciliationId: job.id,
      summary: {
        reconciliationId: job.id,
        bankTotal: gapCalculations.bankTotal,
        accountingTotal: gapCalculations.accountingTotal,
        matchedCount: result.matches.length,
        suspenseCount: result.suspenseItems.length,
        initialGap: gapCalculations.initialGap,
        residualGap: gapCalculations.residualGap,
        coverageRatio: gapCalculations.coverageRatio,
        explainedGap: gapCalculations.explainedGap,
        coveragePercentage: gapCalculations.coveragePercentage,
        validationValid: validation.valid,
        validationErrors: validation.errors.length,
        status: 'completed',
        createdAt: job.createdAt,
      },
      matches: result.matches,
      suspenseItems: result.suspenseItems,
      gapCalculations,
      validationResult: validation,
      processingMetrics: {
        processingTime: Date.now() - job.createdAt.getTime(),
        totalTransactions: bankTransactions.length + accountingEntries.length,
      },
    };
  }

  private getDefaultRules(): ReconciliationRules {
    return {
      amount_tolerance: 0.01,
      date_tolerance_days: 1,
      fuzzy_date_tolerance_days: 3,
      weak_date_tolerance_days: 7,
      label_similarity_threshold: 0.95,
      fuzzy_label_threshold: 0.8,
      weak_label_threshold: 0.6,
      enable_group_matching: true,
      max_group_size: 5,
      enable_ai_assistance: true,
    };
  }

  async getReconciliationById(reconciliationId: string) {
    const reconciliation = await this.prisma.reconciliation.findUnique({
      where: { id: reconciliationId },
      include: {
        bankFile: true,
        accountingFile: true,
        matches: {
          include: {
            bankTransaction: true,
            accountingTransaction: true,
          },
        },
        suspenseItems: true,
      },
    });

    if (!reconciliation) {
      throw new Error(`Reconciliation ${reconciliationId} not found`);
    }

    const [bankTransactions, accountingTransactions] = await Promise.all([
      this.prisma.bankTransaction.findMany({
        where: { fileId: reconciliation.bankFileId },
      }),
      this.prisma.accountingTransaction.findMany({
        where: { fileId: reconciliation.accountingFileId },
      }),
    ]);

    const gapCalculations = this.gapCalculator.calculateAllGaps(
      bankTransactions,
      accountingTransactions,
      reconciliation.matches,
      reconciliation.suspenseItems,
    );

    const validation = this.validator.validateReconciliation(
      bankTransactions,
      accountingTransactions,
      reconciliation.matches,
      reconciliation.suspenseItems,
    );

    return {
      reconciliationId: reconciliation.id,
      summary: {
        reconciliationId: reconciliation.id,
        bankTotal: gapCalculations.bankTotal,
        accountingTotal: gapCalculations.accountingTotal,
        matchedCount: reconciliation.matchedCount,
        suspenseCount: reconciliation.suspenseCount,
        initialGap: gapCalculations.initialGap,
        residualGap: gapCalculations.residualGap,
        coverageRatio: reconciliation.coverageRatio,
        explainedGap: gapCalculations.explainedGap,
        coveragePercentage: gapCalculations.coveragePercentage,
        validationValid: validation.valid,
        validationErrors: validation.errors.length,
        status: reconciliation.status,
        createdAt: reconciliation.createdAt,
      },
      matches: reconciliation.matches.map(m => ({
        id: m.id,
        bankTransactionId: m.bankTransactionId,
        accountingTransactionId: m.accountingTransactionId,
        bankTransaction: m.bankTransaction,
        accountingTransaction: m.accountingTransaction,
        rule: m.matchRule,
        score: m.matchScore,
        aiConfidence: m.aiConfidence,
        status: m.status,
        isGroupMatch: m.isGroupMatch,
      })),
      suspenseItems: reconciliation.suspenseItems.map(s => ({
        id: s.id,
        transactionId: s.transactionId,
        transactionType: s.transactionType,
        type: s.transactionType,
        reason: s.reason,
        suggestedCategory: s.suggestedCategory,
        suggestedAccount: s.suggestedAccount,
        aiConfidence: s.aiConfidence,
        status: s.status,
        transaction: s.transactionType === 'bank' 
          ? bankTransactions.find(t => t.id === s.transactionId)
          : accountingTransactions.find(t => t.id === s.transactionId),
      })),
      gapCalculations,
      validationResult: validation,
    };
  }

  async validateMatch(
    reconciliationId: string,
    matchId: string,
    action: string,
    userId: string,
    accountCode?: string,
  ) {
    const match = await this.prisma.match.findUnique({
      where: { id: matchId },
    });

    if (!match || match.reconciliationId !== reconciliationId) {
      throw new Error('Match not found');
    }

    await this.prisma.match.update({
      where: { id: matchId },
      data: {
        status: action === 'approve' ? 'validated' : 'rejected',
        validatedBy: userId,
        validatedAt: new Date(),
        validationComment: accountCode ? `Account: ${accountCode}` : undefined,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        eventType: 'match_validation',
        entityType: 'match',
        entityId: matchId,
        userId,
        reconciliationId,
        action,
        newValues: { accountCode },
        success: true,
      },
    });

    return { success: true, matchId, action };
  }

  async generateReport(reconciliationId: string, userId: string) {
    const reconciliation = await this.getReconciliationById(reconciliationId);
    
    const report = this.gapCalculator.generateGapReport(reconciliation.gapCalculations);

    await this.prisma.auditLog.create({
      data: {
        eventType: 'report_generated',
        entityType: 'reconciliation',
        entityId: reconciliationId,
        userId,
        action: 'generate_report',
        success: true,
      },
    });

    return {
      reconciliationId,
      report,
      summary: reconciliation.summary,
      generatedAt: new Date().toISOString(),
    };
  }

  async listReconciliations(userId?: string) {
    const where = userId ? { createdBy: userId } : {};
    
    const reconciliations = await this.prisma.reconciliation.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        status: true,
        matchedCount: true,
        suspenseCount: true,
        coverageRatio: true,
        initialGap: true,
        residualGap: true,
        createdAt: true,
        createdBy: true,
        bankFile: {
          select: {
            originalName: true,
          },
        },
        accountingFile: {
          select: {
            originalName: true,
          },
        },
      },
    });

    return reconciliations.map(r => ({
      jobId: r.id,
      status: r.status,
      matchedCount: r.matchedCount,
      suspenseCount: r.suspenseCount,
      coverageRatio: r.coverageRatio,
      initialGap: r.initialGap,
      residualGap: r.residualGap,
      createdAt: r.createdAt,
      createdBy: r.createdBy,
      bankFile: r.bankFile.originalName,
      accountingFile: r.accountingFile.originalName,
    }));
  }

  async getLearningStats() {
    return this.matchingService.getLearningStats();
  }

  async resetLearning() {
    // Reset learning weights in database - only delete existing learning data
    await this.prisma.learningPattern.deleteMany({});
    await this.prisma.systemConfig.deleteMany({
      where: { key: 'learned_weights' }
    });
  }

  async recordMatchFeedback(matchId: string, isCorrect: boolean, bankTx: any, accountingTx: any, layerUsed: string) {
    return this.matchingService.recordMatchFeedback(matchId, isCorrect, bankTx, accountingTx, layerUsed);
  }

  async getDiagnostic(reconciliationId: string) {
    const reconciliation = await this.prisma.reconciliation.findUnique({
      where: { id: reconciliationId },
      include: {
        matches: true,
      },
    });

    if (!reconciliation) {
      throw new Error(`Reconciliation ${reconciliationId} not found`);
    }

    const [bankTransactions, accountingTransactions] = await Promise.all([
      this.prisma.bankTransaction.findMany({
        where: { fileId: reconciliation.bankFileId },
      }),
      this.prisma.accountingTransaction.findMany({
        where: { fileId: reconciliation.accountingFileId },
      }),
    ]);

    const result = await this.matchingService.matchTransactions(
      bankTransactions,
      accountingTransactions,
    );

    return result.diagnostic;
  }
}