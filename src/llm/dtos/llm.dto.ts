import { IsNotEmpty, IsOptional, IsEnum, IsNumber, Min, Max } from 'class-validator';

export class ExtractTransactionsDto {
  @IsNotEmpty()
  pdfBuffer: Buffer;

  @IsOptional()
  @IsEnum(['attijari', 'atb', 'biat', 'bna', 'auto'])
  bankType?: string = 'auto';

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  confidenceThreshold?: number = 0.7;
}

export class MatchTransactionsDto {
  @IsNotEmpty()
  bankTransactions: any[];

  @IsNotEmpty()
  accountingTransactions: any[];

  @IsOptional()
  useRAG?: boolean = true;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  minConfidence?: number = 0.6;
}

export class LearningFeedbackDto {
  @IsNotEmpty()
  matchId: string;

  @IsNotEmpty()
  isCorrect: boolean;

  @IsOptional()
  correctedMatch?: {
    bankTransactionId: string;
    accountingTransactionId: string;
  };

  @IsOptional()
  userComment?: string;
}
