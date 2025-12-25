/**
 * Rate Limiter Types
 */

export interface RateLimitDocument {
  id: string;
  userId: string;
  windowStart: number; // Unix seconds
  count: number;
  ttl: number; // TTL in seconds for Cosmos DB auto-cleanup
  _etag?: string;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number; // Unix seconds
  currentCount: number;
  retryCount: number;
  cosmosStatus: string;
}

export interface RateLimitConfig {
  maxRequests: number;
  windowSeconds: number;
  mode: 'singleKey' | 'sharded';
  shardCount: number;
}

export interface StoredProcedureResult {
  allowed: boolean;
  count: number;
  windowStart: number;
  isNewWindow: boolean;
}

export interface LogEntry {
  userId: string;
  allowed: boolean;
  mode: string;
  latencyMs: number;
  cosmosStatus: string;
  retryCount: number;
  remaining: number;
  limit: number;
  timestamp: string;
}

export type RateLimitMode = 'singleKey' | 'sharded';
