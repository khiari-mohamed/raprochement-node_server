import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ChromaClient, Collection } from 'chromadb';
import { OpenAIService } from './openai.service';
import { LearningService } from './learning.service';
import { RAGContext } from '../interfaces/transaction.interface';

interface StoredPattern {
  id: string;
  bankDescription: string;
  accountingDescription: string;
  matchType: string;
  confidence: number;
  frequency: number;
  successRate: number;
  lastUsed: Date;
}

@Injectable()
export class RagService implements OnModuleInit {
  private readonly logger = new Logger(RagService.name);
  private client: ChromaClient;
  private patternsCollection: Collection;
  private matchesCollection: Collection;
  private initialized = false;

  constructor(
    private openaiService: OpenAIService,
    private learningService: LearningService
  ) {}

  async onModuleInit() {
    try {
      await this.initialize();
    } catch (error) {
      this.logger.error('Failed to initialize RAG service', error.message);
    }
  }

  private async initialize() {
    try {
      this.client = new ChromaClient({
        path: process.env.CHROMA_URL || 'http://localhost:8000'
      });

      // Create or get collections
      this.patternsCollection = await this.client.getOrCreateCollection({
        name: 'transaction_patterns',
        metadata: { description: 'Historical transaction matching patterns' }
      });

      this.matchesCollection = await this.client.getOrCreateCollection({
        name: 'validated_matches',
        metadata: { description: 'User-validated transaction matches' }
      });

      this.initialized = true;
      this.logger.log('RAG service initialized successfully');

    } catch (error) {
      this.logger.warn(
        'ChromaDB not available, RAG features disabled. ' +
        'Install ChromaDB or use in-memory fallback.'
      );
      this.initialized = false;
    }
  }

  async getRelevantContext(bankDescription: string, context: any): Promise<string> {
    try {
      const ragContext = await this.getSimilarPatterns(bankDescription, []);
      
      let contextStr = '';
      
      if (ragContext.similarPatterns.length > 0) {
        contextStr += 'Similar past matches:\n';
        ragContext.similarPatterns.forEach(p => {
          contextStr += `- ${p.pattern} (${(p.successRate * 100).toFixed(0)}% success, used ${p.frequency}x)\n`;
        });
      }
      
      if (ragContext.bankSpecificRules.length > 0) {
        contextStr += '\nRelevant rules:\n';
        ragContext.bankSpecificRules.forEach(r => {
          contextStr += `- ${r.rule}\n`;
        });
      }
      
      return contextStr || 'No historical context available.';
    } catch (error) {
      return 'No historical context available.';
    }
  }

  async getSimilarPatterns(
    bankDescription: string,
    accountingDescriptions: string[]
  ): Promise<RAGContext> {
    try {
      // Get patterns from database (always available)
      const dbPatterns = await this.learningService.getSimilarPatterns(
        bankDescription,
        accountingDescriptions
      );

      // Try ChromaDB if available
      let chromaPatterns = [];
      if (this.initialized) {
        const embedding = await this.openaiService.generateEmbedding(bankDescription);
        const results = await this.patternsCollection.query({
          queryEmbeddings: [embedding],
          nResults: 5
        });
        chromaPatterns = this.parsePatternResults(results);
      }

      // Merge patterns from both sources
      const similarPatterns = [...dbPatterns, ...chromaPatterns]
        .sort((a, b) => b.confidence - a.confidence)
        .slice(0, 5);

      const bankSpecificRules = await this.getBankSpecificRules(bankDescription);
      const historicalMatches = await this.getHistoricalMatches(
        bankDescription,
        accountingDescriptions
      );

      return {
        similarPatterns,
        bankSpecificRules,
        historicalMatches
      };

    } catch (error) {
      this.logger.error('Failed to retrieve similar patterns', error.message);
      return this.getEmptyContext();
    }
  }

