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
        "https://bechem-frontend.vercel.app",
        "https://bechem-frontend-rho.vercel.app",
        "https://bufc-website.vercel.app",
        "https://bufc-website-m1a3.vercel.app",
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
      // USER AVATAR UPLOAD (Authenticated - Multipart)
      // ════════════════════════════════════════
      {
        path: "/api/user/avatar",
        authorization: true,
        authentication: true,
        mappingPolicy: "restrict",

        // Disable JSON/urlencoded parsers for multipart file uploads
        bodyParsers: {
          json: false,
          urlencoded: false,
        },

        // Busboy config for avatar upload
        busboyConfig: {
          limits: {
            files: 1,
            fileSize: 10 * 1024 * 1024, // 10MB for avatars
          },
        },

        whitelist: ["users.uploadAvatar"],

        aliases: {
          "POST /": "multipart:users.uploadAvatar",
        },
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
      // FAN WALL POSTS (Public read + Auth write)
      // ════════════════════════════════════════
      {
        path: "/api/fan-posts",
        authorization: true,
        authentication: true,
        whitelist: [
          "community-posts.list",
          "community-posts.get",
          "community-posts.create",
          "community-posts.update",
          "community-posts.delete",
          "community-posts.like",
          "community-posts.flag",
        ],
        aliases: {
          "GET /": "community-posts.list",
          "GET /:id": "community-posts.get",
          "POST /": "community-posts.create",
          "PATCH /:id": "community-posts.update",
          "DELETE /:id": "community-posts.delete",
          "POST /:id/like": "community-posts.like",
          "POST /:id/flag": "community-posts.flag",
        },
        onBeforeCall(ctx, route, req) {
          if (req.$params?.id) ctx.params.id = req.$params.id;
        },
        bodyParsers: { json: { limit: "2MB" } },
      },

      // FAN WALL POSTS - Admin moderation
      {
        path: "/api/admin/fan-posts",
        authentication: true,
        authorization: true,
        whitelist: [
          "community-posts.listFlagged",
          "community-posts.pin",
          "community-posts.hide",
        ],
        aliases: {
          "GET /flagged": "community-posts.listFlagged",
          "POST /:id/pin": "community-posts.pin",
          "POST /:id/hide": "community-posts.hide",
        },
        onBeforeCall(ctx, route, req) {
          if (req.$params?.id) ctx.params.id = req.$params.id;
        },
        bodyParsers: { json: { limit: "1MB" } },
      },

      // ════════════════════════════════════════
      // COMMENTS (Public read + Auth write)
      // ════════════════════════════════════════
      {
        path: "/api/comments",
        authorization: true,
        authentication: true,
        whitelist: [
          "comments.list",
          "comments.create",
          "comments.update",
          "comments.delete",
          "comments.like",
        ],
        aliases: {
          "GET /": "comments.list",
          "POST /": "comments.create",
          "PATCH /:id": "comments.update",
          "DELETE /:id": "comments.delete",
          "POST /:id/like": "comments.like",
        },
        onBeforeCall(ctx, route, req) {
          if (req.$params?.id) ctx.params.id = req.$params.id;
        },
        bodyParsers: { json: { limit: "1MB" } },
      },

      // COMMENTS - Admin moderation
      {
        path: "/api/admin/comments",
        authentication: true,
        authorization: true,
        whitelist: ["comments.hide"],
        aliases: {
          "POST /:id/hide": "comments.hide",
        },
        onBeforeCall(ctx, route, req) {
          if (req.$params?.id) ctx.params.id = req.$params.id;
        },
        bodyParsers: { json: { limit: "1MB" } },
      },

      // ════════════════════════════════════════
      // POLLS (Public read + Auth vote)
      // ════════════════════════════════════════
      {
        path: "/api/polls",
        authorization: true,
        authentication: true,
        whitelist: [
          "polls.list",
          "polls.get",
          "polls.vote",
          "polls.results",
          "polls.myVote",
        ],
        aliases: {
          "GET /": "polls.list",
          "GET /:id": "polls.get",
          "POST /:id/vote": "polls.vote",
          "GET /:id/results": "polls.results",
          "GET /:id/my-vote": "polls.myVote",
        },
        onBeforeCall(ctx, route, req) {
          if (req.$params?.id) ctx.params.id = req.$params.id;
        },
        bodyParsers: { json: { limit: "1MB" } },
      },

      // POLLS - Admin CRUD
      {
        path: "/api/admin/polls",
        authentication: true,
        authorization: true,
        whitelist: [
          "polls.create",
          "polls.update",
          "polls.close",
          "polls.delete",
        ],
        aliases: {
          "POST /": "polls.create",
          "PATCH /:id": "polls.update",
          "POST /:id/close": "polls.close",
          "DELETE /:id": "polls.delete",
        },
        onBeforeCall(ctx, route, req) {
          if (req.$params?.id) ctx.params.id = req.$params.id;
        },
        bodyParsers: { json: { limit: "1MB" } },
      },

      // ════════════════════════════════════════
      // COMMUNITY EVENTS (Public read + Auth RSVP)
      // ════════════════════════════════════════
      {
        path: "/api/events",
        authorization: true,
        authentication: true,
        whitelist: [
          "community-events.list",
          "community-events.get",
          "community-events.rsvp",
          "community-events.cancelRsvp",
          "community-events.myRsvp",
          "community-events.attendees",
        ],
        aliases: {
          "GET /": "community-events.list",
          "GET /:id": "community-events.get",
          "POST /:id/rsvp": "community-events.rsvp",
          "DELETE /:id/rsvp": "community-events.cancelRsvp",
          "GET /:id/my-rsvp": "community-events.myRsvp",
          "GET /:id/attendees": "community-events.attendees",
        },
        onBeforeCall(ctx, route, req) {
          if (req.$params?.id) ctx.params.id = req.$params.id;
        },
        bodyParsers: { json: { limit: "1MB" } },
      },

      // COMMUNITY EVENTS - Admin CRUD
      {
        path: "/api/admin/events",
        authentication: true,
        authorization: true,
        whitelist: [
          "community-events.create",
          "community-events.update",
          "community-events.cancel",
          "community-events.delete",
        ],
        aliases: {
          "POST /": "community-events.create",
          "PATCH /:id": "community-events.update",
          "POST /:id/cancel": "community-events.cancel",
          "DELETE /:id": "community-events.delete",
        },
        onBeforeCall(ctx, route, req) {
          if (req.$params?.id) ctx.params.id = req.$params.id;
        },
        bodyParsers: { json: { limit: "1MB" } },
      },
      // MEDIA UPLOAD ROUTES (Authenticated)
      // ════════════════════════════════════════
      {
        path: "/api/media",
        authorization: true,
        authentication: true,
        mappingPolicy: "restrict",

        // Disable JSON/urlencoded parsers for multipart file uploads
        bodyParsers: {
          json: false,
          urlencoded: false,
        },

        // Busboy config for multipart file handling
        busboyConfig: {
          limits: {
            files: 10,
            fileSize: 100 * 1024 * 1024, // 100MB per file
          },
        },

        whitelist: ["media.*"],

        aliases: {
          // Single file upload (multipart stream)
          "POST /upload": "multipart:media.upload",
          // Base64 upload (uses JSON body - handled by action params)
          "POST /upload-base64": "media.uploadBase64",
          // Delete file (POST because publicId contains slashes)
          "POST /delete": "media.delete",
          // Get file info (POST because publicId contains slashes)
          "POST /info": "media.getInfo",
          // Get transformed URL
          "POST /transform": "media.getTransformedUrl",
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