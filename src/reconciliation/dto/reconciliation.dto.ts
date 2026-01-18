import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsNotEmpty, IsNumber, IsOptional, IsArray, IsBoolean, IsDate } from 'class-validator';
import { Type } from 'class-transformer';

export class ReconcileFilesDto {
  @ApiProperty({ description: 'ID of the bank statement file' })
  @IsString()
  @IsNotEmpty()
  bankFileId: string;

  @ApiProperty({ description: 'ID of the accounting ledger file' })
  @IsString()
  @IsNotEmpty()
  accountingFileId: string;
}

export class MatchDto {
  @ApiProperty()
  @IsString()
  id: string;

  @ApiProperty()
  @IsString()
  bankTransactionId: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  accountingTransactionId?: string;

  @ApiProperty()
  @IsString()
  matchRule: string;

  @ApiProperty()
  @IsNumber()
  matchScore: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  aiConfidence?: number;

  @ApiProperty({ default: false })
  @IsBoolean()
  isGroupMatch: boolean;

  @ApiProperty()
  @IsString()
  status: string;
}

export class SuspenseItemDto {
  @ApiProperty()
  @IsString()
  id: string;

  @ApiProperty()
  @IsString()
  transactionId: string;

  @ApiProperty({ enum: ['bank', 'accounting'] })
  @IsString()
  transactionType: 'bank' | 'accounting';

  @ApiProperty()
  @IsString()
  reason: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  suggestedCategory?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  suggestedAccount?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  aiConfidence?: number;

  @ApiProperty()
  @IsString()
  status: string;
}

export class ReconciliationSummaryDto {
  @ApiProperty()
  @IsString()
  reconciliationId: string;

  @ApiProperty()
  @IsNumber()
  bankTotal: number;

  @ApiProperty()
  @IsNumber()
  accountingTotal: number;

  @ApiProperty()
  @IsNumber()
  matchedCount: number;

  @ApiProperty()
  @IsNumber()
  suspenseCount: number;

  @ApiProperty()
  @IsNumber()
  initialGap: number;

  @ApiProperty()
  @IsNumber()
  residualGap: number;

  @ApiProperty()
  @IsNumber()
  coverageRatio: number;

  @ApiProperty()
  @IsNumber()
  explainedGap: number;

  @ApiProperty()
  @IsNumber()
  coveragePercentage: number;

  @ApiProperty()
  @IsBoolean()
  validationValid: boolean;

  @ApiProperty()
  @IsNumber()
  validationErrors: number;

  @ApiProperty()
  @IsString()
  status: string;

  @ApiProperty()
  @IsDate()
  createdAt: Date;
}

export class ReconciliationResultDto {
  @ApiProperty()
  @IsString()
  reconciliationId: string;

  @ApiProperty({ type: ReconciliationSummaryDto })
  @Type(() => ReconciliationSummaryDto)
  summary: ReconciliationSummaryDto;

  @ApiProperty({ type: [MatchDto] })
  @IsArray()
  matches: MatchDto[];

  @ApiProperty({ type: [SuspenseItemDto] })
  @IsArray()
  suspenseItems: SuspenseItemDto[];

  @ApiProperty({ type: Object })
  gapCalculations: any;

  @ApiProperty({ type: Object })
  validationResult: any;

  @ApiProperty({ type: Object })
  processingMetrics: any;
}

export class RegularizationRequestDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  date?: string;
}

export class RegularizationEntryDto {
  @ApiProperty()
  @IsString()
  accountCode: string;

  @ApiProperty()
  @IsString()
  accountName: string;

  @ApiProperty()
  @IsNumber()
  debit: number;

  @ApiProperty()
  @IsNumber()
  credit: number;

  @ApiProperty()
  @IsString()
  description: string;
}

export class RegularizationJournalDto {
  @ApiProperty()
  @IsString()
  entryNumber: string;

  @ApiProperty()
  @IsString()
  date: string;

  @ApiProperty()
  @IsString()
  description: string;

  @ApiProperty({ type: [RegularizationEntryDto] })
  @IsArray()
  lines: RegularizationEntryDto[];

  @ApiProperty()
  @IsNumber()
  totalDebit: number;

  @ApiProperty()
  @IsNumber()
  totalCredit: number;

  @ApiProperty()
  @IsBoolean()
  isBalanced: boolean;
}

export class RegularizationResponseDto {
  @ApiProperty()
  @IsString()
  reconciliationId: string;

  @ApiProperty({ type: [RegularizationJournalDto] })
  @IsArray()
  entries: RegularizationJournalDto[];

  @ApiProperty({ type: Object })
  validation: any;

  @ApiProperty({ type: [Object] })
  exportFormat: any[];

  @ApiProperty()
  @IsString()
  generatedAt: string;
}