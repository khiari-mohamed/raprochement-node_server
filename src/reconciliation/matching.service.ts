import { Injectable, Logger } from '@nestjs/common';
import * as Fuse from 'fuse.js';
import { TunisianBankConfig } from '../utils/tunisian-bank.config';
import { IntelligentMatcher } from '../utils/intelligent-matcher';
import { GroupMatchingService } from './group-matching.service';
import { MultiEngineMatcherService } from './multi-engine-matcher.service';
import { AiClientService } from '../ai-client/ai-client.service';
import { LearningEngineService } from './learning-engine.service';
import { HistoricalPatternService } from './historical-pattern.service';
import { StatisticalValidationService, ValidationStatus } from './statistical-validation.service';
import { DiagnosticService } from '../diagnostic/diagnostic.service';

export interface MatchRule {
  EXACT: 'exact';
  FUZZY_STRONG: 'fuzzy_strong';
  FUZZY_WEAK: 'fuzzy_weak';
  AI_ASSISTED: 'ai_assisted';
  GROUP: 'group';
  COMMISSION_VAT_SPLIT: 'commission_vat_split';
  BATCHED: 'batched_transactions';
}

export const MatchRule: MatchRule = {
  EXACT: 'exact',
  FUZZY_STRONG: 'fuzzy_strong',
  FUZZY_WEAK: 'fuzzy_weak',
  AI_ASSISTED: 'ai_assisted',
  GROUP: 'group',
  COMMISSION_VAT_SPLIT: 'commission_vat_split',
  BATCHED: 'batched_transactions',
};

export interface MatchResult {
  matches: any[];
  suspenseItems: any[];
  rulesUsed: string[];
  diagnostic?: {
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
  };
}

@Injectable()
export class MatchingService {
  private readonly logger = new Logger(MatchingService.name);
  private readonly rules = {
    amountTolerance: 0.01,
    dateToleranceDays: 3,
    fuzzyDateToleranceDays: 7,
    weakDateToleranceDays: 14,
    fuzzyLabelThreshold: 0.65,
    weakLabelThreshold: 0.45,
    maxGroupSize: 5,
    enableAiAssistance: true,
    groupMatchingDateWindow: 10,
    groupMatchingTolerance: 0.5,
    commissionVatWindow: 2,
  };

  constructor(
    private intelligentMatcher: IntelligentMatcher,
    private groupMatching: GroupMatchingService,
    private multiEngineMatcher: MultiEngineMatcherService,
    private aiClient: AiClientService,
    private learningEngine: LearningEngineService,
    private historicalPattern: HistoricalPatternService,
    private statisticalValidation: StatisticalValidationService,
    private diagnostic: DiagnosticService,
  ) {}

