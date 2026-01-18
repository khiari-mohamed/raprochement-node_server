import { 
  Controller, 
  Post, 
  Get, 
  Body, 
  Param, 
  UseGuards, 
  Request,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ReconciliationService } from './reconciliation.service';
import { RegularizationService } from '../regularization/regularization.service';
import { 
  ReconcileFilesDto, 
  ReconciliationResultDto,
  RegularizationRequestDto,
  RegularizationResponseDto,
} from './dto/reconciliation.dto';

@ApiTags('reconciliation')
@Controller('reconciliation')
@UseGuards(JwtAuthGuard)
export class ReconciliationController {
  constructor(
    private reconciliationService: ReconciliationService,
    private regularizationService: RegularizationService,
  ) {}

  @Post('reconcile')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reconcile bank and accounting files' })
  @ApiResponse({ status: 200, description: 'Reconciliation completed successfully', type: ReconciliationResultDto })
  @ApiResponse({ status: 400, description: 'Invalid input' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async reconcileFiles(
    @Body() body: any,
    @Request() req,
  ): Promise<ReconciliationResultDto> {
    const userId = req.user?.userId || 'anonymous';
    return this.reconciliationService.startReconciliation(
      body.bankFileId,
      body.accountingFileId,
      userId,
      body.rules,
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get reconciliation by ID' })
  @ApiResponse({ status: 200, description: 'Reconciliation found', type: ReconciliationResultDto })
  @ApiResponse({ status: 404, description: 'Reconciliation not found' })
  async getReconciliation(@Param('id') id: string): Promise<any> {
    return this.reconciliationService.getReconciliationById(id);
  }

  @Post(':id/regularize')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate regularization entries for reconciliation' })
  @ApiResponse({ status: 200, description: 'Regularization entries generated', type: RegularizationResponseDto })
  async generateRegularization(
    @Param('id') reconciliationId: string,
    @Body() body: RegularizationRequestDto,
    @Request() req,
  ): Promise<RegularizationResponseDto> {
    const userId = req.user?.userId || 'anonymous';
    const result = await this.regularizationService.generateEntriesForReconciliation(
      reconciliationId,
      userId,
    );

    const exportFormat = await this.regularizationService.exportToAccountingFormat(result.entries);

    return {
      reconciliationId,
      entries: result.entries,
      validation: result.validation,
      exportFormat,
      generatedAt: new Date().toISOString(),
    };
  }

  @Get(':id/regularization/export')
  @ApiOperation({ summary: 'Export regularization entries to CSV' })
  async exportRegularization(
    @Param('id') reconciliationId: string,
    @Request() req,
  ) {
    const userId = req.user?.userId || 'anonymous';
    const result = await this.regularizationService.generateEntriesForReconciliation(
      reconciliationId,
      userId,
    );
    const exportData = await this.regularizationService.exportToAccountingFormat(result.entries);
    
    const now = new Date();
    const fileDate = now.toISOString().split('T')[0].replace(/-/g, '');
    const filename = `Ecritures_Regularisation_${fileDate}.csv`;
    
    // Convert to CSV
    const headers = ['Journal', 'N° Écriture', 'Date', 'Compte', 'Libellé Compte', 'Description', 'Débit', 'Crédit', 'Devise', 'N° Pièce'];
    const rows = exportData.map(row => [
      row.journal_code,
      row.entry_number,
      row.entry_date,
      row.account_code,
      row.account_name,
      row.description,
      row.debit.toFixed(3),
      row.credit.toFixed(3),
      row.currency,
      row.piece_number,
    ]);
    
    const csv = [headers, ...rows].map(row => row.join(';')).join('\n');
    
    return {
      success: true,
      filename,
      csv,
    };
  }

  @Post(':id/validate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Validate reconciliation results' })
  async validateReconciliation(
    @Param('id') reconciliationId: string,
    @Body() body: { matchId: string; action: string; accountCode?: string },
    @Request() req,
  ) {
    const userId = req.user?.userId || 'anonymous';
    return this.reconciliationService.validateMatch(
      reconciliationId,
      body.matchId,
      body.action,
      userId,
      body.accountCode,
    );
  }

  @Get(':id/report')
  @ApiOperation({ summary: 'Generate reconciliation report' })
  async generateReport(
    @Param('id') reconciliationId: string,
    @Request() req,
  ) {
    const userId = req.user?.userId || 'anonymous';
    return this.reconciliationService.generateReport(reconciliationId, userId);
  }

  @Get(':id/diagnostic')
  @ApiOperation({ summary: 'Get diagnostic analysis for reconciliation' })
  @ApiResponse({ status: 200, description: 'Diagnostic analysis' })
  async getDiagnostic(
    @Param('id') reconciliationId: string,
  ) {
    return this.reconciliationService.getDiagnostic(reconciliationId);
  }

  @Get()
  @ApiOperation({ summary: 'List all reconciliations' })
  @ApiResponse({ status: 200, description: 'List of reconciliations' })
  async listReconciliations(@Request() req) {
    const userId = req.user?.userId;
    return this.reconciliationService.listReconciliations(userId);
  }
}

@ApiTags('learning')
@Controller('learning')
@UseGuards(JwtAuthGuard)
export class LearningController {
  constructor(private reconciliationService: ReconciliationService) {}

  @Get('stats')
  @ApiOperation({ summary: 'Get AI learning statistics' })
  async getLearningStats() {
    const stats = await this.reconciliationService.getLearningStats();
    return { success: true, data: stats };
  }

  @Get('weights')
  @ApiOperation({ summary: 'Get current learning weights' })
  async getLearningWeights() {
    const stats = await this.reconciliationService.getLearningStats();
    return { 
      success: true, 
      data: {
        layerWeights: stats.layerWeights,
        featureWeights: stats.featureWeights
      }
    };
  }

  @Post('reset')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reset learning weights to defaults' })
  async resetLearning() {
    await this.reconciliationService.resetLearning();
    return { success: true, message: 'Learning weights reset successfully' };
  }

  @Post('feedback')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Record user feedback for learning' })
  async recordFeedback(@Body() body: { matchId: string; isCorrect: boolean; bankTx: any; accountingTx: any; layerUsed: string }) {
    await this.reconciliationService.recordMatchFeedback(
      body.matchId,
      body.isCorrect,
      body.bankTx,
      body.accountingTx,
      body.layerUsed
    );
    return { success: true, message: 'Feedback recorded successfully' };
  }
}