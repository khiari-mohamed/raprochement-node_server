import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsNotEmpty, IsBoolean, IsOptional, IsEnum, IsNumber, Min, Max } from 'class-validator';

export enum ExportFormat {
  EXCEL = 'excel',
  PDF = 'pdf',
  JSON = 'json',
}

export enum ExportLanguage {
  FRENCH = 'fr',
  ENGLISH = 'en',
  ARABIC = 'ar',
}

export class ExportOptionsDto {
  @ApiProperty({ 
    enum: ExportFormat,
    default: ExportFormat.EXCEL,
    description: 'Export format' 
  })
  @IsEnum(ExportFormat)
  format: ExportFormat = ExportFormat.EXCEL;

  @ApiProperty({ 
    default: true,
    description: 'Include detailed transaction data' 
  })
  @IsBoolean()
  includeDetails: boolean = true;

  @ApiProperty({ 
    default: true,
    description: 'Include summary section' 
  })
  @IsBoolean()
  includeSummary: boolean = true;

  @ApiProperty({ 
    default: true,
    description: 'Include gap analysis' 
  })
  @IsBoolean()
  includeGapAnalysis: boolean = true;

  @ApiProperty({ 
    default: false,
    description: 'Include regularization entries' 
  })
  @IsBoolean()
  includeRegularization: boolean = false;

  @ApiProperty({ 
    enum: ExportLanguage,
    default: ExportLanguage.FRENCH,
    description: 'Export language' 
  })
  @IsEnum(ExportLanguage)
  language: ExportLanguage = ExportLanguage.FRENCH;

  @ApiProperty({ 
    required: false,
    description: 'Maximum number of rows to include (0 for all)' 
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  maxRows?: number;
}

export class ExportResponseDto {
  @ApiProperty()
  @IsString()
  filePath: string;

  @ApiProperty()
  @IsString()
  fileName: string;

  @ApiProperty()
  @IsNumber()
  fileSize: number;

  @ApiProperty()
  @IsString()
  downloadUrl: string;

  @ApiProperty()
  @IsString()
  format: string;

  @ApiProperty()
  @IsString()
  generatedAt: string;
}

export class CleanupExportsDto {
  @ApiProperty({ 
    default: 7,
    description: 'Delete files older than X days' 
  })
  @IsNumber()
  @Min(1)
  @Max(365)
  days: number = 7;
}

export class ExportTemplateDto {
  @ApiProperty({ enum: ExportFormat })
  @IsEnum(ExportFormat)
  format: ExportFormat;
}