  async matchTransactions(
    bankTransactions: any[],
    accountingTransactions: any[],
  ): Promise<MatchResult> {
    const startTime = Date.now();
    
    this.logger.log(`=== MATCHING START ===`);
    this.logger.log(`Bank transactions: ${bankTransactions.length}`);
    this.logger.log(`Accounting transactions: ${accountingTransactions.length}`);
    
    // Calculate totals for validation
    const bankTotal = bankTransactions.reduce((sum, t) => sum + (t.amount || 0), 0);
    const accTotal = accountingTransactions.reduce((sum, t) => sum + (t.amount || 0), 0);
    this.logger.log(`Bank total movement: ${bankTotal.toFixed(3)} TND`);
    this.logger.log(`Accounting total movement: ${accTotal.toFixed(3)} TND`);
    this.logger.log(`Expected gap: ${(bankTotal - accTotal).toFixed(3)} TND`);
    
    // Log first 5 of each
    this.logger.log(`First 5 bank transactions:`);
    bankTransactions.slice(0, 5).forEach((tx, i) => {
      this.logger.log(`  ${i+1}. ${tx.date} | ${tx.description?.substring(0, 40)} | ${tx.amount}`);
    });
    
    this.logger.log(`First 5 accounting transactions:`);
    accountingTransactions.slice(0, 5).forEach((tx, i) => {
      this.logger.log(`  ${i+1}. ${tx.date} | ${tx.description?.substring(0, 40)} | ${tx.amount}`);
    });
    
    try {
      // Deduplicate bank transactions based on diagnostic insights
      const deduplicatedBank = this.deduplicateBankTransactions(bankTransactions);
      if (deduplicatedBank.length < bankTransactions.length) {
        this.logger.log(`🧹 Removed ${bankTransactions.length - deduplicatedBank.length} duplicate bank transactions`);
      }
      
      // Normalize data
      const normalizedBank = this.normalizeTransactions(deduplicatedBank, 'bank');
      const normalizedAccounting = this.normalizeTransactions(accountingTransactions, 'accounting');

      const matches: any[] = [];
      const usedBankIds = new Set<string>();
      const usedAccountingIds = new Set<string>();

      // LAYER 1: Exact Reference Matches (Cheque numbers, IDs)
      this.logger.log('=== LAYER 1: Exact Reference Matching ===');
      const layer1Matches = this.findExactReferenceMatches(normalizedBank, normalizedAccounting);
      this.updateUsedIds(layer1Matches, usedBankIds, usedAccountingIds);
      matches.push(...layer1Matches);
      this.logger.log(`Layer 1 complete: ${layer1Matches.length} matches`);

      // LAYER 2: Amount + Date Precision Matching
      this.logger.log('=== LAYER 2: Amount + Date Precision ===');
      let remainingBank = normalizedBank.filter(t => !usedBankIds.has(t.id));
      let remainingAccounting = normalizedAccounting.filter(t => !usedAccountingIds.has(t.id));
      
      const layer2Matches = this.findPrecisionMatches(remainingBank, remainingAccounting);
      this.updateUsedIds(layer2Matches, usedBankIds, usedAccountingIds);
      matches.push(...layer2Matches);
      this.logger.log(`Layer 2 complete: ${layer2Matches.length} matches`);

      // LAYER 2.5: Large Amount + Date Matching (for transfers/deposits)
      this.logger.log('=== LAYER 2.5: Large Amount Matching ===');
      remainingBank = normalizedBank.filter(t => !usedBankIds.has(t.id));
      remainingAccounting = normalizedAccounting.filter(t => !usedAccountingIds.has(t.id));
      
      const layer25Matches = this.findLargeAmountMatches(remainingBank, remainingAccounting);
      this.updateUsedIds(layer25Matches, usedBankIds, usedAccountingIds);
      matches.push(...layer25Matches);
      this.logger.log(`Layer 2.5 complete: ${layer25Matches.length} matches`);
      
      // LAYER 2.6: Exact Amount + Same Date (for small fees)
      this.logger.log('=== LAYER 2.6: Exact Amount + Same Date ===');
      remainingBank = normalizedBank.filter(t => !usedBankIds.has(t.id));
      remainingAccounting = normalizedAccounting.filter(t => !usedAccountingIds.has(t.id));
      
      const layer26Matches = this.findExactAmountSameDateMatches(remainingBank, remainingAccounting);
      this.updateUsedIds(layer26Matches, usedBankIds, usedAccountingIds);
      matches.push(...layer26Matches);
      this.logger.log(`Layer 2.6 complete: ${layer26Matches.length} matches`);

      // LAYER 3: Commission/VAT Split Detection
      this.logger.log('=== LAYER 3: Commission/VAT Splits ===');
      remainingBank = normalizedBank.filter(t => !usedBankIds.has(t.id));
      remainingAccounting = normalizedAccounting.filter(t => !usedAccountingIds.has(t.id));
      
      const layer3Matches = this.findCommissionVatSplits(remainingBank, remainingAccounting);
      this.updateUsedIds(layer3Matches, usedBankIds, usedAccountingIds);
      matches.push(...layer3Matches);
      this.logger.log(`Layer 3 complete: ${layer3Matches.length} matches`);

      // LAYER 4: 4-Engine AI Matching (Backend → DeepSeek → Claude → Regex)
      this.logger.log('=== LAYER 4: 4-Engine AI Matching ===');
      remainingBank = normalizedBank.filter(t => !usedBankIds.has(t.id));
      remainingAccounting = normalizedAccounting.filter(t => !usedAccountingIds.has(t.id));
      
      const layer4Matches = await this.findSemanticMatches(remainingBank, remainingAccounting);
      this.updateUsedIds(layer4Matches, usedBankIds, usedAccountingIds);
      matches.push(...layer4Matches);
      this.logger.log(`Layer 4 complete: ${layer4Matches.length} matches`);

      // 🆕 LAYER 5: Historical Pattern Matching (learns from past reconciliations)
      this.logger.log('=== LAYER 5: Historical Pattern Matching ===');
      remainingBank = normalizedBank.filter(t => !usedBankIds.has(t.id));
      remainingAccounting = normalizedAccounting.filter(t => !usedAccountingIds.has(t.id));
      
      const layer5Matches = await this.findHistoricalPatternMatches(remainingBank, remainingAccounting);
      this.updateUsedIds(layer5Matches, usedBankIds, usedAccountingIds);
      matches.push(...layer5Matches);
      this.logger.log(`Layer 5 complete: ${layer5Matches.length} matches`);

      // 🛡️ LAYER 6: Statistical Validation (quality control - does NOT create matches)
      this.logger.log('=== LAYER 6: Statistical Validation & Quality Control ===');
      const validatedMatches = await this.applyStatisticalValidation(
        matches,
        normalizedBank,
        normalizedAccounting
      );
      this.logger.log(`Layer 6 complete: ${validatedMatches.autoReconciled} auto, ${validatedMatches.needsReview} review, ${validatedMatches.suspicious} suspicious`);

      // Create suspense items for unmatched transactions
      const suspenseItems = await this.createSuspenseItems(
        normalizedBank.filter(t => !usedBankIds.has(t.id)),
        normalizedAccounting.filter(t => !usedAccountingIds.has(t.id)),
      );

      // CRITICAL FIX: Remove any suspense items that are actually matched
      const matchedBankIds = new Set(matches.map(m => m.bankTransactionId));
      const matchedAccIds = new Set(matches.map(m => m.accountingTransactionId));
      const cleanSuspense = suspenseItems.filter(item => {
        if (item.transactionType === 'bank') {
          return !matchedBankIds.has(item.transactionId);
        } else {
          return !matchedAccIds.has(item.transactionId);
        }
      });

      if (suspenseItems.length !== cleanSuspense.length) {
        this.logger.log(`🧹 Removed ${suspenseItems.length - cleanSuspense.length} duplicate suspense items`);
      }

      const processingTime = Date.now() - startTime;
      this.logger.log(`Matching completed in ${processingTime}ms`);
      this.logger.log(`Total matches: ${matches.length}`);
      this.logger.log(`Suspense items: ${suspenseItems.length}`);
      this.logger.log(`Match rate: ${((matches.length / (normalizedBank.length + normalizedAccounting.length)) * 100).toFixed(1)}%`);

      // 🔍 DIAGNOSTIC LAYER: Analyze data quality and reconciliation health
      const diagnosticResult = await this.diagnostic.diagnoseReconciliation(
        normalizedBank,
        normalizedAccounting,
        matches,
      );

      // Log critical issues
      if (diagnosticResult.criticalIssues.length > 0) {
        this.logger.warn('=== CRITICAL ISSUES DETECTED ===');
        diagnosticResult.criticalIssues.forEach(issue => this.logger.warn(issue));
      }

      // Log data quality explanation
      if (diagnosticResult.dataQuality.explanation) {
        this.logger.log('\n' + diagnosticResult.dataQuality.explanation);
      }

      // Log missing transactions sample
      if (diagnosticResult.missingTransactionsSample.length > 0) {
        this.logger.log('\n=== TOP 20 MISSING TRANSACTIONS (by amount) ===');
        diagnosticResult.missingTransactionsSample.forEach((tx, i) => {
          this.logger.log(`  ${i+1}. [${tx.type}] ${tx.date} | ${tx.description} | ${tx.amount.toFixed(2)} TND`);
        });
      }

      // Log high-priority recommendations
      if (diagnosticResult.recommendations.length > 0) {
        this.logger.log('=== RECOMMENDATIONS (by priority) ===');
        diagnosticResult.recommendations
          .filter(r => r.priority >= 2)
          .forEach(rec => this.logger.log(`  [P${rec.priority}] ${rec.text}`));
      }

      // Log impact summary
      const { impactAnalysis } = diagnosticResult;
      if (impactAnalysis.high.count > 0 || impactAnalysis.medium.count > 0) {
        this.logger.log('=== IMPACT ANALYSIS ===');
        if (impactAnalysis.high.count > 0) {
          this.logger.warn(`  🔴 High: ${impactAnalysis.high.count} items (${impactAnalysis.high.total.toFixed(2)} TND)`);
        }
        if (impactAnalysis.medium.count > 0) {
          this.logger.log(`  🟡 Medium: ${impactAnalysis.medium.count} items (${impactAnalysis.medium.total.toFixed(2)} TND)`);
        }
        this.logger.log(`  ⚪ Low: ${impactAnalysis.low.count} items (${impactAnalysis.low.total.toFixed(2)} TND)`);
      }

      return {
        matches,
        suspenseItems: cleanSuspense,
        rulesUsed: ['exact_reference', 'precision', 'commission_vat_split', 'semantic_fuzzy', 'historical_pattern', 'statistical_validation'],
        diagnostic: diagnosticResult,
      };

    } catch (error) {
      this.logger.error(`Matching failed: ${error.message}`, error.stack);
      throw error;
    }
  }

