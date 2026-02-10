import {
  Controller,
  Post,
  Get,
  Param,
  UseInterceptors,
  UploadedFile,
  Body,
  UseGuards,
  Request,
  HttpCode,
  HttpStatus,
  Optional,
  NotFoundException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiOperation, ApiResponse, ApiConsumes, ApiBearerAuth } from '@nestjs/swagger';
import { InjectQueue } from '@nestjs/bull';
import { Queue } from 'bull';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UploadFileDto, UploadResponseDto } from '../reconciliation/dto/upload.dto';
import { PrismaService } from '../prisma/prisma.service';
import { diskStorage } from 'multer';
import { extname } from 'path';

@ApiTags('upload')
@ApiBearerAuth()
@Controller('upload')
@UseGuards(JwtAuthGuard)
export class UploadController {
  constructor(
    @Optional() @InjectQueue('file-processing') private fileQueue: Queue,
    private prisma: PrismaService,
  ) {}

  @Post('bank')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Upload bank statement file' })
  @ApiConsumes('multipart/form-data')
  @ApiResponse({ status: 202, description: 'File queued for processing', type: UploadResponseDto })
  @ApiResponse({ status: 400, description: 'Invalid file or format' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: './storage/uploads',
        filename: (req, file, callback) => {
          const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
          const ext = extname(file.originalname);
          callback(null, `bank-${uniqueSuffix}${ext}`);
        },
      }),
      limits: {
        fileSize: 50 * 1024 * 1024, // 50MB
      },
      fileFilter: (req, file, callback) => {
        if (!file.originalname.match(/\.(pdf|csv|xlsx|xls)$/i)) {
          return callback(new Error('Only PDF, CSV, and Excel files are allowed'), false);
        }
        callback(null, true);
      },
    }),
  )
  async uploadBankStatement(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: UploadFileDto,
    @Request() req,
  ): Promise<UploadResponseDto> {
    // Save file metadata to database
    const uploadedFile = await this.prisma.uploadedFile.create({
      data: {
        filename: file.filename,
        originalName: file.originalname,
        fileType: 'bank',
        mimeType: file.mimetype,
        size: file.size,
        path: file.path,
        status: 'completed',
        uploadedBy: req.user.userId,
      },
    });

    // Try to queue if Redis available, otherwise process directly
    if (this.fileQueue) {
      try {
        await this.fileQueue.add('parse-file', {
          fileId: uploadedFile.id,
          filePath: file.path,
          fileType: 'bank',
          userId: req.user.userId,
        });
      } catch (error) {
        console.log('Queue unavailable, file saved for manual processing');
      }
    }

    return {
      fileId: uploadedFile.id,
      transactionCount: 0,
      message: 'Bank statement uploaded successfully',
      timestamp: new Date().toISOString(),
    };
  }

  @Post('accounting')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Upload accounting ledger file' })
  @ApiConsumes('multipart/form-data')
  @ApiResponse({ status: 202, description: 'File queued for processing', type: UploadResponseDto })
  @ApiResponse({ status: 400, description: 'Invalid file or format' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: './storage/uploads',
        filename: (req, file, callback) => {
          const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
          const ext = extname(file.originalname);
          callback(null, `accounting-${uniqueSuffix}${ext}`);
        },
      }),
      limits: {
        fileSize: 10 * 1024 * 1024, // 10MB
      },
      fileFilter: (req, file, callback) => {
        if (!file.originalname.match(/\.(pdf|csv|xlsx|xls)$/i)) {
          return callback(new Error('Only PDF, CSV, and Excel files are allowed'), false);
        }
        callback(null, true);
      },
    }),
  )
  async uploadAccountingLedger(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: UploadFileDto,
    @Request() req,
  ): Promise<UploadResponseDto> {
    // Save file metadata to database
    const uploadedFile = await this.prisma.uploadedFile.create({
      data: {
        filename: file.filename,
        originalName: file.originalname,
        fileType: 'accounting',
        mimeType: file.mimetype,
        size: file.size,
        path: file.path,
        status: 'completed',
        uploadedBy: req.user.userId,
      },
    });

    // Try to queue if Redis available, otherwise process directly
    if (this.fileQueue) {
      try {
        await this.fileQueue.add('parse-file', {
          fileId: uploadedFile.id,
          filePath: file.path,
          fileType: 'accounting',
          userId: req.user.userId,
        });
      } catch (error) {
        console.log('Queue unavailable, file saved for manual processing');
      }
    }

    return {
      fileId: uploadedFile.id,
      transactionCount: 0,
      message: 'Accounting ledger uploaded successfully',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('files')
  @ApiOperation({ summary: 'Get all uploaded files for current user' })
  @ApiResponse({ status: 200, description: 'List of uploaded files' })
  async getUploadedFiles(@Request() req) {
    const files = await this.prisma.uploadedFile.findMany({
      where: { uploadedBy: req.user.userId },
      orderBy: { uploadedAt: 'desc' },
      take: 50,
    });

    const filesWithCounts = await Promise.all(
      files.map(async (file) => {
        let transactionCount = 0;
        if (file.fileType === 'bank') {
          transactionCount = await this.prisma.bankTransaction.count({
            where: { fileId: file.id },
          });
        } else if (file.fileType === 'accounting') {
          transactionCount = await this.prisma.accountingTransaction.count({
            where: { fileId: file.id },
          });
        }

        return {
          id: file.id,
          originalName: file.originalName,
          fileType: file.fileType,
          size: file.size,
          transactionCount,
          uploadedAt: file.uploadedAt,
          status: file.status,
        };
      })
    );

    return filesWithCounts;
  }

  @Get('file/:id')
  @ApiOperation({ summary: 'Get file info including transaction count' })
  @ApiResponse({ status: 200, description: 'File information' })
  @ApiResponse({ status: 404, description: 'File not found' })
  async getFileInfo(@Param('id') fileId: string, @Request() req) {
    const file = await this.prisma.uploadedFile.findUnique({
      where: { id: fileId },
    });

    if (!file) {
      throw new NotFoundException('File not found');
    }

    // Count transactions based on file type
    let transactionCount = 0;
    if (file.fileType === 'bank') {
      transactionCount = await this.prisma.bankTransaction.count({
        where: { fileId: file.id },
      });
    } else if (file.fileType === 'accounting') {
      transactionCount = await this.prisma.accountingTransaction.count({
        where: { fileId: file.id },
      });
    }

    return {
      fileId: file.id,
      transactionCount,
      status: file.status,
      originalName: file.originalName,
    };
  }
}