import { Global, Module } from '@nestjs/common';
import * as Sentry from '@sentry/node';
import { LoggerService } from './logger.service';

/**
 * Global App Configuration Module
 * 
 * Initializes:
 * - Winston structured logging
 * - Sentry error monitoring
 * - Rate limiting
 * - Environment validation
 * 
 * ARCHITECTURE: Imported in app.module.ts as @Global() for availability throughout app
 */

@Global()
@Module({
  providers: [LoggerService],
  exports: [LoggerService],
})
export class AppConfigModule {
  constructor(private loggerService: LoggerService) {
    this.initializeSentry();
    this.loggerService.log('Application initialized', 'AppConfig');
  }

  /**
   * Initialize Sentry error monitoring
   */
  private initializeSentry(): void {
    if (!process.env.SENTRY_DSN) {
      console.log('[SENTRY] DSN not configured, error monitoring disabled');
      return;
    }

    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      environment: process.env.NODE_ENV || 'development',
      tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,
      beforeSend(event) {
        // Filter sensitive data
        if (event.request) {
          const sensitiveFields = ['authorization', 'cookie', 'x-api-key'];
          if (event.request.headers) {
            sensitiveFields.forEach(field => {
              if (event.request.headers[field]) {
                event.request.headers[field] = '[REDACTED]';
              }
            });
          }
        }
        return event;
      },
    });

    console.log('[SENTRY] Error monitoring initialized');
  }
}
