// services/contact.service.js - BUFC Backend
// Contact form submission management service
"use strict";

const { MoleculerClientError } = require("moleculer").Errors;

module.exports = {
  name: "contact",

  dependencies: ["contactSubmission.model"],

  /**
   * Service settings
   */
  settings: {
    defaultPageSize: 20,
    maxPageSize: 100,
  },

  /**
   * Service actions
   */
  actions: {
    // ═══════════════════════════════════════════════
    // PUBLIC: SUBMIT CONTACT FORM
    // ═══════════════════════════════════════════════

    /**
     * Submit a new contact form
     * PUBLIC - No authentication required
     */
    submit: {
      rest: "POST /",
      params: {
        firstName: { type: "string", min: 2, trim: true },
        lastName: { type: "string", min: 2, trim: true },
        email: { type: "email" },
        phone: { type: "string", optional: true, trim: true },
        message: { type: "string", min: 10, max: 2000, trim: true },
      },
      async handler(ctx) {
        const { firstName, lastName, email, phone, message } = ctx.params;

        try {
          // Create submission
          const submission = await ctx.call("contactSubmission.model.create", {
            firstName,
            lastName,
            email,
            phone,
            message,
            status: "new",
          });

          // Emit event for email notification (if email service exists)
          ctx.emit("contact.submitted", {
            submissionId: submission._id.toString(),
            firstName,
            lastName,
            email,
            message,
          });

          this.logger.info(
            `📧 New contact submission from ${firstName} ${lastName} (${email})`
          );

          return {
            success: true,
            message:
              "Thank you for contacting Bechem United FC! We'll get back to you soon.",
            submissionId: submission._id.toString(),
          };
        } catch (error) {
          this.logger.error("Failed to create contact submission:", error);
          throw new MoleculerClientError(
            "Failed to submit contact form. Please try again.",
            500,
            "SUBMISSION_FAILED",
            { error: error.message }
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: LIST SUBMISSIONS
    // ═══════════════════════════════════════════════

    /**
     * List all contact submissions with filtering and pagination
     * ADMIN ONLY
     */
    list: {
      rest: "GET /",
      params: {
        status: {
          type: "enum",
          values: ["new", "read", "responded"],
          optional: true,
        },
        search: { type: "string", optional: true, trim: true },
        page: { type: "number", integer: true, min: 1, default: 1, convert: true },
        pageSize: {
          type: "number",
          integer: true,
          min: 1,
          max: 100,
          default: 20,
          convert: true,
        },
        sortBy: { type: "string", optional: true, default: "-createdAt" },
      },
      async handler(ctx) {
        // Check if user is admin
        if (!ctx.meta.user || ctx.meta.user.userType !== "admin") {
          throw new MoleculerClientError(
            "Access denied. Admin privileges required.",
            403,
            "FORBIDDEN"
          );
        }

        const { status, search, page, pageSize, sortBy } = ctx.params;

        try {
          // Build query
          const query = {};
          if (status) query.status = status;
          if (search) {
            query.$or = [
              { firstName: { $regex: search, $options: "i" } },
              { lastName: { $regex: search, $options: "i" } },
              { email: { $regex: search, $options: "i" } },
              { message: { $regex: search, $options: "i" } },
            ];
          }

          // Calculate pagination
          const offset = (page - 1) * pageSize;

          // Fetch submissions
          const [submissions, total] = await Promise.all([
            ctx.call("contactSubmission.model.find", {
              query,
              limit: pageSize,
              offset,
              sort: sortBy,
            }),
            ctx.call("contactSubmission.model.count", { query }),
          ]);

          const totalPages = Math.ceil(total / pageSize);

          return {
            success: true,
            data: submissions,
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
          this.logger.error("Failed to list contact submissions:", error);
          throw new MoleculerClientError(
            "Failed to fetch contact submissions",
            500,
            "FETCH_FAILED",
            { error: error.message }
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: GET SINGLE SUBMISSION
    // ═══════════════════════════════════════════════

    /**
     * Get a single contact submission by ID
     * ADMIN ONLY
     */
    get: {
      rest: "GET /:id",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        // Check if user is admin
        if (!ctx.meta.user || ctx.meta.user.userType !== "admin") {
          throw new MoleculerClientError(
            "Access denied. Admin privileges required.",
            403,
            "FORBIDDEN"
          );
        }

        const { id } = ctx.params;

        try {
          const submission = await ctx.call("contactSubmission.model.get", {
            id,
          });

          if (!submission) {
            throw new MoleculerClientError(
              "Contact submission not found",
              404,
              "NOT_FOUND"
            );
          }

          return {
            success: true,
            data: submission,
          };
        } catch (error) {
          if (error.code === "NOT_FOUND") throw error;

          this.logger.error("Failed to get contact submission:", error);
          throw new MoleculerClientError(
            "Failed to fetch contact submission",
            500,
            "FETCH_FAILED",
            { error: error.message }
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: MARK AS READ
    // ═══════════════════════════════════════════════

    /**
     * Mark a contact submission as read
     * ADMIN ONLY
     */
    markAsRead: {
      rest: "PATCH /:id/read",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        // Check if user is admin
        if (!ctx.meta.user || ctx.meta.user.userType !== "admin") {
          throw new MoleculerClientError(
            "Access denied. Admin privileges required.",
            403,
            "FORBIDDEN"
          );
        }

        const { id } = ctx.params;
        const userId = ctx.meta.user.id;

        try {
          // Get current submission
          const submission = await ctx.call("contactSubmission.model.get", {
            id,
          });

          if (!submission) {
            throw new MoleculerClientError(
              "Contact submission not found",
              404,
              "NOT_FOUND"
            );
          }

          // Update status if it's new
          if (submission.status === "new") {
            const updated = await ctx.call("contactSubmission.model.update", {
              id,
              status: "read",
            });

            this.logger.info(
              `📖 Contact submission ${id} marked as read by admin ${userId}`
            );

            return {
              success: true,
              message: "Submission marked as read",
              data: updated,
            };
          }

          return {
            success: true,
            message: "Submission already marked as read",
            data: submission,
          };
        } catch (error) {
          if (error.code === "NOT_FOUND") throw error;

          this.logger.error("Failed to mark submission as read:", error);
          throw new MoleculerClientError(
            "Failed to update submission status",
            500,
            "UPDATE_FAILED",
            { error: error.message }
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: MARK AS RESPONDED
    // ═══════════════════════════════════════════════

    /**
     * Mark a contact submission as responded
     * ADMIN ONLY
     */
    markAsResponded: {
      rest: "PATCH /:id/respond",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        // Check if user is admin
        if (!ctx.meta.user || ctx.meta.user.userType !== "admin") {
          throw new MoleculerClientError(
            "Access denied. Admin privileges required.",
            403,
            "FORBIDDEN"
          );
        }

        const { id } = ctx.params;
        const userId = ctx.meta.user.id;

        try {
          // Get current submission
          const submission = await ctx.call("contactSubmission.model.get", {
            id,
          });

          if (!submission) {
            throw new MoleculerClientError(
              "Contact submission not found",
              404,
              "NOT_FOUND"
            );
          }

          // Update status
          const updated = await ctx.call("contactSubmission.model.update", {
            id,
            status: "responded",
            respondedBy: userId,
            respondedAt: new Date(),
          });

          this.logger.info(
            `✅ Contact submission ${id} marked as responded by admin ${userId}`
          );

          return {
            success: true,
            message: "Submission marked as responded",
            data: updated,
          };
        } catch (error) {
          if (error.code === "NOT_FOUND") throw error;

          this.logger.error("Failed to mark submission as responded:", error);
          throw new MoleculerClientError(
            "Failed to update submission status",
            500,
            "UPDATE_FAILED",
            { error: error.message }
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: GET STATISTICS
    // ═══════════════════════════════════════════════

    /**
     * Get contact submission statistics
     * ADMIN ONLY
     */
    getStats: {
      rest: "GET /stats",
      async handler(ctx) {
        // Check if user is admin
        if (!ctx.meta.user || ctx.meta.user.userType !== "admin") {
          throw new MoleculerClientError(
            "Access denied. Admin privileges required.",
            403,
            "FORBIDDEN"
          );
        }

        try {
          const [total, newCount, readCount, respondedCount] =
            await Promise.all([
              ctx.call("contactSubmission.model.count", { query: {} }),
              ctx.call("contactSubmission.model.count", {
                query: { status: "new" },
              }),
              ctx.call("contactSubmission.model.count", {
                query: { status: "read" },
              }),
              ctx.call("contactSubmission.model.count", {
                query: { status: "responded" },
              }),
            ]);

          return {
            success: true,
            data: {
              total,
              byStatus: {
                new: newCount,
                read: readCount,
                responded: respondedCount,
              },
            },
          };
        } catch (error) {
          this.logger.error("Failed to get contact stats:", error);
          throw new MoleculerClientError(
            "Failed to fetch statistics",
            500,
            "STATS_FAILED",
            { error: error.message }
          );
        }
      },
    },
  },

  /**
   * Service events
   */
  events: {
    /**
     * Handle contact submission event
     * Can be used to send email notifications
     */
    "contact.submitted": {
      async handler(ctx) {
        const { submissionId, firstName, lastName, email, message } =
          ctx.params;

        this.logger.info(
          `🔔 Processing contact submission event for ${submissionId}`
        );

        // TODO: Integrate with email service when available
        // await ctx.call("email.sendToAdmin", {
        //   subject: `New Contact Form Submission from ${firstName} ${lastName}`,
        //   body: message,
        //   from: email,
        // });
      },
    },
  },

  /**
   * Service lifecycle
   */
  started() {
    this.logger.info("✅ Contact service started successfully");
  },
};