  private normalizeTransactions(transactions: any[], type: 'bank' | 'accounting'): any[] {
    return transactions.map(tx => ({
      ...tx,
      date: new Date(tx.date),
      normalizedDescription: TunisianBankConfig.normalizeDescription(tx.description),
      txType: TunisianBankConfig.normalizeTransactionType(tx.description),
      normalizedAmount: TunisianBankConfig.normalizeAmount(tx.amount),
    }));
  }

  private findExactReferenceMatches(bankTransactions: any[], accountingTransactions: any[]): any[] {
    const matches: any[] = [];
    const usedAccountingIds = new Set<string>();

    for (const bankTx of bankTransactions) {
      if (bankTx.description?.toUpperCase().includes('SOLDE')) continue;

      const bankRef = this.extractReference(bankTx.description);
      if (!bankRef) continue;

      for (const accTx of accountingTransactions) {
        if (usedAccountingIds.has(accTx.id)) continue;

        const accRef = this.extractReference(accTx.description);
        if (!accRef) continue;

        if (bankRef.type === accRef.type && bankRef.value === accRef.value) {
          const amountMatch = Math.abs(bankTx.amount - accTx.amount) < this.rules.amountTolerance;
          const dateDiff = Math.abs(bankTx.date.getTime() - accTx.date.getTime()) / 86400000;
          
          // Use value date if available for better matching
          const valueDateDiff = bankTx.valueDate 
            ? Math.abs(bankTx.valueDate.getTime() - accTx.date.getTime()) / 86400000
            : dateDiff;
          const bestDateDiff = Math.min(dateDiff, valueDateDiff);
          
          if (amountMatch && bestDateDiff <= this.rules.dateToleranceDays) {
            matches.push(this.createMatch(bankTx, accTx, 0.98, MatchRule.EXACT));
            usedAccountingIds.add(accTx.id);
            this.logger.log(`  ✓ Exact ref match: ${bankRef.type} ${bankRef.value}`);
            break;
          }
        }
      }
    }

    return matches;
  }

  private findPrecisionMatches(bankTransactions: any[], accountingTransactions: any[]): any[] {
    const matches: any[] = [];
    const usedAccountingIds = new Set<string>();

    for (const bankTx of bankTransactions) {
      if (bankTx.description?.toUpperCase().includes('SOLDE')) continue;

      let bestMatch: any = null;
      let bestScore = 0;

      for (const accTx of accountingTransactions) {
        if (usedAccountingIds.has(accTx.id)) continue;

        const amountDiff = Math.abs(bankTx.amount - accTx.amount);
        if (amountDiff > this.rules.amountTolerance) continue;

        // Check both transaction date and value date
        const dateDiff = Math.abs(bankTx.date.getTime() - accTx.date.getTime()) / 86400000;
        const valueDateDiff = bankTx.valueDate 
          ? Math.abs(bankTx.valueDate.getTime() - accTx.date.getTime()) / 86400000
          : dateDiff;
        const bestDateDiff = Math.min(dateDiff, valueDateDiff);
        
        if (bestDateDiff > this.rules.dateToleranceDays) continue;

        const similarity = this.calculateSimilarity(bankTx.description, accTx.description);
        const score = this.calculateCompositeScore(bankTx, accTx, similarity);

        if (score > bestScore && score >= 0.75) {
          bestScore = score;
          bestMatch = accTx;
        }
      }

      if (bestMatch) {
        matches.push(this.createMatch(bankTx, bestMatch, bestScore, MatchRule.EXACT));
        usedAccountingIds.add(bestMatch.id);
      }
    }

    return matches;
  }

  private findCommissionVatSplits(bankTransactions: any[], accountingTransactions: any[]): any[] {
    const matches: any[] = [];
    const usedAccountingIds = new Set<string>();

    for (const bankTx of bankTransactions) {
      const desc = bankTx.description?.toUpperCase() || '';
      
      const isCommission = desc.includes('COMMISSION') || desc.includes('COM+TVA') || 
                          desc.includes('COM ET TVA') || desc.includes('COMM');
      
      if (!isCommission) continue;

      const dateWindow = accountingTransactions.filter(accTx => {
        if (usedAccountingIds.has(accTx.id)) return false;
        const dateDiff = Math.abs(accTx.date.getTime() - bankTx.date.getTime()) / 86400000;
        return dateDiff <= this.rules.commissionVatWindow;
      });

      for (let i = 0; i < dateWindow.length; i++) {
        const accTx = dateWindow[i];
        const accDesc = accTx.description?.toUpperCase() || '';
        
        if (accDesc.includes('COMMISSION') || accDesc.includes('TVA')) {
          const amountMatch = Math.abs(bankTx.amount - accTx.amount) < this.rules.amountTolerance;
          
          if (amountMatch) {
            matches.push(this.createMatch(bankTx, accTx, 0.92, MatchRule.COMMISSION_VAT_SPLIT));
            usedAccountingIds.add(accTx.id);
            this.logger.log(`  ✓ Commission/VAT split: ${bankTx.amount}`);
            break;
          }
        }
      }
    }

    return matches;
  }
  
  // Large amount matching for transfers/deposits
  private findLargeAmountMatches(bankTransactions: any[], accountingTransactions: any[]): any[] {
    const matches: any[] = [];
    const usedAccountingIds = new Set<string>();
    
    for (const bankTx of bankTransactions) {
      if (Math.abs(bankTx.amount) < 10000) continue; // Only large amounts
      
      for (const accTx of accountingTransactions) {
        if (usedAccountingIds.has(accTx.id)) continue;
        
        // Check exact amount match
        const exactMatch = Math.abs(bankTx.amount - accTx.amount) < 0.01;
        
        // Check opposite sign match (for transfers: bank debit = accounting credit)
        const oppositeMatch = Math.abs(Math.abs(bankTx.amount) - Math.abs(accTx.amount)) < 0.01 && 
                             (bankTx.amount * accTx.amount < 0);
        
        if (!exactMatch && !oppositeMatch) continue;
        
        const dateDiff = Math.abs(bankTx.date.getTime() - accTx.date.getTime()) / 86400000;
        if (dateDiff > 3) continue;
        
        // For opposite sign, check if it's a transfer (LANDOR, VIREMENT, etc.)
        if (oppositeMatch) {
          const bankDesc = bankTx.description?.toUpperCase() || '';
          const accDesc = accTx.description?.toUpperCase() || '';
          const isTransfer = (bankDesc.includes('LANDOR') && accDesc.includes('LANDOR')) ||
                           (bankDesc.includes('VIREMENT') && accDesc.includes('VIREMENT'));
          
          if (isTransfer) {
            matches.push(this.createMatch(bankTx, accTx, 0.90, 'transfer_opposite_sign'));
            usedAccountingIds.add(accTx.id);
            this.logger.log(`  ✓ Transfer match (opposite sign): ${bankTx.amount} TND`);
            break;
          }
        } else {
          matches.push(this.createMatch(bankTx, accTx, 0.85, 'large_amount_date'));
          usedAccountingIds.add(accTx.id);
          this.logger.log(`  ✓ Large amount match: ${bankTx.amount} TND`);
          break;
        }
      }
    }
    
    return matches;
  }
  
