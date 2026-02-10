import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

interface LearningMetrics {
  totalPatterns: number;
  correctMatches: number;
  incorrectMatches: number;
  accuracyRate: number;
  improvementRate: number;
  bankSpecificAccuracy: Record<string, number>;
}

@Injectable()
export class LearningService {
  private readonly logger = new Logger(LearningService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Store LLM call with prompt and result for learning
   */
  async logLLMCall(
    functionName: string,
    modelName: string,
    inputData: any,
    outputData: any,
    metadata: {
      responseTimeMs: number;
      tokensUsed?: number;
      reconciliationId?: string;
      transactionId?: string;
      confidenceScore?: number;
      success: boolean;
      errorMessage?: string;
    }
  ): Promise<void> {
    try {
      await this.prisma.aICallLog.create({
        data: {
          functionName,
          modelName,
          inputData,
          outputData,
          responseTimeMs: metadata.responseTimeMs,
          tokensUsed: metadata.tokensUsed,
          reconciliationId: metadata.reconciliationId,
          transactionId: metadata.transactionId,
          confidenceScore: metadata.confidenceScore,
          success: metadata.success,
          errorMessage: metadata.errorMessage
        }
      });

      this.logger.debug(`Logged LLM call: ${functionName} (${metadata.responseTimeMs}ms)`);
    } catch (error) {
      this.logger.error('Failed to log LLM call', error.message);
    }
  }

  /**
   * Store learning pattern from user feedback
   */
  async storePattern(
    matchId: string,
    isCorrect: boolean,
    bankTx: any,
    accountingTx: any,
    matchType: string
  ): Promise<void> {
    try {
      // Extract features for learning
      const features = this.extractFeatures(bankTx, accountingTx);
      
      // Get current weights
      const weights = await this.getCurrentWeights();

      await this.prisma.learningPattern.create({
        data: {
          matchId,
          isCorrect,
          layerUsed: matchType,
          features: JSON.stringify(features),
          layerWeights: JSON.stringify(weights.layerWeights),
          featureWeights: JSON.stringify(weights.featureWeights)
        }
      });

      // Update weights based on feedback
      if (!isCorrect) {
        await this.adjustWeights(matchType, features, false);
      }

      this.logger.log(`Stored learning pattern for match ${matchId}: ${isCorrect ? 'correct' : 'incorrect'}`);
    } catch (error) {
      this.logger.error('Failed to store learning pattern', error.message);
    }
  }

  /**
   * Get historical patterns for similar transactions
   */
  async getSimilarPatterns(
    bankDescription: string,
    accountingDescriptions: string[],
    limit: number = 5
  ): Promise<Array<{
    pattern: string;
    frequency: number;
    successRate: number;
    confidence: number;
  }>> {
    try {
      // Get all successful patterns
      const patterns = await this.prisma.learningPattern.findMany({
        where: { isCorrect: true },
        orderBy: { createdAt: 'desc' },
        take: 100
      });

      // Calculate similarity and rank
      const scored = patterns
        .map(p => {
          const features = JSON.parse(p.features);
          const similarity = this.calculateSimilarity(
            bankDescription,
            features.bankDescription
          );

          return {
            pattern: `${features.bankDescription} → ${features.accountingDescription}`,
            frequency: 1,
            successRate: 1.0,
            confidence: similarity,
            features
          };
        })
        .filter(p => p.confidence > 0.5)
        .sort((a, b) => b.confidence - a.confidence)
        .slice(0, limit);

      // Group by pattern and calculate frequency
      const grouped = this.groupPatterns(scored);

      return grouped;
    } catch (error) {
      this.logger.error('Failed to get similar patterns', error.message);
      return [];
    }
  }

  /**
   * Get bank-specific learning insights
   */
  async getBankSpecificInsights(bankName: string): Promise<{
    totalTransactions: number;
    accuracy: number;
    commonPatterns: string[];
    improvementSuggestions: string[];
  }> {
    try {
      const patterns = await this.prisma.learningPattern.findMany({
        where: {
          features: {
            contains: bankName
          }
        }
      });

      const correct = patterns.filter(p => p.isCorrect).length;
      const total = patterns.length;
      const accuracy = total > 0 ? correct / total : 0;

      // Extract common patterns
      const commonPatterns = this.extractCommonPatterns(patterns);

      // Generate improvement suggestions
      const suggestions = this.generateSuggestions(patterns, accuracy);

      return {
        totalTransactions: total,
        accuracy,
        commonPatterns,
        improvementSuggestions: suggestions
      };
    } catch (error) {
      this.logger.error('Failed to get bank insights', error.message);
      return {
        totalTransactions: 0,
        accuracy: 0,
        commonPatterns: [],
        improvementSuggestions: []
      };
    }
  }

  /**
   * Get learning metrics and statistics
   */
  async getMetrics(): Promise<LearningMetrics> {
    try {
      const patterns = await this.prisma.learningPattern.findMany();
      const correct = patterns.filter(p => p.isCorrect).length;
      const incorrect = patterns.filter(p => !p.isCorrect).length;
      const total = patterns.length;

      // Calculate improvement rate (last 30 days vs previous 30 days)
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      const sixtyDaysAgo = new Date();
      sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);

      const recent = patterns.filter(p => p.createdAt >= thirtyDaysAgo);
      const previous = patterns.filter(
        p => p.createdAt >= sixtyDaysAgo && p.createdAt < thirtyDaysAgo
      );

      const recentAccuracy = recent.length > 0
        ? recent.filter(p => p.isCorrect).length / recent.length
        : 0;
      const previousAccuracy = previous.length > 0
        ? previous.filter(p => p.isCorrect).length / previous.length
        : 0;

      const improvementRate = previousAccuracy > 0
        ? ((recentAccuracy - previousAccuracy) / previousAccuracy) * 100
        : 0;

      // Bank-specific accuracy
      const bankAccuracy = await this.calculateBankAccuracy(patterns);

      return {
        totalPatterns: total,
        correctMatches: correct,
        incorrectMatches: incorrect,
        accuracyRate: total > 0 ? correct / total : 0,
        improvementRate,
        bankSpecificAccuracy: bankAccuracy
      };
    } catch (error) {
      this.logger.error('Failed to get learning metrics', error.message);
      return {
        totalPatterns: 0,
        correctMatches: 0,
        incorrectMatches: 0,
        accuracyRate: 0,
        improvementRate: 0,
        bankSpecificAccuracy: {}
      };
    }
  }

