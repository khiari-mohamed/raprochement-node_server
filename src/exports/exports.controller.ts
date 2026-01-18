import {
  Controller,
  Post,
  Get,
  Param,
  Body,
  Res,
  UseGuards,
  Request,
  HttpCode,
  HttpStatus,
  Query,
} from '@nestjs/common';
import { Response } from 'express';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ExportService, ExportOptions, ExportResult } from './exports.service';
import * as fs from 'fs';
import * as path from 'path';

@ApiTags('exports')
@ApiBearerAuth()
@Controller('exports')
export class ExportsController {
  constructor(private exportService: ExportService) {}

  @Post('reconciliation/:id')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Export reconciliation report' })
  @ApiResponse({ status: 201, description: 'Export created successfully' })
  @ApiResponse({ status: 404, description: 'Reconciliation not found' })
  async exportReconciliation(
    @Param('id') reconciliationId: string,
    @Body() options: ExportOptions,
    @Request() req,
  ): Promise<ExportResult> {
    return this.exportService.exportReconciliation(reconciliationId, options, req.user.userId);
  }

  @Get('download/:filename')
  @ApiOperation({ summary: 'Download exported file' })
  @ApiResponse({ status: 200, description: 'File downloaded successfully' })
  @ApiResponse({ status: 404, description: 'File not found' })
  async downloadExport(
    @Param('filename') filename: string,
    @Res() res: Response,
  ) {
    const filePath = path.join(process.cwd(), 'storage', 'reports', filename);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ message: 'File not found' });
    }

    // Set headers for file download
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    // Stream the file
    const fileStream = fs.createReadStream(filePath);
    fileStream.pipe(res);
  }

  @Get('list')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'List available exports' })
  @ApiQuery({ name: 'days', required: false, description: 'Number of days to look back' })
  async listExports(@Query('days') days: string = '7') {
    const exportDir = path.join(process.cwd(), 'storage', 'reports');
    
    if (!fs.existsSync(exportDir)) {
      return [];
    }

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - parseInt(days, 10));

    const files = fs.readdirSync(exportDir)
      .map(file => {
        const filePath = path.join(exportDir, file);
        const stats = fs.statSync(filePath);
        
        return {
          name: file,
          size: stats.size,
          created: stats.mtime,
          url: `/exports/download/${file}`,
        };
      })
      .filter(file => file.created >= cutoffDate)
      .sort((a, b) => b.created.getTime() - a.created.getTime());

    return files;
  }

  @Post('cleanup')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Clean up old export files' })
  @ApiQuery({ name: 'days', required: false, description: 'Delete files older than X days' })
  async cleanupExports(@Query('days') days: string = '7') {
    const deletedCount = await this.exportService.cleanupOldExports(parseInt(days, 10));
    
    return {
      message: `Cleaned up ${deletedCount} old export files`,
      days: parseInt(days, 10),
    };
  }

  @Get('formats')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get supported export formats' })
  getSupportedFormats() {
    return {
      formats: [
        {
          id: 'excel',
          name: 'Microsoft Excel',
          description: 'Spreadsheet format with multiple sheets',
          extensions: ['.xlsx'],
          features: ['multiple sheets', 'formatting', 'charts'],
        },
        {
          id: 'pdf',
          name: 'PDF Document',
          description: 'Portable Document Format',
          extensions: ['.pdf'],
          features: ['print-ready', 'secure', 'universal'],
        },
        {
          id: 'json',
          name: 'JSON Data',
          description: 'JavaScript Object Notation',
          extensions: ['.json'],
          features: ['machine-readable', 'structured data', 'API integration'],
        },
      ],
    };
  }

  @Get('templates/:format')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get export template for format' })
  async getExportTemplate(@Param('format') format: string) {
    const templates = {
      excel: {
        columns: {
          summary: ['Reconciliation ID', 'Date', 'Status', 'Bank Transactions', 'Accounting Transactions', 'Matched', 'Suspense', 'Coverage %'],
          matches: ['Match ID', 'Bank Date', 'Bank Description', 'Bank Amount', 'Accounting Date', 'Accounting Description', 'Accounting Amount', 'Match Score', 'Rule'],
          suspense: ['ID', 'Type', 'Date', 'Description', 'Amount', 'Reason', 'Category', 'Status'],
          gaps: ['Metric', 'Value', 'Unit'],
          regularization: ['Entry', 'Date', 'Description', 'Account', 'Name', 'Debit', 'Credit'],
        },
        formatting: {
          currency: '#,##0.000',
          percentage: '0.00%',
          date: 'dd/mm/yyyy',
        },
      },
      pdf: {
        sections: ['header', 'summary', 'gap_analysis', 'matches', 'suspense', 'regularization', 'footer'],
        styling: {
          font: 'Helvetica',
          fontSize: {
            title: 20,
            heading: 14,
            body: 10,
            footer: 8,
          },
          margins: 50,
        },
      },
      json: {
        structure: {
          metadata: ['id', 'createdAt', 'status', 'exportDate'],
          summary: ['transactionCounts', 'gapAnalysis', 'performance'],
          details: ['matches', 'suspenseItems', 'regularizationEntries'],
        },
        nesting: true,
      },
    };

    return templates[format] || { error: `Template for format ${format} not found` };
  }
}