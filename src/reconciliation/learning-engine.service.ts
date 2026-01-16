import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

interface LayerPerformance {
  backend: { correct: number; total: number; weight: number };
  gemini: { correct: number; total: number; weight: number };
  claude: { correct: number; total: number; weight: number };
  regex: { correct: number; total: number; weight: number };
}

interface FeatureWeights {
  amount: number;
  date: number;
  description: number;
  reference: number;
  transactionType: number;
}

@Injectable()
export class LearningEngineService {
  private readonly logger = new Logger(LearningEngineService.name);
  
  // Initial weights (will be adjusted through learning)
  private layerWeights = {
    backend: 0.20,
    gemini: 0.25,
    claude: 0.25,
    regex: 0.15,
    historical: 0.15,
  };

  private featureWeights: FeatureWeights = {
    amount: 0.45,
    date: 0.25,
    description: 0.20,
    reference: 0.10,
    transactionType: 0.05,
  };

  private learningRate = 0.1; // How fast we adjust weights
  private momentum = 0.9; // Smoothing factor

  constructor(private prisma: PrismaService) {
    this.loadLearnedWeights();
  }

  // BACKPROPAGATION: Learn from user feedback
  async learnFromFeedback(
    matchId: string,
    isCorrect: boolean,
    layerUsed: string,
    features: {
      amountDiff: number;
      dateDiff: number;
      descriptionSimilarity: number;
      hasReference: boolean;
      transactionType: string;
    }
  ): Promise<void> {
    this.logger.log(`📚 Learning from feedback: Match ${matchId} - ${isCorrect ? 'CORRECT' : 'INCORRECT'}`);

    // STEP 1: Update layer weights (backpropagation)
    await this.adjustLayerWeights(layerUsed, isCorrect);

    // STEP 2: Update feature weights based on what worked/failed
    this.adjustFeatureWeights(features, isCorrect);

    // STEP 3: Store learning data
    await this.storeLearnedPattern(matchId, isCorrect, layerUsed, features);

    // STEP 4: Persist updated weights
    await this.saveLearnedWeights();

    this.logger.log(`✅ Learning complete. New weights: ${JSON.stringify(this.layerWeights)}`);
  }

  // GRADIENT DESCENT: Adjust layer weights
  private async adjustLayerWeights(layerUsed: string, isCorrect: boolean): Promise<void> {
    const layers = layerUsed.split(' + ').map(l => l.toLowerCase().split(' ')[0]);
    
    // Calculate error (1 if correct, -1 if incorrect)
    const error = isCorrect ? 1 : -1;
    
    // Adjust weights using gradient descent
    for (const layer of layers) {
      if (layer in this.layerWeights) {
        const currentWeight = this.layerWeights[layer];
        const gradient = error * this.learningRate;
        
        // Apply momentum for smoother learning
        const newWeight = currentWeight + (gradient * this.momentum);
        
        // Clamp between 0.05 and 0.50
        this.layerWeights[layer] = Math.max(0.05, Math.min(0.50, newWeight));
      }
    }

    // Normalize weights to sum to 1.0
    this.normalizeWeights();
  }

  // FEATURE LEARNING: Adjust feature importance
  private adjustFeatureWeights(features: any, isCorrect: boolean): void {
    const error = isCorrect ? 1 : -1;
    
    // If match was correct and amount was close, boost amount weight
    if (isCorrect && features.amountDiff < 0.01) {
      this.featureWeights.amount += 0.01;
    }
    
    // If match was incorrect despite exact amount, reduce amount weight
    if (!isCorrect && features.amountDiff < 0.01) {
      this.featureWeights.amount -= 0.02;
    }
    
    // Learn from date patterns
    if (isCorrect && features.dateDiff <= 2) {
      this.featureWeights.date += 0.01;
    }
    
    // Learn from description similarity
    if (isCorrect && features.descriptionSimilarity > 0.8) {
      this.featureWeights.description += 0.01;
    }
    
    // Learn from reference matching
    if (features.hasReference) {
      this.featureWeights.reference += isCorrect ? 0.02 : -0.01;
    }

    // Normalize feature weights
    const total = Object.values(this.featureWeights).reduce((a, b) => a + b, 0);
    for (const key in this.featureWeights) {
      this.featureWeights[key] = this.featureWeights[key] / total;
    }
  }

  // PATTERN STORAGE: Store learned patterns for future use
  private async storeLearnedPattern(
    matchId: string,
    isCorrect: boolean,
    layerUsed: string,
    features: any
  ): Promise<void> {
    try {
      await this.prisma.learningPattern.create({
        data: {
          matchId,
          isCorrect,
          layerUsed,
          features: JSON.stringify(features),
          layerWeights: JSON.stringify(this.layerWeights),
          featureWeights: JSON.stringify(this.featureWeights),
          createdAt: new Date(),
        },
      });
    } catch (error) {
      this.logger.warn(`Failed to store learning pattern: ${error.message}`);
    }
  }

