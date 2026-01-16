import { Injectable, Logger, OnModuleInit } from '@nestjs/common';

@Injectable()
export class EnvValidationService implements OnModuleInit {
  private readonly logger = new Logger(EnvValidationService.name);

  onModuleInit() {
    this.validateEnvironment();
  }

  private validateEnvironment() {
    const required = [
      'DATABASE_URL',
      'JWT_SECRET',
      'AI_SERVICE_URL',
      'REDIS_HOST',
      'REDIS_PORT',
    ];

    const missing = required.filter(key => !process.env[key]);

    if (missing.length > 0) {
      this.logger.error(`Missing required environment variables: ${missing.join(', ')}`);
      throw new Error(`Missing environment variables: ${missing.join(', ')}`);
    }

    // Validate values
    if (process.env.JWT_SECRET === 'your-secret-key-change-in-production') {
      this.logger.warn('⚠️  Using default JWT_SECRET - CHANGE IN PRODUCTION!');
    }

    if (!process.env.DATABASE_URL.includes('postgresql://')) {
      this.logger.error('DATABASE_URL must be a PostgreSQL connection string');
      throw new Error('Invalid DATABASE_URL');
    }

    this.logger.log('✅ Environment variables validated');
  }
}
