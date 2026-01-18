import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export enum ValidationStatus {
  AUTO_RECONCILED = 'auto_reconciled',
  NEEDS_REVIEW = 'needs_review',
  SUSPICIOUS = 'suspicious',
  BLOCKED = 'blocked',
}

interface ValidationResult {
  status: ValidationStatus;
  finalConfidence: number;
  anomalyScore: number;
  flags: string[];
  explanation: string;
}

interface BatchStatistics {
  matchRate: number;
  valueMatchRate: number;
  residualRatio: number;
  concentrationRisk: number;
  signBalance: number;
}

@Injectable()
export class StatisticalValidationService {
  private readonly logger = new Logger(StatisticalValidationService.name);
  
  // Historical statistics for Z-score calculation
  private historicalStats = {
    amounts: [] as number[],
    dateDiffs: [] as number[],
    scores: [] as number[],
  };

  constructor(private prisma: PrismaService) {
    this.loadHistoricalStats();
  }

  // 🛡️ LAYER 6: Final Statistical Validation
  async validateMatch(
    match: any,
    allMatches: any[],
    bankTransactions: any[],
    accountingTransactions: any[]
  ): Promise<ValidationResult> {
    
    const flags: string[] = [];
    let anomalyScore = 0;

    // 1. TRANSACTION-LEVEL VALIDATION
    const transactionValidation = this.validateTransaction(match);
    anomalyScore += transactionValidation.anomalyScore;
    flags.push(...transactionValidation.flags);

    // 2. BATCH-LEVEL VALIDATION
    const batchValidation = this.validateBatch(allMatches, bankTransactions, accountingTransactions);
    anomalyScore += batchValidation.anomalyScore;
    flags.push(...batchValidation.flags);

    // 3. CONSISTENCY CHECKS
    const consistencyValidation = this.validateConsistency(match);
    anomalyScore += consistencyValidation.anomalyScore;
    flags.push(...consistencyValidation.flags);

    // 4. CALCULATE FINAL CONFIDENCE
    const finalConfidence = this.calculateFinalConfidence(match, anomalyScore);

    // 5. DETERMINE STATUS
    const status = this.determineStatus(finalConfidence, anomalyScore, flags);

    // 6. GENERATE EXPLANATION
    const explanation = this.generateExplanation(status, finalConfidence, flags);

    return {
      status,
      finalConfidence,
      anomalyScore,
      flags,
      explanation,
    };
  }

  // TRANSACTION-LEVEL VALIDATION
  private validateTransaction(match: any): { anomalyScore: number; flags: string[] } {
    const flags: string[] = [];
    let anomalyScore = 0;

    const bankTx = match.bankTransaction;
    const accTx = match.accountingTransaction;

    // Amount Z-score (outlier detection)
    const amountZScore = this.calculateZScore(Math.abs(bankTx.amount), this.historicalStats.amounts);
    if (Math.abs(amountZScore) > 3) {
      anomalyScore += 0.3;
      flags.push(`AMOUNT_OUTLIER: ${Math.abs(amountZScore).toFixed(1)}σ from mean`);
    }

    // Date deviation percentile
    const dateDiff = Math.abs(bankTx.date.getTime() - accTx.date.getTime()) / 86400000;
    const dateDiffPercentile = this.calculatePercentile(dateDiff, this.historicalStats.dateDiffs);
    if (dateDiffPercentile > 95) {
      anomalyScore += 0.2;
      flags.push(`DATE_DEVIATION: ${dateDiff.toFixed(0)} days (${dateDiffPercentile.toFixed(0)}th percentile)`);
    }

    // Amount magnitude check (10x historical average)
    const avgAmount = this.calculateMean(this.historicalStats.amounts);
    if (Math.abs(bankTx.amount) > avgAmount * 10) {
      anomalyScore += 0.25;
      flags.push(`LARGE_AMOUNT: ${(Math.abs(bankTx.amount) / avgAmount).toFixed(1)}x average`);
    }

    // Sign consistency check (with transfer exception)
    if ((bankTx.amount > 0 && accTx.amount < 0) || (bankTx.amount < 0 && accTx.amount > 0)) {
      // Check if this is a known transfer type
      if (match.rule === 'transfer_opposite_sign') {
        flags.push('transfer_opposite_sign');
        // Don't add anomaly score for expected opposite signs
      } else {
        anomalyScore += 0.4;
        flags.push('SIGN_MISMATCH: Bank and accounting have opposite signs');
      }
    }

    // Label entropy (description complexity)
    const labelEntropy = this.calculateEntropy(bankTx.description);
    if (labelEntropy < 1.5) {
      anomalyScore += 0.1;
      flags.push('LOW_ENTROPY: Description too simple or generic');
    }

    return { anomalyScore, flags };
  }

