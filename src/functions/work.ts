import {
  app,
  HttpRequest,
  HttpResponseInit,
  InvocationContext
} from '@azure/functions';
import { checkRateLimit, getConfig } from '../lib/rateLimiter.js';
import type { LogEntry, RateLimitResult } from '../types/index.js';

/**
 * Extract user ID from request.
 * Uses X-Api-Key header for identification.
 * In production, this would be replaced with proper auth (EasyAuth, JWT, etc.)
 */
function getUserId(request: HttpRequest): string | null {
  const apiKey = request.headers.get('X-Api-Key');
  if (apiKey) {
    // For simplicity, the API key IS the user ID
    // In production, you'd validate the key and look up the user
    return apiKey;
  }
  return null;
}

/**
 * Build rate limit headers for response
 */
function buildRateLimitHeaders(result: RateLimitResult): Record<string, string> {
  return {
    'X-RateLimit-Limit': result.limit.toString(),
    'X-RateLimit-Remaining': result.remaining.toString(),
    'X-RateLimit-Reset': result.resetAt.toString(),
    'X-RateLimit-Reset-After': Math.max(0, result.resetAt - Math.floor(Date.now() / 1000)).toString()
  };
}

/**
 * Log structured entry for Application Insights
 */
function logRequest(
  context: InvocationContext,
  entry: LogEntry
): void {
  // Structure the log for Application Insights custom dimensions
  context.log(JSON.stringify({
    type: 'RateLimitCheck',
    ...entry
  }));
}

/**
 * Simulate work - this is a dummy endpoint
 * In a real application, this would perform actual business logic
 */
function doWork(): { result: string; processingTime: number } {
  const start = Date.now();

  // Simulate some processing (10-50ms)
  const workTime = Math.floor(Math.random() * 40) + 10;

  // Simulate CPU work
  let sum = 0;
  const iterations = workTime * 10000;
  for (let i = 0; i < iterations; i++) {
    sum += Math.sqrt(i);
  }

  return {
    result: `Work completed. Sum: ${sum.toFixed(2)}`,
    processingTime: Date.now() - start
  };
}

/**
 * POST /api/work endpoint
 * Rate-limited API endpoint with structured logging
 */
async function workHandler(
  request: HttpRequest,
  context: InvocationContext
): Promise<HttpResponseInit> {
  const startTime = Date.now();
  const config = getConfig();

  // Extract user ID from request
  const userId = getUserId(request);

  if (!userId) {
    return {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        error: 'Unauthorized',
        message: 'X-Api-Key header is required'
      })
    };
  }

  // Check rate limit
  let rateLimitResult: RateLimitResult;

  try {
    rateLimitResult = await checkRateLimit(userId);
  } catch (error: any) {
    context.error('Rate limit check failed:', error);

    // Log the error
    logRequest(context, {
      userId,
      allowed: false,
      mode: config.mode,
      latencyMs: Date.now() - startTime,
      cosmosStatus: `error: ${error.message}`,
      retryCount: -1,
      remaining: 0,
      limit: config.maxRequests,
      timestamp: new Date().toISOString()
    });

    // Fail closed - return 503 on error
    return {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        error: 'Service Unavailable',
        message: 'Rate limit check failed'
      })
    };
  }

  // Build headers
  const rateLimitHeaders = buildRateLimitHeaders(rateLimitResult);

  // Log the request
  const logEntry: LogEntry = {
    userId,
    allowed: rateLimitResult.allowed,
    mode: config.mode,
    latencyMs: Date.now() - startTime,
    cosmosStatus: rateLimitResult.cosmosStatus,
    retryCount: rateLimitResult.retryCount,
    remaining: rateLimitResult.remaining,
    limit: rateLimitResult.limit,
    timestamp: new Date().toISOString()
  };

  if (!rateLimitResult.allowed) {
    // Rate limited - return 429
    logRequest(context, logEntry);

    const retryAfter = Math.max(1, rateLimitResult.resetAt - Math.floor(Date.now() / 1000));

    return {
      status: 429,
      headers: {
        'Content-Type': 'application/json',
        'Retry-After': retryAfter.toString(),
        ...rateLimitHeaders
      },
      body: JSON.stringify({
        error: 'Too Many Requests',
        message: `Rate limit exceeded. Try again in ${retryAfter} seconds.`,
        limit: rateLimitResult.limit,
        remaining: rateLimitResult.remaining,
        resetAt: rateLimitResult.resetAt
      })
    };
  }

  // Allowed - do the work
  const workResult = doWork();

  // Update latency in log entry to include work time
  logEntry.latencyMs = Date.now() - startTime;
  logRequest(context, logEntry);

  return {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      ...rateLimitHeaders
    },
    body: JSON.stringify({
      success: true,
      message: workResult.result,
      processingTime: workResult.processingTime,
      rateLimit: {
        limit: rateLimitResult.limit,
        remaining: rateLimitResult.remaining,
        resetAt: rateLimitResult.resetAt
      }
    })
  };
}

// Register the function
app.http('work', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'work',
  handler: workHandler
});

// Also register a GET endpoint for health check
app.http('health', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'health',
  handler: async (request, context) => {
    return {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'healthy',
        mode: getConfig().mode,
        timestamp: new Date().toISOString()
      })
    };
  }
});
