import { Controller, Post, Get, Body, HttpCode, HttpStatus, Logger } from '@nestjs/common';
import { MatchingService } from './matching.service';
import { LearningEngineService } from './learning-engine.service';
import { HistoricalPatternService } from './historical-pattern.service';

@Controller('learning')
export class LearningController {
  private readonly logger = new Logger(LearningController.name);

  constructor(
    private matchingService: MatchingService,
    private learningEngine: LearningEngineService,
    private historicalPattern: HistoricalPatternService,
  ) {}

  // 📚 ENDPOINT: Record user validation feedback
  @Post('feedback')
  @HttpCode(HttpStatus.OK)
  async recordFeedback(@Body() body: {
    matchId: string;
    isCorrect: boolean;
    bankTransaction: any;
    accountingTransaction: any;
    layerUsed: string;
  }) {
    this.logger.log(`📚 Received feedback for match ${body.matchId}: ${body.isCorrect ? 'CORRECT' : 'INCORRECT'}`);

    await this.matchingService.recordMatchFeedback(
      body.matchId,
      body.isCorrect,
      body.bankTransaction,
      body.accountingTransaction,
      body.layerUsed,
    );

    return {
      success: true,
      message: 'Feedback recorded successfully. AI will learn from this.',
    };
  }

  // 📊 ENDPOINT: Get learning statistics
  @Get('stats')
  async getLearningStats() {
    const stats = await this.matchingService.getLearningStats();
    return {
      success: true,
      data: stats,
    };
  }

  // 🔄 ENDPOINT: Reset learning (for testing)
  @Post('reset')
  @HttpCode(HttpStatus.OK)
  async resetLearning() {
    await this.learningEngine.resetLearning();
    return {
      success: true,
      message: 'Learning weights reset to defaults',
    };
  }

  // 🎯 ENDPOINT: Get current weights
  @Get('weights')
  async getCurrentWeights(): Promise<any> {
    return {
      success: true,
      data: {
        layerWeights: this.learningEngine.getLayerWeights(),
        featureWeights: this.learningEngine.getFeatureWeights(),
      },
    };
  }
  
  // 📊 ENDPOINT: Get historical pattern statistics
  @Get('patterns')
  async getHistoricalPatterns() {
    const stats = await this.historicalPattern.getPatternStats();
    return {
      success: true,
      data: stats,
    };
  }
}