  // Exact amount + same date matching (for small fees/commissions)
  private findExactAmountSameDateMatches(bankTransactions: any[], accountingTransactions: any[]): any[] {
    const matches: any[] = [];
    const usedAccountingIds = new Set<string>();
    
    for (const bankTx of bankTransactions) {
      for (const accTx of accountingTransactions) {
        if (usedAccountingIds.has(accTx.id)) continue;
        
        // Exact amount match
        if (Math.abs(bankTx.amount - accTx.amount) > 0.01) continue;
        
        // Same date (0 days difference)
        const dateDiff = Math.abs(bankTx.date.getTime() - accTx.date.getTime()) / 86400000;
        if (dateDiff > 0) continue;
        
        matches.push(this.createMatch(bankTx, accTx, 0.88, 'exact_amount_same_date'));
        usedAccountingIds.add(accTx.id);
        this.logger.log(`  ✓ Exact amount + same date: ${bankTx.amount} TND`);
        break;
      }
    }
    
    return matches;
  }

  // 🆕 LAYER 5: Historical Pattern Matching
  private async findHistoricalPatternMatches(bankTransactions: any[], accountingTransactions: any[]): Promise<any[]> {
    const matches: any[] = [];
    const usedAccountingIds = new Set<string>();

    for (const bankTx of bankTransactions) {
      if (bankTx.description?.toUpperCase().includes('SOLDE')) continue;

      // Find match using historical patterns
      const candidates = accountingTransactions.filter(accTx => !usedAccountingIds.has(accTx.id));
      const bestMatch = await this.historicalPattern.findHistoricalMatch(bankTx, candidates);

      if (bestMatch) {
        matches.push(this.createMatch(bankTx, bestMatch.transaction, bestMatch.score, 'historical_pattern'));
        usedAccountingIds.add(bestMatch.transaction.id);
        
        // Learn from this match for future use
        await this.historicalPattern.learnPattern(bankTx, bestMatch.transaction, true);
      }
    }

    return matches;
  }

  // 🛡️ LAYER 6: Statistical Validation (Quality Control)
  private async applyStatisticalValidation(
    matches: any[],
    bankTransactions: any[],
    accountingTransactions: any[]
  ): Promise<{ autoReconciled: number; needsReview: number; suspicious: number }> {
    
    let autoReconciled = 0;
    let needsReview = 0;
    let suspicious = 0;

    for (const match of matches) {
      const validation = await this.statisticalValidation.validateMatch(
        match,
        matches,
        bankTransactions,
        accountingTransactions
      );

      match.validationStatus = validation.status;
      match.finalConfidence = validation.finalConfidence;
      match.anomalyScore = validation.anomalyScore;
      match.validationFlags = validation.flags;
      match.validationExplanation = validation.explanation;

      await this.statisticalValidation.updateHistoricalStats(match);

      switch (validation.status) {
        case ValidationStatus.AUTO_RECONCILED:
          autoReconciled++;
          break;
        case ValidationStatus.NEEDS_REVIEW:
          needsReview++;
          break;
        case ValidationStatus.SUSPICIOUS:
        case ValidationStatus.BLOCKED:
          suspicious++;
          break;
      }

      if (validation.status === ValidationStatus.SUSPICIOUS || validation.status === ValidationStatus.BLOCKED) {
        this.logger.warn(`  ⚠️  ${validation.status}: ${match.bankTransaction.description?.substring(0, 40)} - ${validation.explanation}`);
      }
    }

    return { autoReconciled, needsReview, suspicious };
  }

  private async findSemanticMatches(bankTransactions: any[], accountingTransactions: any[]): Promise<any[]> {
    const matches: any[] = [];
    const usedAccountingIds = new Set<string>();

    // Process ALL transactions (no batching)
    for (const bankTx of bankTransactions) {
      if (bankTx.description?.toUpperCase().includes('SOLDE')) continue;

      const bestMatch = await this.find4LayerMatch(bankTx, accountingTransactions, usedAccountingIds);

      if (bestMatch && !usedAccountingIds.has(bestMatch.transaction.id)) {
        matches.push(this.createMatch(bankTx, bestMatch.transaction, bestMatch.score, bestMatch.rule));
        usedAccountingIds.add(bestMatch.transaction.id);
        this.logger.log(`  ✓ ${bestMatch.layer}: ${bankTx.description?.substring(0, 40)} → ${bestMatch.transaction.description?.substring(0, 40)} (${(bestMatch.score * 100).toFixed(0)}%)`);
      }
    }

    return matches;
  }

  // 4-LAYER AI MATCHING SYSTEM (All layers process ALL data, then judge picks best)
  private async find4LayerMatch(
    bankTx: any,
    accountingTransactions: any[],
    usedAccountingIds: Set<string>
  ): Promise<{ transaction: any; score: number; rule: string; layer: string } | null> {
    
    const candidates = accountingTransactions.filter(accTx => {
      if (usedAccountingIds.has(accTx.id)) return false;
      
      const amountDiff = Math.abs(bankTx.amount - accTx.amount);
      const dateDiff = Math.abs(bankTx.date.getTime() - accTx.date.getTime()) / 86400000;
      
      const isSmallAmount = Math.abs(bankTx.amount) < 100;
      const amountTolerance = isSmallAmount ? this.rules.amountTolerance * 10 : this.rules.amountTolerance * 5;
      const dateWindow = 14;
      
      return amountDiff <= amountTolerance && dateDiff <= dateWindow;
    });

    if (candidates.length === 0) return null;

    // ALL LAYERS PROCESS ALL DATA
    const layer1Result = await this.layer1OpenAILLM(bankTx, candidates);
    const layer2Result = this.layer2BackendLogic(bankTx, candidates);
    const layer4Result = this.layer4RegexValidation(bankTx, candidates);

    // JUDGE: Pick best result based on weights
    return this.crossValidateResults([
      { result: layer1Result, layer: 'OpenAI LLM', weight: 0.60 },
      { result: layer2Result, layer: 'Backend Logic', weight: 0.25 },
      { result: layer4Result, layer: 'Regex Validation', weight: 0.15 },
    ]);
  }