  // BATCH-LEVEL VALIDATION
  private validateBatch(
    matches: any[],
    bankTransactions: any[],
    accountingTransactions: any[]
  ): { anomalyScore: number; flags: string[] } {
    const flags: string[] = [];
    let anomalyScore = 0;

    const stats = this.calculateBatchStatistics(matches, bankTransactions, accountingTransactions);

    // Match rate (count)
    if (stats.matchRate < 0.7) {
      anomalyScore += 0.2;
      flags.push(`LOW_MATCH_RATE: ${(stats.matchRate * 100).toFixed(0)}% matched`);
    }

    // Match rate (value)
    if (stats.valueMatchRate < 0.8) {
      anomalyScore += 0.25;
      flags.push(`LOW_VALUE_COVERAGE: ${(stats.valueMatchRate * 100).toFixed(0)}% of value matched`);
    }

    // Concentration risk (top 3 unmatched represent >50% of residual)
    if (stats.concentrationRisk > 0.5) {
      anomalyScore += 0.3;
      flags.push(`HIGH_CONCENTRATION: ${(stats.concentrationRisk * 100).toFixed(0)}% in top 3 unmatched`);
    }

    // Sign balance (debits vs credits)
    if (Math.abs(stats.signBalance) > 0.2) {
      anomalyScore += 0.2;
      flags.push(`SIGN_IMBALANCE: ${(Math.abs(stats.signBalance) * 100).toFixed(0)}% imbalance`);
    }

    return { anomalyScore, flags };
  }

  // CONSISTENCY CHECKS
  private validateConsistency(match: any): { anomalyScore: number; flags: string[] } {
    const flags: string[] = [];
    let anomalyScore = 0;

    const bankTx = match.bankTransaction;
    const accTx = match.accountingTransaction;

    // Rule consistency (if exact reference match, score should be high)
    if (match.rule === 'exact' && match.score < 0.9) {
      anomalyScore += 0.15;
      flags.push('RULE_SCORE_MISMATCH: Exact rule but low confidence');
    }

    // Historical pattern consistency
    const pattern = this.extractPattern(bankTx.description);
    if (pattern && this.isRecurringPattern(pattern)) {
      const historicalAmount = this.getHistoricalAmount(pattern);
      if (historicalAmount && Math.abs(Math.abs(bankTx.amount) - historicalAmount) > historicalAmount * 0.3) {
        anomalyScore += 0.2;
        flags.push(`PATTERN_DEVIATION: ${pattern} amount differs from historical`);
      }
    }

    return { anomalyScore, flags };
  }

  // CALCULATE FINAL CONFIDENCE (Bayesian fusion)
  private calculateFinalConfidence(match: any, anomalyScore: number): number {
    // Weighted formula: 45% rule score + 25% AI score + 15% historical + 15% statistical safety
    const ruleScore = match.score || 0;
    const statisticalSafety = Math.max(0, 1 - anomalyScore);

    const finalConfidence = 
      0.45 * ruleScore +
      0.25 * (match.aiConfidence || ruleScore) +
      0.15 * (match.historicalConfidence || 0.5) +
      0.15 * statisticalSafety;

    return Math.min(1.0, Math.max(0, finalConfidence));
  }

