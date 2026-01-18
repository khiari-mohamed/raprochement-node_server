import { Injectable, Logger } from '@nestjs/common';

interface DiagnosticResult {
  dataQuality: {
    bankComplete: boolean;
    accountingComplete: boolean;
    missingTransactions: number;
    duplicates: number;
    dateGaps: string[];
  };
  reconciliationHealth: {
    expectedMatchRate: number;
    actualMatchRate: number;
    coverageRate: number;
    suspenseCategories: Record<string, number>;
  };
  impactAnalysis: {
    high: { count: number; total: number };
    medium: { count: number; total: number };
    low: { count: number; total: number };
  };
  temporalPatterns: {
    dateClusters: Record<string, number>;
    hasPattern: boolean;
    patternDescription: string;
  };
  recommendations: Array<{
    text: string;
    priority: number;
    category: string;
  }>;
  criticalIssues: string[];
}

@Injectable()
export class DiagnosticService {
  private readonly logger = new Logger(DiagnosticService.name);

  async diagnoseReconciliation(
    bankTransactions: any[],
    accountingTransactions: any[],
    matches: any[],
  ): Promise<DiagnosticResult> {
    this.logger.log('🔍 Running diagnostic analysis...');

    const matchedBankIds = new Set(matches.map(m => m.bankTransactionId));
    const unmatchedBank = bankTransactions.filter(t => !matchedBankIds.has(t.id));

    const dataQuality = this.analyzeDataQuality(bankTransactions, accountingTransactions);
    const reconciliationHealth = this.analyzeReconciliationHealth(
      bankTransactions,
      accountingTransactions,
      matches,
    );
    const impactAnalysis = this.analyzeImpact(unmatchedBank);
    const temporalPatterns = this.detectTemporalPatterns(unmatchedBank);
    const { recommendations, criticalIssues } = this.generateRecommendations(
      dataQuality,
      reconciliationHealth,
      impactAnalysis,
      temporalPatterns,
    );

    return {
      dataQuality,
      reconciliationHealth,
      impactAnalysis,
      temporalPatterns,
      recommendations,
      criticalIssues,
    };
  }

  private analyzeDataQuality(bank: any[], accounting: any[]) {
    const bankDates = bank.map(t => new Date(t.date).toISOString().split('T')[0]).sort();
    const accountingDates = accounting.map(t => new Date(t.date).toISOString().split('T')[0]).sort();

    const bankRange = { start: bankDates[0], end: bankDates[bankDates.length - 1] };

    const dateGaps = this.findDateGaps(accountingDates, bankRange);
    const bankDuplicates = this.findDuplicates(bank);
    const accountingDuplicates = this.findDuplicates(accounting);

    const expectedRatio = 0.8;
    const expectedAccounting = Math.floor(bank.length * expectedRatio);
    const missingTransactions = Math.max(0, expectedAccounting - accounting.length);

    const bankComplete = bankDuplicates === 0 && dateGaps.length === 0;
    const accountingComplete = accountingDuplicates === 0 && missingTransactions < 5;

    return {
      bankComplete,
      accountingComplete,
      missingTransactions,
      duplicates: bankDuplicates + accountingDuplicates,
      dateGaps,
    };
  }

  private analyzeReconciliationHealth(bank: any[], accounting: any[], matches: any[]) {
    const matchedBankIds = new Set(matches.map(m => m.bankTransactionId));
    const matchedAccountingIds = new Set(matches.map(m => m.accountingTransactionId));

    const actualMatchRate = (matchedBankIds.size / bank.length) * 100;
    const coverageRate = (matchedAccountingIds.size / accounting.length) * 100;
    const expectedMatchRate = Math.min(90, (accounting.length / bank.length) * 100);

    const unmatchedBank = bank.filter(t => !matchedBankIds.has(t.id));
    const suspenseCategories = this.categorizeSuspense(unmatchedBank);

    return {
      expectedMatchRate,
      actualMatchRate,
      coverageRate,
      suspenseCategories,
    };
  }

  private categorizeSuspense(transactions: any[]): Record<string, number> {
    const categories = {
      'Bank Fees': 0,
      'Checks': 0,
      'Deposits': 0,
      'Transfers': 0,
      'VAT/Tax': 0,
      'Other': 0,
    };

    transactions.forEach(tx => {
      const desc = tx.description?.toLowerCase() || '';
      if (desc.includes('commission') || desc.includes('frais')) {
        categories['Bank Fees']++;
      } else if (desc.includes('cheque') || desc.includes('chq')) {
        categories['Checks']++;
      } else if (desc.includes('encaissement') || desc.includes('remise')) {
        categories['Deposits']++;
      } else if (desc.includes('virement') || desc.includes('vir')) {
        categories['Transfers']++;
      } else if (desc.includes('tva') || desc.includes('taxe')) {
        categories['VAT/Tax']++;
      } else {
        categories['Other']++;
      }
    });

    return categories;
  }

  private analyzeImpact(unmatchedBank: any[]) {
    const impact = {
      high: { count: 0, total: 0 },
      medium: { count: 0, total: 0 },
      low: { count: 0, total: 0 },
    };

    unmatchedBank.forEach(tx => {
      const amount = Math.abs(tx.amount);
      if (amount > 10000) {
        impact.high.count++;
        impact.high.total += amount;
      } else if (amount > 1000) {
        impact.medium.count++;
        impact.medium.total += amount;
      } else {
        impact.low.count++;
        impact.low.total += amount;
      }
    });

    return impact;
  }