  // LAYER 1: OpenAI LLM Matching (PRIMARY)
  private async layer1OpenAILLM(bankTx: any, candidates: any[]): Promise<{ transaction: any; score: number } | null> {
    try {
      const result = await this.multiEngineMatcher.matchWithOpenAI(
        bankTx.description,
        candidates.map(c => c.description),
        { amount: bankTx.amount, date: bankTx.date }
      );

      if (result && result.matchIndex >= 0 && result.confidence >= 0.38) {
        return {
          transaction: candidates[result.matchIndex],
          score: result.confidence,
        };
      }
    } catch (error) {
      this.logger.warn(`OpenAI LLM failed: ${error.message}`);
    }
    return null;
  }

  // LAYER 2: Backend Logic (Semantic Similarity)
  private layer2BackendLogic(bankTx: any, candidates: any[]): { transaction: any; score: number } | null {
    let bestMatch: any = null;
    let bestScore = 0;

    for (const accTx of candidates) {
      let similarity = this.calculateSemanticSimilarity(bankTx.description, accTx.description);
      
      // Fuzzy keyword matching for descriptions
      const fuzzyScore = this.fuzzyMatchDescriptions(bankTx.description, accTx.description);
      similarity = Math.max(similarity, fuzzyScore);
      
      // EDGE CASE 4: Boost score for partial cheque number matches
      const bankCheque = bankTx.description?.match(/\d{6}/)?.[0];
      const accCheque = accTx.description?.match(/\d{6}/)?.[0];
      if (bankCheque && accCheque && bankCheque === accCheque) {
        similarity = Math.max(similarity, 0.85);
      }
      
      // EDGE CASE 5: Boost score for company name matches
      const companyNames = ['LANDOR', 'CNSS', 'LEASING', 'ATTIJARI', 'OMEGA', 'ARTWAVE', 'SERVIMAX', 'CAR PRO', 'USP'];
      for (const company of companyNames) {
        if (bankTx.description?.toUpperCase().includes(company) && 
            accTx.description?.toUpperCase().includes(company)) {
          similarity = Math.max(similarity, 0.75);
          break;
        }
      }
      
      // Keyword-based matching rules
      const keywordMatch = this.matchByKeywords(bankTx.description, accTx.description);
      if (keywordMatch.matched) {
        similarity = Math.max(similarity, keywordMatch.confidence);
      }
      
      // Use value date if available for better date matching
      const dateDiff = Math.abs(bankTx.date.getTime() - accTx.date.getTime()) / 86400000;
      const valueDateDiff = bankTx.valueDate 
        ? Math.abs(bankTx.valueDate.getTime() - accTx.date.getTime()) / 86400000
        : dateDiff;
      const bestDateDiff = Math.min(dateDiff, valueDateDiff);
      
      // Adjust composite score to use best date
      const amountDiff = Math.abs(bankTx.amount - accTx.amount);
      const amountScore = Math.max(0, 1 - (amountDiff / Math.max(Math.abs(bankTx.amount), 1)) * 10) * 0.45;
      const dateScore = Math.max(0, 1 - bestDateDiff / 7) * 0.25;
      const labelScore = similarity * 0.20;
      const referenceScore = this.calculateReferenceScore(bankTx, accTx) * 0.10;
      const score = amountScore + dateScore + labelScore + referenceScore;

      if (score > bestScore && score >= 0.32) {
        bestScore = score;
        bestMatch = accTx;
      }
    }

    return bestMatch ? { transaction: bestMatch, score: bestScore } : null;
  }

  // LAYER 2: DeepSeek AI Matching
  private async layer2DeepSeekAI(bankTx: any, candidates: any[]): Promise<{ transaction: any; score: number } | null> {
    try {
      const result = await this.multiEngineMatcher.matchWithDeepSeek(
        bankTx.description,
        candidates.map(c => c.description),
        { amount: bankTx.amount, date: bankTx.date }
      );

      if (result && result.matchIndex >= 0 && result.confidence >= 0.38) {
        return {
          transaction: candidates[result.matchIndex],
          score: result.confidence,
        };
      }
    } catch (error) {
      this.logger.warn(`DeepSeek AI failed: ${error.message}`);
    }
    return null;
  }

  // 🔧 DISABLED: LAYER 3: Claude AI Matching (old microservice fallback)
  // Keeping code for reference but not using it anymore
  /*
  private async layer3ClaudeAI(bankTx: any, candidates: any[]): Promise<{ transaction: any; score: number } | null> {
    try {
      const result = await this.multiEngineMatcher.matchWithClaude(
        bankTx.description,
        candidates.map(c => c.description),
        { amount: bankTx.amount, date: bankTx.date }
      );

      if (result && result.matchIndex >= 0 && result.confidence >= 0.6) {
        return {
          transaction: candidates[result.matchIndex],
          score: result.confidence,
        };
      }
    } catch (error) {
      this.logger.warn(`Claude AI failed: ${error.message}`);
    }
    return null;
  }
  */

  // LAYER 4: Regex Cross-Validation
  private layer4RegexValidation(bankTx: any, candidates: any[]): { transaction: any; score: number } | null {
    let bestMatch: any = null;
    let bestScore = 0;

    const bankRef = this.extractReference(bankTx.description);
    const bankKeywords = this.extractKeywords(bankTx.description);

    for (const accTx of candidates) {
      let score = 0;

      // Reference matching (cheque, virement, etc.)
      const accRef = this.extractReference(accTx.description);
      if (bankRef && accRef && bankRef.type === accRef.type && bankRef.value === accRef.value) {
        score += 0.5;
      }

      // EDGE CASE 6: Partial reference matching (last 4 digits)
      if (!accRef && bankRef) {
        const bankLast4 = bankRef.value.slice(-4);
        if (accTx.description?.includes(bankLast4)) {
          score += 0.3;
        }
      }

      // Keyword overlap
      const accKeywords = this.extractKeywords(accTx.description);
      const commonKeywords = bankKeywords.filter(k => accKeywords.includes(k));
      const keywordScore = commonKeywords.length / Math.max(bankKeywords.length, accKeywords.length, 1);
      score += keywordScore * 0.3;
      
      // EDGE CASE 7: Transaction type matching (VIREMENT, PRELEVEMENT, etc.)
      const bankType = this.extractTransactionType(bankTx.description);
      const accType = this.extractTransactionType(accTx.description);
      if (bankType && accType && bankType === accType) {
        score += 0.15;
      }

      // Amount proximity
      const amountDiff = Math.abs(bankTx.amount - accTx.amount);
      const amountScore = Math.max(0, 1 - (amountDiff / Math.max(Math.abs(bankTx.amount), 1)) * 10);
      score += amountScore * 0.2;
      
      // EDGE CASE 8: Date proximity bonus
      const dateDiff = Math.abs(bankTx.date.getTime() - accTx.date.getTime()) / 86400000;
      if (dateDiff <= 2) {
        score += 0.1;
      }

      if (score > bestScore && score >= 0.28) {
        bestScore = score;
        bestMatch = accTx;
      }
    }

    return bestMatch ? { transaction: bestMatch, score: bestScore } : null;
  }
  
