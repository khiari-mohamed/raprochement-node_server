import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { FileProcessorConsumer } from './file-processor.consumer';
import { ReconciliationConsumer } from './reconciliation.consumer';
import { AiClientModule } from '../ai-client/ai-client.module';
import { LlmModule } from '../llm/llm.module';
import { PrismaModule } from '../prisma/prisma.module';
import { ValidationModule } from '../validation/validation.module';
import { ReconciliationModule } from '../reconciliation/reconciliation.module';

@Module({
  imports: [
    BullModule.registerQueue(
      { name: 'file-processing' },
      { name: 'reconciliation' },
    ),
    AiClientModule,
    LlmModule,
    PrismaModule,
    ValidationModule,
    ReconciliationModule,
  ],
  providers: [FileProcessorConsumer, ReconciliationConsumer],
  exports: [BullModule],
})
export class JobsModule {}
