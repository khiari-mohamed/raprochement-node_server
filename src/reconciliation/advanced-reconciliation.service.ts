import { Injectable, Logger } from '@nestjs/common';

interface Transaction {
  id: string;
  date: Date;
  description: string;
  amount: number;
  reference?: string;
}

interface MatchResult {
  bankTx: Transaction;
  accTx: Transaction | Transaction[];
  score: number;
  layer: number;
  matchType: string;
  explanation: string;
}

@Injectable()
export class AdvancedReconciliationService {
  private readonly logger = new Logger(AdvancedReconciliationService.name);

  /**
   * 4-LAYER RECONCILIATION SYSTEM
   * Layer 1: Exact Reference Matching (Cheque numbers, IDs) - 98% confidence
   * Layer 2: Amount + Date Precision - 85-95% confidence
   * Layer 3: Commission/VAT Split Detection - 90% confidence
   * Layer 4: Fuzzy Semantic Matching - 55-80% confidence
   */
  async reconcile(
    bankTransactions: Transaction[],
    accountingTransactions: Transaction[],
  ): Promise<{
    matches: MatchResult[];
    unmatchedBank: Transaction[];
    unmatchedAccounting: Transaction[];
    stats: any;
  }> {
    this.logger.log('=== ADVANCED 4-LAYER RECONCILIATION START ===');
    
    const matches: MatchResult[] = [];
    const usedBankIds = new Set<string>();
    const usedAccIds = new Set<string>();

    // LAYER 1: Exact Reference Matching
    const layer1 = this.layer1ExactReference(bankTransactions, accountingTransactions);
    this.markUsed(layer1, usedBankIds, usedAccIds);
    matches.push(...layer1);
    this.logger.log(`Layer 1: ${layer1.length} exact reference matches`);

    // LAYER 2: Amount + Date Precision
    const remaining1Bank = bankTransactions.filter(t => !usedBankIds.has(t.id));
    const remaining1Acc = accountingTransactions.filter(t => !usedAccIds.has(t.id));
    const layer2 = this.layer2PrecisionMatch(remaining1Bank, remaining1Acc);
    this.markUsed(layer2, usedBankIds, usedAccIds);
    matches.push(...layer2);
    this.logger.log(`Layer 2: ${layer2.length} precision matches`);

    // LAYER 3: Commission/VAT Splits
    const remaining2Bank = bankTransactions.filter(t => !usedBankIds.has(t.id));
    const remaining2Acc = accountingTransactions.filter(t => !usedAccIds.has(t.id));
    const layer3 = this.layer3CommissionVat(remaining2Bank, remaining2Acc);
    this.markUsed(layer3, usedBankIds, usedAccIds);
    matches.push(...layer3);
    this.logger.log(`Layer 3: ${layer3.length} commission/VAT matches`);

    // LAYER 4: Fuzzy Semantic
    const remaining3Bank = bankTransactions.filter(t => !usedBankIds.has(t.id));
    const remaining3Acc = accountingTransactions.filter(t => !usedAccIds.has(t.id));
    const layer4 = this.layer4SemanticFuzzy(remaining3Bank, remaining3Acc);
    this.markUsed(layer4, usedBankIds, usedAccIds);
    matches.push(...layer4);
    this.logger.log(`Layer 4: ${layer4.length} semantic matches`);

    const unmatchedBank = bankTransactions.filter(t => !usedBankIds.has(t.id));
    const unmatchedAccounting = accountingTransactions.filter(t => !usedAccIds.has(t.id));

    const stats = {
      totalBank: bankTransactions.length,
      totalAccounting: accountingTransactions.length,
      matched: matches.length,
      unmatchedBank: unmatchedBank.length,
      unmatchedAccounting: unmatchedAccounting.length,
      matchRate: ((matches.length / Math.max(bankTransactions.length, 1)) * 100).toFixed(1) + '%',
      layerBreakdown: {
        layer1: layer1.length,
        layer2: layer2.length,
        layer3: layer3.length,
        layer4: layer4.length,
      },
    };

    this.logger.log('=== RECONCILIATION COMPLETE ===');
    this.logger.log(JSON.stringify(stats, null, 2));

    return { matches, unmatchedBank, unmatchedAccounting, stats };
  }

