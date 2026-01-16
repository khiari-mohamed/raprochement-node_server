import { Injectable, Logger } from '@nestjs/common';

/**
 * Group Matching Service (N↔1 Matching)
 * 
 * Handles complex reconciliation scenarios:
 * - 1→N: One accounting entry matched to multiple bank transactions
 * - N→1: Multiple accounting entries matched to one bank transaction
 * - Commission & VAT splits (common in Tunisian banking)
 * - Batched transactions with amounts that sum to transaction total
 * 
 * ARCHITECTURE: Follows rules-first matching approach with confidence scoring
 */

export interface GroupMatchCandidate {
  bankTransactionId?: string;
  accountingTransactionId?: string;
  bankTransactions?: any[];
  accountingTransactions?: any[];
  totalAmount: number;
  itemCount: number;
  amountDifference: number;
  amountDifferencePercent: number;
  dateRange: { min: Date; max: Date };
  confidence: number;
  rule: 'commission_vat_split' | 'batched_transactions' | 'composite_group';
  explanation: string;
}

@Injectable()
export class GroupMatchingService {
  private readonly logger = new Logger(GroupMatchingService.name);

  /**
   * Matches groups of accounting transactions to a single bank transaction
   * Common scenario: Bank shows 1000 total, Accounting has 950 (main) + 40 (commission) + 10 (VAT)
   */
  findAccountingGroupMatches(
    bankTransaction: any,
    accountingTransactions: any[],
    rules: any,
  ): GroupMatchCandidate[] {
    const matches: GroupMatchCandidate[] = [];

    // First attempt: Commission+VAT split detection (Tunisian banking specific)
    const commissionVatMatches = this.detectCommissionVatSplit(
      bankTransaction,
      accountingTransactions,
      rules,
    );
    matches.push(...commissionVatMatches);

    // Second attempt: Batched transaction grouping
    const batchedMatches = this.detectBatchedTransactions(
      bankTransaction,
      accountingTransactions,
      rules,
    );
    matches.push(...batchedMatches);

    // Sort by confidence (highest first)
    return matches.sort((a, b) => b.confidence - a.confidence);
  }

  /**
   * Matches groups of bank transactions to a single accounting entry
   * Common scenario: Accounting shows 10000 total, Bank has 5 separate deposits
   */
  findBankGroupMatches(
    accountingTransaction: any,
    bankTransactions: any[],
    rules: any,
  ): GroupMatchCandidate[] {
    const matches: GroupMatchCandidate[] = [];

    // Detection: Find bank transactions that sum to accounting total
    const groupSumMatches = this.detectBankGroupSums(
      accountingTransaction,
      bankTransactions,
      rules,
    );
    matches.push(...groupSumMatches);

    return matches.sort((a, b) => b.confidence - a.confidence);
  }

