import { Injectable, Logger } from '@nestjs/common';
import { OpenAIService } from './openai.service';
import { RagService } from './rag.service';
import { LearningService } from './learning.service';
import { SmartPromptBuilder } from '../prompts/prompt-builder';
import { MatchResult } from '../interfaces/transaction.interface';

interface MatchingOptions {
  useRAG?: boolean;
  minConfidence?: number;
  allowGroupMatching?: boolean;
  maxGroupSize?: number;
}

interface MatchingMetrics {
  totalBankTransactions: number;
  totalAccountingTransactions: number;
  matchedCount: number;
  unmatchedBankCount: number;
  unmatchedAccountingCount: number;
  averageConfidence: number;
  processingTime: number;
  llmCalls: number;
  totalCost: number;
}

@Injectable()
export class SmartMatcherService {
  private readonly logger = new Logger(SmartMatcherService.name);

  constructor(
    private openaiService: OpenAIService,
    private ragService: RagService,
    private learningService: LearningService
  ) {}

  async matchTransactions(
    bankTransactions: any[],
    accountingTransactions: any[],
    options: MatchingOptions = {}
  ): Promise<{ matches: MatchResult[]; metrics: MatchingMetrics }> {
    const startTime = Date.now();
    const {
      useRAG = true,
      minConfidence = 0.6,
      allowGroupMatching = true,
      maxGroupSize = 5
    } = options;

    this.logger.log(
      `Starting smart matching: ${bankTransactions.length} bank txs, ` +
      `${accountingTransactions.length} accounting txs`
    );

    const matches: MatchResult[] = [];
    const matchedAccountingIds = new Set<string>();
    let llmCalls = 0;
    let totalCost = 0;

    // Phase 1: Exact matches (fast, no LLM needed)
    const exactMatches = this.findExactMatches(
      bankTransactions,
      accountingTransactions
    );
    matches.push(...exactMatches);
    exactMatches.forEach(m => {
      const ids = Array.isArray(m.accountingTransactionId) 
        ? m.accountingTransactionId 
        : [m.accountingTransactionId];
      ids.forEach(id => matchedAccountingIds.add(id));
    });

    this.logger.log(`Phase 1: Found ${exactMatches.length} exact matches`);

    // Get remaining unmatched transactions
    const unmatchedBank = bankTransactions.filter(
      tx => !matches.some(m => m.bankTransactionId === tx.id)
    );
    const unmatchedAccounting = accountingTransactions.filter(
      tx => !matchedAccountingIds.has(tx.id)
    );

    if (unmatchedBank.length === 0) {
      this.logger.log('All bank transactions matched exactly!');
      return this.buildResult(matches, bankTransactions, accountingTransactions, startTime, llmCalls, totalCost);
    }

    // Phase 2: LLM-powered semantic matching
    this.logger.log(
      `Phase 2: LLM matching for ${unmatchedBank.length} remaining bank transactions`
    );

    for (const bankTx of unmatchedBank) {
      try {
        // Find candidate matches (pre-filter by amount and date)
        const candidates = this.findCandidates(
          bankTx,
          unmatchedAccounting,
          allowGroupMatching,
          maxGroupSize
        );

        if (candidates.length === 0) {
          this.logger.debug(`No candidates for bank tx ${bankTx.id}`);
          continue;
        }

        // Get RAG context if enabled
        let ragContext = null;
        if (useRAG) {
          ragContext = await this.ragService.getSimilarPatterns(
            bankTx.description,
            candidates.map(c => c.description)
          );
        }

        // LLM matching
        const startTime = Date.now();
        const prompt = SmartPromptBuilder.buildSmartMatchingPrompt(bankTx, candidates, ragContext);
        const { content, usage } = await this.openaiService.complete(prompt, {
          temperature: 0.1,
          maxTokens: 500
        });
        const responseTime = Date.now() - startTime;

        llmCalls++;
        totalCost += usage.estimatedCost;

        // Parse LLM response
        const matchResult = JSON.parse(content);

        // Log LLM call for learning
        await this.learningService.logLLMCall(
          'matchTransactions',
          'gpt-4o-mini',
          { bankTx, candidates, ragContext },
          matchResult,
          {
            responseTimeMs: responseTime,
            tokensUsed: usage.totalTokens,
            confidenceScore: matchResult.confidence,
            success: true
          }
        );

        if (matchResult.confidence >= minConfidence) {
          const accountingIds = matchResult.matchedIndices.map(
            (idx: number) => candidates[idx].id
          );

          const match: MatchResult = {
            bankTransactionId: bankTx.id,
            accountingTransactionId: accountingIds.length === 1 ? accountingIds[0] : accountingIds,
            confidence: matchResult.confidence,
            matchType: matchResult.matchType,
            reasoning: matchResult.reasoning,
            amountDifference: matchResult.amountDifference,
            dateDifference: matchResult.dateDifference
          };

          matches.push(match);
          accountingIds.forEach(id => matchedAccountingIds.add(id));

          this.logger.debug(
            `Matched bank tx ${bankTx.id} with confidence ${(matchResult.confidence * 100).toFixed(1)}%`
          );
        }

      } catch (error) {
        this.logger.error(`Failed to match bank tx ${bankTx.id}: ${error.message}`);
      }
    }

    this.logger.log(
      `Matching complete: ${matches.length} total matches, ` +
      `${llmCalls} LLM calls, $${totalCost.toFixed(4)} cost`
    );

    return this.buildResult(matches, bankTransactions, accountingTransactions, startTime, llmCalls, totalCost);
  }

