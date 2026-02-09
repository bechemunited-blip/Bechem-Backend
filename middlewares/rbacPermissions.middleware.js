// middlewares/rbacPermissions.middleware.js - BUFC Backend
// Simplified from SRT: only admin vs fan role check
"use strict";

const { MoleculerClientError } = require("moleculer").Errors;

/**
 * BUFC RBAC Middleware
 *
 * Checks action-level auth requirements:
 * - action.auth = "required"  -> any authenticated user
 * - action.auth = "admin"     -> admin role only
 * - action.auth = undefined   -> public (no auth needed)
 */
module.exports = {
  name: "BUFCRBACMiddleware",

  localAction(next, action) {
    // No auth requirement on this action - pass through
    if (!action.auth) {
      return next;
    }

    return async function (ctx) {
      const user = ctx.meta.user;

      // Check if user is authenticated
      if (!user) {
        throw new MoleculerClientError(
          "Authentication required",
          401,
          "UNAUTHORIZED"
        );
      }

      // Check admin-only access
      if (action.auth === "admin" && user.role !== "admin") {
        throw new MoleculerClientError(
          "Admin access required",
          403,
          "FORBIDDEN"
        );
      }

      return next(ctx);
    };
  },
};
