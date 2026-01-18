import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom, timeout, catchError } from 'rxjs';
import { of } from 'rxjs';

export interface ParseResult {
  transactions?: any[];
  entries?: any[];
  confidence: number;
  ai_used?: boolean;
  fallback?: boolean;
}

export interface ComparisonResult {
  score: number;
  confidence: number;
  similarity: number;
}

@Injectable()
export class AiClientService {
  private readonly logger = new Logger(AiClientService.name);
  private readonly aiServiceUrl = process.env.AI_SERVICE_URL || 'http://localhost:8001';
  private readonly requestTimeout = 600000; // 600 seconds (10 minutes) for large reconciliations with AI categorization
  
  private aiMetrics = {
    totalCalls: 0,
    successfulCalls: 0,
    failedCalls: 0,
    averageResponseTime: 0,
  };

  constructor(private httpService: HttpService) {
    this.logger.log(`AI Service URL: ${this.aiServiceUrl}`);
  }

  /**
   * Parse a document using Python AI service
   * Follows ARCHITECTURE.md: NestJS delegates to Python for parsing
   * Python handles: PDF extraction, Excel parsing, rules-first parsing, AI fallback
   */
  async parseDocument(filePath: string, fileType: 'bank' | 'accounting'): Promise<ParseResult> {
    this.aiMetrics.totalCalls++;
    const startTime = Date.now();

    try {
      // Convert relative path to absolute path
      const absolutePath = filePath.startsWith('./') || filePath.startsWith('storage') 
        ? `${process.cwd()}/${filePath.replace('./', '')}` 
        : filePath;
      
      this.logger.log(`Requesting parse for ${fileType} file: ${absolutePath}`);

      const response = await firstValueFrom(
        this.httpService
          .post(`${this.aiServiceUrl}/parse`, {
            file_path: absolutePath,
            file_type: fileType,
          })
          .pipe(
            timeout(this.requestTimeout),
            catchError((error) => {
              this.logger.error(
                `AI service request failed: ${error.message}`,
                error.stack,
              );
              return of(null);
            }),
          ),
      );

      if (!response || !response.data) {
        this.logger.warn('AI service returned empty response');
        this.aiMetrics.failedCalls++;
        return this.createFallbackResult(fileType);
      }

      this.aiMetrics.successfulCalls++;
      const responseTime = Date.now() - startTime;
      this.updateMetrics(responseTime);

      this.logger.log(
        `Parse successful (${fileType}): ` +
          `${response.data.transactions?.length || response.data.entries?.length || 0} items, ` +
          `confidence: ${response.data.confidence}, ` +
          `time: ${responseTime}ms`,
      );

      return response.data as ParseResult;
    } catch (error) {
      this.logger.error(`Parse request failed: ${error.message}`, error.stack);
      this.aiMetrics.failedCalls++;
      return this.createFallbackResult(fileType);
    }
  }

  /**
   * Compare two transaction descriptions using AI
   * Follows ARCHITECTURE.md: AI assists with label similarity
   */
  async compareDescriptions(
    desc1: string,
    desc2: string,
  ): Promise<ComparisonResult> {
    this.aiMetrics.totalCalls++;
    const startTime = Date.now();

    try {
      const response = await firstValueFrom(
        this.httpService
          .post(`${this.aiServiceUrl}/ai/compare`, {
            description1: desc1,
            description2: desc2,
          })
          .pipe(
            timeout(this.requestTimeout),
            catchError((error) => {
              this.logger.warn(`Compare descriptions failed: ${error.message}`);
              return of(null);
            }),
          ),
      );

      if (!response || !response.data) {
        return { score: 0, confidence: 0, similarity: 0 };
      }

      this.aiMetrics.successfulCalls++;
      this.updateMetrics(Date.now() - startTime);

      return response.data as ComparisonResult;
    } catch (error) {
      this.logger.error(
        `Compare descriptions error: ${error.message}`,
        error.stack,
      );
      this.aiMetrics.failedCalls++;
      return { score: 0, confidence: 0, similarity: 0 };
    }
  }

