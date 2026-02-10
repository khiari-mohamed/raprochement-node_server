import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BullModule } from '@nestjs/bull';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { UploadsModule } from './uploads/uploads.module';
import { ReconciliationModule } from './reconciliation/reconciliation.module';
import { ValidationModule } from './validation/validation.module';
import { AiClientModule } from './ai-client/ai-client.module';
import { ExportsModule } from './exports/exports.module';
import { RegularizationModule } from './regularization/regularization.module';
import { HealthModule } from './health/health.module';
import { JobsModule } from './jobs/jobs.module';
import { EnvValidationService } from './config/env-validation.service';
import { AppConfigModule } from './common/app-config.module';
import { LlmModule } from './llm/llm.module'; // 🆕 ADD THIS

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    AppConfigModule,
    BullModule.forRootAsync({
      useFactory: () => ({
        redis: {
          host: process.env.REDIS_HOST || 'localhost',
          port: parseInt(process.env.REDIS_PORT) || 6379,
          maxRetriesPerRequest: null,
          enableReadyCheck: false,
          enableOfflineQueue: true,
        },
      }),
    }),
    PrismaModule,
    HealthModule,
    AuthModule,
    JobsModule,
    UploadsModule,
    ReconciliationModule,
    ValidationModule,
    AiClientModule,
    ExportsModule,
    RegularizationModule,
    LlmModule, // 🆕 ADD THIS
  ],
  providers: [EnvValidationService],
})
export class AppModule {}
