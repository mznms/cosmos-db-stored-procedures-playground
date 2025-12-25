/**
 * k6 Load Test Script for Distributed Rate Limiter
 *
 * Installation:
 *   - macOS: brew install k6
 *   - Windows: choco install k6
 *   - Linux: https://k6.io/docs/getting-started/installation/
 *
 * Usage:
 *   k6 run --env BASE_URL=https://your-function.azurewebsites.net load-test/k6-script.js
 *
 * Scenarios (set via --env SCENARIO=xxx):
 *   - single_user_burst: 1 user, high concurrency (hot key test)
 *   - multi_user_steady: Many users, moderate load (scale test)
 *   - single_user_sustained: 1 user, sustained load over time
 */

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

// ============================================================================
// Custom Metrics
// ============================================================================
const successRate = new Rate('success_rate');
const rateLimitedRate = new Rate('rate_limited_rate');
const errorRate = new Rate('error_rate');
const cosmosRetries = new Trend('cosmos_retries');
const rateLimitRemaining = new Trend('rate_limit_remaining');

// ============================================================================
// Configuration
// ============================================================================
const BASE_URL = __ENV.BASE_URL || 'http://localhost:7071';
const SCENARIO = __ENV.SCENARIO || 'single_user_burst';
const USER_PREFIX = __ENV.USER_PREFIX || 'loadtest';

// Scenario configurations
const scenarios = {
  // Scenario 1: Single user, high burst (hot partition test)
  single_user_burst: {
    executor: 'constant-vus',
    vus: 50,
    duration: '30s',
    env: { USER_MODE: 'single' },
  },

  // Scenario 2: Multiple users, steady load (scale test)
  multi_user_steady: {
    executor: 'constant-vus',
    vus: 100,
    duration: '60s',
    env: { USER_MODE: 'multi' },
  },

  // Scenario 3: Single user, sustained load
  single_user_sustained: {
    executor: 'constant-arrival-rate',
    rate: 20,
    timeUnit: '1s',
    duration: '60s',
    preAllocatedVUs: 50,
    maxVUs: 100,
    env: { USER_MODE: 'single' },
  },

  // Scenario 4: Ramp up test
  ramp_up: {
    executor: 'ramping-vus',
    startVUs: 0,
    stages: [
      { duration: '30s', target: 50 },
      { duration: '60s', target: 50 },
      { duration: '30s', target: 100 },
      { duration: '60s', target: 100 },
      { duration: '30s', target: 0 },
    ],
    env: { USER_MODE: 'multi' },
  },
};

// Export options based on selected scenario
export const options = {
  scenarios: {
    default: scenarios[SCENARIO] || scenarios.single_user_burst,
  },
  thresholds: {
    http_req_duration: ['p(95)<500'],
    success_rate: ['rate>0.0'], // We expect rate limiting, so any success is ok
    error_rate: ['rate<0.01'], // Less than 1% errors
  },
};

// ============================================================================
// Setup
// ============================================================================
export function setup() {
  console.log(`
========================================
Rate Limiter Load Test
========================================
Base URL: ${BASE_URL}
Scenario: ${SCENARIO}
User Mode: ${scenarios[SCENARIO]?.env?.USER_MODE || 'single'}
========================================
  `);

  // Health check
  const healthRes = http.get(`${BASE_URL}/api/health`);
  if (healthRes.status !== 200) {
    console.error('Health check failed!');
  } else {
    const health = JSON.parse(healthRes.body);
    console.log(`Rate Limit Mode: ${health.mode}`);
  }

  return { startTime: Date.now() };
}