  async storeValidatedMatch(
    bankTx: any,
    accountingTx: any,
    matchType: string,
    confidence: number,
    isCorrect: boolean
  ): Promise<void> {
    if (!this.initialized) return;

    try {
      const pattern = this.createPattern(bankTx, accountingTx, matchType, confidence);
      const embedding = await this.openaiService.generateEmbedding(
        `${bankTx.description} -> ${accountingTx.description}`
      );

      // Check if pattern exists
      const existing = await this.findExistingPattern(pattern);

      if (existing) {
        // Update frequency and success rate
        await this.updatePattern(existing.id, isCorrect);
      } else {
        // Store new pattern
        await this.patternsCollection.add({
          ids: [pattern.id],
          embeddings: [embedding],
          documents: [JSON.stringify(pattern)],
          metadatas: [{
            matchType,
            confidence,
            frequency: 1,
            successRate: isCorrect ? 1.0 : 0.0,
            lastUsed: new Date().toISOString()
          }]
        });
      }

      this.logger.debug(`Stored pattern: ${pattern.id}`);

    } catch (error) {
      this.logger.error('Failed to store validated match', error.message);
    }
  }

  async storeFeedback(
    matchId: string,
    isCorrect: boolean,
    bankTx: any,
    accountingTx: any,
    userComment?: string
  ): Promise<void> {
    try {
      // Store in database (always)
      await this.learningService.storePattern(
        matchId,
        isCorrect,
        bankTx,
        accountingTx,
        'llm'
      );

      // Store in ChromaDB if available
      if (this.initialized) {
        const feedback = {
          matchId,
          isCorrect,
          bankDescription: bankTx.description,
          accountingDescription: accountingTx.description,
          userComment,
          timestamp: new Date().toISOString()
        };

        const embedding = await this.openaiService.generateEmbedding(
          `${bankTx.description} ${accountingTx.description}`
        );

        await this.matchesCollection.add({
          ids: [matchId],
          embeddings: [embedding],
          documents: [JSON.stringify(feedback)],
          metadatas: [{
            isCorrect,
            timestamp: feedback.timestamp
          }]
        });
      }

      // Update pattern success rate
      if (isCorrect) {
        await this.storeValidatedMatch(
          bankTx,
          accountingTx,
          'user_validated',
          1.0,
          true
        );
      }

      this.logger.log(`Stored feedback for match ${matchId}: ${isCorrect ? 'correct' : 'incorrect'}`);

    } catch (error) {
      this.logger.error('Failed to store feedback', error.message);
    }
  }

  async getStatistics(): Promise<any> {
    if (!this.initialized) {
      return {
        enabled: false,
        totalPatterns: 0,
        totalMatches: 0
      };
    }

    try {
      const patternsCount = await this.patternsCollection.count();
      const matchesCount = await this.matchesCollection.count();

      return {
        enabled: true,
        totalPatterns: patternsCount,
        totalMatches: matchesCount,
        collections: {
          patterns: 'transaction_patterns',
          matches: 'validated_matches'
        }
      };

    } catch (error) {
      this.logger.error('Failed to get statistics', error.message);
      return { enabled: false, error: error.message };
    }
  }

  private createPattern(
    bankTx: any,
    accountingTx: any,
    matchType: string,
    confidence: number
  ): StoredPattern {
    const id = this.generatePatternId(bankTx.description, accountingTx.description);

    return {
      id,
      bankDescription: bankTx.description,
      accountingDescription: accountingTx.description,
      matchType,
      confidence,
      frequency: 1,
      successRate: 1.0,
      lastUsed: new Date()
    };
  }

  private generatePatternId(bankDesc: string, accDesc: string): string {
    const normalized = `${this.normalizeDescription(bankDesc)}_${this.normalizeDescription(accDesc)}`;
    return Buffer.from(normalized).toString('base64').substring(0, 32);
  }