  /**
   * LAYER 1: Exact Reference Matching
   * Matches transactions by exact reference numbers (cheque, virement, prelevement)
   */
  private layer1ExactReference(bank: Transaction[], accounting: Transaction[]): MatchResult[] {
    const matches: MatchResult[] = [];
    const usedAccIds = new Set<string>();

    for (const bankTx of bank) {
      const bankRef = this.extractReference(bankTx.description);
      if (!bankRef) continue;

      for (const accTx of accounting) {
        if (usedAccIds.has(accTx.id)) continue;

        const accRef = this.extractReference(accTx.description);
        if (!accRef) continue;

        if (bankRef.type === accRef.type && bankRef.value === accRef.value) {
          const amountMatch = Math.abs(bankTx.amount - accTx.amount) < 0.01;
          const dateDiff = Math.abs(bankTx.date.getTime() - accTx.date.getTime()) / 86400000;

          if (amountMatch && dateDiff <= 5) {
            matches.push({
              bankTx,
              accTx,
              score: 0.98,
              layer: 1,
              matchType: 'EXACT_REFERENCE',
              explanation: `Exact ${bankRef.type} match: ${bankRef.value}`,
            });
            usedAccIds.add(accTx.id);
            break;
          }
        }
      }
    }

    return matches;
  }

  /**
   * LAYER 2: Amount + Date Precision Matching
   * Matches by exact amount and close date with high similarity
   */
  private layer2PrecisionMatch(bank: Transaction[], accounting: Transaction[]): MatchResult[] {
    const matches: MatchResult[] = [];
    const usedAccIds = new Set<string>();

    for (const bankTx of bank) {
      let bestMatch: Transaction | null = null;
      let bestScore = 0;

      for (const accTx of accounting) {
        if (usedAccIds.has(accTx.id)) continue;

        const amountDiff = Math.abs(bankTx.amount - accTx.amount);
        if (amountDiff > 0.01) continue;

        const dateDiff = Math.abs(bankTx.date.getTime() - accTx.date.getTime()) / 86400000;
        if (dateDiff > 3) continue;

        const similarity = this.calculateSimilarity(bankTx.description, accTx.description);
        const score = this.weightedScore(amountDiff, dateDiff, similarity);

        if (score > bestScore && score >= 0.75) {
          bestScore = score;
          bestMatch = accTx;
        }
      }

      if (bestMatch) {
        matches.push({
          bankTx,
          accTx: bestMatch,
          score: bestScore,
          layer: 2,
          matchType: 'PRECISION',
          explanation: `Amount + Date precision match (${bestScore.toFixed(2)})`,
        });
        usedAccIds.add(bestMatch.id);
      }
    }

    return matches;
  }

  /**
   * LAYER 3: Commission/VAT Split Detection
   * Handles bank transactions that combine commission + VAT into one line
   */
  private layer3CommissionVat(bank: Transaction[], accounting: Transaction[]): MatchResult[] {
    const matches: MatchResult[] = [];
    const usedAccIds = new Set<string>();

    for (const bankTx of bank) {
      const desc = bankTx.description?.toUpperCase() || '';
      
      const isCommission = desc.includes('COMMISSION') || desc.includes('COM+TVA') || 
                          desc.includes('COM ET TVA') || desc.includes('COMM');
      
      if (!isCommission) continue;

      for (const accTx of accounting) {
        if (usedAccIds.has(accTx.id)) continue;

        const accDesc = accTx.description?.toUpperCase() || '';
        if (!accDesc.includes('COMMISSION') && !accDesc.includes('TVA')) continue;

        const amountMatch = Math.abs(bankTx.amount - accTx.amount) < 0.01;
        const dateDiff = Math.abs(bankTx.date.getTime() - accTx.date.getTime()) / 86400000;

        if (amountMatch && dateDiff <= 2) {
          matches.push({
            bankTx,
            accTx,
            score: 0.92,
            layer: 3,
            matchType: 'COMMISSION_VAT_SPLIT',
            explanation: `Commission/VAT split detected`,
          });
          usedAccIds.add(accTx.id);
          break;
        }
      }
    }

    return matches;
  }