// ============================================================================
// Main Test Logic
// ============================================================================
export default function (data) {
  // Determine user ID based on mode
  const userMode = __ENV.USER_MODE || 'single';
  let userId;

  if (userMode === 'single') {
    // All VUs use the same user (hot partition test)
    userId = `${USER_PREFIX}-single`;
  } else {
    // Each VU gets a unique user (scale test)
    userId = `${USER_PREFIX}-${__VU}`;
  }

  // Make request
  const res = http.post(
    `${BASE_URL}/api/work`,
    JSON.stringify({ timestamp: Date.now() }),
    {
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': userId,
      },
      tags: { userId: userId },
    }
  );

  // Record metrics
  const isSuccess = res.status === 200;
  const isRateLimited = res.status === 429;
  const isError = res.status >= 500;

  successRate.add(isSuccess);
  rateLimitedRate.add(isRateLimited);
  errorRate.add(isError);

  // Parse response for additional metrics
  if (res.status === 200 || res.status === 429) {
    const remaining = parseInt(res.headers['X-Ratelimit-Remaining'] || '0', 10);
    rateLimitRemaining.add(remaining);

    // Try to extract retry count from body if available
    try {
      const body = JSON.parse(res.body);
      if (body.rateLimit && typeof body.rateLimit.remaining === 'number') {
        // Additional logging could go here
      }
    } catch (e) {
      // Ignore parse errors
    }
  }

  // Validate response
  check(res, {
    'status is 200 or 429': (r) => r.status === 200 || r.status === 429,
    'has rate limit headers': (r) =>
      r.headers['X-Ratelimit-Limit'] !== undefined,
    'no server errors': (r) => r.status < 500,
  });

  // Small random sleep to simulate realistic client behavior
  sleep(Math.random() * 0.1);
}

// ============================================================================
// Teardown - Summary
// ============================================================================
export function teardown(data) {
  const duration = (Date.now() - data.startTime) / 1000;
  console.log(`
========================================
Test Complete
========================================
Duration: ${duration.toFixed(2)}s
========================================
  `);
}

// ============================================================================
// Custom Summary Handler
// ============================================================================
export function handleSummary(data) {
  const summary = {
    timestamp: new Date().toISOString(),
    scenario: SCENARIO,
    metrics: {
      http_reqs: data.metrics.http_reqs?.values?.count || 0,
      http_req_duration_p50: data.metrics.http_req_duration?.values?.['p(50)'] || 0,
      http_req_duration_p95: data.metrics.http_req_duration?.values?.['p(95)'] || 0,
      http_req_duration_p99: data.metrics.http_req_duration?.values?.['p(99)'] || 0,
      success_rate: data.metrics.success_rate?.values?.rate || 0,
      rate_limited_rate: data.metrics.rate_limited_rate?.values?.rate || 0,
      error_rate: data.metrics.error_rate?.values?.rate || 0,
    },
  };

  // Console output
  console.log('\n========================================');
  console.log('RESULTS SUMMARY');
  console.log('========================================');
  console.log(`Total Requests: ${summary.metrics.http_reqs}`);
  console.log(`Success Rate (2xx): ${(summary.metrics.success_rate * 100).toFixed(2)}%`);
  console.log(`Rate Limited (429): ${(summary.metrics.rate_limited_rate * 100).toFixed(2)}%`);
  console.log(`Error Rate (5xx): ${(summary.metrics.error_rate * 100).toFixed(2)}%`);
  console.log(`Latency P50: ${summary.metrics.http_req_duration_p50.toFixed(2)}ms`);
  console.log(`Latency P95: ${summary.metrics.http_req_duration_p95.toFixed(2)}ms`);
  console.log(`Latency P99: ${summary.metrics.http_req_duration_p99.toFixed(2)}ms`);
  console.log('========================================\n');

  return {
    // コンテナ実行時は /work/results にマウントされる
    '/work/results/summary.json': JSON.stringify(summary, null, 2),
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
  };
}

// Simple text summary (k6 built-in is not available in all versions)
function textSummary(data, options) {
  let output = '';
  output += '\n     checks.........................: ';
  if (data.metrics.checks) {
    const passes = data.metrics.checks.values.passes || 0;
    const fails = data.metrics.checks.values.fails || 0;
    const total = passes + fails;
    const rate = total > 0 ? (passes / total * 100).toFixed(2) : '0.00';
    output += `${rate}% ✓ ${passes} ✗ ${fails}\n`;
  } else {
    output += 'no checks\n';
  }
  return output;
}