  // 🆕 LAYER 5: Historical Pattern Matching
  private async layer5HistoricalPattern(bankTx: any, candidates: any[]): Promise<{ transaction: any; score: number } | null> {
    const result = await this.historicalPattern.findHistoricalMatch(bankTx, candidates);
    return result ? { transaction: result.transaction, score: result.score } : null;
  }
  
  // EDGE CASE HELPER: Extract transaction type
  private extractTransactionType(description: string): string | null {
    if (!description) return null;
    const desc = description.toUpperCase();
    
    if (desc.includes('VIREMENT') || desc.includes('VIR ')) return 'VIREMENT';
    if (desc.includes('PRELEVEMENT')) return 'PRELEVEMENT';
    if (desc.includes('ENCAISSEMENT') || desc.includes('ENC ')) return 'ENCAISSEMENT';
    if (desc.includes('COMMISSION') || desc.includes('COMM')) return 'COMMISSION';
    if (desc.includes('LEASING')) return 'LEASING';
    if (desc.includes('CNSS')) return 'CNSS';
    
    return null;
  }
  
  // Fuzzy description matching
  private fuzzyMatchDescriptions(bankDesc: string, accDesc: string): number {
    if (!bankDesc || !accDesc) return 0;
    
    const bankWords = bankDesc.toLowerCase().split(/[\s,]+/).filter(w => w.length > 3);
    const accWords = accDesc.toLowerCase().split(/[\s,]+/).filter(w => w.length > 3);
    
    const commonWords = bankWords.filter(word => accWords.includes(word));
    return commonWords.length / Math.max(bankWords.length, accWords.length, 1);
  }
  
  // Keyword-based matching rules
  private matchByKeywords(bankDesc: string, accDesc: string): { matched: boolean; confidence: number } {
    if (!bankDesc || !accDesc) return { matched: false, confidence: 0 };
    
    const rules = [
      { bank: ['cnss', 'echeance'], acc: ['cnss'], confidence: 0.95 },
      { bank: ['virement', 'vir'], acc: ['virement', 'vir'], confidence: 0.90 },
      { bank: ['landor'], acc: ['landor'], confidence: 0.95 },
      { bank: ['salaire'], acc: ['salaire'], confidence: 0.95 },
      { bank: ['leasing'], acc: ['leasing'], confidence: 0.95 },
    ];
    
    const bankLower = bankDesc.toLowerCase();
    const accLower = accDesc.toLowerCase();
    
    for (const rule of rules) {
      const bankMatch = rule.bank.some(kw => bankLower.includes(kw));
      const accMatch = rule.acc.some(kw => accLower.includes(kw));
      
      if (bankMatch && accMatch) {
        return { matched: true, confidence: rule.confidence };
      }
    }
    
    return { matched: false, confidence: 0 };
  }

  // CROSS-VALIDATION: Compare all 4 layers and pick the best result (with learning)
  private crossValidateResults(
    layerResults: Array<{ result: { transaction: any; score: number } | null; layer: string; weight: number }>
  ): { transaction: any; score: number; rule: string; layer: string } | null {
    
    // 🧠 LEARNING: Get dynamically adjusted weights
    const learnedWeights = this.learningEngine.getLayerWeights();
    
    // Apply learned weights to layer results
    const adjustedResults = layerResults.map(lr => ({
      ...lr,
      weight: this.mapLayerWeight(lr.layer, learnedWeights),
    }));
    
    // Collect all valid results
    const validResults = adjustedResults.filter(lr => lr.result !== null);
    
    if (validResults.length === 0) return null;

    // Count votes for each transaction
    const voteMap = new Map<string, { transaction: any; totalScore: number; votes: number; layers: string[]; rawScores: number[] }>();

    for (const { result, layer, weight } of validResults) {
      const txId = result!.transaction.id;
      const weightedScore = result!.score * weight;

      if (!voteMap.has(txId)) {
        voteMap.set(txId, {
          transaction: result!.transaction,
          totalScore: 0,
          votes: 0,
          layers: [],
          rawScores: [],
        });
      }

      const entry = voteMap.get(txId)!;
      entry.totalScore += weightedScore;
      entry.votes += 1;
      entry.layers.push(layer);
      entry.rawScores.push(result!.score);
    }

    // Find the transaction with the highest weighted score
    let bestEntry: any = null;
    let bestScore = 0;

    for (const [txId, entry] of voteMap.entries()) {
      // EDGE CASE 9: Enhanced consensus bonus (more layers = higher confidence)
      const consensusBonus = entry.votes > 1 ? 0.15 * (entry.votes - 1) : 0;
      
      // EDGE CASE 10: High confidence bonus (if all layers agree with high scores)
      const avgRawScore = entry.rawScores.reduce((a, b) => a + b, 0) / entry.rawScores.length;
      const highConfidenceBonus = avgRawScore >= 0.70 && entry.votes >= 2 ? 0.10 : 0;
      
      const finalScore = entry.totalScore + consensusBonus + highConfidenceBonus;

      if (finalScore > bestScore) {
        bestScore = finalScore;
        bestEntry = entry;
      }
    }

    // EDGE CASE 11: Lower threshold for multi-layer consensus
    const threshold = bestEntry && bestEntry.votes >= 2 ? 0.30 : 0.35;
    
    if (!bestEntry || bestScore < threshold) return null;

    return {
      transaction: bestEntry.transaction,
      score: Math.min(1.0, bestScore),
      rule: bestEntry.votes > 1 ? MatchRule.AI_ASSISTED : MatchRule.FUZZY_STRONG,
      layer: bestEntry.layers.join(' + '),
    };
  }