  private detectTemporalPatterns(unmatched: any[]) {
    const dateClusters: Record<string, number> = {};
    
    unmatched.forEach(tx => {
      const date = new Date(tx.date).toISOString().split('T')[0];
      dateClusters[date] = (dateClusters[date] || 0) + 1;
    });

    const maxCluster = Math.max(...Object.values(dateClusters), 0);
    const hasPattern = maxCluster > 5;
    const patternDate = hasPattern 
      ? Object.entries(dateClusters).find(([_, count]) => count === maxCluster)?.[0]
      : null;

    return {
      dateClusters,
      hasPattern,
      patternDescription: hasPattern 
        ? `${maxCluster} transactions clustered on ${patternDate}`
        : 'No significant temporal pattern detected',
    };
  }

  private generateRecommendations(
    dataQuality: any, 
    reconciliationHealth: any,
    impactAnalysis: any,
    temporalPatterns: any,
  ) {
    const recommendations: Array<{ text: string; priority: number; category: string }> = [];
    const criticalIssues: string[] = [];

    if (dataQuality.missingTransactions > 10) {
      criticalIssues.push(
        `⚠️ CRITICAL: ${dataQuality.missingTransactions} transactions appear to be missing from accounting records`,
      );
      recommendations.push({
        text: 'Verify that all bank transactions have been recorded in the accounting system',
        priority: 3,
        category: 'data_completeness',
      });
      recommendations.push({
        text: 'Check if transactions are booked in other accounts or periods',
        priority: 3,
        category: 'data_completeness',
      });
    }

    if (impactAnalysis.high.count > 0) {
      criticalIssues.push(
        `⚠️ HIGH IMPACT: ${impactAnalysis.high.count} unmatched transactions totaling ${impactAnalysis.high.total.toFixed(2)} TND`,
      );
      recommendations.push({
        text: `Prioritize resolving ${impactAnalysis.high.count} high-value unmatched items (>${10000} TND each)`,
        priority: 3,
        category: 'high_impact',
      });
    }

    if (temporalPatterns.hasPattern) {
      recommendations.push({
        text: `Pattern detected: ${temporalPatterns.patternDescription} - investigate batch processing issues`,
        priority: 2,
        category: 'temporal_pattern',
      });
    }

    if (reconciliationHealth.actualMatchRate < reconciliationHealth.expectedMatchRate - 20) {
      criticalIssues.push(
        `⚠️ CRITICAL: Match rate (${reconciliationHealth.actualMatchRate.toFixed(1)}%) is significantly below expected (${reconciliationHealth.expectedMatchRate.toFixed(1)}%)`,
      );
      recommendations.push({
        text: 'Review matching rules and consider adjusting tolerance thresholds',
        priority: 2,
        category: 'match_rate',
      });
    }

    if (dataQuality.dateGaps.length > 0) {
      recommendations.push({
        text: `Found ${dataQuality.dateGaps.length} date gaps in accounting records`,
        priority: 2,
        category: 'data_quality',
      });
    }

    const { suspenseCategories } = reconciliationHealth;
    if (suspenseCategories['Checks'] > 5) {
      recommendations.push({
        text: `${suspenseCategories['Checks']} unmatched checks - verify check register`,
        priority: 2,
        category: 'checks',
      });
    }
    if (suspenseCategories['Deposits'] > 3) {
      recommendations.push({
        text: `${suspenseCategories['Deposits']} unmatched deposits - check deposit slips`,
        priority: 2,
        category: 'deposits',
      });
    }
    if (suspenseCategories['Bank Fees'] > 5) {
      recommendations.push({
        text: `${suspenseCategories['Bank Fees']} unmatched bank fees - book missing fees`,
        priority: 1,
        category: 'fees',
      });
    }

    if (!dataQuality.accountingComplete) {
      recommendations.push({
        text: 'Request complete accounting ledger for the reconciliation period',
        priority: 3,
        category: 'data_completeness',
      });
    }

    recommendations.sort((a, b) => b.priority - a.priority);

    return { recommendations, criticalIssues };
  }

  private findDateGaps(dates: string[], expectedRange: { start: string; end: string }): string[] {
    const gaps: string[] = [];
    const dateSet = new Set(dates);
    
    let current = new Date(expectedRange.start);
    const end = new Date(expectedRange.end);

    while (current <= end) {
      const dateStr = current.toISOString().split('T')[0];
      if (!dateSet.has(dateStr) && this.isBusinessDay(current)) {
        gaps.push(dateStr);
      }
      current.setDate(current.getDate() + 1);
    }

    return gaps.slice(0, 10);
  }

  private isBusinessDay(date: Date): boolean {
    const day = date.getDay();
    return day !== 0 && day !== 6;
  }

  private findDuplicates(transactions: any[]): number {
    const seen = new Set<string>();
    let duplicates = 0;

    transactions.forEach(tx => {
      const key = `${tx.date}_${tx.amount}_${tx.description}`;
      if (seen.has(key)) {
        duplicates++;
      } else {
        seen.add(key);
      }
    });

    return duplicates;
  }
}