  /**
   * Get optimized weights based on learning
   */
  async getOptimizedWeights(): Promise<{
    layerWeights: Record<string, number>;
    featureWeights: Record<string, number>;
  }> {
    try {
      const config = await this.prisma.systemConfig.findUnique({
        where: { key: 'llm_learned_weights' }
      });

      if (config) {
        return JSON.parse(config.value);
      }

      // Return default weights
      return this.getDefaultWeights();
    } catch (error) {
      return this.getDefaultWeights();
    }
  }

  /**
   * Extract features from transaction pair
   */
  private extractFeatures(bankTx: any, accountingTx: any): any {
    const amountDiff = Math.abs(bankTx.amount - accountingTx.amount);
    const dateDiff = Math.abs(
      new Date(bankTx.date).getTime() - new Date(accountingTx.date).getTime()
    ) / (1000 * 60 * 60 * 24); // Days

    return {
      bankDescription: bankTx.description,
      accountingDescription: accountingTx.description,
      amountDiff,
      dateDiff,
      descriptionSimilarity: this.calculateSimilarity(
        bankTx.description,
        accountingTx.description
      ),
      hasReference: !!(bankTx.reference || accountingTx.reference),
      transactionType: bankTx.type || 'unknown',
      amount: bankTx.amount
    };
  }

  /**
   * Calculate text similarity (Levenshtein-based)
   */
  private calculateSimilarity(text1: string, text2: string): number {
    const s1 = text1.toLowerCase().trim();
    const s2 = text2.toLowerCase().trim();

    if (s1 === s2) return 1.0;

    const longer = s1.length > s2.length ? s1 : s2;
    const shorter = s1.length > s2.length ? s2 : s1;

    if (longer.length === 0) return 1.0;

    const editDistance = this.levenshteinDistance(longer, shorter);
    return (longer.length - editDistance) / longer.length;
  }

