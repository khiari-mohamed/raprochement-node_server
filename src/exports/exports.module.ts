import { Module } from '@nestjs/common';
import { ExportService } from './exports.service';
import { ExportsController } from './exports.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { ReconciliationModule } from '../reconciliation/reconciliation.module';
import { RegularizationModule } from '../regularization/regularization.module';
import { GapCalculatorService } from '../reconciliation/gap-calculator.service';

@Module({
  imports: [
    PrismaModule,
    ReconciliationModule,
    RegularizationModule,
  ],
  controllers: [ExportsController],
  providers: [ExportService, GapCalculatorService],
  exports: [ExportService],
})
export class ExportsModule {}