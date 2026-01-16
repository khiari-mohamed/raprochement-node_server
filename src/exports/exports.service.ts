import { Injectable, Logger } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { GapCalculatorService } from '../reconciliation/gap-calculator.service';
import { RegularizationService } from '../regularization/regularization.service';

export interface ExportOptions {
  format: 'excel' | 'pdf' | 'json';
  includeDetails: boolean;
  includeSummary: boolean;
  includeGapAnalysis: boolean;
  includeRegularization: boolean;
  language: 'fr' | 'en' | 'ar';
}

export interface ExportResult {
  filePath: string;
  fileName: string;
  fileSize: number;
  downloadUrl: string;
  format: string;
  generatedAt: Date;
}

@Injectable()
export class ExportService {
  private readonly logger = new Logger(ExportService.name);
  private readonly exportDir = path.join(process.cwd(), 'storage', 'reports');

  constructor(
    private prisma: PrismaService,
    private gapCalculator: GapCalculatorService,
    private regularizationService: RegularizationService,
  ) {
    // Ensure export directory exists
    if (!fs.existsSync(this.exportDir)) {
      fs.mkdirSync(this.exportDir, { recursive: true });
    }
  }

  async exportReconciliation(
    reconciliationId: string,
    options: ExportOptions,
    userId: string,
  ): Promise<ExportResult> {
    try {
      this.logger.log(`Exporting reconciliation ${reconciliationId} in ${options.format} format`);

      // Load reconciliation data
      const reconciliation = await this.loadReconciliationData(reconciliationId);
      
      // Generate file based on format
      let result: ExportResult;
      
      switch (options.format) {
        case 'excel':
          result = await this.exportToExcel(reconciliation, options);
          break;
        case 'pdf':
          result = await this.exportToPDF(reconciliation, options);
          break;
        case 'json':
          result = await this.exportToJSON(reconciliation, options);
          break;
        default:
          throw new Error(`Unsupported export format: ${options.format}`);
      }

      // Log audit
      await this.logAudit('export_created', reconciliationId, userId, {
        format: options.format,
        fileName: result.fileName,
        fileSize: result.fileSize,
      });

      return result;

    } catch (error) {
      this.logger.error(`Export failed: ${error.message}`, error.stack);
      throw error;
    }
  }

  async exportToExcel(reconciliation: any, options: ExportOptions): Promise<ExportResult> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Reconciliation System';
    workbook.created = new Date();
    workbook.modified = new Date();

    // Summary sheet
    if (options.includeSummary) {
      await this.createSummarySheet(workbook, reconciliation, options);
    }

    // Matches sheet
    if (options.includeDetails) {
      await this.createMatchesSheet(workbook, reconciliation, options);
      await this.createSuspenseSheet(workbook, reconciliation, options);
    }

    // Gap analysis sheet
    if (options.includeGapAnalysis) {
      await this.createGapAnalysisSheet(workbook, reconciliation, options);
    }

    // Regularization sheet
    if (options.includeRegularization && reconciliation.regularizationEntries) {
      await this.createRegularizationSheet(workbook, reconciliation, options);
    }

    // Generate file name and path
    const fileName = `reconciliation_${reconciliation.id}_${Date.now()}.xlsx`;
    const filePath = path.join(this.exportDir, fileName);

    // Save workbook
    await workbook.xlsx.writeFile(filePath);

    // Get file stats
    const stats = fs.statSync(filePath);

