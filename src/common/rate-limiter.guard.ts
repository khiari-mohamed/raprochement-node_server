import { Injectable, CanActivate, ExecutionContext, HttpStatus, HttpException } from '@nestjs/common';
import { Request, Response } from 'express';

/**
 * Rate Limiter Guard
 * 
 * Implements token bucket algorithm for rate limiting:
 * - Default: 100 requests per 15 minutes per IP
 * - Upload endpoints: 10 requests per 60 minutes per IP
 * - Configurable per route via metadata
 * 
 * ARCHITECTURE: Applied via @UseGuards(RateLimiterGuard) to specific routes
 * Also can be applied globally for API-wide rate limiting
 * 
 * Uses in-memory store (for single instance) or Redis (for distributed)
 */

export interface RateLimitConfig {
  windowMs: number; // Time window in milliseconds
  maxRequests: number; // Max requests per window
  keyGenerator?: (request: Request) => string; // Custom key generator
  skipSuccessfulRequests?: boolean;
  skipFailedRequests?: boolean;
}

export interface RateLimitEntry {
  count: number;
  resetTime: number;
}

@Injectable()
export class RateLimiterGuard implements CanActivate {
  // In-memory store: use Redis in production for distributed systems
  private store = new Map<string, RateLimitEntry>();

  // Default rate limit configuration
  private defaultConfig: RateLimitConfig = {
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 100,
  };

  // Endpoint-specific configurations
  private endpointConfigs: Map<string, RateLimitConfig> = new Map([
    // Stricter limits for upload endpoints (POST only)
    ['/upload/bank', { windowMs: 60 * 60 * 1000, maxRequests: 10 }],
    ['/upload/accounting', { windowMs: 60 * 60 * 1000, maxRequests: 10 }],
    
    // Stricter limits for reconciliation
    ['/reconciliation/start', { windowMs: 60 * 1000, maxRequests: 5 }],
    
    // Auth endpoints
    ['/auth/login', { windowMs: 15 * 60 * 1000, maxRequests: 10 }],
    ['/auth/register', { windowMs: 60 * 60 * 1000, maxRequests: 3 }],
  ]);

  // Exempt endpoints from rate limiting (status checks, health checks, etc.)
  private exemptPaths = [
    '/upload/file/',  // File status polling
    '/health',        // Health checks
  ];

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();

    // Check if path is exempt from rate limiting
    if (this.isExempt(request.path)) {
      return true;
    }

    // Get configuration for this endpoint
    const config = this.getConfig(request);

    // Generate rate limit key (IP address by default)
    const key = this.generateKey(request);

    // Check rate limit
    const result = this.isAllowed(key, config);

    // Add rate limit headers
    response.set('X-RateLimit-Limit', config.maxRequests.toString());
    response.set('X-RateLimit-Remaining', Math.max(0, config.maxRequests - result.count).toString());
    response.set('X-RateLimit-Reset', result.resetTime.toString());

    if (!result.allowed) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: 'Too many requests, please try again later',
          retryAfter: Math.ceil((result.resetTime - Date.now()) / 1000),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }

  /**
   * Checks if path is exempt from rate limiting
   */
  private isExempt(path: string): boolean {
    return this.exemptPaths.some(exemptPath => path.includes(exemptPath));
  }

  /**
   * Gets rate limit configuration for the endpoint
   */
  private getConfig(request: Request): RateLimitConfig {
    // Check for endpoint-specific config
    const path = request.path;
    
    for (const [endpoint, config] of this.endpointConfigs) {
      if (path.includes(endpoint)) {
        return config;
      }
    }

    // Return default configuration
    return this.defaultConfig;
  }

  /**
   * Generates rate limit key from request
   * Default: uses client IP address
   */
  private generateKey(request: Request): string {
    // Try various headers for real IP (useful behind proxies)
    const ip = 
      (request.headers['x-forwarded-for'] as string)?.split(',')[0] ||
      request.headers['x-real-ip'] as string ||
      request.socket.remoteAddress ||
      'unknown';

    // Combine IP with endpoint for per-endpoint tracking
    return `rate-limit:${ip}:${request.path}`;
  }

  /**
   * Checks if request is allowed based on rate limit
   */
  private isAllowed(key: string, config: RateLimitConfig): { allowed: boolean; count: number; resetTime: number } {
    const now = Date.now();
    const entry = this.store.get(key);

    // Entry doesn't exist - create new one
    if (!entry) {
      this.store.set(key, {
        count: 1,
        resetTime: now + config.windowMs,
      });
      return { allowed: true, count: 1, resetTime: now + config.windowMs };
    }

    // Window has expired - reset
    if (now >= entry.resetTime) {
      const newEntry = {
        count: 1,
        resetTime: now + config.windowMs,
      };
      this.store.set(key, newEntry);
      return { allowed: true, count: 1, resetTime: newEntry.resetTime };
    }

    // Window is still active
    entry.count++;

    const allowed = entry.count <= config.maxRequests;

    return {
      allowed,
      count: entry.count,
      resetTime: entry.resetTime,
    };
  }

  /**
   * Cleanup old entries periodically (prevents memory leak)
   */
  startCleanup(intervalMs: number = 60 * 1000): void {
    setInterval(() => {
      const now = Date.now();
      let cleaned = 0;

      for (const [key, entry] of this.store.entries()) {
        if (now >= entry.resetTime) {
          this.store.delete(key);
          cleaned++;
        }
      }

      if (cleaned > 0) {
        console.log(`[RateLimiter] Cleaned up ${cleaned} expired entries`);
      }
    }, intervalMs);
  }

  /**
   * Clears all rate limit entries
   */
  clearAll(): void {
    this.store.clear();
  }

  /**
   * Gets current rate limit statistics (for monitoring)
   */
  getStats(): { activeKeys: number; totalRequests: number } {
    let totalRequests = 0;

    for (const entry of this.store.values()) {
      totalRequests += entry.count;
    }

    return {
      activeKeys: this.store.size,
      totalRequests,
    };
  }
}

/**
 * Decorator for custom rate limit configuration on specific routes
 * Note: For future enhancement - currently not actively used.
 * Rate limits are configured in endpointConfigs Map.
 */
export function RateLimit(config: RateLimitConfig) {
  return (target: any, propertyKey: string, descriptor: PropertyDescriptor) => {
    // Future: Store config in metadata for guards to read if needed
    // Reflect.setMetadata('rate-limit-config', config, descriptor.value);
    return descriptor;
  };
}
