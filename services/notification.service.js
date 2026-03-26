// services/notification.service.js - BUFC Backend
// Notification management service
"use strict";

const { MoleculerClientError } = require("moleculer").Errors;

module.exports = {
  name: "notifications",

  dependencies: [
    "notification.model",
    "notificationPreference.model",
  ],

  /**
   * Service settings
   */
  settings: {
    defaultPageSize: 20,
    maxPageSize: 100,
    
    // Default expiry for different notification types (in days)
    expiryDays: {
      system: 30,
      match_reminder: 7,
      match_result: 30,
      community_update: 60,
      contact_response: 90,
      admin_alert: 30,
      welcome: 90,
      fan_post_alert: 7,
      poll_update: 14,
      event_update: 30,
      event_reminder: 3,
    },
  },

  /**
   * Service actions
   */
  actions: {
    // ═══════════════════════════════════════════════
    // USER: LIST NOTIFICATIONS
    // ═══════════════════════════════════════════════

    /**
     * List user's notifications with filtering and pagination
     * AUTHENTICATED
     */
    list: {
      rest: "GET /",
      params: {
        isRead: { type: "boolean", optional: true, convert: true },
        type: { 
          type: "enum", 
          values: [
            "system", "match_reminder", "match_result",
            "community_update", "contact_response", "admin_alert", "welcome",
            "fan_post_alert", "poll_update", "event_update", "event_reminder"
          ],
          optional: true 
        },
        priority: { 
          type: "enum", 
          values: ["low", "normal", "high", "urgent"],
          optional: true 
        },
        page: { type: "number", integer: true, min: 1, default: 1, convert: true },
        pageSize: { 
          type: "number", 
          integer: true, 
          min: 1, 
          max: 100, 
          default: 20, 
          convert: true 
        },
      },
      async handler(ctx) {
        const userId = ctx.meta.user?.id;
        if (!userId) {
          throw new MoleculerClientError(
            "Authentication required",
            401,
            "UNAUTHORIZED"
          );
        }

        const { isRead, type, priority, page, pageSize } = ctx.params;

        try {
          // Build query
          const query = { userId };
          if (typeof isRead !== "undefined") query.isRead = isRead;
          if (type) query.type = type;
          if (priority) query.priority = priority;

          // Calculate pagination
          const offset = (page - 1) * pageSize;

          // Fetch notifications
          const [notifications, total] = await Promise.all([
            ctx.call("notification.model.find", {
              query,
              limit: pageSize,
              offset,
              sort: "-createdAt",
            }),
            ctx.call("notification.model.count", { query }),
          ]);

          const totalPages = Math.ceil(total / pageSize);

          return {
            success: true,
            data: notifications,
            pagination: {
              page,
              pageSize,
              total,
              totalPages,
              hasNext: page < totalPages,
              hasPrev: page > 1,
            },
          };
        } catch (error) {
          this.logger.error("Failed to list notifications:", error);
          throw new MoleculerClientError(
            "Failed to fetch notifications",
            500,
            "FETCH_FAILED",
            { error: error.message }
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // USER: GET UNREAD COUNT
    // ═══════════════════════════════════════════════

    /**
     * Get count of unread notifications for user
     * AUTHENTICATED
     */
    getUnreadCount: {
      rest: "GET /unread-count",
      async handler(ctx) {
        const userId = ctx.meta.user?.id;
        if (!userId) {
          throw new MoleculerClientError(
            "Authentication required",
            401,
            "UNAUTHORIZED"
          );
        }

        try {
          const count = await ctx.call("notification.model.count", {
            query: { userId, isRead: false },
          });

          return {
            success: true,
            data: { unreadCount: count },
          };
        } catch (error) {
          this.logger.error("Failed to get unread count:", error);
          throw new MoleculerClientError(
            "Failed to get unread count",
            500,
            "COUNT_FAILED",
            { error: error.message }
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // USER: MARK AS READ
    // ═══════════════════════════════════════════════

    /**
     * Mark notifications as read
     * Can mark single notification or all notifications
     */
    markAsRead: {
      rest: "PATCH /read",
      params: {
        notificationId: { type: "string", optional: true },
        markAll: { type: "boolean", optional: true, default: false },
      },
      async handler(ctx) {
        const userId = ctx.meta.user?.id;
        if (!userId) {
          throw new MoleculerClientError(
            "Authentication required",
            401,
            "UNAUTHORIZED"
          );
        }

        const { notificationId, markAll } = ctx.params;

        try {
          if (markAll) {
            // Find all unread notifications for this user
            const unread = await ctx.call("notification.model.find", {
              query: { userId, isRead: false },
              fields: ["_id"],
            });

            // Update each one individually
            await Promise.all(
              unread.map((n) =>
                ctx.call("notification.model.update", {
                  id: n._id.toString(),
                  isRead: true,
                  readAt: new Date(),
                })
              )
            );

            this.logger.info(`📖 User ${userId} marked all notifications as read`);

            return {
              success: true,
              message: "All notifications marked as read",
              data: { updatedCount: unread.length },
            };
          } else if (notificationId) {
            // Mark specific notification as read
            const notification = await ctx.call("notification.model.get", {
              id: notificationId,
            });

            if (!notification) {
              throw new MoleculerClientError(
                "Notification not found",
                404,
                "NOT_FOUND"
              );
            }

            // Verify ownership
            if (notification.userId.toString() !== userId) {
              throw new MoleculerClientError(
                "Access denied",
                403,
                "FORBIDDEN"
              );
            }

            if (!notification.isRead) {
              const updated = await ctx.call("notification.model.update", {
                id: notificationId,
                isRead: true,
                readAt: new Date(),
              });

              return {
                success: true,
                message: "Notification marked as read",
                data: updated,
              };
            }

            return {
              success: true,
              message: "Notification already marked as read",
              data: notification,
            };
          } else {
            throw new MoleculerClientError(
              "Either notificationId or markAll must be provided",
              400,
              "INVALID_PARAMS"
            );
          }
        } catch (error) {
          if (error.code === "NOT_FOUND" || error.code === "FORBIDDEN" || error.code === "INVALID_PARAMS") {
            throw error;
          }

          this.logger.error("Failed to mark notification as read:", error);
          throw new MoleculerClientError(
            "Failed to update notification",
            500,
            "UPDATE_FAILED",
            { error: error.message }
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // USER: DELETE NOTIFICATION
    // ═══════════════════════════════════════════════

    /**
     * Delete a notification
     * AUTHENTICATED
     */
    deleteNotification: {
      rest: "DELETE /:id",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const userId = ctx.meta.user?.id;
        if (!userId) {
          throw new MoleculerClientError(
            "Authentication required",
            401,
            "UNAUTHORIZED"
          );
        }

        const { id } = ctx.params;

        try {
          const notification = await ctx.call("notification.model.get", { id });

          if (!notification) {
            throw new MoleculerClientError(
              "Notification not found",
              404,
              "NOT_FOUND"
            );
          }

          // Verify ownership
          if (notification.userId.toString() !== userId) {
            throw new MoleculerClientError(
              "Access denied",
              403,
              "FORBIDDEN"
            );
          }

          await ctx.call("notification.model.remove", { id });

          this.logger.info(`🗑️ User ${userId} deleted notification ${id}`);

          return {
            success: true,
            message: "Notification deleted successfully",
          };
        } catch (error) {
          if (error.code === "NOT_FOUND" || error.code === "FORBIDDEN") {
            throw error;
          }

          this.logger.error("Failed to delete notification:", error);
          throw new MoleculerClientError(
            "Failed to delete notification",
            500,
            "DELETE_FAILED",
            { error: error.message }
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // USER: GET PREFERENCES
    // ═══════════════════════════════════════════════

    /**
     * Get user's notification preferences
     * AUTHENTICATED
     */
    getPreferences: {
      rest: "GET /preferences",
      async handler(ctx) {
        const userId = ctx.meta.user?.id;
        if (!userId) {
          throw new MoleculerClientError(
            "Authentication required",
            401,
            "UNAUTHORIZED"
          );
        }

        try {
          const results = await ctx.call("notificationPreference.model.find", {
            query: { userId },
            limit: 1,
          });
          let preferences = results[0] || null;

          // Create default preferences if none exist
          if (!preferences) {
            preferences = await this.actions.createDefaultPreferences(
              { userId },
              { parentCtx: ctx }
            );
          }

          return {
            success: true,
            data: preferences,
          };
        } catch (error) {
          this.logger.error("Failed to get notification preferences:", error);
          throw new MoleculerClientError(
            "Failed to fetch preferences",
            500,
            "FETCH_FAILED",
            { error: error.message }
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // USER: UPDATE PREFERENCES
    // ═══════════════════════════════════════════════

    /**
     * Update user's notification preferences
     * AUTHENTICATED
     */
    updatePreferences: {
      rest: "PATCH /preferences",
      params: {
        system: { type: "object", optional: true },
        matchReminders: { type: "object", optional: true },
        matchResults: { type: "object", optional: true },
        communityUpdates: { type: "object", optional: true },
        contactResponses: { type: "object", optional: true },
        adminAlerts: { type: "object", optional: true },
        muteAll: { type: "boolean", optional: true },
        muteUntil: { type: "date", optional: true, convert: true },
      },
      async handler(ctx) {
        const userId = ctx.meta.user?.id;
        if (!userId) {
          throw new MoleculerClientError(
            "Authentication required",
            401,
            "UNAUTHORIZED"
          );
        }

        try {
          // Find existing preferences
          const results = await ctx.call("notificationPreference.model.find", {
            query: { userId },
            limit: 1,
          });
          let preferences = results[0] || null;

          // Create if doesn't exist
          if (!preferences) {
            preferences = await this.actions.createDefaultPreferences(
              { userId },
              { parentCtx: ctx }
            );
          }

          // Update preferences
          const updateData = {};
          const allowedFields = [
            "system", "matchReminders", "matchResults",
            "communityUpdates", "contactResponses", "adminAlerts",
            "muteAll", "muteUntil"
          ];

          for (const field of allowedFields) {
            if (ctx.params[field] !== undefined) {
              updateData[field] = ctx.params[field];
            }
          }

          const updated = await ctx.call("notificationPreference.model.update", {
            id: preferences._id.toString(),
            ...updateData,
          });

          this.logger.info(`⚙️ User ${userId} updated notification preferences`);

          return {
            success: true,
            message: "Preferences updated successfully",
            data: updated,
          };
        } catch (error) {
          this.logger.error("Failed to update notification preferences:", error);
          throw new MoleculerClientError(
            "Failed to update preferences",
            500,
            "UPDATE_FAILED",
            { error: error.message }
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // INTERNAL: CREATE NOTIFICATION
    // ═══════════════════════════════════════════════

    /**
     * Create a new notification (internal action)
     * Called by other services to create notifications
     */
    create: {
      visibility: "published",
      params: {
        userId: { type: "string" },
        type: { 
          type: "enum", 
          values: [
            "system", "match_reminder", "match_result",
            "community_update", "contact_response", "admin_alert", "welcome",
            "fan_post_alert", "poll_update", "event_update", "event_reminder"
          ]
        },
        title: { type: "string", min: 1, max: 200, trim: true },
        message: { type: "string", min: 1, max: 1000, trim: true },
        actionUrl: { type: "string", optional: true },
        actionLabel: { type: "string", optional: true, max: 50 },
        relatedEntityType: { 
          type: "enum", 
          values: ["match", "community", "contact", "user", "system"],
          optional: true 
        },
        relatedEntityId: { type: "string", optional: true },
        priority: { 
          type: "enum", 
          values: ["low", "normal", "high", "urgent"],
          optional: true,
          default: "normal" 
        },
        channels: { type: "object", optional: true },
        expiresAt: { type: "date", optional: true, convert: true },
        metadata: { type: "object", optional: true },
        createdBy: { type: "string", optional: true },
      },
      async handler(ctx) {
        const params = ctx.params;

        try {
          // Get user's notification preferences
          const prefResults = await ctx.call("notificationPreference.model.find", {
            query: { userId: params.userId },
            limit: 1,
          });
          const preferences = prefResults[0] || null;

          // Check if user has muted notifications
          if (preferences?.muteAll) {
            this.logger.info(
              `🔕 Notification skipped - user ${params.userId} has muted all notifications`
            );
            return { success: false, reason: "User has muted notifications" };
          }

          if (preferences?.muteUntil && new Date(preferences.muteUntil) > new Date()) {
            this.logger.info(
              `🔕 Notification skipped - user ${params.userId} has muted until ${preferences.muteUntil}`
            );
            return { success: false, reason: "User has temporarily muted notifications" };
          }

          // Determine channels based on preferences
          const channels = params.channels || this.getChannelsFromPreferences(
            preferences,
            params.type
          );

          // Set expiry date if not provided
          let expiresAt = params.expiresAt;
          if (!expiresAt && this.settings.expiryDays[params.type]) {
            const days = this.settings.expiryDays[params.type];
            expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
          }

          // Create notification
          const notification = await ctx.call("notification.model.insert", {
            entity: {
              userId: params.userId,
              type: params.type,
              title: params.title,
              message: params.message,
              actionUrl: params.actionUrl,
              actionLabel: params.actionLabel,
              relatedEntityType: params.relatedEntityType,
              relatedEntityId: params.relatedEntityId,
              priority: params.priority || "normal",
              channels,
              expiresAt,
              metadata: params.metadata,
              createdBy: params.createdBy,
            },
          });

          this.logger.info(
            `🔔 Notification created for user ${params.userId}: ${params.title}`
          );

          // Emit event for email/push delivery
          if (channels.email || channels.push) {
            ctx.emit("notification.created", {
              notificationId: notification._id.toString(),
              userId: params.userId,
              type: params.type,
              title: params.title,
              message: params.message,
              channels,
            });
          }

          return {
            success: true,
            data: notification,
          };
        } catch (error) {
          this.logger.error("Failed to create notification:", error);
          throw new MoleculerClientError(
            "Failed to create notification",
            500,
            "CREATE_FAILED",
            { error: error.message }
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // INTERNAL: CREATE BULK NOTIFICATIONS
    // ═══════════════════════════════════════════════

    /**
     * Create notifications for multiple users (internal action)
     * Useful for system announcements
     */
    createBulk: {
      visibility: "published",
      params: {
        userIds: { type: "array", items: "string" },
        type: { 
          type: "enum", 
          values: [
            "system", "match_reminder", "match_result",
            "community_update", "contact_response", "admin_alert", "welcome",
            "fan_post_alert", "poll_update", "event_update", "event_reminder"
          ]
        },
        title: { type: "string", min: 1, max: 200, trim: true },
        message: { type: "string", min: 1, max: 1000, trim: true },
        actionUrl: { type: "string", optional: true },
        actionLabel: { type: "string", optional: true, max: 50 },
        priority: { 
          type: "enum", 
          values: ["low", "normal", "high", "urgent"],
          optional: true,
          default: "normal" 
        },
        metadata: { type: "object", optional: true },
        createdBy: { type: "string", optional: true },
      },
      async handler(ctx) {
        const { userIds, ...notificationData } = ctx.params;

        try {
          const results = await Promise.allSettled(
            userIds.map((userId) =>
              this.actions.create(
                { userId, ...notificationData },
                { parentCtx: ctx }
              )
            )
          );

          const successful = results.filter((r) => r.status === "fulfilled").length;
          const failed = results.filter((r) => r.status === "rejected").length;

          this.logger.info(
            `📢 Bulk notification created for ${successful}/${userIds.length} users (${failed} failed)`
          );

          return {
            success: true,
            data: {
              total: userIds.length,
              successful,
              failed,
            },
          };
        } catch (error) {
          this.logger.error("Failed to create bulk notifications:", error);
          throw new MoleculerClientError(
            "Failed to create bulk notifications",
            500,
            "BULK_CREATE_FAILED",
            { error: error.message }
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // INTERNAL: CREATE DEFAULT PREFERENCES
    // ═══════════════════════════════════════════════

    /**
     * Create default notification preferences for a user
     */
    createDefaultPreferences: {
      visibility: "published",
      params: {
        userId: { type: "string" },
      },
      async handler(ctx) {
        const { userId } = ctx.params;

        try {
          const preferences = await ctx.call(
            "notificationPreference.model.insert",
            {
              entity: {
                userId,
                system: { inApp: true, email: true, push: false },
                matchReminders: { enabled: true, inApp: true, email: true, push: false, reminderHours: 24 },
                matchResults: { enabled: true, inApp: true, email: false, push: false },
                communityUpdates: { enabled: true, inApp: true, email: false, push: false },
                contactResponses: { enabled: true, inApp: true, email: true, push: false },
                adminAlerts: { enabled: true, inApp: true, email: true, push: false },
                muteAll: false,
              },
            }
          );

          this.logger.info(
            `✅ Created default notification preferences for user ${userId}`
          );

          return preferences;
        } catch (error) {
          this.logger.error("Failed to create default preferences:", error);
          throw error;
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: CLEANUP EXPIRED NOTIFICATIONS
    // ═══════════════════════════════════════════════

    /**
     * Clean up expired notifications (can be called via cron)
     * ADMIN or SYSTEM
     */
    cleanupExpired: {
      visibility: "published",
      async handler(ctx) {
        try {
          // Find all expired notifications
          const expired = await ctx.call("notification.model.find", {
            query: { expiresAt: { $lt: new Date() } },
            fields: ["_id"],
          });

          // Remove each one
          await Promise.all(
            expired.map((n) =>
              ctx.call("notification.model.remove", { id: n._id.toString() })
            )
          );

          const deletedCount = expired.length;

          this.logger.info(`🧹 Cleaned up ${deletedCount} expired notifications`);

          return {
            success: true,
            data: { deletedCount },
          };
        } catch (error) {
          this.logger.error("Failed to cleanup expired notifications:", error);
          throw new MoleculerClientError(
            "Failed to cleanup notifications",
            500,
            "CLEANUP_FAILED",
            { error: error.message }
          );
        }
      },
    },
  },

  /**
   * Service methods
   */
  methods: {
    /**
     * Get notification channels based on user preferences and notification type
     */
    getChannelsFromPreferences(preferences, type) {
      if (!preferences) {
        return { inApp: true, email: false, push: false };
      }

      const typeMap = {
        system: "system",
        match_reminder: "matchReminders",
        match_result: "matchResults",
        community_update: "communityUpdates",
        contact_response: "contactResponses",
        admin_alert: "adminAlerts",
        welcome: "system", // Use system preferences for welcome
      };

      const prefKey = typeMap[type];
      if (!prefKey || !preferences[prefKey]) {
        return { inApp: true, email: false, push: false };
      }

      const pref = preferences[prefKey];

      return {
        inApp: pref.inApp !== false,
        email: pref.email === true,
        push: pref.push === true,
      };
    },
  },

  /**
   * Service events
   */
  events: {
    /**
     * Create welcome notification when user registers
     */
    "user.registered": {
      async handler(ctx) {
        const { userId, name, firstName, email } = ctx.params;

        // auth service emits `name`, handle both just in case
        const displayName = firstName || name || "there";

        this.logger.info(`👋 Creating welcome notification for user ${userId}`);

        await this.actions.create(
          {
            userId: userId.toString(),
            type: "welcome",
            title: "Welcome to Bechem United FC! ⚽",
            message: `Hi ${displayName}! Welcome to the official Bechem United FC platform. Stay updated with match fixtures, results, and community initiatives.`,
            priority: "normal",
            actionUrl: "/profile",
            actionLabel: "Complete Your Profile",
          },
          { parentCtx: ctx }
        );

        // Create default preferences
        await this.actions.createDefaultPreferences(
          { userId: userId.toString() },
          { parentCtx: ctx }
        );
      },
    },

    /**
     * Notify user when admin responds to their contact submission
     */
    "contact.responded": {
      async handler(ctx) {
        const { submissionId, userId, firstName, name } = ctx.params;

        if (!userId) return;

        const displayName = firstName || name || "there";

        this.logger.info(
          `📧 Creating notification for contact response to user ${userId}`
        );

        await this.actions.create(
          {
            userId: userId.toString(),
            type: "contact_response",
            title: "We've responded to your message",
            message: `Hi ${displayName}, we've responded to your contact form submission. Check your email for details.`,
            priority: "normal",
            relatedEntityType: "contact",
            relatedEntityId: submissionId,
            actionUrl: `/contact/${submissionId}`,
            actionLabel: "View Response",
          },
          { parentCtx: ctx }
        );
      },
    },

    /**
     * Notify users when new community project is published
     */
    "community.published": {
      async handler(ctx) {
        const { projectId, title, category } = ctx.params;

        this.logger.info(
          `🌍 Creating notifications for new community project: ${title}`
        );

        // Get all active users (you may want to add user filtering logic)
        // For now, we'll just log that this event was received
        // In production, you'd fetch relevant users and create bulk notifications

        // Example:
        // const users = await ctx.call("users.model.find", {
        //   query: { status: "active" },
        //   fields: ["_id"],
        // });
        //
        // const userIds = users.map((u) => u._id.toString());
        //
        // await this.actions.createBulk(
        //   {
        //     userIds,
        //     type: "community_update",
        //     title: "New Community Initiative",
        //     message: `Check out our latest ${category} project: ${title}`,
        //     priority: "normal",
        //     relatedEntityType: "community",
        //     relatedEntityId: projectId,
        //     actionUrl: `/community/${projectId}`,
        //     actionLabel: "Learn More",
        //   },
        //   { parentCtx: ctx }
        // );
      },
    },

    // ═══════════════════════════════════════════════
    // COMMUNITY FEATURE EVENT LISTENERS
    // ═══════════════════════════════════════════════

    /**
     * Alert admins when a fan post is flagged past threshold
     */
    "fan-post.flagged": {
      async handler(ctx) {
        const { postId, flagCount, autoHidden } = ctx.params;

        if (flagCount < 5) return; // Only alert at threshold

        this.logger.info(`🚩 Fan post ${postId} flagged ${flagCount} times (autoHidden: ${autoHidden})`);

        try {
          // Get all admin users
          const admins = await ctx.call("users.model.find", {
            query: { role: "admin", isActive: true },
            fields: ["_id"],
          });

          if (admins && admins.length > 0) {
            const adminIds = admins.map((a) => a._id.toString());
            await this.actions.createBulk(
              {
                userIds: adminIds,
                type: "fan_post_alert",
                title: "Fan Post Flagged",
                message: autoHidden
                  ? `A fan post has been automatically hidden after ${flagCount} reports.`
                  : `A fan post has been reported ${flagCount} times and needs review.`,
                priority: "high",
                relatedEntityType: "fan_post",
                relatedEntityId: postId,
                actionUrl: "/admin/fan-posts/flagged",
                actionLabel: "Review Flagged Posts",
              },
              { parentCtx: ctx }
            );
          }
        } catch (error) {
          this.logger.error("Failed to create flag alert notification:", error);
        }
      },
    },

    /**
     * Notify post author when someone comments on their post
     */
    "comment.created": {
      async handler(ctx) {
        const { entityType, entityId, authorId, authorName, isReply } = ctx.params;

        if (entityType !== "fan_post") return;

        try {
          // Get the post to find the author
          const sanityClient = require("../config/sanity");
          const post = await sanityClient.getDocument(entityId);

          if (!post || post.authorId === authorId) return; // Don't notify self

          await this.actions.create(
            {
              userId: post.authorId,
              type: "community_update",
              title: isReply ? "New reply on your post" : "New comment on your post",
              message: `${authorName} ${isReply ? "replied to a comment" : "commented"} on your post.`,
              priority: "normal",
              relatedEntityType: "fan_post",
              relatedEntityId: entityId,
              actionUrl: `/fan-posts/${entityId}`,
              actionLabel: "View Post",
            },
            { parentCtx: ctx }
          );
        } catch (error) {
          this.logger.error("Failed to create comment notification:", error);
        }
      },
    },

    /**
     * Broadcast to all fans when a new poll is created
     */
    "poll.created": {
      async handler(ctx) {
        const { pollId, question } = ctx.params;

        this.logger.info(`📊 New poll created: "${question}"`);

        try {
          const users = await ctx.call("users.model.find", {
            query: { role: "fan", isActive: true },
            fields: ["_id"],
          });

          if (users && users.length > 0) {
            const userIds = users.map((u) => u._id.toString());
            await this.actions.createBulk(
              {
                userIds,
                type: "poll_update",
                title: "New Poll",
                message: `Have your say: "${question}"`,
                priority: "normal",
                relatedEntityType: "poll",
                relatedEntityId: pollId,
                actionUrl: `/polls/${pollId}`,
                actionLabel: "Vote Now",
              },
              { parentCtx: ctx }
            );
          }
        } catch (error) {
          this.logger.error("Failed to broadcast poll notification:", error);
        }
      },
    },

    /**
     * Notify voters when a poll is closed and results are available
     */
    "poll.closed": {
      async handler(ctx) {
        const { pollId, question, totalVotes } = ctx.params;

        this.logger.info(`📊 Poll closed: "${question}" with ${totalVotes} votes`);

        try {
          // Get all voters for this poll from Sanity
          const sanityClient = require("../config/sanity");
          const votes = await sanityClient.fetch(
            `*[_type == "pollVote" && pollId == $pollId]{ userId }`,
            { pollId }
          );

          if (votes && votes.length > 0) {
            const voterIds = [...new Set(votes.map((v) => v.userId))];
            await this.actions.createBulk(
              {
                userIds: voterIds,
                type: "poll_update",
                title: "Poll Results Available",
                message: `Results are in for "${question}" — see how everyone voted!`,
                priority: "normal",
                relatedEntityType: "poll",
                relatedEntityId: pollId,
                actionUrl: `/polls/${pollId}/results`,
                actionLabel: "View Results",
              },
              { parentCtx: ctx }
            );
          }
        } catch (error) {
          this.logger.error("Failed to notify poll voters:", error);
        }
      },
    },

    /**
     * Broadcast to all fans when a new community event is created
     */
    "community-event.created": {
      async handler(ctx) {
        const { eventId, title, eventDate, location } = ctx.params;

        this.logger.info(`📅 New community event: "${title}"`);

        try {
          const users = await ctx.call("users.model.find", {
            query: { role: "fan", isActive: true },
            fields: ["_id"],
          });

          if (users && users.length > 0) {
            const userIds = users.map((u) => u._id.toString());
            const dateStr = new Date(eventDate).toLocaleDateString("en-GB", {
              weekday: "short",
              day: "numeric",
              month: "short",
            });

            await this.actions.createBulk(
              {
                userIds,
                type: "event_update",
                title: "New Event",
                message: `${title} — ${dateStr}${location ? ` at ${location}` : ""}. RSVP now!`,
                priority: "normal",
                relatedEntityType: "community_event",
                relatedEntityId: eventId,
                actionUrl: `/events/${eventId}`,
                actionLabel: "RSVP",
              },
              { parentCtx: ctx }
            );
          }
        } catch (error) {
          this.logger.error("Failed to broadcast event notification:", error);
        }
      },
    },

    /**
     * Notify attendees when an event is cancelled
     */
    "community-event.cancelled": {
      async handler(ctx) {
        const { eventId, title } = ctx.params;

        this.logger.info(`❌ Event cancelled: "${title}"`);

        try {
          const sanityClient = require("../config/sanity");
          const rsvps = await sanityClient.fetch(
            `*[_type == "eventRsvp" && eventId == $eventId && status in ["attending", "waitlist"]]{ userId }`,
            { eventId }
          );

          if (rsvps && rsvps.length > 0) {
            const userIds = [...new Set(rsvps.map((r) => r.userId))];
            await this.actions.createBulk(
              {
                userIds,
                type: "event_update",
                title: "Event Cancelled",
                message: `The event "${title}" has been cancelled.`,
                priority: "high",
                relatedEntityType: "community_event",
                relatedEntityId: eventId,
                actionUrl: `/events/${eventId}`,
                actionLabel: "View Details",
              },
              { parentCtx: ctx }
            );
          }
        } catch (error) {
          this.logger.error("Failed to notify event cancellation:", error);
        }
      },
    },

    /**
     * Notify user promoted from waitlist
     */
    "community-event.rsvp-confirmed": {
      async handler(ctx) {
        const { eventId, userId, title } = ctx.params;

        this.logger.info(`🎉 User ${userId} promoted from waitlist for "${title}"`);

        try {
          await this.actions.create(
            {
              userId,
              type: "event_update",
              title: "You're In!",
              message: `A spot opened up — you've been moved off the waitlist for "${title}".`,
              priority: "high",
              relatedEntityType: "community_event",
              relatedEntityId: eventId,
              actionUrl: `/events/${eventId}`,
              actionLabel: "View Event",
            },
            { parentCtx: ctx }
          );
        } catch (error) {
          this.logger.error("Failed to notify waitlist promotion:", error);
        }
      },
    },

    /**
     * Send email notification when email channel is enabled
     */
    "notification.created": {
      async handler(ctx) {
        const { notificationId, userId, type, title, message, channels } =
          ctx.params;

        if (!channels.email) return;

        try {
          this.logger.info(
            `📧 Sending email notification to user ${userId} for notification ${notificationId}`
          );

          // Look up the user to get their email address
          const user = await ctx.call("users.getUser", { id: userId });

          if (!user || !user.data?.email) {
            this.logger.warn(`⚠️ Could not find email for user ${userId}, skipping email notification`);
            return;
          }

          const userEmail = user.data.email;
          const userName = user.data.firstName || user.data.name || "there";

          // Send the notification email
          await ctx.call("email.send", {
            to: userEmail,
            subject: title,
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <div style="background-color: #1a1a2e; padding: 20px; text-align: center;">
                  <h1 style="color: #f5a623; margin: 0;">Bechem United FC</h1>
                </div>
                <div style="padding: 30px; background-color: #ffffff;">
                  <p style="color: #333333; font-size: 16px;">Hi ${userName},</p>
                  <p style="color: #333333; font-size: 16px;">${message}</p>
                </div>
                <div style="background-color: #f5f5f5; padding: 15px; text-align: center;">
                  <p style="color: #999999; font-size: 12px; margin: 0;">
                    You're receiving this because you have email notifications enabled.
                  </p>
                </div>
              </div>
            `,
          });

          // Mark email as sent on the notification record
          await ctx.call("notification.model.update", {
            id: notificationId,
            emailSent: true,
            emailSentAt: new Date(),
          });

          this.logger.info(`✅ Email notification sent to ${userEmail} for notification ${notificationId}`);
        } catch (error) {
          this.logger.error(`❌ Failed to send email notification for ${notificationId}:`, error);
          // Don't rethrow — a failed email shouldn't crash the notification flow
        }
      },
    },
  },

  /**
   * Service lifecycle
   */
  async started() {
    this.logger.info("✅ Notification service started successfully");

    // Schedule periodic cleanup of expired notifications (every 6 hours)
    this.cleanupInterval = setInterval(async () => {
      try {
        await this.actions.cleanupExpired();
      } catch (error) {
        this.logger.error("Scheduled cleanup failed:", error);
      }
    }, 6 * 60 * 60 * 1000); // 6 hours
  },

  async stopped() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }
    this.logger.info("🛑 Notification service stopped");
  },
};