  /**
   * Detects commission+VAT splits (Tunisian banking pattern)
   * Pattern: Main amount + commission (1-3%) + VAT on commission (19%)
   * 
   * Example:
   * Bank statement: 1000.00 TND
   * Accounting entries:
   *   - Invoice payment: 950.00
   *   - Commission: 30.00
   *   - VAT: 20.00
   *   Total: 1000.00
   */
  private detectCommissionVatSplit(
    bankTransaction: any,
    accountingTransactions: any[],
    rules: any,
  ): GroupMatchCandidate[] {
    const matches: GroupMatchCandidate[] = [];
    const bankAmount = Math.abs(bankTransaction.amount);

    // Try to find main transaction + commission + VAT pattern
    for (let i = 0; i < accountingTransactions.length; i++) {
      const mainTx = accountingTransactions[i];
      const mainAmount = Math.abs(mainTx.amount);

      // Skip if main amount is very different from bank amount
      if (mainAmount > bankAmount * 1.05 || mainAmount < bankAmount * 0.5) {
        continue;
      }

      // Look for commission + VAT entries
      const remainingAmount = bankAmount - mainAmount;
      if (remainingAmount <= 0) continue;

      // Find potential commission and VAT entries
      const potentialCommissions = accountingTransactions.filter(
        (tx, idx) =>
          idx !== i && 
          Math.abs(tx.amount) < remainingAmount * 0.5 &&
          this.isCommissionEntry(tx.description),
      );

      for (const commissionTx of potentialCommissions) {
        const commissionAmount = Math.abs(commissionTx.amount);
        const vatAmount = remainingAmount - commissionAmount;

        // Check for VAT entry
        const vatTx = accountingTransactions.find(
          (tx) =>
            Math.abs(Math.abs(tx.amount) - vatAmount) < 0.01 &&
            this.isVatEntry(tx.description) &&
            this.isDateClose(tx.date, bankTransaction.date, 0),
        );

        if (vatTx && Math.abs(commissionAmount - Math.abs(commissionTx.amount)) < 0.01) {
          // Valid commission+VAT split detected
          const totalDiff = Math.abs(bankAmount - (mainAmount + commissionAmount + vatAmount));
          const confidence = this.calculateSplitConfidence(
            bankAmount,
            mainAmount,
            commissionAmount,
            vatAmount,
            bankTransaction,
            mainTx,
            commissionTx,
            vatTx,
          );

          if (confidence >= 0.75) {
            matches.push({
              accountingTransactionId: mainTx.id,
              accountingTransactions: [mainTx, commissionTx, vatTx],
              bankTransactionId: bankTransaction.id,
              totalAmount: mainAmount + commissionAmount + vatAmount,
              itemCount: 3,
              amountDifference: totalDiff,
              amountDifferencePercent: (totalDiff / bankAmount) * 100,
              dateRange: this.getDateRange([mainTx, commissionTx, vatTx]),
              confidence,
              rule: 'commission_vat_split',
              explanation: `Commission+VAT split: Main=${mainAmount.toFixed(2)} + Commission=${commissionAmount.toFixed(2)} + VAT=${vatAmount.toFixed(2)} = ${(mainAmount + commissionAmount + vatAmount).toFixed(2)}`,
            });
          }
        }
      }
    }

    return matches;
  }

  /**
   * Detects batched transactions
   * Pattern: Multiple transactions with same date/reference that sum to bank total
   */
  private detectBatchedTransactions(
    bankTransaction: any,
    accountingTransactions: any[],
    rules: any,
  ): GroupMatchCandidate[] {
    const matches: GroupMatchCandidate[] = [];
    const bankAmount = Math.abs(bankTransaction.amount);
    const dateWindow = rules.groupMatchingDateWindow || 5; // days

    // Group transactions by date
    const sameDate = accountingTransactions.filter((tx) =>
      this.isDateClose(tx.date, bankTransaction.date, dateWindow),
    );

    if (sameDate.length < 2) return [];

    // Try all combinations of 2-5 transactions
    const maxGroupSize = Math.min(5, sameDate.length);
    for (let groupSize = 2; groupSize <= maxGroupSize; groupSize++) {
      const groups = this.generateCombinations(sameDate, groupSize);

      for (const group of groups) {
        const groupSum = group.reduce((sum, tx) => sum + Math.abs(tx.amount), 0);
        const difference = Math.abs(groupSum - bankAmount);
        const percentDiff = (difference / bankAmount) * 100;

        // Accept if within tolerance
        if (percentDiff <= (rules.groupMatchingTolerance || 0.5)) {
          const confidence = this.calculateGroupConfidence(
            bankAmount,
            groupSum,
            group,
            bankTransaction,
          );

          if (confidence >= 0.70) {
            matches.push({
              bankTransactionId: bankTransaction.id,
              accountingTransactions: group,
              totalAmount: groupSum,
              itemCount: group.length,
              amountDifference: difference,
              amountDifferencePercent: percentDiff,
              dateRange: this.getDateRange(group),
              confidence,
              rule: 'batched_transactions',
              explanation: `Batched group: ${group.length} transactions sum to ${groupSum.toFixed(2)}`,
            });
          }
        }
      }
    }

    return matches;
  }

