import { Injectable, LoggerService as NestLoggerService } from '@nestjs/common';
import * as winston from 'winston';
import DailyRotateFile from 'winston-daily-rotate-file';
import { existsSync, mkdirSync } from 'fs';
import { join } from 'path';

/**
 * Production Logger Service
 * 
 * Implements structured logging with:
 * - Console output (development)
 * - Daily rotating file logs (production)
 * - JSON format for log aggregation
 * - Error stack traces
 * - Performance metrics
 * - Request/Response tracking
 * 
 * ARCHITECTURE: Singleton service integrated into all major NestJS modules
 * Usage: Inject into services and call this.logger.log(), this.logger.error(), etc.
 */

export interface LogContext {
  userId?: string;
  correlationId?: string;
  reconciliationId?: string;
  processingTime?: number;
  matches?: number;
  gaps?: number;
}

@Injectable()
export class LoggerService implements NestLoggerService {
  private logger: winston.Logger;
  private logDir = join(process.cwd(), 'logs');

  constructor() {
    this.initializeLogger();
  }

  private initializeLogger(): void {
    // Create logs directory if it doesn't exist
    if (!existsSync(this.logDir)) {
      mkdirSync(this.logDir, { recursive: true });
    }

    // Define log format with production requirements
    const logFormat = winston.format.combine(
      winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
      winston.format.errors({ stack: true }),
      winston.format.metadata(),
      winston.format.json(),
    );

    // Console format for development readability
    const consoleFormat = winston.format.combine(
      winston.format.timestamp({ format: 'HH:mm:ss' }),
      winston.format.colorize(),
      winston.format.printf(({ level, message, timestamp, context, ...meta }) => {
        const metaString = Object.keys(meta).length ? JSON.stringify(meta) : '';
        return `[${timestamp}] [${level}] [${context || 'APP'}] ${message} ${metaString}`;
      }),
    );

    const transports: winston.transport[] = [
      // Console output - always enabled
      new winston.transports.Console({
        format: consoleFormat,
        level: process.env.LOG_LEVEL || 'debug',
      }),
    ];

    // Add file transports only in production or when explicitly configured
    if (process.env.NODE_ENV === 'production' || process.env.ENABLE_FILE_LOGS === 'true') {
      // Daily rotate file for general logs
      transports.push(
        new DailyRotateFile({
          filename: join(this.logDir, 'app-%DATE%.log'),
          datePattern: 'YYYY-MM-DD',
          maxSize: '20m',
          maxFiles: '14d',
          format: logFormat,
          level: 'info',
        }),
      );

      // Daily rotate file for errors
      transports.push(
        new DailyRotateFile({
          filename: join(this.logDir, 'error-%DATE%.log'),
          datePattern: 'YYYY-MM-DD',
          maxSize: '20m',
          maxFiles: '30d',
          format: logFormat,
          level: 'error',
        }),
      );
    }

    this.logger = winston.createLogger({
      level: process.env.LOG_LEVEL || 'debug',
      format: logFormat,
      defaultMeta: { service: 'rapprochement-api' },
      transports,
    });
  }

  /**
   * Standard log (info level)
   */
  log(message: string, context?: string, meta?: LogContext): void {
    this.logger.info(message, { context, ...meta });
  }

  /**
   * Error logging with stack trace
   */
  error(message: string, trace?: string, context?: string, meta?: LogContext): void {
    this.logger.error(message, { context, trace, ...meta });
  }

  /**
   * Warning logging
   */
  warn(message: string, context?: string, meta?: LogContext): void {
    this.logger.warn(message, { context, ...meta });
  }

  /**
   * Debug logging (conditional)
   */
  debug(message: string, context?: string, meta?: LogContext): void {
    this.logger.debug(message, { context, ...meta });
  }

  /**
   * Verbose logging (lowest priority)
   */
  verbose(message: string, context?: string, meta?: LogContext): void {
    this.logger.verbose(message, { context, ...meta });
  }

  /**
   * Performance logging (for timing-critical operations)
   */
  logPerformance(
    operation: string,
    duration: number,
    context?: string,
    success = true,
    meta?: LogContext,
  ): void {
    const message = `${operation} completed in ${duration}ms`;
    const level = success ? 'info' : 'warn';
    
    this.logger[level](message, {
      context,
      duration,
      operation,
      success,
      ...meta,
    });
  }

  /**
   * Reconciliation operation logging
   */
  logReconciliation(
    operation: string,
    reconciliationId: string,
    summary: any,
    context?: string,
  ): void {
    this.logger.info(`Reconciliation ${operation}`, {
      context: context || 'ReconciliationService',
      reconciliationId,
      matchedCount: summary.matchedCount,
      suspenseCount: summary.suspenseCount,
      coverageRatio: summary.coverageRatio,
      initialGap: summary.initialGap,
      residualGap: summary.residualGap,
    });
  }

  /**
   * File upload logging
   */
  logFileUpload(
    fileName: string,
    fileType: string,
    recordCount: number,
    success = true,
    error?: string,
    context?: string,
  ): void {
    const level = success ? 'info' : 'error';
    
    this.logger[level](`File upload: ${fileName}`, {
      context: context || 'FileUploadService',
      fileName,
      fileType,
      recordCount,
      success,
      error,
    });
  }

  /**
   * API request/response logging
   */
  logRequest(
    method: string,
    path: string,
    statusCode: number,
    duration: number,
    userId?: string,
  ): void {
    const level = statusCode >= 400 ? 'warn' : 'info';
    
    this.logger[level](`${method} ${path}`, {
      context: 'HTTP',
      method,
      path,
      statusCode,
      duration,
      userId,
    });
  }

  /**
   * Database operation logging
   */
  logDatabase(
    operation: string,
    table: string,
    duration: number,
    success = true,
    error?: string,
  ): void {
    const level = success ? 'debug' : 'error';
    
    this.logger[level](`Database ${operation} on ${table}`, {
      context: 'PrismaService',
      operation,
      table,
      duration,
      success,
      error,
    });
  }

  /**
   * AI service call logging
   */
  logAiCall(
    operation: string,
    model: string,
    duration: number,
    success = true,
    confidence?: number,
    error?: string,
  ): void {
    const level = success ? 'info' : 'warn';
    
    this.logger[level](`AI call: ${operation} using ${model}`, {
      context: 'AiClientService',
      operation,
      model,
      duration,
      success,
      confidence,
      error,
    });
  }
}
