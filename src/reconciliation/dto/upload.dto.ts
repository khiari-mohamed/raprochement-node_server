import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsNotEmpty, IsOptional } from 'class-validator';

export class UploadFileDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  description?: string;
}

export class UploadResponseDto {
  @ApiProperty()
  @IsString()
  fileId: string;

  @ApiProperty()
  transactionCount: number;

  @ApiProperty()
  @IsString()
  message: string;

  @ApiProperty()
  @IsString()
  timestamp: string;
}