  // WEIGHT PERSISTENCE: Save learned weights to database
  private async saveLearnedWeights(): Promise<void> {
    try {
      await this.prisma.systemConfig.upsert({
        where: { key: 'learned_weights' },
        update: {
          value: JSON.stringify({
            layerWeights: this.layerWeights,
            featureWeights: this.featureWeights,
            lastUpdated: new Date(),
          }),
        },
        create: {
          key: 'learned_weights',
          value: JSON.stringify({
            layerWeights: this.layerWeights,
            featureWeights: this.featureWeights,
            lastUpdated: new Date(),
          }),
        },
      });
    } catch (error) {
      this.logger.warn(`Failed to save learned weights: ${error.message}`);
    }
  }

  // WEIGHT LOADING: Load previously learned weights
  private async loadLearnedWeights(): Promise<void> {
    try {
      const config = await this.prisma.systemConfig.findUnique({
        where: { key: 'learned_weights' },
      });

      if (config) {
        const data = JSON.parse(config.value);
        this.layerWeights = data.layerWeights || this.layerWeights;
        this.featureWeights = data.featureWeights || this.featureWeights;
        this.logger.log(`✅ Loaded learned weights from ${data.lastUpdated}`);
      }
    } catch (error) {
      this.logger.warn(`Failed to load learned weights: ${error.message}`);
    }
  }

  // WEIGHT NORMALIZATION: Ensure weights sum to 1.0
  private normalizeWeights(): void {
    const total = Object.values(this.layerWeights).reduce((a, b) => a + b, 0);
    for (const key in this.layerWeights) {
      this.layerWeights[key] = this.layerWeights[key] / total;
    }
  }

  // GET CURRENT WEIGHTS: For use in matching service
  getLayerWeights(): { backend: number; gemini: number; claude: number; regex: number; historical: number } {
    return { ...this.layerWeights };
  }

  getFeatureWeights(): FeatureWeights {
    return { ...this.featureWeights };
  }

  // ANALYTICS: Get learning statistics
  async getLearningStats(): Promise<any> {
    try {
      const patterns = await this.prisma.learningPattern.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
      });

      const correctCount = patterns.filter(p => p.isCorrect).length;
      const totalCount = patterns.length;
      const accuracy = totalCount > 0 ? (correctCount / totalCount) * 100 : 0;

      // Layer performance
      const layerStats = {
        backend: { correct: 0, total: 0 },
        gemini: { correct: 0, total: 0 },
        claude: { correct: 0, total: 0 },
        regex: { correct: 0, total: 0 },
      };

      for (const pattern of patterns) {
        const layers = pattern.layerUsed.toLowerCase().split(' + ');
        for (const layer of layers) {
          const key = layer.split(' ')[0];
          if (key in layerStats) {
            layerStats[key].total++;
            if (pattern.isCorrect) layerStats[key].correct++;
          }
        }
      }

      // Backpropagation metrics
      const recentPatterns = patterns.slice(0, 20);
      const backpropMetrics = {
        learningRate: this.learningRate,
        momentum: this.momentum,
        totalIterations: totalCount,
        recentAccuracy: recentPatterns.length > 0 
          ? ((recentPatterns.filter(p => p.isCorrect).length / recentPatterns.length) * 100).toFixed(1)
          : 0,
        weightAdjustments: this.calculateWeightChanges(patterns),
      };

      return {
        totalPatterns: totalCount,
        accuracy: accuracy.toFixed(1),
        layerWeights: this.layerWeights,
        featureWeights: this.featureWeights,
        backpropagation: backpropMetrics,
        layerPerformance: Object.entries(layerStats).map(([layer, stats]) => ({
          layer,
          accuracy: stats.total > 0 ? ((stats.correct / stats.total) * 100).toFixed(1) : 0,
          correct: stats.correct,
          total: stats.total,
        })),
      };
    } catch (error) {
      this.logger.error(`Failed to get learning stats: ${error.message}`);
      return null;
    }
  }

  // Calculate weight changes over time
  private calculateWeightChanges(patterns: any[]): any {
    if (patterns.length < 2) return null;

    const oldest = patterns[patterns.length - 1];
    const newest = patterns[0];

    try {
      const oldWeights = JSON.parse(oldest.layerWeights);
      const newWeights = JSON.parse(newest.layerWeights);

      const changes = {};
      for (const key in newWeights) {
        const change = (newWeights[key] - oldWeights[key]) * 100;
        changes[key] = `${change > 0 ? '+' : ''}${change.toFixed(2)}%`;
      }

      return changes;
    } catch {
      return null;
    }
  }

  // RESET LEARNING: Clear learned weights (for testing)
  async resetLearning(): Promise<void> {
    this.layerWeights = {
      backend: 0.20,
      gemini: 0.25,
      claude: 0.25,
      regex: 0.15,
      historical: 0.15,
    };

    this.featureWeights = {
      amount: 0.45,
      date: 0.25,
      description: 0.20,
      reference: 0.10,
      transactionType: 0.05,
    };

    await this.saveLearnedWeights();
    this.logger.log('🔄 Learning weights reset to defaults');
  }
}
