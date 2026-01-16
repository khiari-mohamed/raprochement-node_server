import { Processor, Process } from '@nestjs/bull';
import { Logger } from '@nestjs/common';
import { Job } from 'bull';
import { ReconciliationService } from '../reconciliation/reconciliation.service';

interface ReconciliationJob {
  bankFileId: string;
  accountingFileId: string;
  userId: string;
  rules?: any;
}

@Processor('reconciliation')
export class ReconciliationConsumer {
  private readonly logger = new Logger(ReconciliationConsumer.name);

  constructor(private reconciliationService: ReconciliationService) {}

  @Process('run-reconciliation')
  async handleReconciliation(job: Job<ReconciliationJob>) {
    const { bankFileId, accountingFileId, userId, rules } = job.data;

    try {
      this.logger.log(`Starting reconciliation: bank=${bankFileId}, accounting=${accountingFileId}`);

      const result = await this.reconciliationService.startReconciliation(
        bankFileId,
        accountingFileId,
        userId,
        rules,
      );

      this.logger.log(`Reconciliation completed: ${result.summary.matchedCount} matches`);

      return result;

    } catch (error) {
      this.logger.error(`Reconciliation failed: ${error.message}`, error.stack);
      throw error;
    }
  }
}
