"use strict";

const dbUtils = require("../utils/db.utils");

/**
 * Middleware to normalize all *_id fields before any action executes.
 * Works safely for nested params, skips cyclic or non-plain objects.
 */
module.exports = {
  name: "DBIdNormalizer",

  localAction(next, action) {
    return async function normalizedAction(ctx) {
      try {
        if (ctx.params && typeof ctx.params === "object") {
          const seen = new WeakSet();

          const normalizeIds = (obj, depth = 0) => {
            if (depth > 5 || !obj || typeof obj !== "object") return;
            if (seen.has(obj)) return;
            seen.add(obj);

            for (const key of Object.keys(obj)) {
              const val = obj[key];

              // Normalize any field ending with "id" (case-insensitive)
              if (
                typeof val === "string" &&
                key.match(/id$/i) &&
                dbUtils.isValidId(val)
              ) {
                obj[key] = dbUtils.normalizeId(val);
              }

              // Recurse only into plain objects or arrays
              else if (val && typeof val === "object" && !Array.isArray(val.constructor)) {
                normalizeIds(val, depth + 1);
              } else if (Array.isArray(val)) {
                for (const v of val) {
                  if (v && typeof v === "object") normalizeIds(v, depth + 1);
                }
              }
            }
          };

          normalizeIds(ctx.params);
        }
      } catch (err) {
        ctx.broker.logger.warn(
          `[DBIdNormalizer] Failed to normalize IDs: ${err.message}`
        );
      }

      return next(ctx);
    };
  },
};