  private normalizeDescription(desc: string): string {
    return desc
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '_')
      .substring(0, 50);
  }

  private async findExistingPattern(pattern: StoredPattern): Promise<any> {
    try {
      const results = await this.patternsCollection.get({
        ids: [pattern.id]
      });

      return results.ids.length > 0 ? { id: pattern.id, ...results.metadatas[0] } : null;

    } catch (error) {
      return null;
    }
  }

  private async updatePattern(patternId: string, isCorrect: boolean): Promise<void> {
    try {
      const existing = await this.patternsCollection.get({ ids: [patternId] });
      
      if (existing.metadatas.length > 0) {
        const metadata = existing.metadatas[0];
        const newFrequency = Number(metadata.frequency || 1) + 1;
        const currentSuccesses = Number(metadata.successRate || 1.0) * Number(metadata.frequency || 1);
        const newSuccesses = currentSuccesses + (isCorrect ? 1 : 0);
        const newSuccessRate = newSuccesses / newFrequency;

        await this.patternsCollection.update({
          ids: [patternId],
          metadatas: [{
            ...metadata,
            frequency: newFrequency,
            successRate: newSuccessRate,
            lastUsed: new Date().toISOString()
          }]
        });
      }

    } catch (error) {
      this.logger.error('Failed to update pattern', error.message);
    }
  }

  private parsePatternResults(results: any): Array<{ pattern: string; frequency: number; successRate: number }> {
    if (!results.documents || results.documents.length === 0) {
      return [];
    }

    return results.documents[0]
      .map((doc: string, index: number) => {
        try {
          const pattern = JSON.parse(doc);
          const metadata = results.metadatas[0][index];

          return {
            pattern: `${pattern.bankDescription} → ${pattern.accountingDescription}`,
            frequency: metadata.frequency || 1,
            successRate: metadata.successRate || 1.0
          };
        } catch {
          return null;
        }
      })
      .filter(p => p !== null);
  }

  private async getBankSpecificRules(bankDescription: string): Promise<Array<{ rule: string; applicability: number }>> {
    // Extract bank-specific keywords
    const keywords = ['cheque', 'virement', 'retrait', 'depot', 'commission', 'agios'];
    const rules: Array<{ rule: string; applicability: number }> = [];

    for (const keyword of keywords) {
      if (bankDescription.toLowerCase().includes(keyword)) {
        rules.push({
          rule: `Transaction contains "${keyword}" - likely ${this.getRuleForKeyword(keyword)}`,
          applicability: 0.8
        });
      }
    }

    return rules;
  }

  private getRuleForKeyword(keyword: string): string {
    const ruleMap: Record<string, string> = {
      'cheque': 'check payment',
      'virement': 'wire transfer',
      'retrait': 'withdrawal',
      'depot': 'deposit',
      'commission': 'bank fee',
      'agios': 'interest charge'
    };

    return ruleMap[keyword] || 'transaction';
  }

  private async getHistoricalMatches(
    bankDescription: string,
    accountingDescriptions: string[]
  ): Promise<Array<{ bankDescription: string; accountingDescription: string; matchConfidence: number }>> {
    if (!this.initialized) return [];

    try {
      const embedding = await this.openaiService.generateEmbedding(bankDescription);
      
      const results = await this.matchesCollection.query({
        queryEmbeddings: [embedding],
        nResults: 3,
        where: { isCorrect: true }
      });

      return this.parseMatchResults(results);

    } catch (error) {
      return [];
    }
  }

  private parseMatchResults(results: any): Array<{ bankDescription: string; accountingDescription: string; matchConfidence: number }> {
    if (!results.documents || results.documents.length === 0) {
      return [];
    }

    return results.documents[0]
      .map((doc: string) => {
        try {
          const match = JSON.parse(doc);
          return {
            bankDescription: match.bankDescription,
            accountingDescription: match.accountingDescription,
            matchConfidence: 0.9
          };
        } catch {
          return null;
        }
      })
      .filter(m => m !== null);
  }

  private getEmptyContext(): RAGContext {
    return {
      similarPatterns: [],
      bankSpecificRules: [],
      historicalMatches: []
    };
  }
}