  /**
   * Detects bank transaction groups that sum to accounting total
   * Scenario: One accounting entry = multiple bank deposits/transfers
   */
  private detectBankGroupSums(
    accountingTransaction: any,
    bankTransactions: any[],
    rules: any,
  ): GroupMatchCandidate[] {
    const matches: GroupMatchCandidate[] = [];
    const accAmount = Math.abs(accountingTransaction.amount);
    const dateWindow = rules.groupMatchingDateWindow || 5;

    // Filter bank transactions within date window
    const sameDate = bankTransactions.filter((tx) =>
      this.isDateClose(tx.date, accountingTransaction.date, dateWindow),
    );

    if (sameDate.length < 2) return [];

    // Try all combinations
    const maxGroupSize = Math.min(5, sameDate.length);
    for (let groupSize = 2; groupSize <= maxGroupSize; groupSize++) {
      const groups = this.generateCombinations(sameDate, groupSize);

      for (const group of groups) {
        const groupSum = group.reduce((sum, tx) => sum + Math.abs(tx.amount), 0);
        const difference = Math.abs(groupSum - accAmount);
        const percentDiff = (difference / accAmount) * 100;

        if (percentDiff <= (rules.groupMatchingTolerance || 0.5)) {
          const confidence = this.calculateGroupConfidence(
            accAmount,
            groupSum,
            group,
            accountingTransaction,
          );

          if (confidence >= 0.70) {
            matches.push({
              accountingTransactionId: accountingTransaction.id,
              bankTransactions: group,
              totalAmount: groupSum,
              itemCount: group.length,
              amountDifference: difference,
              amountDifferencePercent: percentDiff,
              dateRange: this.getDateRange(group),
              confidence,
              rule: 'batched_transactions',
              explanation: `Bank group: ${group.length} transactions sum to ${groupSum.toFixed(2)}`,
            });
          }
        }
      }
    }

    return matches;
  }

  /**
   * Calculates confidence score for commission+VAT split
   * High confidence if: amount matches exactly, dates align, descriptions are clear
   */
  private calculateSplitConfidence(
    bankAmount: number,
    mainAmount: number,
    commissionAmount: number,
    vatAmount: number,
    bankTx: any,
    mainTx: any,
    commissionTx: any,
    vatTx: any,
  ): number {
    const totalAmount = mainAmount + commissionAmount + vatAmount;
    const amountDiff = Math.abs(bankAmount - totalAmount) / bankAmount;

    // Amount matching (40%)
    const amountScore = Math.max(0, 1 - amountDiff * 10) * 0.4;

    // Date alignment (30%)
    const dateScore = (
      this.isDateClose(mainTx.date, bankTx.date, 0) ? 0.3 : 
      this.isDateClose(mainTx.date, bankTx.date, 3) ? 0.2 : 0.1
    );

    // Commission amount validation (Tunisian banks charge 1-3%) (20%)
    const commissionPercent = (commissionAmount / mainAmount) * 100;
    const commissionScore = commissionPercent >= 0.5 && commissionPercent <= 5 ? 0.2 : 0.05;

    // VAT validation (19% on commission) (10%)
    const expectedVat = commissionAmount * 0.19;
    const vatDiff = Math.abs(vatAmount - expectedVat) / expectedVat;
    const vatScore = (vatDiff < 0.15 ? 0.1 : 0.02);

    return amountScore + dateScore + commissionScore + vatScore;
  }

  /**
   * Calculates confidence for grouped transactions
   */
  private calculateGroupConfidence(
    targetAmount: number,
    groupSum: number,
    group: any[],
    referenceTransaction: any,
  ): number {
    const amountDiff = Math.abs(groupSum - targetAmount) / targetAmount;
    
    // Amount match (60%)
    const amountScore = Math.max(0, 1 - amountDiff * 100) * 0.6;

    // Date consistency (25%)
    const dateRange = this.getDateRange(group);
    const daySpan = (dateRange.max.getTime() - dateRange.min.getTime()) / 86400000;
    const dateScore = (daySpan <= 1 ? 0.25 : daySpan <= 3 ? 0.15 : 0.05);

    // Group size penalty (15%) - larger groups less likely
    const sizeScore = (1 - Math.min(group.length - 1, 4) / 4) * 0.15;

    return amountScore + dateScore + sizeScore;
  }

