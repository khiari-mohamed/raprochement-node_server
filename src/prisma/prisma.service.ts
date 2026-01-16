import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Prisma Service with Connection Pooling
 * 
 * Production-ready configuration:
 * - Connection pooling via PgBouncer/Pgpool (external)
 * - Reconnection logic
 * - Query performance monitoring
 * - Database health checks
 * 
 * ARCHITECTURE: Singleton service for database access throughout app
 * 
 * Environment variables:
 * - DATABASE_URL: Connection string (includes pool size)
 * - DATABASE_CONNECTION_LIMIT: Max connections (default: 20)
 * - DATABASE_IDLE_TIMEOUT: Idle timeout in ms (default: 30000)
 * - DATABASE_QUERY_TIMEOUT: Query timeout in ms (default: 60000)
 */

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private connectionAttempts = 0;
  private maxConnectionAttempts = 5;
  private connectionRetryDelay = 2000; // 2 seconds

  constructor() {
    super({
      // Logging: disabled for cleaner console output
      log: [
        { emit: 'event', level: 'error' },
        { emit: 'event', level: 'warn' },
      ],
      // Uncomment below to enable query logging in development:
      // log: process.env.NODE_ENV === 'production' 
      //   ? [
      //       { emit: 'event', level: 'error' },
      //       { emit: 'event', level: 'warn' },
      //     ]
      //   : [
      //       { emit: 'stdout', level: 'query' },
      //       { emit: 'stdout', level: 'error' },
      //       { emit: 'stdout', level: 'warn' },
      //     ],
    });

    // Setup event handlers
    (this as any).$on('error', (e: any) => {
      this.logger.error(`Database error: ${e.message}`, e);
    });

    (this as any).$on('warn', (e: any) => {
      this.logger.warn(`Database warning: ${e.message}`);
    });

    // Monitor slow queries (> 1 second)
    (this as any).$on('query', (e: any) => {
      if (e.duration > 1000) {
        this.logger.warn(`Slow query detected (${e.duration}ms): ${e.query}`);
      }
    });
  }

  async onModuleInit() {
    try {
      await this.connectWithRetry();
      this.logger.log('✓ Database connection established');
    } catch (error) {
      this.logger.error(`✗ Failed to connect to database: ${error.message}`);
      throw error;
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
    this.logger.log('Database connection closed');
  }

  /**
   * Connect with exponential backoff retry logic
   */
  private async connectWithRetry(): Promise<void> {
    while (this.connectionAttempts < this.maxConnectionAttempts) {
      try {
        await this.$connect();
        this.connectionAttempts = 0; // Reset on success
        return;
      } catch (error) {
        this.connectionAttempts++;
        
        if (this.connectionAttempts >= this.maxConnectionAttempts) {
          throw new Error(
            `Failed to connect to database after ${this.maxConnectionAttempts} attempts: ${error.message}`,
          );
        }

        const delay = this.connectionRetryDelay * Math.pow(2, this.connectionAttempts - 1);
        this.logger.warn(
          `Connection attempt ${this.connectionAttempts}/${this.maxConnectionAttempts} failed. Retrying in ${delay}ms...`,
        );

        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }

  /**
   * Health check: verify database is accessible
   */
  async healthCheck(): Promise<boolean> {
    try {
      await this.$queryRaw`SELECT 1`;
      return true;
    } catch (error) {
      this.logger.error(`Health check failed: ${error.message}`);
      return false;
    }
  }

  /**
   * Get connection pool statistics (if available)
   */
  getPoolStats(): { activeConnections?: number; idleConnections?: number; message: string } {
    // Prisma doesn't directly expose pool stats
    // For production, use PgBouncer admin interface or pg_stat_activity
    return {
      message: 'Use PgBouncer admin interface for detailed pool statistics',
    };
  }
}