  // DETERMINE STATUS (Hard gates)
  private determineStatus(
    finalConfidence: number,
    anomalyScore: number,
    flags: string[]
  ): ValidationStatus {
    
    // WHITELIST: Allow opposite sign transfers (LANDOR, VIREMENT)
    const hasSignMismatch = flags.some(f => f.includes('SIGN_MISMATCH'));
    const isTransfer = flags.some(f => f.includes('transfer_opposite_sign'));
    
    if (hasSignMismatch && !isTransfer) {
      return ValidationStatus.BLOCKED;
    }

    if (anomalyScore > 1.0) {
      return ValidationStatus.SUSPICIOUS;
    }

    if (flags.some(f => f.includes('HIGH_CONCENTRATION'))) {
      return ValidationStatus.NEEDS_REVIEW;
    }

    // CONFIDENCE THRESHOLDS
    if (finalConfidence >= 0.90 && anomalyScore < 0.3) {
      return ValidationStatus.AUTO_RECONCILED;
    }

    if (finalConfidence >= 0.75 && anomalyScore < 0.5) {
      return ValidationStatus.NEEDS_REVIEW;
    }

    if (finalConfidence >= 0.60) {
      return ValidationStatus.NEEDS_REVIEW;
    }

    return ValidationStatus.SUSPICIOUS;
  }

  // GENERATE EXPLANATION
  private generateExplanation(
    status: ValidationStatus,
    finalConfidence: number,
    flags: string[]
  ): string {
    const confidencePercent = (finalConfidence * 100).toFixed(0);

    switch (status) {
      case ValidationStatus.AUTO_RECONCILED:
        return `High confidence (${confidencePercent}%) - Safe for automatic reconciliation`;
      
      case ValidationStatus.NEEDS_REVIEW:
        return `Medium confidence (${confidencePercent}%) - Manual validation recommended: ${flags.slice(0, 2).join(', ')}`;
      
      case ValidationStatus.SUSPICIOUS:
        return `Low confidence (${confidencePercent}%) - Multiple anomalies detected: ${flags.join(', ')}`;
      
      case ValidationStatus.BLOCKED:
        return `Blocked - Critical validation failure: ${flags.join(', ')}`;
      
      default:
        return 'Unknown status';
    }
  }

  // BATCH STATISTICS
  private calculateBatchStatistics(
    matches: any[],
    bankTransactions: any[],
    accountingTransactions: any[]
  ): BatchStatistics {
    
    const matchedBankIds = new Set(matches.map(m => m.bankTransactionId));
    const matchedAccIds = new Set(matches.map(m => m.accountingTransactionId));

    // Match rate (count)
    const matchRate = matches.length / Math.max(bankTransactions.length, accountingTransactions.length);

    // Match rate (value)
    const totalBankValue = bankTransactions.reduce((sum, tx) => sum + Math.abs(tx.amount), 0);
    const matchedBankValue = matches.reduce((sum, m) => sum + Math.abs(m.bankTransaction.amount), 0);
    const valueMatchRate = matchedBankValue / totalBankValue;

    // Residual ratio
    const unmatchedBankValue = bankTransactions
      .filter(tx => !matchedBankIds.has(tx.id))
      .reduce((sum, tx) => sum + Math.abs(tx.amount), 0);
    const residualRatio = unmatchedBankValue / totalBankValue;

    // Concentration risk (top 3 unmatched)
    const unmatchedTransactions = bankTransactions
      .filter(tx => !matchedBankIds.has(tx.id))
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
      .slice(0, 3);
    const top3Value = unmatchedTransactions.reduce((sum, tx) => sum + Math.abs(tx.amount), 0);
    const concentrationRisk = unmatchedBankValue > 0 ? top3Value / unmatchedBankValue : 0;

    // Sign balance
    const bankDebits = bankTransactions.filter(tx => tx.amount < 0).reduce((sum, tx) => sum + Math.abs(tx.amount), 0);
    const bankCredits = bankTransactions.filter(tx => tx.amount > 0).reduce((sum, tx) => sum + Math.abs(tx.amount), 0);
    const signBalance = (bankDebits - bankCredits) / (bankDebits + bankCredits);

    return {
      matchRate,
      valueMatchRate,
      residualRatio,
      concentrationRisk,
      signBalance,
    };
  }

