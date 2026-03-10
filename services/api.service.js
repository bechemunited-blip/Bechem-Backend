// services/api.service.js - BUFC Backend API Gateway (ENHANCED with OAuth)
// Simplified from SRT's 3,818-line api.service.js
"use strict";

require("dotenv").config();

const ApiGateway = require("moleculer-web");
const { MoleculerClientError } = require("moleculer").Errors;
const passport = require("passport");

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
          "users.refreshToken",
          "users.verifyEmail",
          "users.resendVerification",
        ],
        aliases: {
          "POST /register": "users.register",
          "POST /login": "users.login",
          "POST /forgot-password": "users.forgotPassword",
          "POST /reset-password": "users.resetPassword",
          "POST /verify-token": "users.verifyToken",
          "POST /refresh-token": "users.refreshToken",
          "POST /verify-email": "users.verifyEmail",
          "POST /resend-verification": "users.resendVerification",
        },
        bodyParsers: { json: { limit: "1MB" } },
      },

      // ════════════════════════════════════════
      // GOOGLE OAUTH ROUTES (NEW)
      // ════════════════════════════════════════
      {
        path: "/api/auth/google",
        
        use: [passport.initialize()],

        mappingPolicy: "restrict",
        
        aliases: {
          // Initiate Google OAuth flow
          "GET /": (req, res) => {
            passport.authenticate("google", {
              scope: ["profile", "email"],
              session: false,
            })(req, res);
          },

          // OAuth callback
          // OAuth callback
          "GET /callback": (req, res, next) => {
            passport.authenticate("google", {
              session: false,
            })(req, res, (err) => {
              if (err) {
                console.error("Google OAuth error:", err);
                // Use proper HTTP redirect for Moleculer Web
                res.writeHead(302, {
                  Location: `${process.env.FRONTEND_URL}/login?error=oauth_failed`
                });
                return res.end();
              }

              const { token, user } = req.user;

              // Redirect to frontend with token using proper HTTP redirect
              res.writeHead(302, {
                Location: `${process.env.FRONTEND_URL}/auth/success?token=${token}`
              });
              res.end();
            });
          },
        },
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
            ],
            aliases: {
                "GET /upcoming": "fixture.getUpcoming",
                "GET /results": "fixture.getResults",
                "GET /table": "fixture.getLeagueTable",
                "GET /live": "fixture.getLive",
                "GET /match/:matchId": "fixture.getMatch",
              },

        bodyParsers: { json: { limit: "1MB" } },
      },

      {
          path: "/api/admin/fixtures",
          authentication: true,   
          authorization: true,    
          whitelist: ["fixture.sync", "fixture.checkAPI"],  
          aliases: {
            "POST /sync": "fixture.sync",
            "GET /health": "fixture.checkAPI",  
          },
          bodyParsers: { json: { limit: "1MB" } },
    },

      // CONTACT - Public (submit only)
      {
        path: "/api/contacts",
        authorization: false,
        authentication: false,
        whitelist: ["contact.submit"],
        aliases: {
          "POST /": "contact.submit",
        },
        bodyParsers: { json: { limit: "1MB" } },
      },

      // CONTACT - Admin protected (list, get, update status)
      {
        path: "/api/admin/contacts",
        authentication: true,
        authorization: true,
        whitelist: [
          "contact.list",
          "contact.get",
          "contact.markAsRead",
          "contact.markAsResponded",
          "contact.getStats",
        ],
        aliases: {
          "GET /": "contact.list",
          "GET /stats": "contact.getStats",
          "GET /:id": "contact.get",
          "PATCH /:id/read": "contact.markAsRead",
          "PATCH /:id/respond": "contact.markAsResponded",
        },
        onBeforeCall(ctx, route, req) {
          if (req.$params && req.$params.id) {
            ctx.params.id = req.$params.id;
          }
        },
        bodyParsers: { json: { limit: "1MB" } },
      },

      // ════════════════════════════════════════
      // NOTIFICATIONS ROUTES (Authenticated)
      // ════════════════════════════════════════
      {
        path: "/api/notifications",
        authorization: true,
        authentication: true,
        mappingPolicy: "restrict",
        whitelist: [
          "notifications.list",
          "notifications.markAsRead",
          "notifications.getUnreadCount",
          "notifications.deleteNotification",
          "notifications.getPreferences",
          "notifications.updatePreferences",
        ],
        aliases: {
          "GET /": "notifications.list",
          "GET /unread-count": "notifications.getUnreadCount",
          "GET /preferences": "notifications.getPreferences",
          "PATCH /read": "notifications.markAsRead",
          "PATCH /preferences": "notifications.updatePreferences",
          "DELETE /:id": "notifications.deleteNotification",
        },
        onBeforeCall(ctx, route, req) {
          if (req.$params && req.$params.id) {
            ctx.params.id = req.$params.id;
          }
        },
        bodyParsers: { json: { limit: "1MB" } },
      },

      // ════════════════════════════════════════
      // ADMIN: NOTIFICATION MANAGEMENT ROUTES
      // ════════════════════════════════════════
      // {
      //   path: "/api/admin/notifications",
      //   authorization: true,
      //   authentication: true,
      //   mappingPolicy: "restrict",
      //   whitelist: [
      //     "notifications.create",
      //     "notifications.createBulk",
      //     "notifications.cleanupExpired",
      //   ],
      //   aliases: {
      //     "POST /create": "notifications.create",
      //     "POST /bulk": "notifications.createBulk",
      //     "DELETE /expired": "notifications.cleanupExpired",
      //   },
      //   bodyParsers: { json: { limit: "1MB" } },
      // },

      // ════════════════════════════════════════
      // EMAIL SERVICE STATS (Admin)
      // ════════════════════════════════════════
      {
        path: "/api/admin/email",
        authorization: true,
        authentication: true,
        whitelist: ["email.getStats"],
        aliases: {
          "GET /stats": "email.getStats",
        },
      },

      // ════════════════════════════════════════

      // ════════════════════════════════════════
      // ADMIN: USER MANAGEMENT ROUTES
      // ════════════════════════════════════════
      {
        path: "/api/admin/users",
        authorization: true,
        authentication: true,
        
        whitelist: [
          "users.listUsers",
          "users.getUser",
          "users.updateUser",
          "users.deleteUser",
          "users.getStats",
          "users.searchUsers",
        ],
        
        aliases: {
          "GET /": "users.listUsers",
          "GET /stats": "users.getStats",
          "GET /search": "users.searchUsers",
          "GET /:id": "users.getUser",
          "PATCH /:id": "users.updateUser",
          "DELETE /:id": "users.deleteUser",
        },
        
        onBeforeCall(ctx, route, req) {
          // Map URL params to context params
          if (req.$params?.id) {
            ctx.params.id = req.$params.id;
          }
          
          // Map query parameters for pagination and filtering
          if (req.query) {
            if (req.query.page) ctx.params.page = req.query.page;
            if (req.query.limit) ctx.params.limit = req.query.limit;
            if (req.query.role) ctx.params.role = req.query.role;
            if (req.query.query) ctx.params.query = req.query.query;
            if (req.query.isActive !== undefined) ctx.params.isActive = req.query.isActive;
          }
        },
        
        bodyParsers: { json: { limit: "1MB" } },
      },

      // ════════════════════════════════════════
      // ADMIN: TEMPLATE MANAGEMENT ROUTES
      // ════════════════════════════════════════
      {
        path: "/api/admin/templates",
        authorization: true,
        authentication: true,
        
        whitelist: [
          "template.list",
          "template.get",
          "template.getByName",
          "template.create",
          "template.update",
          "template.delete",
          "template.render",
        ],
        
        aliases: {
          "GET /": "template.list",
          "GET /:id": "template.get",
          "GET /name/:name": "template.getByName",
          "POST /": "template.create",
          "POST /render": "template.render",
          "PATCH /:id": "template.update",
          "DELETE /:id": "template.delete",
        },
        
        onBeforeCall(ctx, route, req) {
          // Map URL params to context params
          if (req.$params?.id) {
            ctx.params.id = req.$params.id;
          }
          if (req.$params?.name) {
            ctx.params.name = req.$params.name;
          }
          
          // Map query parameters for pagination and filtering
          if (req.query) {
            if (req.query.page) ctx.params.page = req.query.page;
            if (req.query.limit) ctx.params.limit = req.query.limit;
            if (req.query.type) ctx.params.type = req.query.type;
            if (req.query.category) ctx.params.category = req.query.category;
            if (req.query.isActive !== undefined) ctx.params.isActive = req.query.isActive;
          }
        },
        
        bodyParsers: { json: { limit: "1MB" } },
      },
      // ════════════════════════════════════════
      // DEVELOPMENT ROUTES (Testing only)
      // ════════════════════════════════════════
      {
        path: "/dev/verification-token",
        authorization: false,
        authentication: false,
        mappingPolicy: "restrict",
        aliases: {
          "GET /:email": "api.getVerificationToken",
        },
        onBeforeCall(ctx, route, req) {
          if (req.$params?.email) {
            ctx.params.email = req.$params.email;
          }
        },
      },

      {
        path: "/dev/reset-token",
        authorization: false,
        authentication: false,
        mappingPolicy: "restrict",
        aliases: {
          "GET /:email": "api.getResetToken",
        },
        onBeforeCall(ctx, route, req) {
          if (req.$params?.email) {
            ctx.params.email = req.$params.email;
          }
        },
      },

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
          version: "1.0.0-enhanced",
          features: ["oauth", "email-retry", "rate-limiting"],
        };
      },
    },

    /**
     * Development: Get verification token for a user by email
     * Only works in development mode
     */
    getVerificationToken: {
      params: {
        email: { type: "email" },
      },
      async handler(ctx) {
        if (process.env.NODE_ENV !== "development") {
          throw new MoleculerClientError(
            "This endpoint is only available in development mode",
            403,
            "FORBIDDEN"
          );
        }

        const user = await ctx.call("user.model.findOne", {
          query: { email: ctx.params.email.toLowerCase() },
        });

        if (!user) {
          throw new MoleculerClientError(
            `User with email ${ctx.params.email} not found`,
            404,
            "NOT_FOUND"
          );
        }

        return {
          success: true,
          message: "Verification token retrieved",
          email: user.email,
          emailVerificationToken: user.emailVerificationToken,
          name: user.name,
          note: "Copy the emailVerificationToken and use it with POST /api/auth/verify-email with the token parameter to complete registration"
        };
      },
    },

    /**
     * Development: Get reset password token for a user by email
     * Only works in development mode
     */
    getResetToken: {
      params: {
        email: { type: "email" },
      },
      async handler(ctx) {
        if (process.env.NODE_ENV !== "development") {
          throw new MoleculerClientError(
            "This endpoint is only available in development mode",
            403,
            "FORBIDDEN"
          );
        }

        const user = await ctx.call("user.model.findOne", {
          query: { email: ctx.params.email.toLowerCase() },
        });

        if (!user) {
          throw new MoleculerClientError(
            `User with email ${ctx.params.email} not found`,
            404,
            "NOT_FOUND"
          );
        }

        if (!user.resetPasswordToken) {
          throw new MoleculerClientError(
            `No active reset token for ${ctx.params.email}. Call POST /api/auth/forgot-password first.`,
            400,
            "NO_RESET_TOKEN"
          );
        }

        return {
          success: true,
          message: "Reset password token retrieved",
          email: user.email,
          resetPasswordToken: user.resetPasswordToken,
          resetPasswordExpires: user.resetPasswordExpires,
          name: user.name,
          note: "Copy the resetPasswordToken and use it with POST /api/auth/reset-password along with the new password"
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

      // Require authentication on protected routes
      if (route.authorization && !user) {
        throw new MoleculerClientError(
          "Authentication required",
          401,
          "UNAUTHORIZED"
        );
      }

      // Require admin role for all /api/admin/* routes
      const pathname = req.parsedUrl?.pathname ?? req.url ?? "";
      if (pathname.startsWith("/api/admin/")) {
        if (!user || user.role !== "admin") {
          throw new MoleculerClientError(
            "Access denied. Admin privileges required.",
            403,
            "FORBIDDEN"
          );
        }
      }

      return user;
    },
  },

  created() {
    // Initialize Passport with Google OAuth strategy
    try {
      const passportConfig = require("../config/passport");
      this.passport = passportConfig(this.broker);
      this.logger.info("✅ Google OAuth strategy initialized");
    } catch (error) {
      this.logger.warn("⚠️ Google OAuth not configured:", error.message);
    }
  },

  started() {
    this.logger.info(
      `🟢 BUFC API Gateway listening on port ${this.settings.port}`
    );
    this.logger.info("🔒 Enhanced with Google OAuth, Email Retry, and Rate Limiting");
  },
};