  /**
   * Levenshtein distance algorithm
   */
  private levenshteinDistance(str1: string, str2: string): number {
    const matrix = [];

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

  /**
   * Adjust weights based on feedback (backpropagation-inspired)
   */
  private async adjustWeights(
    matchType: string,
    features: any,
    isCorrect: boolean
  ): Promise<void> {
    try {
      const currentWeights = await this.getOptimizedWeights();
      const learningRate = 0.01;

      // Adjust layer weights
      if (!isCorrect) {
        currentWeights.layerWeights[matchType] = Math.max(
          0.1,
          currentWeights.layerWeights[matchType] - learningRate
        );
      }

      // Normalize weights
      const total = Object.values(currentWeights.layerWeights).reduce((a, b) => a + b, 0);
      Object.keys(currentWeights.layerWeights).forEach(key => {
        currentWeights.layerWeights[key] /= total;
      });

      // Save updated weights
      await this.prisma.systemConfig.upsert({
        where: { key: 'llm_learned_weights' },
        create: {
          key: 'llm_learned_weights',
          value: JSON.stringify(currentWeights)
        },
        update: {
          value: JSON.stringify(currentWeights)
        }
      });

      this.logger.debug('Adjusted weights based on feedback');
    } catch (error) {
      this.logger.error('Failed to adjust weights', error.message);
    }
  }

  private async getCurrentWeights() {
    return this.getOptimizedWeights();
  }

  private getDefaultWeights() {
    return {
      layerWeights: {
        exact: 1.0,
        llm: 0.8,
        fuzzy: 0.6,
        semantic: 0.7
      },
      featureWeights: {
        amount: 0.4,
        date: 0.2,
        description: 0.3,
        reference: 0.1
      }
    };
  }

  private groupPatterns(patterns: any[]): any[] {
    const grouped = new Map<string, any>();

    patterns.forEach(p => {
      if (grouped.has(p.pattern)) {
        const existing = grouped.get(p.pattern);
        existing.frequency++;
        existing.confidence = Math.max(existing.confidence, p.confidence);
      } else {
        grouped.set(p.pattern, { ...p });
      }
    });

    return Array.from(grouped.values());
  }

  private extractCommonPatterns(patterns: any[]): string[] {
    const patternCounts = new Map<string, number>();

    patterns.forEach(p => {
      const features = JSON.parse(p.features);
      const key = `${features.bankDescription} → ${features.accountingDescription}`;
      patternCounts.set(key, (patternCounts.get(key) || 0) + 1);
    });

    return Array.from(patternCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([pattern]) => pattern);
  }

  private generateSuggestions(patterns: any[], accuracy: number): string[] {
    const suggestions: string[] = [];

    if (accuracy < 0.7) {
      suggestions.push('Consider reviewing transaction descriptions for consistency');
    }

    if (patterns.length < 10) {
      suggestions.push('More data needed for accurate learning - continue validating matches');
    }

    const incorrectPatterns = patterns.filter(p => !p.isCorrect);
    if (incorrectPatterns.length > patterns.length * 0.3) {
      suggestions.push('High error rate detected - review matching rules');
    }

    return suggestions;
  }

  private async calculateBankAccuracy(patterns: any[]): Promise<Record<string, number>> {
    const bankAccuracy: Record<string, number> = {};
    const banks = ['attijari', 'atb', 'biat', 'bna'];

    banks.forEach(bank => {
      const bankPatterns = patterns.filter(p => {
        const features = JSON.parse(p.features);
        return features.bankDescription?.toLowerCase().includes(bank);
      });

      if (bankPatterns.length > 0) {
        const correct = bankPatterns.filter(p => p.isCorrect).length;
        bankAccuracy[bank] = correct / bankPatterns.length;
      }
    });

    return bankAccuracy;
  }
}