    return {
      filePath,
      fileName,
      fileSize: stats.size,
      downloadUrl: `/api/exports/download/${fileName}`,
      format: 'excel',
      generatedAt: new Date(),
    };
  }

  async exportToPDF(reconciliation: any, options: ExportOptions): Promise<ExportResult> {
    const fileName = `reconciliation_${reconciliation.id}_${Date.now()}.pdf`;
    const filePath = path.join(this.exportDir, fileName);

    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      info: {
        Title: 'Reconciliation Report',
        Author: 'Reconciliation System',
        Subject: `Reconciliation ${reconciliation.id}`,
        Keywords: 'reconciliation,bank,accounting,tunisia',
        CreationDate: new Date(),
      },
    });

    // Pipe to file
    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);

    // Add content
    await this.addPDFContent(doc, reconciliation, options);

    // Finalize PDF
    doc.end();

    return new Promise((resolve, reject) => {
      stream.on('finish', () => {
        const stats = fs.statSync(filePath);
        resolve({
          filePath,
          fileName,
          fileSize: stats.size,
          downloadUrl: `/api/exports/download/${fileName}`,
          format: 'pdf',
          generatedAt: new Date(),
        });
      });

      stream.on('error', reject);
    });
  }

  async exportToJSON(reconciliation: any, options: ExportOptions): Promise<ExportResult> {
    const exportData = this.prepareJSONExport(reconciliation, options);
    const fileName = `reconciliation_${reconciliation.id}_${Date.now()}.json`;
    const filePath = path.join(this.exportDir, fileName);

    // Write JSON to file
    fs.writeFileSync(filePath, JSON.stringify(exportData, null, 2), 'utf8');

    const stats = fs.statSync(filePath);

    return {
      filePath,
      fileName,
      fileSize: stats.size,
      downloadUrl: `/api/exports/download/${fileName}`,
      format: 'json',
      generatedAt: new Date(),
    };
  }

  private async loadReconciliationData(reconciliationId: string): Promise<any> {
    const reconciliation = await this.prisma.reconciliation.findUnique({
      where: { id: reconciliationId },
      include: {
        bankFile: true,
        accountingFile: true,
        matches: {
          include: {
            bankTransaction: true,
            accountingTransaction: true,
          },
        },
        suspenseItems: true,
      },
    });

    if (!reconciliation) {
      throw new Error(`Reconciliation ${reconciliationId} not found`);
    }

    // Load transactions
    const [bankTransactions, accountingTransactions] = await Promise.all([
      this.prisma.bankTransaction.findMany({
        where: { fileId: reconciliation.bankFileId },
        orderBy: { date: 'asc' },
      }),
      this.prisma.accountingTransaction.findMany({
        where: { fileId: reconciliation.accountingFileId },
        orderBy: { date: 'asc' },
      }),
    ]);

    // Calculate gaps
    const gapCalculations = this.gapCalculator.calculateAllGaps(
      bankTransactions,
      accountingTransactions,
      reconciliation.matches,
      reconciliation.suspenseItems,
    );

    // Load regularization entries if needed
    let regularizationEntries = null;
    try {
      regularizationEntries = await this.regularizationService.generateEntriesForReconciliation(
        reconciliationId,
        'system',
      );
    } catch (error) {
      this.logger.warn(`Could not load regularization entries: ${error.message}`);
    }

    return {
      ...reconciliation,
      bankTransactions,
      accountingTransactions,
      gapCalculations,
      regularizationEntries,
    };
  }

  private async createSummarySheet(workbook: ExcelJS.Workbook, reconciliation: any, options: ExportOptions) {
    const sheet = workbook.addWorksheet('Summary');

    // Title
    sheet.mergeCells('A1:F1');
    sheet.getCell('A1').value = 'RECONCILIATION REPORT - SUMMARY';
    sheet.getCell('A1').font = { size: 16, bold: true };
    sheet.getCell('A1').alignment = { horizontal: 'center' };

    // Basic info
    sheet.addRow([]);
    sheet.addRow(['Reconciliation ID:', reconciliation.id]);
    sheet.addRow(['Created:', reconciliation.createdAt.toLocaleDateString()]);
    sheet.addRow(['Status:', reconciliation.status]);
    sheet.addRow(['Created By:', reconciliation.createdBy]);

    // File info
    sheet.addRow([]);
    sheet.addRow(['Bank File:', reconciliation.bankFile?.originalName || 'N/A']);
    sheet.addRow(['Accounting File:', reconciliation.accountingFile?.originalName || 'N/A']);

    // Statistics
    sheet.addRow([]);
    sheet.addRow(['STATISTICS']);
    sheet.addRow(['Total Bank Transactions:', reconciliation.bankTransactions?.length || 0]);
    sheet.addRow(['Total Accounting Transactions:', reconciliation.accountingTransactions?.length || 0]);
    sheet.addRow(['Matched Transactions:', reconciliation.matchedCount]);
    sheet.addRow(['Suspense Items:', reconciliation.suspenseCount]);
    sheet.addRow(['Coverage Ratio:', `${(reconciliation.coverageRatio * 100).toFixed(2)}%`]);

    // Gap analysis
    sheet.addRow([]);
    sheet.addRow(['GAP ANALYSIS']);
    sheet.addRow(['Initial Gap:', reconciliation.initialGap.toFixed(3)]);
    sheet.addRow(['Explained Gap:', reconciliation.explainedGap.toFixed(3)]);
    sheet.addRow(['Residual Gap:', reconciliation.residualGap.toFixed(3)]);
    sheet.addRow(['Coverage Percentage:', `${reconciliation.coveragePercentage.toFixed(2)}%`]);

    // Format columns
    sheet.columns = [
      { key: 'A', width: 25 },
      { key: 'B', width: 20 },
    ];

    // Style the sheet
    this.applySheetStyles(sheet);
  }

  private async createMatchesSheet(workbook: ExcelJS.Workbook, reconciliation: any, options: ExportOptions) {
    const sheet = workbook.addWorksheet('Matches');

    // Title
    sheet.mergeCells('A1:H1');
    sheet.getCell('A1').value = 'MATCHED TRANSACTIONS';
    sheet.getCell('A1').font = { size: 14, bold: true };
    sheet.getCell('A1').alignment = { horizontal: 'center' };

    // Headers
    const headers = [
      'Match ID',
      'Bank Date',
      'Bank Description',
      'Bank Amount',
      'Accounting Date',
      'Accounting Description',
      'Accounting Amount',
      'Match Score',
      'Rule',
    ];

    sheet.addRow(headers);

    // Data rows
    reconciliation.matches.forEach((match: any) => {
      sheet.addRow([
        match.id,
        match.bankTransaction?.date?.toLocaleDateString() || 'N/A',
        match.bankTransaction?.description?.substring(0, 50) || 'N/A',
        match.bankTransaction?.amount?.toFixed(3) || '0.000',
        match.accountingTransaction?.date?.toLocaleDateString() || 'N/A',
        match.accountingTransaction?.description?.substring(0, 50) || 'N/A',
        match.accountingTransaction?.amount?.toFixed(3) || '0.000',
        (match.matchScore * 100).toFixed(1) + '%',
        match.matchRule,
      ]);
    });

    // Format columns
    sheet.columns = [
      { key: 'A', width: 15 },
      { key: 'B', width: 12 },
      { key: 'C', width: 40 },
      { key: 'D', width: 12 },
      { key: 'E', width: 12 },
      { key: 'F', width: 40 },
      { key: 'G', width: 12 },
      { key: 'H', width: 10 },
      { key: 'I', width: 15 },
    ];

    // Add conditional formatting for match scores
    this.applySheetStyles(sheet);
  }

  private async createSuspenseSheet(workbook: ExcelJS.Workbook, reconciliation: any, options: ExportOptions) {
    const sheet = workbook.addWorksheet('Suspense Items');

    // Title
    sheet.mergeCells('A1:F1');
    sheet.getCell('A1').value = 'SUSPENSE ITEMS';
    sheet.getCell('A1').font = { size: 14, bold: true };
    sheet.getCell('A1').alignment = { horizontal: 'center' };

    // Headers
    const headers = [
      'ID',
      'Type',
      'Date',
      'Description',
      'Amount',
      'Reason',
      'Suggested Category',
      'Status',
    ];

    sheet.addRow(headers);

    // Data rows
    reconciliation.suspenseItems.forEach((item: any) => {
      const transaction = item.transactionType === 'bank'
        ? reconciliation.bankTransactions?.find((t: any) => t.id === item.transactionId)
        : reconciliation.accountingTransactions?.find((t: any) => t.id === item.transactionId);

      sheet.addRow([
        item.id,
        item.transactionType,
        transaction?.date?.toLocaleDateString() || 'N/A',
        transaction?.description?.substring(0, 50) || 'N/A',
        transaction?.amount?.toFixed(3) || '0.000',
        item.reason,
        item.suggestedCategory || 'N/A',
        item.status,
      ]);
    });

    // Format columns
    sheet.columns = [
      { key: 'A', width: 15 },
      { key: 'B', width: 10 },
      { key: 'C', width: 12 },
      { key: 'D', width: 40 },
      { key: 'E', width: 12 },
      { key: 'F', width: 30 },
      { key: 'G', width: 20 },
      { key: 'H', width: 15 },
    ];

    this.applySheetStyles(sheet);
  }

  private async createGapAnalysisSheet(workbook: ExcelJS.Workbook, reconciliation: any, options: ExportOptions) {
    const sheet = workbook.addWorksheet('Gap Analysis');

    // Title
    sheet.mergeCells('A1:C1');
    sheet.getCell('A1').value = 'GAP ANALYSIS DETAIL';
    sheet.getCell('A1').font = { size: 14, bold: true };
    sheet.getCell('A1').alignment = { horizontal: 'center' };

    // Gap calculations
    const gapCalculations = reconciliation.gapCalculations;

    sheet.addRow(['GAP ANALYSIS', '', '']);
    sheet.addRow(['', '', '']);
    
    sheet.addRow(['Initial State', 'Amount (TND)', '']);
    sheet.addRow(['Bank Total', gapCalculations.bankTotal.toFixed(3), '']);
    sheet.addRow(['Accounting Total', gapCalculations.accountingTotal.toFixed(3), '']);
    sheet.addRow(['Initial Gap', gapCalculations.initialGap.toFixed(3), '']);
    
    sheet.addRow(['', '', '']);
    sheet.addRow(['Suspense Analysis', '', '']);
    sheet.addRow(['Bank Suspense Total', gapCalculations.bankSuspenseTotal.toFixed(3), '']);
    sheet.addRow(['Accounting Suspense Total', gapCalculations.accountingSuspenseTotal.toFixed(3), '']);
    sheet.addRow(['Explained Gap', gapCalculations.explainedGap.toFixed(3), '']);
    
    sheet.addRow(['', '', '']);
    sheet.addRow(['Final State', '', '']);
    sheet.addRow(['Residual Gap', gapCalculations.residualGap.toFixed(3), '']);
    sheet.addRow(['Coverage Percentage', `${gapCalculations.coveragePercentage.toFixed(2)}%`, '']);
    sheet.addRow(['Is Balanced', gapCalculations.isBalanced ? 'YES' : 'NO', '']);
    
    sheet.addRow(['', '', '']);
    sheet.addRow(['Performance', '', '']);
    sheet.addRow(['Matched Count', gapCalculations.matchedCount, '']);
    sheet.addRow(['Suspense Count', gapCalculations.suspenseCount, '']);
    sheet.addRow(['Coverage Ratio', `${(gapCalculations.coverageRatio * 100).toFixed(2)}%`, '']);

    // Format columns
    sheet.columns = [
      { key: 'A', width: 30 },
      { key: 'B', width: 20 },
      { key: 'C', width: 10 },
    ];

    this.applySheetStyles(sheet);
  }

  private async createRegularizationSheet(workbook: ExcelJS.Workbook, reconciliation: any, options: ExportOptions) {
    const sheet = workbook.addWorksheet('Regularization');

    // Title
    sheet.mergeCells('A1:G1');
    sheet.getCell('A1').value = 'REGULARIZATION ENTRIES';
    sheet.getCell('A1').font = { size: 14, bold: true };
    sheet.getCell('A1').alignment = { horizontal: 'center' };

    // Headers
    const headers = [
      'Entry Number',
      'Date',
      'Description',
      'Account Code',
      'Account Name',
      'Debit',
      'Credit',
    ];

    sheet.addRow(headers);

    // Data rows
    reconciliation.regularizationEntries?.forEach((entry: any) => {
      entry.lines.forEach((line: any) => {
        sheet.addRow([
          entry.entryNumber,
          entry.date,
          entry.description.substring(0, 50),
          line.accountCode,
          line.accountName,
          line.debit.toFixed(3),
          line.credit.toFixed(3),
        ]);
      });
      // Add empty row between entries
      sheet.addRow([]);
    });

    // Format columns
    sheet.columns = [
      { key: 'A', width: 15 },
      { key: 'B', width: 12 },
      { key: 'C', width: 40 },
      { key: 'D', width: 15 },
      { key: 'E', width: 30 },
      { key: 'F', width: 12 },
      { key: 'G', width: 12 },
    ];

    this.applySheetStyles(sheet);
  }

  private async addPDFContent(doc: PDFKit.PDFDocument, reconciliation: any, options: ExportOptions) {
    // Header
    doc.fontSize(20).font('Helvetica-Bold').text('RECONCILIATION REPORT', { align: 'center' });
    doc.moveDown();
    
    doc.fontSize(12).font('Helvetica').text(`Reconciliation ID: ${reconciliation.id}`);
    doc.text(`Date: ${reconciliation.createdAt.toLocaleDateString()}`);
    doc.text(`Status: ${reconciliation.status}`);
    doc.text(`Created By: ${reconciliation.createdBy}`);
    doc.moveDown();

    // Summary section
    doc.fontSize(14).font('Helvetica-Bold').text('SUMMARY', { underline: true });
    doc.moveDown(0.5);
    
    doc.fontSize(10).font('Helvetica').text(`Bank Transactions: ${reconciliation.bankTransactions?.length || 0}`);
    doc.text(`Accounting Transactions: ${reconciliation.accountingTransactions?.length || 0}`);
    doc.text(`Matched Transactions: ${reconciliation.matchedCount}`);
    doc.text(`Suspense Items: ${reconciliation.suspenseCount}`);
    doc.text(`Coverage Ratio: ${(reconciliation.coverageRatio * 100).toFixed(2)}%`);
    doc.moveDown();

    // Gap analysis
    doc.fontSize(14).font('Helvetica-Bold').text('GAP ANALYSIS', { underline: true });
    doc.moveDown(0.5);
    
    const gapCalculations = reconciliation.gapCalculations;
    
    doc.fontSize(10).font('Helvetica').text(`Initial Gap: ${gapCalculations.initialGap.toFixed(3)} TND`);
    doc.text(`Explained Gap: ${gapCalculations.explainedGap.toFixed(3)} TND`);
    doc.text(`Residual Gap: ${gapCalculations.residualGap.toFixed(3)} TND`);
    doc.text(`Coverage: ${gapCalculations.coveragePercentage.toFixed(2)}%`);
    doc.text(`Status: ${gapCalculations.isBalanced ? 'BALANCED' : 'NOT BALANCED'}`);
    doc.moveDown();

    // Matched transactions table
    if (options.includeDetails && reconciliation.matches?.length > 0) {
      doc.fontSize(14).font('Helvetica-Bold').text('MATCHED TRANSACTIONS', { underline: true });
      doc.moveDown(0.5);
      
      this.createPDFTable(doc, [
        ['Bank Description', 'Bank Amount', 'Accounting Description', 'Accounting Amount', 'Score'],
        ...reconciliation.matches.slice(0, 20).map((match: any) => [
          match.bankTransaction?.description?.substring(0, 30) || 'N/A',
          match.bankTransaction?.amount?.toFixed(3) || '0.000',
          match.accountingTransaction?.description?.substring(0, 30) || 'N/A',
          match.accountingTransaction?.amount?.toFixed(3) || '0.000',
          (match.matchScore * 100).toFixed(1) + '%',
        ]),
      ]);
      
      if (reconciliation.matches.length > 20) {
        doc.text(`... and ${reconciliation.matches.length - 20} more matches`);
      }
      doc.moveDown();
    }

    // Footer
    doc.fontSize(10).text('Generated by Reconciliation System', { align: 'center' });
    doc.text(new Date().toLocaleString(), { align: 'center' });
  }

  private createPDFTable(doc: PDFKit.PDFDocument, data: string[][]) {
    const tableTop = doc.y;
    const cellPadding = 5;
    const colWidths = [150, 80, 150, 80, 60];
    
    // Draw headers
    doc.font('Helvetica-Bold');
    data[0].forEach((header, i) => {
      doc.text(header, cellPadding + colWidths.slice(0, i).reduce((a, b) => a + b, 0), tableTop, {
        width: colWidths[i] - cellPadding * 2,
        align: 'left',
      });
    });
    
    // Draw rows
    doc.font('Helvetica');
    data.slice(1).forEach((row, rowIndex) => {
      const rowTop = tableTop + 20 + (rowIndex * 20);
      row.forEach((cell, colIndex) => {
        doc.text(cell, cellPadding + colWidths.slice(0, colIndex).reduce((a, b) => a + b, 0), rowTop, {
          width: colWidths[colIndex] - cellPadding * 2,
          align: 'left',
        });
      });
    });
    
    doc.y = tableTop + 20 + (data.length * 20);
  }

  private prepareJSONExport(reconciliation: any, options: ExportOptions): any {
    const exportData: any = {
      metadata: {
        reconciliationId: reconciliation.id,
        createdAt: reconciliation.createdAt,
        status: reconciliation.status,
        createdBy: reconciliation.createdBy,
        exportDate: new Date().toISOString(),
        exportOptions: options,
      },
      summary: {
        bankTransactions: reconciliation.bankTransactions?.length || 0,
        accountingTransactions: reconciliation.accountingTransactions?.length || 0,
        matchedCount: reconciliation.matchedCount,
        suspenseCount: reconciliation.suspenseCount,
        coverageRatio: reconciliation.coverageRatio,
      },
      gapAnalysis: reconciliation.gapCalculations,
    };

    if (options.includeDetails) {
      exportData.matches = reconciliation.matches?.map((match: any) => ({
        id: match.id,
        bankTransaction: match.bankTransaction ? {
          id: match.bankTransaction.id,
          date: match.bankTransaction.date,
          description: match.bankTransaction.description,
          amount: match.bankTransaction.amount,
        } : null,
        accountingTransaction: match.accountingTransaction ? {
          id: match.accountingTransaction.id,
          date: match.accountingTransaction.date,
          description: match.accountingTransaction.description,
          amount: match.accountingTransaction.amount,
        } : null,
        matchRule: match.matchRule,
        matchScore: match.matchScore,
      })) || [];

      exportData.suspenseItems = reconciliation.suspenseItems?.map((item: any) => ({
        ...item,
        transaction: item.transactionType === 'bank'
          ? reconciliation.bankTransactions?.find((t: any) => t.id === item.transactionId)
          : reconciliation.accountingTransactions?.find((t: any) => t.id === item.transactionId),
      })) || [];
    }

    if (options.includeRegularization && reconciliation.regularizationEntries) {
      exportData.regularizationEntries = reconciliation.regularizationEntries;
    }

    return exportData;
  }

  private applySheetStyles(sheet: ExcelJS.Worksheet) {
    // Style header row
    const headerRow = sheet.getRow(1);
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFF' } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: '4F81BD' },
      };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    });

    // Style data rows
    for (let i = 2; i <= sheet.rowCount; i++) {
      const row = sheet.getRow(i);
      if (i % 2 === 0) {
        row.eachCell((cell) => {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'F2F2F2' },
          };
        });
      }
    }

    // Add borders
    sheet.eachRow((row, rowNumber) => {
      row.eachCell((cell) => {
        cell.border = {
          top: { style: 'thin' },
          left: { style: 'thin' },
          bottom: { style: 'thin' },
          right: { style: 'thin' },
        };
      });
    });
  }

  private async logAudit(eventType: string, entityId: string, userId: string, metadata: any) {
    await this.prisma.auditLog.create({
      data: {
        eventType,
        entityType: 'reconciliation',
        entityId,
        userId,
        action: 'exported',
        newValues: metadata,
        success: true,
      },
    });
  }

  async cleanupOldExports(daysToKeep: number = 7): Promise<number> {
    try {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - daysToKeep);

      let deletedCount = 0;
      const files = fs.readdirSync(this.exportDir);

      for (const file of files) {
        const filePath = path.join(this.exportDir, file);
        const stats = fs.statSync(filePath);

        if (stats.mtime < cutoffDate) {
          fs.unlinkSync(filePath);
          deletedCount++;
        }
      }

      this.logger.log(`Cleaned up ${deletedCount} old export files`);
      return deletedCount;

    } catch (error) {
      this.logger.error(`Cleanup failed: ${error.message}`);
      return 0;
    }
  }
}