  private extractKeywords(description: string): string[] {
    if (!description) return [];
    
    // EDGE CASE 12: Expanded stop words for French accounting terms
    const stopWords = ['DE', 'LA', 'LE', 'ET', 'DU', 'AU', 'EN', 'POUR', 'SUR', 'AVEC', 'DONT', 'TVA', 
                       'CHQ', 'CHEQUE', 'VIR', 'VIREMENT', 'ENC', 'ENCAISSEMENT', 'REM', 'REMISE'];
    
    const keywords = description
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(word => word.length > 2 && !stopWords.includes(word));
    
    // EDGE CASE 13: Extract and prioritize numeric references
    const numbers = description.match(/\d{4,}/g) || [];
    
    return [...keywords, ...numbers];
  }

  private extractReference(description: string): { type: string; value: string } | null {
    if (!description) return null;

    const patterns = [
      { type: 'CHEQUE', regex: /(?:CHEQUE|CHQ|CHÈQUE)\s*N?°?\s*(\d{6})/i },
      { type: 'VIREMENT', regex: /VIR(?:EMENT)?\s*(?:RECU|MULTIPLE)?\s*(\d{6})/i },
      { type: 'PRELEVEMENT', regex: /PRELEVEMENT\s*(\d{6,7})/i },
      { type: 'ENCAISSEMENT', regex: /ENC(?:AISSEMENT)?\s*CHE?Q?UE?\s*(\d{6,7})/i },
    ];

    for (const pattern of patterns) {
      const match = description.match(pattern.regex);
      if (match) {
        return { type: pattern.type, value: match[1] };
      }
    }

    return null;
  }

  private calculateSemanticSimilarity(str1: string, str2: string): number {
    if (!str1 || !str2) return 0;

    const tokens1 = this.tokenize(str1);
    const tokens2 = this.tokenize(str2);

    const commonTokens = tokens1.filter(t => tokens2.includes(t));
    const jaccard = commonTokens.length / Math.max(tokens1.length, tokens2.length, 1);

    const levenshtein = this.calculateSimilarity(str1, str2);

    return (jaccard * 0.6) + (levenshtein * 0.4);
  }

  private tokenize(str: string): string[] {
    return str
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(t => t.length > 2);
  }

  private findFuzzyMatches_DEPRECATED(bankTransactions: any[], accountingTransactions: any[], strong: boolean): any[] {
    return []; // Deprecated - replaced by 4-layer system
  }

  private async findAiAssistedMatches_DEPRECATED(bankTransactions: any[], accountingTransactions: any[]): Promise<any[]> {
    return []; // Deprecated - integrated into Layer 4
  }

  private findGroupMatches_DEPRECATED(bankTransactions: any[], accountingTransactions: any[]): any[] {
    return []; // Deprecated - replaced by Layer 3
  }

  private async createSuspenseItems(unmatchedBank: any[], unmatchedAccounting: any[]): Promise<any[]> {
    const suspenseItems: any[] = [];

    // Bank suspense items - skip AI categorization for performance (can be done async later)
    for (const tx of unmatchedBank) {
      if (tx.description?.toUpperCase().includes('SOLDE')) {
        continue;
      }

      suspenseItems.push({
        transactionId: tx.id,
        transaction: tx,
        transactionType: 'bank',
        reason: 'No matching accounting entry found',
        amount: tx.amount,
        suggestedCategory: null, // Skip AI for performance
        aiConfidence: 0,
      });
    }

    // Accounting suspense items - skip AI categorization for performance
    for (const tx of unmatchedAccounting) {
      suspenseItems.push({
        transactionId: tx.id,
        transaction: tx,
        transactionType: 'accounting',
        reason: 'No matching bank entry found',
        amount: tx.amount,
        suggestedCategory: null, // Skip AI for performance
        aiConfidence: 0,
      });
    }

    // Optional: Batch AI categorization in background (async, non-blocking)
    this.categorizeSuspenseItemsAsync(suspenseItems).catch(err => 
      this.logger.warn(`Background AI categorization failed: ${err.message}`)
    );

    return suspenseItems;
  }

