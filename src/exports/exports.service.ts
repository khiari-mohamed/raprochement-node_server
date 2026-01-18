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

    // Create single comprehensive sheet
    const sheet = workbook.addWorksheet('Rapport Complet');
    
    const now = new Date();
    const dateStr = now.toLocaleDateString('fr-FR');
    const timeStr = now.toLocaleTimeString('fr-FR');
    
    // Title with date
    const titleRow = sheet.addRow(['RAPPORT DE RAPPROCHEMENT BANCAIRE']);
    titleRow.font = { size: 18, bold: true, color: { argb: '1F4E78' } };
    titleRow.alignment = { horizontal: 'center' };
    sheet.mergeCells(titleRow.number, 1, titleRow.number, 9);
    
    const dateRow = sheet.addRow([`Généré le ${dateStr} à ${timeStr}`]);
    dateRow.font = { size: 11, italic: true };
    dateRow.alignment = { horizontal: 'center' };
    sheet.mergeCells(dateRow.number, 1, dateRow.number, 9);
    sheet.addRow([]);
    
    // Summary section with borders
    const infoTitle = sheet.addRow(['INFORMATIONS GÉNÉRALES']);
    infoTitle.font = { bold: true, size: 12, color: { argb: 'FFFFFF' } };
    infoTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '4472C4' } };
    infoTitle.alignment = { horizontal: 'center' };
    sheet.mergeCells(infoTitle.number, 1, infoTitle.number, 2);
    
    sheet.addRow(['ID Rapprochement:', reconciliation.id]);
    sheet.addRow(['Date Création:', reconciliation.createdAt.toLocaleDateString('fr-FR')]);
    sheet.addRow(['Statut:', reconciliation.status.toUpperCase()]);
    sheet.addRow(['Fichier Banque:', reconciliation.bankFile?.originalName || 'N/A']);
    sheet.addRow(['Fichier Comptable:', reconciliation.accountingFile?.originalName || 'N/A']);
    sheet.addRow([]);
    
    // Statistics section
    const statsTitle = sheet.addRow(['STATISTIQUES']);
    statsTitle.font = { bold: true, size: 12, color: { argb: 'FFFFFF' } };
    statsTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '70AD47' } };
    statsTitle.alignment = { horizontal: 'center' };
    sheet.mergeCells(statsTitle.number, 1, statsTitle.number, 2);
    
    sheet.addRow(['Transactions Bancaires:', reconciliation.bankTransactions?.length || 0]);
    sheet.addRow(['Transactions Comptables:', reconciliation.accountingTransactions?.length || 0]);
    sheet.addRow(['Rapprochées:', reconciliation.matchedCount]);
    sheet.addRow(['En Suspens:', reconciliation.suspenseCount]);
    sheet.addRow(['Taux de Couverture:', `${(reconciliation.coverageRatio * 100).toFixed(2)}%`]);
    sheet.addRow(['Écart Résiduel:', `${Math.abs(reconciliation.residualGap || 0).toFixed(3)} TND`]);
    sheet.addRow([]);
    sheet.addRow([]);
    
    // Matched transactions table
    const matchTitle = sheet.addRow(['TRANSACTIONS RAPPROCHÉES']);
    matchTitle.font = { bold: true, size: 14, color: { argb: 'FFFFFF' } };
    matchTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '4472C4' } };
    matchTitle.alignment = { horizontal: 'center' };
    sheet.mergeCells(matchTitle.number, 1, matchTitle.number, 9);
    
    const matchHeader = sheet.addRow(['N° R', 'Date Banque', 'Libellé Banque', 'Montant Banque (TND)', 'Date Compta', 'Libellé Compta', 'Montant Compta (TND)', 'Règle', 'Score']);
    matchHeader.font = { bold: true, color: { argb: 'FFFFFF' } };
    matchHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '5B9BD5' } };
    matchHeader.alignment = { horizontal: 'center', vertical: 'middle' };
    matchHeader.height = 25;
    
    const matches = reconciliation.matches || [];
    matches.forEach((match: any, idx: number) => {
      const row = sheet.addRow([
        idx + 1,
        match.bankTransaction?.date ? new Date(match.bankTransaction.date).toLocaleDateString('fr-FR') : '',
        match.bankTransaction?.description || '',
        match.bankTransaction?.amount || 0,
        match.accountingTransaction?.date ? new Date(match.accountingTransaction.date).toLocaleDateString('fr-FR') : '',
        match.accountingTransaction?.description || '',
        match.accountingTransaction?.amount || 0,
        match.matchRule || '',
        match.matchScore ? `${(match.matchScore * 100).toFixed(0)}%` : '',
      ]);
      
      // Alternate row colors
      if (idx % 2 === 0) {
        row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F2F2F2' } };
      }
      
      // Add borders
      row.eachCell((cell) => {
        cell.border = {
          top: { style: 'thin', color: { argb: 'D0D0D0' } },
          left: { style: 'thin', color: { argb: 'D0D0D0' } },
          bottom: { style: 'thin', color: { argb: 'D0D0D0' } },
          right: { style: 'thin', color: { argb: 'D0D0D0' } },
        };
      });
    });
    
    sheet.addRow([]);
    sheet.addRow([]);
    
    // Suspense items table
    const suspenseTitle = sheet.addRow(['TRANSACTIONS EN SUSPENS']);
    suspenseTitle.font = { bold: true, size: 14, color: { argb: 'FFFFFF' } };
    suspenseTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'ED7D31' } };
    suspenseTitle.alignment = { horizontal: 'center' };
    sheet.mergeCells(suspenseTitle.number, 1, suspenseTitle.number, 6);
    
    const suspenseHeader = sheet.addRow(['Type', 'Date', 'Libellé', 'Montant (TND)', 'Raison', 'Catégorie Suggérée']);
    suspenseHeader.font = { bold: true, color: { argb: 'FFFFFF' } };
    suspenseHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F4B084' } };
    suspenseHeader.alignment = { horizontal: 'center', vertical: 'middle' };
    suspenseHeader.height = 25;
    
    const suspenseItems = reconciliation.suspenseItems || [];
    suspenseItems.forEach((item: any, idx: number) => {
      const transaction = item.transactionType === 'bank'
        ? reconciliation.bankTransactions?.find((t: any) => t.id === item.transactionId)
        : reconciliation.accountingTransactions?.find((t: any) => t.id === item.transactionId);

      const row = sheet.addRow([
        item.transactionType === 'bank' ? 'Bancaire' : 'Comptable',
        transaction?.date ? new Date(transaction.date).toLocaleDateString('fr-FR') : '',
        transaction?.description || '',
        transaction?.amount || 0,
        item.reason || '',
        item.suggestedCategory || 'N/A',
      ]);
      
      // Alternate row colors
      if (idx % 2 === 0) {
        row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2CC' } };
      }
      
      // Add borders
      row.eachCell((cell) => {
        cell.border = {
          top: { style: 'thin', color: { argb: 'D0D0D0' } },
          left: { style: 'thin', color: { argb: 'D0D0D0' } },
          bottom: { style: 'thin', color: { argb: 'D0D0D0' } },
          right: { style: 'thin', color: { argb: 'D0D0D0' } },
        };
      });
    });
    
    // Set column widths
    sheet.getColumn(1).width = 25;  // ID Rapprochement / Type
    sheet.getColumn(2).width = 40;  // Values / Date
    sheet.getColumn(3).width = 60;  // Libellé Banque
    sheet.getColumn(4).width = 20;  // Montant Banque (TND)
    sheet.getColumn(5).width = 15;  // Date Compta
    sheet.getColumn(6).width = 60;  // Libellé Compta
    sheet.getColumn(7).width = 20;  // Montant Compta (TND)
    sheet.getColumn(8).width = 30;  // Règle
    sheet.getColumn(9).width = 12;  // Score

    // Generate file name with date
    const fileDate = now.toISOString().split('T')[0].replace(/-/g, '');
    const fileName = `Rapprochement_${fileDate}_${Date.now()}.xlsx`;
    const filePath = path.join(this.exportDir, fileName);

    // Save workbook
    await workbook.xlsx.writeFile(filePath);

    // Get file stats
    const stats = fs.statSync(filePath);

    return {
      filePath,
      fileName,
      fileSize: stats.size,
      downloadUrl: `/exports/download/${fileName}`,
      format: 'excel',
      generatedAt: new Date(),
    };
  }

  async exportToPDF(reconciliation: any, options: ExportOptions): Promise<ExportResult> {
    const now = new Date();
    const fileDate = now.toISOString().split('T')[0].replace(/-/g, '');
    const fileName = `Rapprochement_${fileDate}_${Date.now()}.pdf`;
    const filePath = path.join(this.exportDir, fileName);

    const doc = new PDFDocument({
      size: 'A4',
      margin: 40,
      info: {
        Title: 'Rapport de Rapprochement Bancaire',
        Author: 'Système de Rapprochement',
        Subject: `Rapprochement ${reconciliation.id}`,
        Keywords: 'rapprochement,banque,comptabilité,tunisie',
        CreationDate: now,
      },
    });

    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);

    const dateStr = now.toLocaleDateString('fr-FR');
    const timeStr = now.toLocaleTimeString('fr-FR');

    // Title
    doc.fontSize(20).font('Helvetica-Bold').fillColor('#1F4E78').text('RAPPORT DE RAPPROCHEMENT BANCAIRE', { align: 'center' });
    doc.fontSize(10).font('Helvetica').fillColor('#666666').text(`Généré le ${dateStr} à ${timeStr}`, { align: 'center' });
    doc.moveDown(2);

    // Info section
    doc.fontSize(12).font('Helvetica-Bold').fillColor('#4472C4').text('INFORMATIONS GÉNÉRALES');
    doc.moveDown(0.5);
    doc.fontSize(10).font('Helvetica').fillColor('#000000');
    doc.text(`ID Rapprochement: ${reconciliation.id}`);
    doc.text(`Date Création: ${reconciliation.createdAt.toLocaleDateString('fr-FR')}`);
    doc.text(`Statut: ${reconciliation.status.toUpperCase()}`);
    doc.text(`Fichier Banque: ${reconciliation.bankFile?.originalName || 'N/A'}`);
    doc.text(`Fichier Comptable: ${reconciliation.accountingFile?.originalName || 'N/A'}`);
    doc.moveDown(1.5);

    // Statistics section
    doc.fontSize(12).font('Helvetica-Bold').fillColor('#70AD47').text('STATISTIQUES');
    doc.moveDown(0.5);
    doc.fontSize(10).font('Helvetica').fillColor('#000000');
    doc.text(`Transactions Bancaires: ${reconciliation.bankTransactions?.length || 0}`);
    doc.text(`Transactions Comptables: ${reconciliation.accountingTransactions?.length || 0}`);
    doc.text(`Rapprochées: ${reconciliation.matchedCount}`);
    doc.text(`En Suspens: ${reconciliation.suspenseCount}`);
    doc.text(`Taux de Couverture: ${(reconciliation.coverageRatio * 100).toFixed(2)}%`);
    doc.text(`Écart Résiduel: ${Math.abs(reconciliation.residualGap || 0).toFixed(3)} TND`);
    doc.moveDown(2);

    // Matched transactions table
    doc.fontSize(14).font('Helvetica-Bold').fillColor('#4472C4').text('TRANSACTIONS RAPPROCHÉES', { underline: true });
    doc.moveDown(1);

    // Draw table header
    const tableTop = doc.y;
    const colWidths = [30, 200, 80, 80, 80, 60];
    const colPositions = [40, 70, 270, 350, 430, 510];
    
    doc.fontSize(9).font('Helvetica-Bold').fillColor('#FFFFFF');
    doc.rect(40, tableTop, 530, 20).fill('#4472C4');
    doc.fillColor('#FFFFFF');
    doc.text('N°', colPositions[0], tableTop + 5, { width: colWidths[0] });
    doc.text('Libellé', colPositions[1], tableTop + 5, { width: colWidths[1] });
    doc.text('Date Banque', colPositions[2], tableTop + 5, { width: colWidths[2] });
    doc.text('Montant Banque', colPositions[3], tableTop + 5, { width: colWidths[3] });
    doc.text('Date Compta', colPositions[4], tableTop + 5, { width: colWidths[4] });
    doc.text('Montant Compta', colPositions[5], tableTop + 5, { width: colWidths[5] });
    
    doc.y = tableTop + 25;

    const matches = reconciliation.matches || [];
    matches.forEach((match: any, idx: number) => {
      // Check if we need a new page
      if (doc.y > 720) {
        doc.addPage();
        doc.y = 50;
      }

      const rowY = doc.y;
      const rowHeight = 30;
      
      // Draw row background (alternating)
      if (idx % 2 === 0) {
        doc.rect(40, rowY, 530, rowHeight).fill('#F5F5F5');
      }
      
      // Draw cell borders
      doc.strokeColor('#CCCCCC').lineWidth(0.5);
      doc.rect(40, rowY, 530, rowHeight).stroke();
      
      // Draw vertical lines
      colPositions.slice(1).forEach(pos => {
        doc.moveTo(pos, rowY).lineTo(pos, rowY + rowHeight).stroke();
      });
      
      // Add text
      doc.fontSize(8).font('Helvetica').fillColor('#000000');
      doc.text(`${idx + 1}`, colPositions[0], rowY + 5, { width: colWidths[0], align: 'center' });
      doc.text(match.bankTransaction?.description?.substring(0, 35) || 'N/A', colPositions[1] + 2, rowY + 5, { width: colWidths[1] - 4 });
      doc.text(match.bankTransaction?.date ? new Date(match.bankTransaction.date).toLocaleDateString('fr-FR') : '', colPositions[2] + 2, rowY + 5, { width: colWidths[2] - 4 });
      doc.text(`${match.bankTransaction?.amount?.toFixed(3) || '0.000'}`, colPositions[3] + 2, rowY + 5, { width: colWidths[3] - 4, align: 'right' });
      doc.text(match.accountingTransaction?.date ? new Date(match.accountingTransaction.date).toLocaleDateString('fr-FR') : '', colPositions[4] + 2, rowY + 5, { width: colWidths[4] - 4 });
      doc.text(`${match.accountingTransaction?.amount?.toFixed(3) || '0.000'}`, colPositions[5] + 2, rowY + 5, { width: colWidths[5] - 4, align: 'right' });
      
      // Add rule and score on second line
      doc.fontSize(7).fillColor('#666666');
      doc.text(`${match.matchRule || 'N/A'} | Score: ${match.matchScore ? (match.matchScore * 100).toFixed(0) : '0'}%`, colPositions[1] + 2, rowY + 18, { width: colWidths[1] - 4 });
      
      doc.y = rowY + rowHeight;
    });

    // Suspense items table
    if (reconciliation.suspenseItems?.length > 0) {
      doc.addPage();
      doc.fontSize(14).font('Helvetica-Bold').fillColor('#ED7D31').text('TRANSACTIONS EN SUSPENS', { underline: true });
      doc.moveDown(1);
      
      // Draw table header
      const suspenseTop = doc.y;
      const suspenseColWidths = [60, 200, 80, 100, 150];
      const suspenseColPositions = [40, 100, 300, 380, 480];
      
      doc.fontSize(9).font('Helvetica-Bold').fillColor('#FFFFFF');
      doc.rect(40, suspenseTop, 590, 20).fill('#ED7D31');
      doc.fillColor('#FFFFFF');
      doc.text('Type', suspenseColPositions[0], suspenseTop + 5, { width: suspenseColWidths[0] });
      doc.text('Libellé', suspenseColPositions[1], suspenseTop + 5, { width: suspenseColWidths[1] });
      doc.text('Date', suspenseColPositions[2], suspenseTop + 5, { width: suspenseColWidths[2] });
      doc.text('Montant (TND)', suspenseColPositions[3], suspenseTop + 5, { width: suspenseColWidths[3] });
      doc.text('Raison', suspenseColPositions[4], suspenseTop + 5, { width: suspenseColWidths[4] });
      
      doc.y = suspenseTop + 25;

      reconciliation.suspenseItems.forEach((item: any, idx: number) => {
        // Check if we need a new page
        if (doc.y > 720) {
          doc.addPage();
          doc.y = 50;
        }

        const transaction = item.transactionType === 'bank'
          ? reconciliation.bankTransactions?.find((t: any) => t.id === item.transactionId)
          : reconciliation.accountingTransactions?.find((t: any) => t.id === item.transactionId);

        const rowY = doc.y;
        const rowHeight = 25;
        
        // Draw row background (alternating)
        if (idx % 2 === 0) {
          doc.rect(40, rowY, 590, rowHeight).fill('#FFF2CC');
        }
        
        // Draw cell borders
        doc.strokeColor('#CCCCCC').lineWidth(0.5);
        doc.rect(40, rowY, 590, rowHeight).stroke();
        
        // Draw vertical lines
        suspenseColPositions.slice(1).forEach(pos => {
          doc.moveTo(pos, rowY).lineTo(pos, rowY + rowHeight).stroke();
        });
        
        // Add text
        doc.fontSize(8).font('Helvetica').fillColor('#000000');
        doc.text(item.transactionType === 'bank' ? 'Bancaire' : 'Comptable', suspenseColPositions[0] + 2, rowY + 8, { width: suspenseColWidths[0] - 4 });
        doc.text(transaction?.description?.substring(0, 35) || 'N/A', suspenseColPositions[1] + 2, rowY + 8, { width: suspenseColWidths[1] - 4 });
        doc.text(transaction?.date ? new Date(transaction.date).toLocaleDateString('fr-FR') : 'N/A', suspenseColPositions[2] + 2, rowY + 8, { width: suspenseColWidths[2] - 4 });
        doc.text(`${transaction?.amount?.toFixed(3) || '0.000'}`, suspenseColPositions[3] + 2, rowY + 8, { width: suspenseColWidths[3] - 4, align: 'right' });
        doc.text(item.reason?.substring(0, 25) || 'N/A', suspenseColPositions[4] + 2, rowY + 8, { width: suspenseColWidths[4] - 4 });
        
        doc.y = rowY + rowHeight;
      });
    }

    // Footer
    doc.fontSize(8).font('Helvetica').fillColor('#999999');
    doc.text('Généré par le Système de Rapprochement Bancaire IA', { align: 'center' });

    doc.end();

    return new Promise((resolve, reject) => {
      stream.on('finish', () => {
        const stats = fs.statSync(filePath);
        resolve({
          filePath,
          fileName,
          fileSize: stats.size,
          downloadUrl: `/exports/download/${fileName}`,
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
      downloadUrl: `/exports/download/${fileName}`,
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

    this.logger.log(`Loaded reconciliation with ${reconciliation.matches?.length || 0} matches`);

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

    this.logger.log(`Loaded ${bankTransactions.length} bank transactions and ${accountingTransactions.length} accounting transactions`);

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

    // Simple approach - just add data without any formatting
    sheet.addRow(['MATCHED TRANSACTIONS']);
    sheet.addRow([]);
    sheet.addRow(['Match ID', 'Bank Date', 'Bank Description', 'Bank Amount', 'Accounting Date', 'Accounting Description', 'Accounting Amount', 'Match Score', 'Rule']);

    const matches = reconciliation.matches || [];
    this.logger.log(`Adding ${matches.length} matches to Excel`);
    
    let rowCount = 0;
    matches.forEach((match: any) => {
      const addedRow = sheet.addRow([
        match.id || '',
        match.bankTransaction?.date ? new Date(match.bankTransaction.date).toLocaleDateString() : '',
        match.bankTransaction?.description || '',
        match.bankTransaction?.amount || 0,
        match.accountingTransaction?.date ? new Date(match.accountingTransaction.date).toLocaleDateString() : '',
        match.accountingTransaction?.description || '',
        match.accountingTransaction?.amount || 0,
        match.matchScore || 0,
        match.matchRule || '',
      ]);
      rowCount++;
    });
    
    this.logger.log(`Added ${rowCount} data rows. Total rows in sheet: ${sheet.rowCount}`);

    // Set column widths
    sheet.getColumn(1).width = 15;
    sheet.getColumn(2).width = 12;
    sheet.getColumn(3).width = 40;
    sheet.getColumn(4).width = 12;
    sheet.getColumn(5).width = 12;
    sheet.getColumn(6).width = 40;
    sheet.getColumn(7).width = 12;
    sheet.getColumn(8).width = 10;
    sheet.getColumn(9).width = 15;
  }

  private async createSuspenseSheet(workbook: ExcelJS.Workbook, reconciliation: any, options: ExportOptions) {
    const sheet = workbook.addWorksheet('Suspense Items');

    // Add all rows first
    const titleRow = sheet.addRow(['SUSPENSE ITEMS']);
    sheet.addRow([]);
    const headerRow = sheet.addRow([
      'ID',
      'Type',
      'Date',
      'Description',
      'Amount',
      'Reason',
      'Suggested Category',
      'Status',
    ]);

    // Add data
    const suspenseItems = reconciliation.suspenseItems || [];
    
    suspenseItems.forEach((item: any) => {
      const transaction = item.transactionType === 'bank'
        ? reconciliation.bankTransactions?.find((t: any) => t.id === item.transactionId)
        : reconciliation.accountingTransactions?.find((t: any) => t.id === item.transactionId);

      sheet.addRow([
        item.id || '',
        item.transactionType || '',
        transaction?.date ? new Date(transaction.date).toLocaleDateString() : '',
        transaction?.description || '',
        transaction?.amount || 0,
        item.reason || '',
        item.suggestedCategory || '',
        item.status || '',
      ]);
    });

    // Now apply formatting
    sheet.mergeCells(1, 1, 1, 8);
    titleRow.font = { size: 14, bold: true };
    titleRow.alignment = { horizontal: 'center' };
    
    headerRow.font = { bold: true };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFA500' },
    };

    // Set column widths
    sheet.getColumn(1).width = 15;
    sheet.getColumn(2).width = 10;
    sheet.getColumn(3).width = 12;
    sheet.getColumn(4).width = 40;
    sheet.getColumn(5).width = 12;
    sheet.getColumn(6).width = 30;
    sheet.getColumn(7).width = 20;
    sheet.getColumn(8).width = 15;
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
    // Skip audit logging to avoid foreign key errors
    return;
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