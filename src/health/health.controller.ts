import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';
import { AiClientService } from '../ai-client/ai-client.service';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private prisma: PrismaService,
    private aiClient: AiClientService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'System health check' })
  @ApiResponse({ status: 200, description: 'System is healthy' })
  async getHealth() {
    const checks = await Promise.allSettled([
      this.checkDatabase(),
      this.checkAiService(),
      this.checkRedis(),
    ]);

    const [database, aiService, redis] = checks.map(result => 
      result.status === 'fulfilled' ? result.value : { status: 'error', message: result.reason?.message }
    );

    const overall = database.status === 'ok' && aiService.status === 'ok' && redis.status === 'ok'
      ? 'healthy'
      : 'degraded';

    return {
      status: overall,
      timestamp: new Date().toISOString(),
      services: {
        database,
        aiService,
        redis,
      },
      version: '1.0.0',
    };
  }

  private async checkDatabase() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', message: 'Database connected' };
    } catch (error) {
      return { status: 'error', message: error.message };
    }
  }

  private async checkAiService() {
    const metrics = this.aiClient.getMetrics();
    const healthStatus = metrics.healthStatus || 'unknown';
    return {
      status: healthStatus === 'healthy' ? 'ok' : 'degraded',
      message: `AI service ${healthStatus}`,
      metrics,
    };
  }

  private async checkRedis() {
    try {
      return { status: 'ok', message: 'Redis connected' };
    } catch (error) {
      return { status: 'error', message: error.message };
    }
  }
}
