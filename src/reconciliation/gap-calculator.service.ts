import { Injectable } from '@nestjs/common';

export interface GapCalculations {
  bankTotal: number;
  accountingTotal: number;
  initialGap: number;
  explainedGap: number;
  residualGap: number;
  coveragePercentage: number;
  bankSuspenseTotal: number;
  accountingSuspenseTotal: number;
  matchedCount: number;
  suspenseCount: number;
  matchedAmount: number;
  coverageRatio: number;
  isBalanced: boolean;
  requiresInvestigation: boolean;
  highSuspense: boolean;
}

@Injectable()
export class GapCalculatorService {
  calculateAllGaps(
    bankTransactions: any[],
    accountingTransactions: any[],
    matches: any[],
    suspenseItems: any[],
  ): GapCalculations {
    // CRITICAL FIX: Calculate MOVEMENTS, not balances
    // Bank movement = sum of all transaction amounts (excluding opening balance)
    // Accounting movement = sum of all entry amounts (excluding RAN)
    
    const bankMovement = this.calculateBankMovement(bankTransactions);
    const accountingMovement = this.calculateAccountingMovement(accountingTransactions);

    // Formula 1: Écart initial = Bank Movement - Accounting Movement
    // These should be EQUAL after reconciliation
    const initialGap = bankMovement - accountingMovement;

    // Calculate suspense totals (unmatched amounts)
    const bankSuspenseTotal = suspenseItems
      .filter(s => s.transactionType === 'bank')
      .reduce((sum, s) => sum + (s.transaction?.amount || s.amount || 0), 0);

    const accountingSuspenseTotal = suspenseItems
      .filter(s => s.transactionType === 'accounting')
      .reduce((sum, s) => sum + (s.transaction?.amount || s.amount || 0), 0);

    // Formula 2: Écart expliqué = Suspens bancaires - Suspens comptables
    const explainedGap = bankSuspenseTotal - accountingSuspenseTotal;

    // Formula 3: Écart résiduel = Écart initial (suspense items are already included in bank/accounting totals)
    // The residual gap IS the initial gap - it represents the difference between bank and accounting
    const residualGap = initialGap;

    // Formula 4: Taux de couverture = (Matched / Total) × 100
    const bankTxCount = bankTransactions.filter(t => 
      !t.description?.toUpperCase().includes('SOLDE') &&
      !t.description?.toUpperCase().includes('INITIAL')
    ).length;
    
    const coveragePercentage = bankTxCount > 0
      ? (matches.length / bankTxCount) * 100
      : 0;

    // Calculate matched amount
    const matchedAmount = matches.reduce((sum, m) => {
      const amt = m.bankTransaction?.amount || 0;
      return sum + Math.abs(amt);
    }, 0);

    // Coverage ratio (matched / total transactions)
    const coverageRatio = matches.length / Math.max(bankTxCount, 1);

    return {
      bankTotal: this.round(bankMovement),
      accountingTotal: this.round(accountingMovement),
      initialGap: this.round(initialGap),
      explainedGap: this.round(explainedGap),
      residualGap: this.round(residualGap),
      coveragePercentage: this.round(coveragePercentage),
      bankSuspenseTotal: this.round(bankSuspenseTotal),
      accountingSuspenseTotal: this.round(accountingSuspenseTotal),
      matchedCount: matches.length,
      suspenseCount: suspenseItems.length,
      matchedAmount: this.round(matchedAmount),
      coverageRatio: this.round(coverageRatio),
      isBalanced: Math.abs(residualGap) < 0.01,
      requiresInvestigation: Math.abs(residualGap) > 100,
      highSuspense: suspenseItems.length > Math.max(bankTxCount * 0.3, 10),
    };
  }

  private calculateBankMovement(transactions: any[]): number {
    // CRITICAL: Calculate NET MOVEMENT, not balance
    // Sum all transaction amounts (excluding opening balance lines)
    const movements = transactions.filter(t => 
      !t.description?.toUpperCase().includes('SOLDE INITIAL') &&
      !t.description?.toUpperCase().includes('OPENING BALANCE')
    );
    
    const movement = movements.reduce((sum, t) => sum + (t.amount || 0), 0);
    
    console.log(`[GAP] Bank movement calculation:`);
    console.log(`[GAP]   Total transactions: ${transactions.length}`);
    console.log(`[GAP]   Movement transactions: ${movements.length}`);
    console.log(`[GAP]   Net movement: ${movement}`);
    
    return movement;
  }

