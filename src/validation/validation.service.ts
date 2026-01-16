import { Injectable } from '@nestjs/common';

export interface ValidationResult {
  valid: boolean;
  errors: Array<{ type: string; message: string; severity: string }>;
  warnings: Array<{ type: string; message: string; severity: string; details?: any }>;
  alerts: Array<{ type: string; message: string; severity: string; actionRequired: string }>;
  duplicatesFound: number;
  dateViolations: number;
  debitCreditBalanced: boolean;
  debitCreditImbalances: number;
}

@Injectable()
export class ValidationService {
  validateReconciliation(
    bankTransactions: any[],
    accountingTransactions: any[],
    matches: any[],
    suspenseItems: any[],
  ): ValidationResult {
    const result: ValidationResult = {
      valid: true,
      errors: [],
      warnings: [],
      alerts: [],
      duplicatesFound: 0,
      dateViolations: 0,
      debitCreditBalanced: true,
      debitCreditImbalances: 0,
    };

    // 1. Validate mathematical coherence
    this.validateBalanceCoherence(bankTransactions, accountingTransactions, matches, suspenseItems, result);

    // 2. Check for duplicates
    result.duplicatesFound = this.detectDuplicateMatches(matches, result);

    // 3. Validate date ranges
    result.dateViolations = this.validateDateRanges(bankTransactions, accountingTransactions, result);

    // 4. Check debit/credit balance
    const debitCreditCheck = this.validateDebitCreditBalance(matches, result);
    result.debitCreditBalanced = debitCreditCheck.balanced;
    result.debitCreditImbalances = debitCreditCheck.imbalances;

    // 5. Validate transaction counts
    this.validateTransactionCounts(bankTransactions, accountingTransactions, matches, suspenseItems, result);

    // 6. Generate alerts for anomalies
    this.generateAlerts(bankTransactions, accountingTransactions, matches, suspenseItems, result);

    result.valid = result.errors.length === 0;

    return result;
  }

  private validateBalanceCoherence(
    bankTransactions: any[],
    accountingTransactions: any[],
    matches: any[],
    suspenseItems: any[],
    result: ValidationResult,
  ): void {
    const bankTotal = bankTransactions.reduce((sum, t) => sum + t.amount, 0);
    const accountingTotal = accountingTransactions.reduce((sum, t) => sum + t.amount, 0);

    const matchedTotal = matches.reduce((sum, m) => sum + (m.amount || 0), 0);
    const suspenseTotal = suspenseItems.reduce((sum, s) => sum + (s.amount || 0), 0);

    const calculatedTotal = matchedTotal + suspenseTotal;

    if (Math.abs(bankTotal - calculatedTotal) > 0.01) {
      result.errors.push({
        type: 'balance_incoherence',
        message: `Incohérence mathématique: Total bancaire (${bankTotal.toFixed(3)}) != Total calculé (${calculatedTotal.toFixed(3)})`,
        severity: 'critical',
      });
    }
  }

  private detectDuplicateMatches(matches: any[], result: ValidationResult): number {
    const bankTxIds = new Set<string>();
    const accountingTxIds = new Set<string>();
    let duplicates = 0;

    for (const match of matches) {
      const bankId = match.bankTransactionId;
      const accId = match.accountingTransactionId;

      if (bankId && bankTxIds.has(bankId)) {
        duplicates++;
        result.errors.push({
          type: 'duplicate_match',
          message: `Transaction bancaire ${bankId} rapprochée plusieurs fois`,
          severity: 'high',
        });
      }

      if (accId && accountingTxIds.has(accId)) {
        duplicates++;
        result.errors.push({
          type: 'duplicate_match',
          message: `Transaction comptable ${accId} rapprochée plusieurs fois`,
          severity: 'high',
        });
      }

      if (bankId) bankTxIds.add(bankId);
      if (accId) accountingTxIds.add(accId);
    }

    return duplicates;
  }

  private validateDateRanges(
    bankTransactions: any[],
    accountingTransactions: any[],
    result: ValidationResult,
  ): number {
    let violations = 0;

    // Check for invalid dates
    const invalidBank = bankTransactions.filter(t => !t.date || isNaN(new Date(t.date).getTime())).length;
    const invalidAccounting = accountingTransactions.filter(t => !t.date || isNaN(new Date(t.date).getTime())).length;

    if (invalidBank > 0) {
      violations += invalidBank;
      result.warnings.push({
        type: 'invalid_dates',
        message: `${invalidBank} transactions bancaires avec dates invalides`,
        severity: 'medium',
      });
    }

    if (invalidAccounting > 0) {
      violations += invalidAccounting;
      result.warnings.push({
        type: 'invalid_dates',
        message: `${invalidAccounting} transactions comptables avec dates invalides`,
        severity: 'medium',
      });
    }

    // Check for future dates
    const today = new Date();
    const futureBank = bankTransactions.filter(t => {
      const date = new Date(t.date);
      return date > today;
    }).length;

    const futureAccounting = accountingTransactions.filter(t => {
      const date = new Date(t.date);
      return date > today;
    }).length;

    if (futureBank > 0 || futureAccounting > 0) {
      violations += futureBank + futureAccounting;
      result.warnings.push({
        type: 'future_dates',
        message: `Dates futures détectées: ${futureBank} bancaires, ${futureAccounting} comptables`,
        severity: 'medium',
      });
    }

    return violations;
  }

