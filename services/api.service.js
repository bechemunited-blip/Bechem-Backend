// services/api.service.js - BUFC Backend API Gateway
// Simplified from SRT's 3,818-line api.service.js
"use strict";

require("dotenv").config();

const ApiGateway = require("moleculer-web");
const { MoleculerClientError } = require("moleculer").Errors;

module.exports = {
  name: "api",
  mixins: [ApiGateway],

  settings: {
    port: process.env.PORT || 3001,

    // ── CORS ──
    cors: {
      origin: [
        "https://bufc-website.vercel.app",
        "http://localhost:3000",
        "http://localhost:3001",
      ],
      methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: [
        "Content-Type",
        "Authorization",
        "X-Requested-With",
      ],
      credentials: true,
      maxAge: 3600,
    },

    // ── Rate limiting ──
    rateLimit: {
      limit: 100,
      window: 60 * 1000, // 1 minute
      headers: true,
    },

    // ── Routes ──
    routes: [
      // ════════════════════════════════════════
      // AUTH ROUTES (Public)
      // ════════════════════════════════════════
      {
        path: "/api/auth",
        authorization: false,
        authentication: false,
        whitelist: [
          "users.register",
          "users.login",
          "users.forgotPassword",
          "users.resetPassword",
          "users.verifyToken",
        ],
        aliases: {
          "POST /register": "users.register",
          "POST /login": "users.login",
          "POST /forgot-password": "users.forgotPassword",
          "POST /reset-password": "users.resetPassword",
          "POST /verify-token": "users.verifyToken",
        },
        bodyParsers: { json: { limit: "1MB" } },
      },

      // ════════════════════════════════════════
      // USER ROUTES (Authenticated)
      // ════════════════════════════════════════
      {
        path: "/api/user",
        authorization: true,
        authentication: true,
        whitelist: [
          "users.getProfile",
          "users.updateProfile",
          "users.changePassword",
          "users.logout",
        ],
        aliases: {
          "GET /profile": "users.getProfile",
          "PATCH /profile": "users.updateProfile",
          "POST /change-password": "users.changePassword",
          "POST /logout": "users.logout",
        },
        bodyParsers: { json: { limit: "1MB" } },
      },

      // ════════════════════════════════════════
      // CONTACT ROUTES (Public submit, Admin list)
      // ════════════════════════════════════════
      {
        path: "/api/contact",
        whitelist: [
          "contact.submit",
          "contact.list",
          "contact.get",
          "contact.markAsRead",
        ],
        aliases: {
          "POST /": "contact.submit",
          "GET /": "contact.list",
          "GET /:id": "contact.get",
          "PATCH /:id/read": "contact.markAsRead",
        },
        onBeforeCall(ctx, route, req) {
          if (req.$params && req.$params.id) {
            ctx.params.id = req.$params.id;
          }
        },
        bodyParsers: { json: { limit: "1MB" } },
      },

      // ════════════════════════════════════════
      // COMMUNITY CSR ROUTES
      // ════════════════════════════════════════
      {
        path: "/api/community",
        whitelist: [
          "community.list",
          "community.get",
          "community.create",
          "community.update",
          "community.delete",
          "community.publish",
          "community.listByCategory",
        ],
        aliases: {
          "GET /": "community.list",
          "GET /category/:category": "community.listByCategory",
          "GET /:id": "community.get",
          "POST /": "community.create",
          "PATCH /:id": "community.update",
          "DELETE /:id": "community.delete",
          "POST /:id/publish": "community.publish",
        },
        onBeforeCall(ctx, route, req) {
          if (req.$params) {
            if (req.$params.id) ctx.params.id = req.$params.id;
            if (req.$params.category) ctx.params.category = req.$params.category;
          }
        },
        bodyParsers: { json: { limit: "2MB" } },
      },

      // ════════════════════════════════════════
      // FIXTURE ROUTES (Public)
      // ════════════════════════════════════════
      {
        path: "/api/fixtures",
        whitelist: [
              "fixture.getUpcoming",
              "fixture.getResults",
              "fixture.getLeagueTable",
              "fixture.getLive",
              "fixture.getMatch",
              "fixture.sync",
            ],
            aliases: {
                "GET /upcoming": "fixture.getUpcoming",
                "GET /results": "fixture.getResults",
                "GET /table": "fixture.getLeagueTable",
                "GET /live": "fixture.getLive",
                "GET /match/:matchId": "fixture.getMatch",
                "POST /sync": "fixture.sync",
              },

        bodyParsers: { json: { limit: "1MB" } },
      },

      //CONTACT ROUTES (Public submit, Admin list)
      {
        path: "api/contacts",
        whitelist : [
          "contact.submit",
          "contact.list",
          "contact.get",
          "contact.markAsRead",
          "contact.markAsResponded",
          "contact.getStats"
        ],
         aliases: {
          "POST /": "contact.submit",
          "GET /": "contact.list",
          "GET /stats": "contact.getStats",
          "GET /:id": "contact.get",
          "PATCH /:id/read": "contact.markAsRead",
          "PATCH /:id/respond": "contact.markAsResponded"
       }

      },

      // ════════════════════════════════════════
      // NOTIFICATIONS ROUTES (Authenticated)
      // ════════════════════════════════════════
{
  path: "/api/notifications",
  authorization: true,
  authentication: true,
  whitelist: [
    "notifications.list",
    "notifications.markAsRead",
    "notifications.getUnreadCount",
    "notifications.deleteNotification",
    "notifications.getPreferences",
    "notifications.updatePreferences"
  ],
  aliases: {
    "GET /": "notifications.list",
    "PATCH /read": "notifications.markAsRead",
    "GET /unread-count": "notifications.getUnreadCount",
    "DELETE /:id": "notifications.deleteNotification",
    "GET /preferences": "notifications.getPreferences",
    "PATCH /preferences": "notifications.updatePreferences"
  },
  bodyParsers: { json: { limit: "1MB" } },
},

      // ════════════════════════════════════════
      // HEALTH CHECK
      // ════════════════════════════════════════
      {
        path: "/api/health",
        aliases: {
          "GET /": "api.health",
        },
      },
    ],

    // ── 404 Handler ──
    onError(req, res, err) {
      res.setHeader("Content-Type", "application/json");
      res.writeHead(err.code || 500);
      res.end(
        JSON.stringify({
          success: false,
          message: err.message,
          code: err.type || "INTERNAL_ERROR",
        })
      );
    },
  },

  actions: {
    /**
     * Health check endpoint
     */
    health: {
      rest: "GET /",
      handler() {
        return {
          success: true,
          service: "BUFC Backend",
          status: "running",
          timestamp: new Date().toISOString(),
        };
      },
    },
  },

  methods: {
    /**
     * Authenticate request - extract JWT from Authorization header
     */
    async authenticate(ctx, route, req) {
      const auth = req.headers["authorization"];

      if (auth && auth.startsWith("Bearer ")) {
        const token = auth.slice(7);
        try {
          const decoded = await ctx.call("users.verifyToken", { token });
          ctx.meta.user = decoded;
          return decoded;
        } catch (err) {
          throw new MoleculerClientError(
            "Invalid or expired token",
            401,
            "UNAUTHORIZED"
          );
        }
      }

      // No token - let middleware decide if auth is needed
      return null;
    },

    /**
     * Authorize request - handled by RBAC middleware at action level
     */
    async authorize(ctx, route, req) {
      const user = ctx.meta.user;
      if (route.opts?.authorization && !user) {
        throw new MoleculerClientError(
          "Authentication required",
          401,
          "UNAUTHORIZED"
        );
      }
      return user;
    },
  },

  started() {
    this.logger.info(
      `🟢 BUFC API Gateway listening on port ${this.settings.port}`
    );
  },
};
