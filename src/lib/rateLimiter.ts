import { getContainer, getStoredProcedure, initializeStoredProcedure } from './cosmosClient.js';
import type { RateLimitConfig, RateLimitResult, StoredProcedureResult } from '../types/index.js';

// Flag to track if stored procedure is initialized
let storedProcedureInitialized = false;

/**
 * Get rate limit configuration from environment variables
 */
export function getConfig(): RateLimitConfig {
  return {
    maxRequests: parseInt(process.env.RATE_LIMIT_REQUESTS || '10', 10),
    windowSeconds: parseInt(process.env.RATE_LIMIT_WINDOW_SECONDS || '10', 10),
    mode: (process.env.RATE_LIMIT_MODE as 'singleKey' | 'sharded') || 'singleKey',
    shardCount: parseInt(process.env.RATE_LIMIT_SHARD_COUNT || '10', 10)
  };
}

/**
 * Ensure stored procedure is initialized (lazy initialization)
 */
async function ensureStoredProcedure(): Promise<void> {
  if (!storedProcedureInitialized) {
    await initializeStoredProcedure();
    storedProcedureInitialized = true;
  }
}

/**
 * Check rate limit for a user using singleKey mode.
 * All requests for a user go to the same partition.
 *
 * Pros: Simple, accurate
 * Cons: Hot partition under high load for single user
 */
async function checkRateLimitSingleKey(
  userId: string,
  config: RateLimitConfig
): Promise<RateLimitResult> {
  await ensureStoredProcedure();

  const startTime = Date.now();
  let retryCount = 0;
  const maxRetries = 3;

  while (retryCount <= maxRetries) {
    try {
      const sp = await getStoredProcedure();
      const { resource } = await sp.execute<StoredProcedureResult>(
        userId, // partition key
        [userId, config.maxRequests, config.windowSeconds, null] // params
      );

      if (!resource) {
        throw new Error('Stored procedure returned no result');
      }

      const windowEnd = resource.windowStart + config.windowSeconds;

      return {
        allowed: resource.allowed,
        limit: config.maxRequests,
        remaining: Math.max(0, config.maxRequests - resource.count),
        resetAt: windowEnd,
        currentCount: resource.count,
        retryCount,
        cosmosStatus: 'success'
      };
    } catch (error: any) {
      if (error.message?.includes('CONFLICT_RETRY') && retryCount < maxRetries) {
        retryCount++;
        // Exponential backoff with jitter
        const delay = Math.min(100 * Math.pow(2, retryCount) + Math.random() * 50, 1000);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }
      throw error;
    }
  }

  throw new Error('Max retries exceeded');
}

/**
 * Check rate limit for a user using sharded mode.
 * Requests are distributed across multiple shards to reduce hot partition issues.
 *
 * Strategy: Each shard gets (maxRequests / shardCount) limit.
 * A request randomly picks a shard and checks against that shard's limit.
 *
 * Trade-offs:
 * - Pros: Better distribution, less contention
 * - Cons: Approximate limiting (user could theoretically exceed limit slightly
 *         if lucky with shard distribution, or be limited early if unlucky)
 *
 * Accuracy: In worst case, if all shards allow their quota simultaneously,
 * user could get up to shardCount more requests than intended before limits kick in.
 * In practice, this is unlikely with uniform random distribution.
 */
async function checkRateLimitSharded(
  userId: string,
  config: RateLimitConfig
): Promise<RateLimitResult> {
  await ensureStoredProcedure();

  // Pick a random shard
  const shardId = Math.floor(Math.random() * config.shardCount);

  // Calculate per-shard limit (round up to ensure we don't under-limit)
  const perShardLimit = Math.ceil(config.maxRequests / config.shardCount);

  const startTime = Date.now();
  let retryCount = 0;
  const maxRetries = 3;

  while (retryCount <= maxRetries) {
    try {
      const container = await getContainer();
      const sp = container.scripts.storedProcedure('incrementCounter');

      // Partition key is "userId#shardId"
      const partitionKey = `${userId}#${shardId}`;

      const { resource } = await sp.execute<StoredProcedureResult>(
        partitionKey, // partition key
        [userId, perShardLimit, config.windowSeconds, shardId.toString()] // params
      );

      if (!resource) {
        throw new Error('Stored procedure returned no result');
      }

      const windowEnd = resource.windowStart + config.windowSeconds;

      // Estimate remaining across all shards (approximate)
      const estimatedTotalCount = resource.count * config.shardCount;
      const estimatedRemaining = Math.max(0, config.maxRequests - estimatedTotalCount);

      return {
        allowed: resource.allowed,
        limit: config.maxRequests,
        remaining: estimatedRemaining, // Note: This is an approximation
        resetAt: windowEnd,
        currentCount: estimatedTotalCount,
        retryCount,
        cosmosStatus: 'success'
      };
    } catch (error: any) {
      if (error.message?.includes('CONFLICT_RETRY') && retryCount < maxRetries) {
        retryCount++;
        const delay = Math.min(100 * Math.pow(2, retryCount) + Math.random() * 50, 1000);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }
      throw error;
    }
  }

  throw new Error('Max retries exceeded');
}

/**
 * Main rate limit check function.
 * Dispatches to appropriate mode handler.
 */
export async function checkRateLimit(userId: string): Promise<RateLimitResult> {
  const config = getConfig();

  try {
    if (config.mode === 'sharded') {
      return await checkRateLimitSharded(userId, config);
    } else {
      return await checkRateLimitSingleKey(userId, config);
    }
  } catch (error: any) {
    // Return a "fail-open" or "fail-closed" decision
    // For security, we fail-closed (deny the request)
    console.error('Rate limit check failed:', error);

    const now = Math.floor(Date.now() / 1000);
    const windowStart = Math.floor(now / config.windowSeconds) * config.windowSeconds;

    return {
      allowed: false, // Fail closed - deny on error
      limit: config.maxRequests,
      remaining: 0,
      resetAt: windowStart + config.windowSeconds,
      currentCount: -1,
      retryCount: -1,
      cosmosStatus: `error: ${error.message}`
    };
  }
}

/**
 * Get current rate limit status without incrementing counter.
 * Useful for checking status via headers without consuming quota.
 *
 * Note: In sharded mode, this only checks one shard and estimates.
 */
export async function getRateLimitStatus(userId: string): Promise<RateLimitResult | null> {
  const config = getConfig();
  const container = await getContainer();

  try {
    const docId = config.mode === 'sharded'
      ? `${userId}#0` // Check first shard
      : userId;

    const partitionKey = docId;

    const { resource } = await container.item(docId, partitionKey).read();

    if (!resource) {
      return null;
    }

    const now = Math.floor(Date.now() / 1000);
    const windowStart = Math.floor(now / config.windowSeconds) * config.windowSeconds;

    // Check if document is in current window
    if (resource.windowStart !== windowStart) {
      return null; // Old window, treat as fresh
    }

    const multiplier = config.mode === 'sharded' ? config.shardCount : 1;

    return {
      allowed: resource.count * multiplier < config.maxRequests,
      limit: config.maxRequests,
      remaining: Math.max(0, config.maxRequests - (resource.count * multiplier)),
      resetAt: windowStart + config.windowSeconds,
      currentCount: resource.count * multiplier,
      retryCount: 0,
      cosmosStatus: 'success'
    };
  } catch (error: any) {
    if (error.code === 404) {
      return null; // No document = fresh quota
    }
    throw error;
  }
}