  /**
   * Checks if description indicates commission entry
   */
  private isCommissionEntry(description: string): boolean {
    const keywords = ['commission', 'frais', 'agios', 'commis', 'fees', 'coms'];
    const desc = (description || '').toLowerCase();
    return keywords.some(k => desc.includes(k));
  }

  /**
   * Checks if description indicates VAT entry
   */
  private isVatEntry(description: string): boolean {
    const keywords = ['vat', 'tva', 'iva', 'tps', 'tax'];
    const desc = (description || '').toLowerCase();
    return keywords.some(k => desc.includes(k));
  }

  /**
   * Checks if two dates are within tolerance
   */
  private isDateClose(date1: Date, date2: Date, toleranceDays: number): boolean {
    const diff = Math.abs(date1.getTime() - date2.getTime()) / 86400000;
    return diff <= toleranceDays;
  }

  /**
   * Gets date range from array of transactions
   */
  private getDateRange(transactions: any[]): { min: Date; max: Date } {
    const dates = transactions.map(tx => new Date(tx.date));
    return {
      min: new Date(Math.min(...dates.map(d => d.getTime()))),
      max: new Date(Math.max(...dates.map(d => d.getTime()))),
    };
  }

  /**
   * Generates all combinations of size k from array
   */
  private generateCombinations(array: any[], size: number): any[][] {
    if (size === 1) return array.map(a => [a]);
    if (size === array.length) return [array];

    const head = array[0];
    const tail = array.slice(1);

    const combs1 = this.generateCombinations(tail, size - 1).map(c => [head, ...c]);
    const combs2 = this.generateCombinations(tail, size);

    return [...combs1, ...combs2];
  }

  /**
   * Merges group matches with single matches
   * Prioritizes group matches if confidence is higher
   */
  mergeGroupMatches(singleMatches: any[], groupMatches: GroupMatchCandidate[]): any[] {
    const merged: any[] = [];
    const usedIds = new Set<string>();

    // Add high-confidence group matches first
    for (const gm of groupMatches.filter(m => m.confidence >= 0.80)) {
      if (gm.bankTransactionId && !usedIds.has(gm.bankTransactionId)) {
        merged.push(this.convertGroupMatchToMatch(gm));
        usedIds.add(gm.bankTransactionId);
        if (gm.accountingTransactions) {
          gm.accountingTransactions.forEach(tx => usedIds.add(tx.id));
        }
      }
    }

    // Add non-conflicting single matches
    for (const sm of singleMatches) {
      if (!usedIds.has(sm.bankTransactionId) && 
          !usedIds.has(sm.accountingTransactionId)) {
        merged.push(sm);
        usedIds.add(sm.bankTransactionId);
        usedIds.add(sm.accountingTransactionId);
      }
    }

    // Add remaining group matches
    for (const gm of groupMatches.filter(m => m.confidence < 0.80)) {
      if (gm.bankTransactionId && !usedIds.has(gm.bankTransactionId)) {
        merged.push(this.convertGroupMatchToMatch(gm));
        usedIds.add(gm.bankTransactionId);
        if (gm.accountingTransactions) {
          gm.accountingTransactions.forEach(tx => usedIds.add(tx.id));
        }
      }
    }

    return merged;
  }

  /**
   * Converts GroupMatchCandidate to Match format
   */
  private convertGroupMatchToMatch(groupMatch: GroupMatchCandidate): any {
    return {
      id: this.generateId(),
      bankTransactionId: groupMatch.bankTransactionId,
      accountingTransactionId: groupMatch.accountingTransactionId,
      accountingTransactionIds: groupMatch.accountingTransactions?.map(tx => tx.id),
      rule: groupMatch.rule,
      score: groupMatch.confidence,
      isGroupMatch: true,
      groupSize: groupMatch.itemCount,
      explanation: groupMatch.explanation,
      status: 'matched',
    };
  }

  private generateId(): string {
    return Math.random().toString(36).substr(2, 9);
  }
}
