import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import * as Sentry from '@sentry/node';
import * as express from 'express';
import { AppModule } from './app.module';
import { SentryExceptionFilter } from './common/sentry-exception.filter';
import { RateLimiterGuard } from './common/rate-limiter.guard';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  
  // Sentry initialization happens in app-config.module.ts
  
  app.enableCors({
    origin: [
      'http://localhost:5173', 
      'http://localhost:3000', 
      process.env.FRONTEND_URL,
      process.env.PRODUCTION_URL
    ].filter(Boolean),
    credentials: true,
  });
  
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
  }));
  
  // Apply global rate limiter
  const rateLimiter = new RateLimiterGuard();
  app.useGlobalGuards(rateLimiter);
  rateLimiter.startCleanup(); // Start cleanup of expired entries
  
  // Apply global exception filter (after guards)
  app.useGlobalFilters(new SentryExceptionFilter());
  
  app.setGlobalPrefix('api');
  
  // Swagger documentation
  const config = new DocumentBuilder()
    .setTitle('Rapprochement Bancaire API')
    .setDescription('Bank Reconciliation System for Tunisian Companies')
    .setVersion('1.0')
    .addBearerAuth()
    .addTag('auth', 'Authentication endpoints')
    .addTag('upload', 'File upload endpoints')
    .addTag('reconciliation', 'Reconciliation endpoints')
    .addTag('exports', 'Export endpoints')
    .addTag('health', 'Health check endpoints')
    .build();
  
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);
  
  const port = process.env.PORT || 5000;
  await app.listen(port, '0.0.0.0');
  
  console.log('');
  console.log('╔════════════════════════════════════════════════════════╗');
  console.log('║     🚀 Rapprochement Bancaire Server Started          ║');
  console.log('╠════════════════════════════════════════════════════════╣');
  console.log(`║ API URL: http://localhost:${port}`);
  console.log(`║ Docs: http://localhost:${port}/api/docs`);
  console.log(`║ Node Env: ${process.env.NODE_ENV || 'development'}`);
  console.log(`║ Sentry: ${process.env.SENTRY_DSN ? '✓ Enabled' : '✗ Disabled'}`);
  console.log(`║ File Logs: ${process.env.ENABLE_FILE_LOGS === 'true' ? '✓ Enabled' : '✗ Disabled'}`);
  console.log('╚════════════════════════════════════════════════════════╝');
  console.log('');
}

bootstrap().catch(err => {
  console.error('Failed to start application:', err);
  process.exit(1);
});
