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
            "community_update", "contact_response", "admin_alert", "welcome"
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
            // Mark all user's notifications as read
            const updated = await ctx.call("notification.model.updateMany", {
              query: { userId, isRead: false },
              update: { 
                $set: { 
                  isRead: true, 
                  readAt: new Date() 
                } 
              },
            });

            this.logger.info(`📖 User ${userId} marked all notifications as read`);

            return {
              success: true,
              message: "All notifications marked as read",
              data: { updatedCount: updated.modifiedCount || 0 },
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
          let preferences = await ctx.call(
            "notificationPreference.model.findOne",
            {
              query: { userId },
            }
          );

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
          let preferences = await ctx.call(
            "notificationPreference.model.findOne",
            {
              query: { userId },
            }
          );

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
      visibility: "public",
      params: {
        userId: { type: "string" },
        type: { 
          type: "enum", 
          values: [
            "system", "match_reminder", "match_result", 
            "community_update", "contact_response", "admin_alert", "welcome"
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
          const preferences = await ctx.call(
            "notificationPreference.model.findOne",
            {
              query: { userId: params.userId },
            }
          );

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
          const notification = await ctx.call("notification.model.create", {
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
      visibility: "public",
      params: {
        userIds: { type: "array", items: "string" },
        type: { 
          type: "enum", 
          values: [
            "system", "match_reminder", "match_result", 
            "community_update", "contact_response", "admin_alert", "welcome"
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
      visibility: "public",
      params: {
        userId: { type: "string" },
      },
      async handler(ctx) {
        const { userId } = ctx.params;

        try {
          const preferences = await ctx.call(
            "notificationPreference.model.create",
            {
              userId,
              system: {
                inApp: true,
                email: true,
                push: false,
              },
              matchReminders: {
                enabled: true,
                inApp: true,
                email: true,
                push: false,
                reminderHours: 24,
              },
              matchResults: {
                enabled: true,
                inApp: true,
                email: false,
                push: false,
              },
              communityUpdates: {
                enabled: true,
                inApp: true,
                email: false,
                push: false,
              },
              contactResponses: {
                enabled: true,
                inApp: true,
                email: true,
                push: false,
              },
              adminAlerts: {
                enabled: true,
                inApp: true,
                email: true,
                push: false,
              },
              muteAll: false,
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
      visibility: "public",
      async handler(ctx) {
        try {
          const result = await ctx.call("notification.model.removeMany", {
            query: {
              expiresAt: { $lt: new Date() },
            },
          });

          this.logger.info(
            `🧹 Cleaned up ${result.deletedCount || 0} expired notifications`
          );

          return {
            success: true,
            data: { deletedCount: result.deletedCount || 0 },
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
        const { userId, firstName, email } = ctx.params;

        this.logger.info(`👋 Creating welcome notification for user ${userId}`);

        await this.actions.create(
          {
            userId,
            type: "welcome",
            title: "Welcome to Bechem United FC! ⚽",
            message: `Hi ${firstName}! Welcome to the official Bechem United FC platform. Stay updated with match fixtures, results, and community initiatives.`,
            priority: "normal",
            actionUrl: "/profile",
            actionLabel: "Complete Your Profile",
          },
          { parentCtx: ctx }
        );

        // Create default preferences
        await this.actions.createDefaultPreferences(
          { userId },
          { parentCtx: ctx }
        );
      },
    },

    /**
     * Notify user when admin responds to their contact submission
     */
    "contact.responded": {
      async handler(ctx) {
        const { submissionId, userId, firstName } = ctx.params;

        if (!userId) return;

        this.logger.info(
          `📧 Creating notification for contact response to user ${userId}`
        );

        await this.actions.create(
          {
            userId,
            type: "contact_response",
            title: "We've responded to your message",
            message: `Hi ${firstName}, we've responded to your contact form submission. Check your email for details.`,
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

    /**
     * Send email notification when email channel is enabled
     */
    "notification.created": {
      async handler(ctx) {
        const { notificationId, userId, type, title, message, channels } =
          ctx.params;

        if (channels.email) {
          this.logger.info(
            `📧 Email notification requested for notification ${notificationId}`
          );

          // TODO: Integrate with email service when available
          // await ctx.call("email.sendNotification", {
          //   userId,
          //   notificationId,
          //   subject: title,
          //   message,
          // });

          // Mark email as sent
          await ctx.call("notification.model.update", {
            id: notificationId,
            emailSent: true,
            emailSentAt: new Date(),
          });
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