  // STATISTICAL HELPERS
  private calculateZScore(value: number, dataset: number[]): number {
    if (dataset.length === 0) return 0;
    const mean = this.calculateMean(dataset);
    const stdDev = this.calculateStdDev(dataset, mean);
    return stdDev === 0 ? 0 : (value - mean) / stdDev;
  }

  private calculateMean(dataset: number[]): number {
    return dataset.length === 0 ? 0 : dataset.reduce((a, b) => a + b, 0) / dataset.length;
  }

  private calculateStdDev(dataset: number[], mean: number): number {
    if (dataset.length === 0) return 0;
    const variance = dataset.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / dataset.length;
    return Math.sqrt(variance);
  }

  private calculatePercentile(value: number, dataset: number[]): number {
    if (dataset.length === 0) return 50;
    const sorted = [...dataset].sort((a, b) => a - b);
    const index = sorted.findIndex(v => v >= value);
    return index === -1 ? 100 : (index / sorted.length) * 100;
  }

  private calculateEntropy(text: string): number {
    if (!text) return 0;
    const freq = new Map<string, number>();
    for (const char of text.toUpperCase()) {
      freq.set(char, (freq.get(char) || 0) + 1);
    }
    let entropy = 0;
    const len = text.length;
    for (const count of freq.values()) {
      const p = count / len;
      entropy -= p * Math.log2(p);
    }
    return entropy;
  }

  private extractPattern(description: string): string | null {
    const desc = description?.toUpperCase() || '';
    if (desc.includes('CNSS')) return 'CNSS';
    if (desc.includes('LEASING')) return 'LEASING';
    if (desc.includes('SALAIRE')) return 'SALARY';
    return null;
  }

  private isRecurringPattern(pattern: string): boolean {
    return ['CNSS', 'LEASING', 'SALARY'].includes(pattern);
  }

  private getHistoricalAmount(pattern: string): number | null {
    // Simplified - should query database
    const patterns = { CNSS: 26666, LEASING: 622, SALARY: 32550 };
    return patterns[pattern] || null;
  }

  // LOAD HISTORICAL STATS
  private async loadHistoricalStats(): Promise<void> {
    try {
      const stored = await this.prisma.systemConfig.findUnique({
        where: { key: 'validation_stats' },
      });

      if (stored) {
        this.historicalStats = JSON.parse(stored.value);
        this.logger.log(`✅ Loaded validation statistics`);
      }
    } catch (error) {
      this.logger.warn(`Failed to load validation stats: ${error.message}`);
    }
  }

  // UPDATE HISTORICAL STATS
  async updateHistoricalStats(match: any): Promise<void> {
    const amount = Math.abs(match.bankTransaction.amount);
    const dateDiff = Math.abs(
      match.bankTransaction.date.getTime() - match.accountingTransaction.date.getTime()
    ) / 86400000;

    this.historicalStats.amounts.push(amount);
    this.historicalStats.dateDiffs.push(dateDiff);
    this.historicalStats.scores.push(match.score);

    // Keep only last 1000 entries
    if (this.historicalStats.amounts.length > 1000) {
      this.historicalStats.amounts = this.historicalStats.amounts.slice(-1000);
      this.historicalStats.dateDiffs = this.historicalStats.dateDiffs.slice(-1000);
      this.historicalStats.scores = this.historicalStats.scores.slice(-1000);
    }

    // Persist
    await this.prisma.systemConfig.upsert({
      where: { key: 'validation_stats' },
      update: { value: JSON.stringify(this.historicalStats) },
      create: { key: 'validation_stats', value: JSON.stringify(this.historicalStats) },
    });
  }
}
