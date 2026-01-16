import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import * as Sentry from '@sentry/node';
import { Response } from 'express';

/**
 * Global Exception Filter with Sentry Integration
 * 
 * Catches all exceptions and:
 * - Logs to Sentry (production monitoring)
 * - Logs to Winston (structured logs)
 * - Returns standardized error response
 * - Tracks error context (user, request ID, operation)
 * 
 * ARCHITECTURE: Applied globally to all HTTP routes via app.useGlobalFilters()
 */

export interface ErrorResponse {
  statusCode: number;
  message: string;
  error: string;
  timestamp: string;
  path?: string;
  traceId?: string;
}

@Catch()
export class SentryExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(SentryExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let errorType = 'InternalServerError';

    // Extract error details based on exception type
    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const exceptionResponse = exception.getResponse();
      
      if (typeof exceptionResponse === 'object') {
        message = (exceptionResponse as any).message || exception.message;
        errorType = (exceptionResponse as any).error || 'HttpException';
      } else {
        message = exceptionResponse as string;
      }
    } else if (exception instanceof Error) {
      message = exception.message;
      errorType = exception.name;
    }

    // Log to console in development
    if (process.env.NODE_ENV !== 'production') {
      this.logger.error(`[${errorType}] ${message}`, exception instanceof Error ? exception.stack : '');
    }

    // Send to Sentry only if configured
    if (process.env.SENTRY_DSN) {
      this.captureException(exception, request, statusCode, errorType);
    }

    // Build error response
    const errorResponse: ErrorResponse = {
      statusCode,
      message,
      error: errorType,
      timestamp: new Date().toISOString(),
      path: request.url,
      traceId: request.id || this.generateTraceId(),
    };

    response.status(statusCode).json(errorResponse);
  }

  /**
   * Captures exception in Sentry with context
   */
  private captureException(
    exception: unknown,
    request: any,
    statusCode: number,
    errorType: string,
  ): void {
    try {
      // Set request context
      Sentry.setContext('request', {
        method: request.method,
        url: request.url,
        headers: this.sanitizeHeaders(request.headers),
        ip: request.ip,
      });

      // Set user context if available
      if (request.user?.id) {
        Sentry.setUser({
          id: request.user.id,
          email: request.user.email,
        });
      }

      // Set tags for filtering
      Sentry.setTag('status_code', statusCode);
      Sentry.setTag('error_type', errorType);
      Sentry.setTag('endpoint', `${request.method} ${request.route?.path || request.path}`);

      // Capture the exception
      if (exception instanceof Error) {
        Sentry.captureException(exception);
      } else {
        Sentry.captureException(new Error(String(exception)));
      }
    } catch (error) {
      // Fail silently - Sentry shouldn't break the app
      this.logger.error(`Failed to capture exception in Sentry: ${error}`);
    }
  }

  /**
   * Sanitizes headers to remove sensitive information
   */
  private sanitizeHeaders(headers: any): any {
    const sanitized = { ...headers };
    const sensitiveFields = ['authorization', 'cookie', 'x-api-key', 'x-auth-token'];
    
    sensitiveFields.forEach(field => {
      if (sanitized[field]) {
        sanitized[field] = '[REDACTED]';
      }
    });

    return sanitized;
  }

  /**
   * Generates unique trace ID for request tracking
   */
  private generateTraceId(): string {
    return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }
}
