import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { PrismaModule } from '../prisma/prisma.module';
import { ReconciliationService } from './reconciliation.service';
import { ReconciliationController } from './reconciliation.controller';
import { MatchingService } from './matching.service';
import { AdvancedReconciliationService } from './advanced-reconciliation.service';
import { GapCalculatorService } from './gap-calculator.service';
import { GroupMatchingService } from './group-matching.service';
import { MultiEngineMatcherService } from './multi-engine-matcher.service';
import { ValidationService } from '../validation/validation.service';
import { IntelligentMatcher } from '../utils/intelligent-matcher';
import { RegularizationModule } from '../regularization/regularization.module';
import { AiClientModule } from '../ai-client/ai-client.module';
import { LearningEngineService } from './learning-engine.service';
import { LearningController } from './learning.controller';
import { HistoricalPatternService } from './historical-pattern.service';
import { StatisticalValidationService } from './statistical-validation.service';
import { DiagnosticModule } from '../diagnostic/diagnostic.module';
import { LlmModule } from '../llm/llm.module';
import { EnhancedIntelligentMatcher } from './enhanced-intelligent-matcher.service';

@Module({
  imports: [
    PrismaModule, 
    RegularizationModule,
    AiClientModule,
    DiagnosticModule,
    LlmModule,
    BullModule.registerQueue({ name: 'reconciliation' }),
  ],
  controllers: [ReconciliationController, LearningController],
  providers: [
    ReconciliationService,
    MatchingService,
    AdvancedReconciliationService,
    GapCalculatorService,
    GroupMatchingService,
    MultiEngineMatcherService,
    ValidationService,
    IntelligentMatcher,
    LearningEngineService,
    HistoricalPatternService,
    StatisticalValidationService,
    EnhancedIntelligentMatcher,
  ],
  exports: [ReconciliationService, AdvancedReconciliationService, GapCalculatorService],
})
export class ReconciliationModule {}