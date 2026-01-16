import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { AiClientModule } from '../ai-client/ai-client.module';

@Module({
  imports: [PrismaModule, AiClientModule],
  controllers: [HealthController],
})
export class HealthModule {}
