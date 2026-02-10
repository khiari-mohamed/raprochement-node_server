import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { LlmService } from './llm.service';

@ApiTags('llm-learning')
@Controller('llm/learning')
@UseGuards(JwtAuthGuard)
export class LlmLearningController {
  constructor(private llmService: LlmService) {}

  @Get('metrics')
  @ApiOperation({ summary: 'Get overall learning metrics' })
  @ApiResponse({ status: 200, description: 'Learning metrics retrieved' })
  async getMetrics() {
    const metrics = await this.llmService.getLearningMetrics();
    
    return {
      success: true,
      data: {
        ...metrics,
        summary: {
          totalLearned: metrics.totalPatterns,
          accuracy: `${(metrics.accuracyRate * 100).toFixed(1)}%`,
          improvement: `${metrics.improvementRate > 0 ? '+' : ''}${metrics.improvementRate.toFixed(1)}%`,
          status: metrics.accuracyRate > 0.9 ? 'excellent' : 
                  metrics.accuracyRate > 0.8 ? 'good' : 
                  metrics.accuracyRate > 0.7 ? 'fair' : 'needs improvement'
        }
      }
    };
  }

  @Get('insights/:bankName')
  @ApiOperation({ summary: 'Get bank-specific learning insights' })
  @ApiResponse({ status: 200, description: 'Bank insights retrieved' })
  async getBankInsights(@Param('bankName') bankName: string) {
    const insights = await this.llmService.getBankInsights(bankName);
    
    return {
      success: true,
      bank: bankName,
      data: insights
    };
  }

  @Get('weights')
  @ApiOperation({ summary: 'Get optimized matching weights from learning' })
  @ApiResponse({ status: 200, description: 'Optimized weights retrieved' })
  async getOptimizedWeights() {
    const weights = await this.llmService.getOptimizedWeights();
    
    return {
      success: true,
      data: weights,
      description: 'These weights are automatically adjusted based on user feedback'
    };
  }

  @Get('health')
  @ApiOperation({ summary: 'Check LLM system health' })
  @ApiResponse({ status: 200, description: 'Health status' })
  async healthCheck() {
    const health = await this.llmService.healthCheck();
    
    return {
      success: true,
      ...health,
      message: health.status === 'healthy' 
        ? 'All LLM services operational' 
        : health.status === 'degraded'
        ? 'LLM operational but RAG unavailable'
        : 'LLM services unavailable'
    };
  }
}
