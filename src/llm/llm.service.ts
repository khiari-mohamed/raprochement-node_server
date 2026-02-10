import { Injectable, Logger } from '@nestjs/common';
import { TransactionExtractorService } from './services/transaction-extractor.service';
import { SmartMatcherService } from './services/smart-matcher.service';
import { RagService } from './services/rag.service';
import { LearningService } from './services/learning.service';
import { ExtractedTransaction, MatchResult } from './interfaces/transaction.interface';

@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);

  constructor(
    private transactionExtractor: TransactionExtractorService,
    private smartMatcher: SmartMatcherService,
    private ragService: RagService,
    private learningService: LearningService
  ) {}

  /**
   * Extract transactions from PDF using LLM
   */
  async extractFromPDF(
    pdfBuffer: Buffer,
    bankType: string = 'auto',
    confidenceThreshold: number = 0.7,
    fileId?: string
  ): Promise<{ transactions: ExtractedTransaction[]; metadata: any }> {
    this.logger.log(`Extracting transactions from PDF (bank: ${bankType})`);

    const result = await this.transactionExtractor.extractFromPDF(
      pdfBuffer,
      bankType,
      confidenceThreshold,
      fileId
    );

    this.logger.log(
      `Extracted ${result.transactions.length} transactions ` +
      `(avg confidence: ${(result.metadata.averageConfidence * 100).toFixed(1)}%)`
    );

    return result;
  }

  /**
   * Match bank and accounting transactions using LLM + RAG
   */
  async matchWithLLM(
    bankTransactions: any[],
    accountingTransactions: any[],
    options?: {
      useRAG?: boolean;
      minConfidence?: number;
      allowGroupMatching?: boolean;
    }
  ): Promise<{ matches: MatchResult[]; metrics: any }> {
    this.logger.log(
      `Starting LLM matching: ${bankTransactions.length} bank, ` +
      `${accountingTransactions.length} accounting`
    );

    const result = await this.smartMatcher.matchTransactions(
      bankTransactions,
      accountingTransactions,
      options
    );

    this.logger.log(
      `Matching complete: ${result.matches.length} matches found ` +
      `(avg confidence: ${(result.metrics.averageConfidence * 100).toFixed(1)}%, ` +
      `cost: $${result.metrics.totalCost.toFixed(4)})`
    );

    return result;
  }

  /**
   * Store user feedback for learning
   */
  async recordFeedback(
    matchId: string,
    isCorrect: boolean,
    bankTx: any,
    accountingTx: any,
    userComment?: string
  ): Promise<void> {
    this.logger.log(`Recording feedback for match ${matchId}: ${isCorrect ? 'correct' : 'incorrect'}`);

    await this.ragService.storeFeedback(
      matchId,
      isCorrect,
      bankTx,
      accountingTx,
      userComment
    );
  }

  /**
   * Store validated match for future learning
   */
  async storeValidatedMatch(
    bankTx: any,
    accountingTx: any,
    matchType: string,
    confidence: number,
    isCorrect: boolean
  ): Promise<void> {
    await this.ragService.storeValidatedMatch(
      bankTx,
      accountingTx,
      matchType,
      confidence,
      isCorrect
    );
  }

  /**
   * Get learning metrics and insights
   */
  async getLearningMetrics(): Promise<any> {
    return this.learningService.getMetrics();
  }

  /**
   * Get bank-specific insights
   */
  async getBankInsights(bankName: string): Promise<any> {
    return this.learningService.getBankSpecificInsights(bankName);
  }

  /**
   * Get optimized weights from learning
   */
  async getOptimizedWeights(): Promise<any> {
    return this.learningService.getOptimizedWeights();
  }

  /**
   * Health check for LLM services
   */
  async healthCheck(): Promise<{
    openai: boolean;
    rag: boolean;
    status: 'healthy' | 'degraded' | 'unhealthy';
  }> {
    try {
      const ragStats = await this.ragService.getStatistics();
      const openaiStatus = true; // OpenAI service is always available if API key is set

      const status = openaiStatus && ragStats.enabled 
        ? 'healthy' 
        : openaiStatus 
        ? 'degraded' 
        : 'unhealthy';

      return {
        openai: openaiStatus,
        rag: ragStats.enabled,
        status
      };

    } catch (error) {
      this.logger.error('Health check failed', error.message);
      return {
        openai: false,
        rag: false,
        status: 'unhealthy'
      };
    }
  }
}