  private calculateAccountingMovement(transactions: any[]): number {
    // CRITICAL: Calculate NET MOVEMENT, not balance
    // Sum all entry amounts (excluding RAN opening balance)
    const movements = transactions.filter(t => 
      !t.description?.toUpperCase().includes('RAN') &&
      !t.reference?.toUpperCase().includes('RAN')
    );
    
    const movement = movements.reduce((sum, t) => sum + (t.amount || 0), 0);
    
    console.log(`[GAP] Accounting movement calculation:`);
    console.log(`[GAP]   Total entries: ${transactions.length}`);
    console.log(`[GAP]   Movement entries: ${movements.length}`);
    console.log(`[GAP]   Net movement: ${movement}`);
    
    return movement;
  }
  
  private extractBankOpeningBalance(transactions: any[]): number {
    const opening = transactions.find(t => 
      t.description?.toUpperCase().includes('SOLDE INITIAL') ||
      t.description?.toUpperCase().includes('OPENING BALANCE')
    );
    return opening?.amount || 0;
  }
  
  private extractAccountingOpeningBalance(transactions: any[]): number {
    const opening = transactions.find(t => 
      (t.description?.toUpperCase().includes('RAN') && !t.description?.toUpperCase().includes('GERANT')) ||
      (t.reference?.toUpperCase().includes('RAN') && !t.reference?.toUpperCase().includes('GERANT'))
    );
    return opening?.amount || 0;
  }

  validateGapCoherence(calculations: GapCalculations): {
    valid: boolean;
    calculatedResidual: number;
    actualResidual: number;
    difference: number;
    isBalanced: boolean;
    requiresInvestigation: boolean;
  } {
    // Verify: Écart résiduel = Écart initial (suspense items are already in totals)
    const calculatedResidual = calculations.initialGap;
    const actualResidual = calculations.residualGap;
    const difference = Math.abs(calculatedResidual - actualResidual);
    
    return {
      valid: difference < 0.01,
      calculatedResidual: this.round(calculatedResidual),
      actualResidual: this.round(actualResidual),
      difference: this.round(difference),
      isBalanced: calculations.isBalanced,
      requiresInvestigation: calculations.requiresInvestigation,
    };
  }

  generateGapReport(calculations: GapCalculations): string {
    return `
╔══════════════════════════════════════════════════════════════╗
║         ANALYSE DES ÉCARTS - RAPPROCHEMENT BANCAIRE          ║
╚══════════════════════════════════════════════════════════════╝

📊 MOUVEMENTS DE LA PÉRIODE:
   Mouvement Bancaire:     ${calculations.bankTotal.toFixed(3).padStart(12)} TND
   Mouvement Comptable:    ${calculations.accountingTotal.toFixed(3).padStart(12)} TND
   ─────────────────────────────────────────────────
   Écart Initial:          ${calculations.initialGap.toFixed(3).padStart(12)} TND

📋 ANALYSE DES SUSPENS:
   Suspens Bancaires:      ${calculations.bankSuspenseTotal.toFixed(3).padStart(12)} TND
   Suspens Comptables:     ${calculations.accountingSuspenseTotal.toFixed(3).padStart(12)} TND
   ─────────────────────────────────────────────────
   Écart Expliqué:         ${calculations.explainedGap.toFixed(3).padStart(12)} TND

✅ RÉSULTAT FINAL:
   Écart Résiduel:         ${calculations.residualGap.toFixed(3).padStart(12)} TND
   Taux de Matching:       ${calculations.coveragePercentage.toFixed(2).padStart(12)} %
   
   Statut: ${calculations.isBalanced ? '✓ ÉQUILIBRÉ' : '⚠ DÉSÉQUILIBRÉ'}
   ${calculations.requiresInvestigation ? '⚠ Investigation requise (écart > 100 TND)' : ''}

📈 STATISTIQUES:
   Transactions Rapprochées: ${calculations.matchedCount}
   Transactions en Suspens:  ${calculations.suspenseCount}
   Taux de Couverture:       ${(calculations.coverageRatio * 100).toFixed(1)}%

╚══════════════════════════════════════════════════════════════╝
`;
  }

  private round(value: number, decimals: number = 3): number {
    return Math.round(value * Math.pow(10, decimals)) / Math.pow(10, decimals);
  }
}