  /**
   * LAYER 4: Fuzzy Semantic Matching
   * Uses semantic similarity for harder-to-match transactions
   */
  private layer4SemanticFuzzy(bank: Transaction[], accounting: Transaction[]): MatchResult[] {
    const matches: MatchResult[] = [];
    const usedAccIds = new Set<string>();

    for (const bankTx of bank) {
      let bestMatch: Transaction | null = null;
      let bestScore = 0;

      for (const accTx of accounting) {
        if (usedAccIds.has(accTx.id)) continue;

        const amountDiff = Math.abs(bankTx.amount - accTx.amount);
        if (amountDiff > 0.05) continue;

        const dateDiff = Math.abs(bankTx.date.getTime() - accTx.date.getTime()) / 86400000;
        if (dateDiff > 7) continue;

        const similarity = this.semanticSimilarity(bankTx.description, accTx.description);
        const score = this.weightedScore(amountDiff, dateDiff, similarity);

        if (score > bestScore && score >= 0.55) {
          bestScore = score;
          bestMatch = accTx;
        }
      }

      if (bestMatch) {
        matches.push({
          bankTx,
          accTx: bestMatch,
          score: bestScore,
          layer: 4,
          matchType: 'SEMANTIC_FUZZY',
          explanation: `Fuzzy semantic match (${bestScore.toFixed(2)})`,
        });
        usedAccIds.add(bestMatch.id);
      }
    }

    return matches;
  }

  private extractReference(description: string): { type: string; value: string } | null {
    if (!description) return null;

    const patterns = [
      { type: 'CHEQUE', regex: /(?:CHEQUE|CHQ|CHÈQUE)\\s*N?°?\\s*(\\d{6})/i },
      { type: 'VIREMENT', regex: /VIR(?:EMENT)?\\s*(?:RECU|MULTIPLE)?\\s*(\\d{6})/i },
      { type: 'PRELEVEMENT', regex: /PRELEVEMENT\\s*(\\d{6,7})/i },
      { type: 'ENCAISSEMENT', regex: /ENC(?:AISSEMENT)?\\s*CHE?Q?UE?\\s*(\\d{6,7})/i },
    ];

    for (const pattern of patterns) {
      const match = description.match(pattern.regex);
      if (match) return { type: pattern.type, value: match[1] };
    }

    return null;
  }

  private calculateSimilarity(str1: string, str2: string): number {
    if (!str1 || !str2) return 0;

    const norm1 = str1.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const norm2 = str2.toUpperCase().replace(/[^A-Z0-9]/g, '');

    if (norm1 === norm2) return 1.0;

    const distance = this.levenshtein(norm1, norm2);
    const maxLen = Math.max(norm1.length, norm2.length);
    return maxLen === 0 ? 1 : 1 - distance / maxLen;
  }

  private semanticSimilarity(str1: string, str2: string): number {
    const tokens1 = this.tokenize(str1);
    const tokens2 = this.tokenize(str2);

    const common = tokens1.filter(t => tokens2.includes(t));
    const jaccard = common.length / Math.max(tokens1.length, tokens2.length, 1);

    const levenshtein = this.calculateSimilarity(str1, str2);

    return jaccard * 0.6 + levenshtein * 0.4;
  }

  private tokenize(str: string): string[] {
    return str
      .toUpperCase()
      .replace(/[^A-Z0-9\\s]/g, ' ')
      .split(/\\s+/)
      .filter(t => t.length > 2);
  }

  private levenshtein(str1: string, str2: string): number {
    const matrix: number[][] = [];

    for (let i = 0; i <= str2.length; i++) matrix[i] = [i];
    for (let j = 0; j <= str1.length; j++) matrix[0][j] = j;

    for (let i = 1; i <= str2.length; i++) {
      for (let j = 1; j <= str1.length; j++) {
        if (str2[i - 1] === str1[j - 1]) {
          matrix[i][j] = matrix[i - 1][j - 1];
        } else {
          matrix[i][j] = Math.min(
            matrix[i - 1][j - 1] + 1,
            matrix[i][j - 1] + 1,
            matrix[i - 1][j] + 1,
          );
        }
      }
    }

    return matrix[str2.length][str1.length];
  }

  private weightedScore(amountDiff: number, dateDiff: number, similarity: number): number {
    const amountScore = Math.max(0, 1 - amountDiff * 10) * 0.45;
    const dateScore = Math.max(0, 1 - dateDiff / 7) * 0.25;
    const simScore = similarity * 0.30;

    return Math.min(1.0, amountScore + dateScore + simScore);
  }

  private markUsed(matches: MatchResult[], usedBank: Set<string>, usedAcc: Set<string>) {
    for (const match of matches) {
      usedBank.add(match.bankTx.id);
      if (Array.isArray(match.accTx)) {
        match.accTx.forEach(tx => usedAcc.add(tx.id));
      } else {
        usedAcc.add(match.accTx.id);
      }
    }
  }
}