  /**
   * Categorize a transaction using AI
   * Follows ARCHITECTURE.md: AI assists with categorization (not decision-making)
   */
  async categorizeTransaction(description: string): Promise<any> {
    this.aiMetrics.totalCalls++;
    const startTime = Date.now();

    try {
      const response = await firstValueFrom(
        this.httpService
          .post(`${this.aiServiceUrl}/ai/categorize`, {
            description,
          })
          .pipe(
            timeout(this.requestTimeout),
            catchError((error) => {
              this.logger.warn(`Categorization failed: ${error.message}`);
              return of(null);
            }),
          ),
      );

      if (!response || !response.data) {
        return { category: 'OTHER', confidence: 0 };
      }

      this.aiMetrics.successfulCalls++;
      this.updateMetrics(Date.now() - startTime);

      return response.data;
    } catch (error) {
      this.logger.error(
        `Categorization error: ${error.message}`,
        error.stack,
      );
      this.aiMetrics.failedCalls++;
      return { category: 'OTHER', confidence: 0 };
    }
  }

  /**
   * Suggest PCN accounting code using AI
   * Follows ARCHITECTURE.md: AI assists (NestJS makes final decision)
   */
  async suggestAccountCode(
    description: string,
    amount: number,
  ): Promise<any> {
    this.aiMetrics.totalCalls++;
    const startTime = Date.now();

    try {
      const response = await firstValueFrom(
        this.httpService
          .post(`${this.aiServiceUrl}/ai/suggest-account`, {
            description,
            amount,
          })
          .pipe(
            timeout(this.requestTimeout),
            catchError((error) => {
              this.logger.warn(`Account suggestion failed: ${error.message}`);
              return of(null);
            }),
          ),
      );

      if (!response || !response.data) {
        return { account_code: null, confidence: 0 };
      }

      this.aiMetrics.successfulCalls++;
      this.updateMetrics(Date.now() - startTime);

      return response.data;
    } catch (error) {
      this.logger.error(
        `Account suggestion error: ${error.message}`,
        error.stack,
      );
      this.aiMetrics.failedCalls++;
      return { account_code: null, confidence: 0 };
    }
  }

  /**
   * Match transactions using 4-layer AI system (Backend → Gemini → Claude → Regex)
   * Delegates to Python microservice which has the full 4-layer logic
   */
  async matchTransactions(
    bankDesc: string,
    candidateDescs: string[],
    context: { amount: number; date: Date }
  ): Promise<{ matchIndex: number; confidence: number; layer: string } | null> {
    this.aiMetrics.totalCalls++;
    const startTime = Date.now();

    try {
      const response = await firstValueFrom(
        this.httpService
          .post(`${this.aiServiceUrl}/ai/match`, {
            bank_description: bankDesc,
            candidate_descriptions: candidateDescs,
            amount: context.amount,
            date: context.date.toISOString(),
          })
          .pipe(
            timeout(this.requestTimeout),
            catchError((error) => {
              this.logger.warn(`AI matching failed: ${error.message}`);
              return of(null);
            }),
          ),
      );

      if (!response || !response.data || response.data.match_index < 0) {
        return null;
      }

      this.aiMetrics.successfulCalls++;
      this.updateMetrics(Date.now() - startTime);

      return {
        matchIndex: response.data.match_index,
        confidence: response.data.confidence,
        layer: response.data.layer_used || 'AI',
      };
    } catch (error) {
      this.logger.error(`AI matching error: ${error.message}`, error.stack);
      this.aiMetrics.failedCalls++;
      return null;
    }
  }

  /**
   * Get AI service health and metrics
   */
  async getHealth(): Promise<any> {
    try {
      const response = await firstValueFrom(
        this.httpService.get(`${this.aiServiceUrl}/health`).pipe(
          timeout(5000),
          catchError((error) => {
            this.logger.warn(`Health check failed: ${error.message}`);
            return of(null);
          }),
        ),
      );

      return response?.data || { status: 'unavailable' };
    } catch (error) {
      this.logger.error(`Health check error: ${error.message}`);
      return { status: 'unavailable' };
    }
  }

  /**
   * Get AI client metrics
   */
  getMetrics() {
    return {
      ...this.aiMetrics,
      healthStatus: 'checking...',
    };
  }

  /**
   * FALLBACK: Return empty result when AI service fails
   * NestJS will handle this gracefully (not blocking)
   * Follows ARCHITECTURE.md principle: AI is optional, rules engine is mandatory
   */
  private createFallbackResult(fileType: 'bank' | 'accounting'): ParseResult {
    this.logger.warn('AI service unavailable, returning empty result');
    return {
      [fileType === 'bank' ? 'transactions' : 'entries']: [],
      confidence: 0,
      ai_used: false,
      fallback: true,
    };
  }

  /**
   * Update response time metrics
   */
  private updateMetrics(responseTime: number) {
    const total = this.aiMetrics.successfulCalls;
    this.aiMetrics.averageResponseTime =
      (this.aiMetrics.averageResponseTime * (total - 1) + responseTime) / total;
  }
}