  // Background AI categorization (non-blocking)
  private async categorizeSuspenseItemsAsync(suspenseItems: any[]): Promise<void> {
    const batchSize = 10;
    for (let i = 0; i < suspenseItems.length; i += batchSize) {
      const batch = suspenseItems.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (item) => {
          try {
            const aiCategory = await this.aiClient.categorizeTransaction(item.transaction.description);
            item.suggestedCategory = aiCategory?.category || null;
            item.aiConfidence = aiCategory?.confidence || 0;
          } catch (error) {
            // Silently fail for individual items
          }
        })
      );
    }
  }

  private createMatch(bankTx: any, accountingTx: any, score: number, rule: string): any {
    return {
      id: this.generateId(),
      bankTransactionId: bankTx.id,
      accountingTransactionId: accountingTx.id,
      bankTransaction: bankTx,
      accountingTransaction: accountingTx,
      rule,
      score,
      isGroupMatch: false,
      status: 'matched',
    };
  }

  private createGroupMatch(bankTx: any, accountingTxs: any[]): any {
    return {
      id: this.generateId(),
      bankTransactionId: bankTx.id,
      accountingTransactionId: accountingTxs[0].id,
      bankTransaction: bankTx,
      accountingTransaction: accountingTxs[0],
      accountingTransactions: accountingTxs,
      rule: MatchRule.GROUP,
      score: 0.8,
      isGroupMatch: true,
      groupId: this.generateId(),
      status: 'matched',
    };
  }

  private calculateSimilarity(str1: string, str2: string): number {
    if (!str1 || !str2) return 0;
    
    const normalized1 = str1.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const normalized2 = str2.toUpperCase().replace(/[^A-Z0-9]/g, '');
    
    if (normalized1 === normalized2) return 1;
    
    // Extract check numbers for exact matching
    const chequePattern = /(?:CHE?Q?UE?|CHQ)\s*N?°?\s*(\d+)/i;
    const cheque1 = str1.match(chequePattern)?.[1];
    const cheque2 = str2.match(chequePattern)?.[1];
    if (cheque1 && cheque2 && cheque1 === cheque2) return 0.95;
    
    // Levenshtein distance for better similarity
    const distance = this.levenshteinDistance(normalized1, normalized2);
    const maxLen = Math.max(normalized1.length, normalized2.length);
    return maxLen === 0 ? 1 : 1 - (distance / maxLen);
  }
  
  private levenshteinDistance(str1: string, str2: string): number {
    const matrix: number[][] = [];
    
    for (let i = 0; i <= str2.length; i++) {
      matrix[i] = [i];
    }
    
    for (let j = 0; j <= str1.length; j++) {
      matrix[0][j] = j;
    }
    
    for (let i = 1; i <= str2.length; i++) {
      for (let j = 1; j <= str1.length; j++) {
        if (str2.charAt(i - 1) === str1.charAt(j - 1)) {
          matrix[i][j] = matrix[i - 1][j - 1];
        } else {
          matrix[i][j] = Math.min(
            matrix[i - 1][j - 1] + 1,
            matrix[i][j - 1] + 1,
            matrix[i - 1][j] + 1
          );
        }
      }
    }
    
    return matrix[str2.length][str1.length];
  }

  private calculateCompositeScore(bankTx: any, accountingTx: any, similarity: number): number {
    // Weighted scoring formula (production-ready):
    // 45% amount matching + 25% date matching + 20% label similarity + 10% reference matching

    // Amount score (45%)
    // Perfect match at 0 difference, decreases with distance
    const amountDiff = Math.abs(bankTx.amount - accountingTx.amount);
    const amountScore = Math.max(0, 1 - (amountDiff / Math.max(Math.abs(bankTx.amount), 1)) * 10) * 0.45;

    // Date score (25%)
    // Perfect at 0 days, penalized by 1 per day, minimum 0
    const dateDiff = Math.abs(bankTx.date.getTime() - accountingTx.date.getTime()) / 86400000;
    const dateScore = Math.max(0, 1 - dateDiff / 7) * 0.25;

    // Label similarity score (20%)
    // Direct similarity calculation between descriptions
    const labelScore = similarity * 0.20;

    // Reference matching score (10%)
    // Check for cheque numbers, transfer IDs, etc.
    const referenceScore = this.calculateReferenceScore(bankTx, accountingTx) * 0.10;

    const total = amountScore + dateScore + labelScore + referenceScore;
    
    return Math.min(1.0, total); // Cap at 1.0
  }

  private calculateReferenceScore(bankTx: any, accountingTx: any): number {
    const bankRef = (bankTx.reference || bankTx.description || '').toUpperCase();
    const accRef = (accountingTx.reference || accountingTx.description || '').toUpperCase();
    
    // Check number matching (multiple patterns)
    const chequePatterns = [
      /(?:CHEQUE|CHQ|CHÈQUE)\s*N?°?\s*(\d+)/i,
      /N°?\s*(\d{6})/,  // 6-digit check numbers
    ];
    
    for (const pattern of chequePatterns) {
      const bankCheque = bankRef.match(pattern)?.[1];
      const accCheque = accRef.match(pattern)?.[1];
      if (bankCheque && accCheque && bankCheque === accCheque) {
        return 1.0;
      }
    }
    
    // Virement matching
    const virementMatch = /VIR(?:EMENT)?\s*N?°?\s*(\d+)/i;
    const bankVir = bankRef.match(virementMatch)?.[1];
    const accVir = accRef.match(virementMatch)?.[1];
    
    if (bankVir && accVir && bankVir === accVir) {
      return 1.0;
    }
    
    return 0.0;
  }

  private calculateAiScore(bankTx: any, accountingTx: any, aiSimilarity: number, dateDiff: number): number {
    // Same weighted formula for consistency across all scoring methods
    // 45% amount + 25% date + 20% AI similarity + 10% reference
    
    const amountDiff = Math.abs(bankTx.amount - accountingTx.amount);
    const amountScore = Math.max(0, 1 - (amountDiff / Math.max(Math.abs(bankTx.amount), 1)) * 10) * 0.45;
    
    const dateScore = Math.max(0, 1 - dateDiff / 7) * 0.25;
    
    const labelScore = aiSimilarity * 0.20;
    
    const referenceScore = this.calculateReferenceScore(bankTx, accountingTx) * 0.10;
    
    return Math.min(1.0, amountScore + dateScore + labelScore + referenceScore);
  }

  private updateUsedIds(matches: any[], usedBankIds: Set<string>, usedAccountingIds: Set<string>) {
    for (const match of matches) {
      usedBankIds.add(match.bankTransactionId);
      if (match.accountingTransactionId && !match.isGroupMatch) {
        usedAccountingIds.add(match.accountingTransactionId);
      }
      if (match.accountingTransactions) {
        match.accountingTransactions.forEach((tx: any) => usedAccountingIds.add(tx.id));
      }
    }
  }

  private generateId(): string {
    return Math.random().toString(36).substr(2, 9);
  }
  
  private deduplicateBankTransactions(transactions: any[]): any[] {
    const seen = new Map<string, any>();
    const deduplicated: any[] = [];
    
    for (const tx of transactions) {
      // Create fingerprint: date + amount (rounded to 2 decimals)
      const dateStr = new Date(tx.date).toISOString().split('T')[0];
      const amountRounded = Math.abs(Math.round(tx.amount * 100) / 100);
      const fingerprint = `${dateStr}_${amountRounded}`;
      
      if (!seen.has(fingerprint)) {
        seen.set(fingerprint, tx);
        deduplicated.push(tx);
      } else {
        // Keep the one with longer description
        const existing = seen.get(fingerprint);
        if (tx.description && tx.description.length > existing.description.length) {
          const index = deduplicated.indexOf(existing);
          deduplicated[index] = tx;
          seen.set(fingerprint, tx);
        }
      }
    }
    
    return deduplicated;
  }
  
  // 🧠 LEARNING: Map layer name to learned weight
  private mapLayerWeight(layerName: string, weights: any): number {
    const lower = layerName.toLowerCase();
    if (lower.includes('backend')) return weights.backend;
    if (lower.includes('deepseek')) return weights.deepseek || weights.gemini || 0.25;
    if (lower.includes('claude')) return weights.claude;
    if (lower.includes('regex')) return weights.regex;
    if (lower.includes('historical')) return weights.historical || 0.15;
    return 0.20; // Default
  }
  
  // 🧠 LEARNING: Record match for learning (called from controller after user validation)
  async recordMatchFeedback(
    matchId: string,
    isCorrect: boolean,
    bankTx: any,
    accountingTx: any,
    layerUsed: string
  ): Promise<void> {
    const features = {
      amountDiff: Math.abs(bankTx.amount - accountingTx.amount),
      dateDiff: Math.abs(bankTx.date.getTime() - accountingTx.date.getTime()) / 86400000,
      descriptionSimilarity: this.calculateSemanticSimilarity(bankTx.description, accountingTx.description),
      hasReference: !!this.extractReference(bankTx.description),
      transactionType: this.extractTransactionType(bankTx.description) || 'UNKNOWN',
    };

    await this.learningEngine.learnFromFeedback(matchId, isCorrect, layerUsed, features);
  }
  
  // 🧠 LEARNING: Get learning statistics
  async getLearningStats(): Promise<any> {
    return this.learningEngine.getLearningStats();
  }
}