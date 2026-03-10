"use strict";

const os = require("os");

/**
 * Moleculer Configuration - BUFC Backend
 *
 * Simplified from SRT backend:
 * - Removed organizationScoping middleware (no multi-tenant)
 * - Removed fieldPermissions middleware (no sensitive profile fields)
 * - Removed audit-trail middleware (not needed in Phase 1)
 */
module.exports = {
  nodeID: os.hostname().toLowerCase() + "-" + process.pid,

  logger: true,
  logLevel: process.env.LOG_LEVEL || "info",

  // Cache disabled for now - enable per-action where needed (e.g. fixtures)
  cacher: false,

  /**
   * Transporter for distributed (multi-container) mode.
   *
   * - null (default) -> in-process communication, no external broker needed.
   *   Used when SERVICES env var is unset (local monolith dev with docker-compose.yml).
   *
   * - Redis URL -> Moleculer publishes/subscribes via Redis pub/sub.
   *   Used in production (Render.com) and local distributed dev
   *   (docker-compose.distributed.yml).
   *
   * Set via environment variable:
   *   TRANSPORTER=redis://:<password>@<host>:<port>/0
   */
  transporter: process.env.TRANSPORTER || null,

  // Metrics (useful for debugging)
  metrics: false,

  /**
   * Middleware registration
   * ORDER MATTERS - earlier middlewares execute first
   *
   * BUFC uses only 2 middlewares (SRT had 5):
   * 1. dbIdNormalizer - Normalizes database IDs across MongoDB/NeDB
   * 2. rbacPermissions - Simplified role check (admin vs fan)
   */
  middlewares: [
    require("./middlewares/dbIdNormalizer.middleware"),
    require("./middlewares/rbacPermissions.middleware"),
  ],

  /**
   * Request timeout - 30 seconds
   */
  requestTimeout: 30 * 1000,

  /**
   * Retry policy
   */
  retryPolicy: {
    enabled: true,
    retries: 3,
    delay: 100,
    maxDelay: 1000,
    factor: 2,
    check: (err) => err && !!err.retryable,
  },

  /**
   * Maximum call level for nested calls
   */
  maxCallLevel: 50,

  /**
   * Circuit breaker
   */
  circuitBreaker: {
    enabled: true,
    threshold: 0.5,
    minRequestCount: 20,
    windowTime: 60,
    halfOpenTime: 10 * 1000,
    check: (err) => err && err.code >= 500,
  },

  /**
   * Validator - fastest-validator
   */
  validator: true,
};