  private findExactMatches(
    bankTransactions: any[],
    accountingTransactions: any[]
  ): MatchResult[] {
    const matches: MatchResult[] = [];

    for (const bankTx of bankTransactions) {
      for (const accTx of accountingTransactions) {
        // Exact match criteria
        const amountMatch = Math.abs(bankTx.amount - accTx.amount) < 0.01;
        const dateMatch = this.isSameDay(new Date(bankTx.date), new Date(accTx.date));
        
        if (amountMatch && dateMatch) {
          matches.push({
            bankTransactionId: bankTx.id,
            accountingTransactionId: accTx.id,
            confidence: 1.0,
            matchType: 'exact',
            reasoning: 'Exact amount and date match',
            amountDifference: 0,
            dateDifference: 0
          });
          break; // One-to-one match
        }
      }
    }

    return matches;
  }

  private findCandidates(
    bankTx: any,
    accountingTransactions: any[],
    allowGroupMatching: boolean,
    maxGroupSize: number
  ): any[] {
    const candidates: any[] = [];

    // Single match candidates (amount within 10%, date within 7 days)
    for (const accTx of accountingTransactions) {
      const amountDiff = Math.abs(bankTx.amount - accTx.amount);
      const amountRatio = amountDiff / Math.abs(bankTx.amount);
      const dateDiff = this.daysDifference(
        new Date(bankTx.date),
        new Date(accTx.date)
      );

      if (amountRatio < 0.1 && dateDiff <= 7) {
        candidates.push(accTx);
      }
    }

    // Group match candidates (if enabled)
    if (allowGroupMatching && candidates.length < 3) {
      const groupCandidates = this.findGroupCandidates(
        bankTx,
        accountingTransactions,
        maxGroupSize
      );
      candidates.push(...groupCandidates);
    }

    // Limit to top 10 candidates to reduce LLM cost
    return candidates.slice(0, 10);
  }

  private findGroupCandidates(
    bankTx: any,
    accountingTransactions: any[],
    maxGroupSize: number
  ): any[] {
    // Find combinations of accounting transactions that sum to bank amount
    const candidates: any[] = [];
    const targetAmount = bankTx.amount;
    const tolerance = 0.01;

    // Try combinations of 2 to maxGroupSize transactions
    for (let size = 2; size <= maxGroupSize; size++) {
      const combinations = this.getCombinations(accountingTransactions, size);

      for (const combo of combinations) {
        const sum = combo.reduce((acc, tx) => acc + tx.amount, 0);
        if (Math.abs(sum - targetAmount) < tolerance) {
          // Return as a single "virtual" transaction representing the group
          candidates.push({
            id: combo.map(tx => tx.id).join('+'),
            amount: sum,
            date: combo[0].date,
            description: `GROUP: ${combo.map(tx => tx.description).join(' | ')}`,
            isGroup: true,
            groupMembers: combo
          });
        }
      }
    }

    return candidates;
  }

  private getCombinations<T>(array: T[], size: number): T[][] {
    if (size > array.length || size <= 0) return [];
    if (size === 1) return array.map(item => [item]);

    const result: T[][] = [];

    for (let i = 0; i <= array.length - size; i++) {
      const head = array[i];
      const tailCombos = this.getCombinations(array.slice(i + 1), size - 1);
      for (const combo of tailCombos) {
        result.push([head, ...combo]);
      }
    }

    return result;
  }

  private isSameDay(date1: Date, date2: Date): boolean {
    return (
      date1.getFullYear() === date2.getFullYear() &&
      date1.getMonth() === date2.getMonth() &&
      date1.getDate() === date2.getDate()
    );
  }

  private daysDifference(date1: Date, date2: Date): number {
    const diffMs = Math.abs(date1.getTime() - date2.getTime());
    return Math.floor(diffMs / (1000 * 60 * 60 * 24));
  }

  private buildResult(
    matches: MatchResult[],
    bankTransactions: any[],
    accountingTransactions: any[],
    startTime: number,
    llmCalls: number,
    totalCost: number
  ): { matches: MatchResult[]; metrics: MatchingMetrics } {
    const matchedBankIds = new Set(matches.map(m => m.bankTransactionId));
    const matchedAccountingIds = new Set<string>();
    
    matches.forEach(m => {
      const ids = Array.isArray(m.accountingTransactionId) 
        ? m.accountingTransactionId 
        : [m.accountingTransactionId];
      ids.forEach(id => matchedAccountingIds.add(id));
    });

    const averageConfidence = matches.length > 0
      ? matches.reduce((sum, m) => sum + m.confidence, 0) / matches.length
      : 0;

    const metrics: MatchingMetrics = {
      totalBankTransactions: bankTransactions.length,
      totalAccountingTransactions: accountingTransactions.length,
      matchedCount: matches.length,
      unmatchedBankCount: bankTransactions.length - matchedBankIds.size,
      unmatchedAccountingCount: accountingTransactions.length - matchedAccountingIds.size,
      averageConfidence,
      processingTime: Date.now() - startTime,
      llmCalls,
      totalCost
    };

    return { matches, metrics };
  }
}
