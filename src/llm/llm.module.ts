import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../prisma/prisma.module';
import { OpenAIService } from './services/openai.service';
import { PdfExtractorService } from './services/pdf-extractor.service';
import { TransactionExtractorService } from './services/transaction-extractor.service';
import { SmartMatcherService } from './services/smart-matcher.service';
import { RagService } from './services/rag.service';
import { LearningService } from './services/learning.service';
import { LlmService } from './llm.service';
import { LlmLearningController } from './llm-learning.controller';

@Module({
  imports: [ConfigModule, PrismaModule],
  controllers: [LlmLearningController],
  providers: [
    OpenAIService,
    PdfExtractorService,
    TransactionExtractorService,
    SmartMatcherService,
    RagService,
    LearningService,
    LlmService
  ],
  exports: [LlmService, OpenAIService, RagService]
})
export class LlmModule {}