  private validateDebitCreditBalance(
    matches: any[],
    result: ValidationResult,
  ): { balanced: boolean; imbalances: number } {
    const imbalances: any[] = [];

    for (const match of matches) {
      const bankAmount = match.bankAmount || match.amount || 0;
      const accAmount = match.accountingAmount || match.amount || 0;

      if (Math.abs(bankAmount - accAmount) > 0.01) {
        imbalances.push({
          matchId: match.id,
          bankAmount,
          accountingAmount: accAmount,
          difference: Math.abs(bankAmount - accAmount),
        });
      }
    }

    if (imbalances.length > 0) {
      result.warnings.push({
        type: 'debit_credit_imbalance',
        message: `${imbalances.length} rapprochements avec déséquilibre débit/crédit`,
        severity: 'medium',
        details: imbalances.slice(0, 5), // Limit details
      });
    }

    return {
      balanced: imbalances.length === 0,
      imbalances: imbalances.length,
    };
  }

  private validateTransactionCounts(
    bankTransactions: any[],
    accountingTransactions: any[],
    matches: any[],
    suspenseItems: any[],
    result: ValidationResult,
  ): void {
    const totalBank = bankTransactions.length;
    const totalAccounting = accountingTransactions.length;

    const matchedBank = matches.filter(m => m.bankTransactionId).length;
    const matchedAccounting = matches.filter(m => m.accountingTransactionId).length;

    const suspenseBank = suspenseItems.filter(s => s.type === 'bank').length;
    const suspenseAccounting = suspenseItems.filter(s => s.type === 'accounting').length;

    // Validate bank transactions
    if (totalBank !== (matchedBank + suspenseBank)) {
      result.errors.push({
        type: 'transaction_count_mismatch',
        message: `Incohérence bancaire: ${totalBank} total != ${matchedBank} rapprochées + ${suspenseBank} suspens`,
        severity: 'critical',
      });
    }

    // Validate accounting transactions
    if (totalAccounting !== (matchedAccounting + suspenseAccounting)) {
      result.errors.push({
        type: 'transaction_count_mismatch',
        message: `Incohérence comptable: ${totalAccounting} total != ${matchedAccounting} rapprochées + ${suspenseAccounting} suspens`,
        severity: 'critical',
      });
    }
  }

  private generateAlerts(
    bankTransactions: any[],
    accountingTransactions: any[],
    matches: any[],
    suspenseItems: any[],
    result: ValidationResult,
  ): void {
    const bankTotal = bankTransactions.reduce((sum, t) => sum + t.amount, 0);
    const accountingTotal = accountingTransactions.reduce((sum, t) => sum + t.amount, 0);

    const matchedTotal = matches.reduce((sum, m) => sum + (m.amount || 0), 0);
    const initialGap = Math.abs(bankTotal - accountingTotal);
    const residualGap = initialGap - Math.abs(matchedTotal);

    // Alert 1: Residual gap > 1%
    if (Math.abs(residualGap) > (Math.abs(bankTotal) * 0.01)) {
      result.alerts.push({
        type: 'high_residual_gap',
        message: `Écart résiduel élevé: ${residualGap.toFixed(3)} TND (> 1% du solde)`,
        severity: 'high',
        actionRequired: 'Investigation requise',
      });
    }

    // Alert 2: High suspense count
    if (suspenseItems.length > 10) {
      result.alerts.push({
        type: 'high_suspense_count',
        message: `${suspenseItems.length} transactions en suspens (> 10)`,
        severity: 'medium',
        actionRequired: 'Vérification manuelle recommandée',
      });
    }

    // Alert 3: Low match rate
    const matchRate = matches.length / Math.max(bankTransactions.length, accountingTransactions.length);
    if (matchRate < 0.7) {
      result.alerts.push({
        type: 'low_match_rate',
        message: `Taux de rapprochement faible: ${(matchRate * 100).toFixed(1)}% (< 70%)`,
        severity: 'medium',
        actionRequired: 'Vérifier la qualité des données',
      });
    }

    // Alert 4: Large number of zero-amount transactions
    const zeroAmountBank = bankTransactions.filter(t => Math.abs(t.amount) < 0.01).length;
    const zeroAmountAccounting = accountingTransactions.filter(t => Math.abs(t.amount) < 0.01).length;
    
    if (zeroAmountBank > 5 || zeroAmountAccounting > 5) {
      result.alerts.push({
        type: 'zero_amount_transactions',
        message: `Transactions à montant nul: ${zeroAmountBank} bancaires, ${zeroAmountAccounting} comptables`,
        severity: 'low',
        actionRequired: 'Vérifier la validité des données',
      });
    }
  }
}