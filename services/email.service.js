// services/email.service.js - BUFC Backend Email Service (ENHANCED)
// Handles email sending with Nodemailer, retry logic, rate limiting, and event-driven triggers
"use strict";

const nodemailer = require("nodemailer");
const Handlebars = require("handlebars");
const { MoleculerClientError } = require("moleculer").Errors;

module.exports = {
  name: "email",

  dependencies: ["template.model"],

  settings: {
    // SMTP Configuration
    // Default to port 465 (SSL) which works on most cloud providers including Render free tier
    // Port 587 (STARTTLS) is often blocked by cloud providers to prevent spam
    smtp: {
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: parseInt(process.env.SMTP_PORT) || 465,
      secure: process.env.SMTP_SECURE === "true" || !process.env.SMTP_PORT || parseInt(process.env.SMTP_PORT) === 465,
      auth: {
        user: process.env.USER_MAIL,
        pass: process.env.USER_PASSWORD,
      },
      connectionTimeout: 10000,  // 10s connection timeout (fail fast instead of hanging)
      greetingTimeout: 10000,    // 10s greeting timeout
      socketTimeout: 15000,      // 15s socket timeout
    },
    from: process.env.FROM_EMAIL || process.env.USER_MAIL,
    
    // URLs
    frontendUrl: process.env.FRONTEND_URL,
    baseUrl: process.env.BASE_URL,

    // ENHANCEMENT 2: Rate limiting
    maxEmailsPerHour: 100,
    
    // ENHANCEMENT 1: Retry configuration
    retryAttempts: 3,
    retryDelays: [5000, 10000, 20000], // Exponential backoff: 5s, 10s, 20s
  },

  actions: {
    // ═══════════════════════════════════════════════
    // SEND EMAIL (WITH RETRY LOGIC)
    // ═══════════════════════════════════════════════

    send: {
      params: {
        to: { type: "email" },
        subject: { type: "string" },
        html: { type: "string", optional: true },
        text: { type: "string", optional: true },
      },
      async handler(ctx) {
        const { to, subject, html, text } = ctx.params;

        // ENHANCEMENT 2: Check rate limit
        if (this.isRateLimited()) {
          throw new MoleculerClientError(
            "Email rate limit exceeded. Please try again later.",
            429,
            "RATE_LIMIT_EXCEEDED"
          );
        }

        const mailOptions = {
          from: this.settings.from,
          to,
          subject,
          html,
          text: text || this.stripHtml(html || ""),
        };

        // ENHANCEMENT 1: Send with retry logic
        const result = await this.sendWithRetry(mailOptions);

        // ENHANCEMENT 2: Increment email counter
        this.incrementEmailCounter();

        return result;
      },
    },

    // ═══════════════════════════════════════════════
    // SEND WITH TEMPLATE
    // ═══════════════════════════════════════════════

    sendWithTemplate: {
      params: {
        to: { type: "email" },
        templateName: { type: "string" },
        variables: { type: "object", optional: true },
      },
      async handler(ctx) {
        const { to, templateName, variables = {} } = ctx.params;

        try {
          // Get template
          const template = await ctx.call("template.model.findOne", {
            query: { name: templateName, isActive: true },
          });

          if (!template) {
            throw new MoleculerClientError(
              `Template "${templateName}" not found or inactive`,
              404,
              "TEMPLATE_NOT_FOUND"
            );
          }

          // Render template
          const renderedContent = this.renderTemplate(template.content, variables);
          const subject = this.renderTemplate(template.subject, variables);

          // Send email
          return await ctx.call("email.send", {
            to,
            subject,
            html: renderedContent,
          });
        } catch (error) {
          this.logger.error(`❌ Failed to send templated email to ${to}:`, error);
          throw error;
        }
      },
    },

    // ═══════════════════════════════════════════════
    // TEST CONNECTION
    // ═══════════════════════════════════════════════

    testConnection: {
      async handler(ctx) {
        try {
          const transporter = this.getTransporter();
          await transporter.verify();

          this.logger.info("✅ Email service connection verified");

          return {
            success: true,
            message: "Email service is configured correctly",
            config: {
              host: this.settings.smtp.host,
              port: this.settings.smtp.port,
              secure: this.settings.smtp.secure,
              from: this.settings.from,
            },
          };
        } catch (error) {
          this.logger.error("❌ Email service connection failed:", error);
          throw new MoleculerClientError(
            `Email service connection failed: ${error.message}`,
            500,
            "EMAIL_CONNECTION_FAILED"
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // GET EMAIL STATS (ADMIN)
    // ═══════════════════════════════════════════════

    getStats: {
      async handler(ctx) {
        return {
          success: true,
          stats: {
            emailsSentThisHour: this.emailCounter,
            limit: this.settings.maxEmailsPerHour,
            remaining: this.settings.maxEmailsPerHour - this.emailCounter,
            rateLimitActive: this.isRateLimited(),
            resetAt: this.emailCounterResetTime,
          },
        };
      },
    },
  },

  // ═══════════════════════════════════════════════
  // EVENT HANDLERS
  // ═══════════════════════════════════════════════

  events: {
    /**
     * Send email verification when user registers
     */
    "user.registered": {
      async handler(ctx) {
        const { name, email, verificationToken } = ctx.params;

        const verificationLink = `${this.settings.frontendUrl}/verify-email?token=${verificationToken}`;

        try {
          await ctx.call("email.sendWithTemplate", {
            to: email,
            templateName: "email_verification",
            variables: {
              name,
              verificationLink,
              frontendUrl: this.settings.frontendUrl,
            },
          });

          this.logger.info(`✅ Verification email sent to ${email}`);
        } catch (error) {
          this.logger.error(`❌ Failed to send verification email to ${email}:`, error);
        }
      },
    },

    /**
     * Send welcome email after email is verified
     */
    "user.verified": {
      async handler(ctx) {
        const { name, email } = ctx.params;

        try {
          await ctx.call("email.sendWithTemplate", {
            to: email,
            templateName: "welcome",
            variables: {
              name,
              frontendUrl: this.settings.frontendUrl,
            },
          });

          this.logger.info(`✅ Welcome email sent to ${email}`);
        } catch (error) {
          this.logger.error(`❌ Failed to send welcome email to ${email}:`, error);
        }
      },
    },

    /**
     * Send welcome email for OAuth users
     */
    "user.oauth.registered": {
      async handler(ctx) {
        const { name, email, provider } = ctx.params;

        try {
          await ctx.call("email.sendWithTemplate", {
            to: email,
            templateName: "welcome",
            variables: {
              name,
              frontendUrl: this.settings.frontendUrl,
              oauthProvider: provider,
            },
          });

          this.logger.info(`✅ Welcome email sent to OAuth user ${email}`);
        } catch (error) {
          this.logger.error(`❌ Failed to send OAuth welcome email to ${email}:`, error);
        }
      },
    },

    /**
     * Send verification email again
     */
    "user.verification.resent": {
      async handler(ctx) {
        const { name, email, verificationToken } = ctx.params;

        const verificationLink = `${this.settings.frontendUrl}/verify-email?token=${verificationToken}`;

        try {
          await ctx.call("email.sendWithTemplate", {
            to: email,
            templateName: "email_verification",
            variables: {
              name,
              verificationLink,
              frontendUrl: this.settings.frontendUrl,
            },
          });

          this.logger.info(`✅ Verification email resent to ${email}`);
        } catch (error) {
          this.logger.error(`❌ Failed to resend verification email to ${email}:`, error);
        }
      },
    },

    /**
     * Send password reset email
     */
    "user.password.reset.requested": {
      async handler(ctx) {
        const { name, email, resetToken } = ctx.params;

        const resetLink = `${this.settings.frontendUrl}/reset-password?token=${resetToken}`;

        try {
          await ctx.call("email.sendWithTemplate", {
            to: email,
            templateName: "password_reset",
            variables: {
              name,
              resetLink,
              frontendUrl: this.settings.frontendUrl,
            },
          });

          this.logger.info(`✅ Password reset email sent to ${email}`);
        } catch (error) {
          this.logger.error(`❌ Failed to send password reset email to ${email}:`, error);
        }
      },
    },

    /**
     * Send confirmation email when password reset is completed
     */
    "user.password.reset.completed": {
      async handler(ctx) {
        const { name, email } = ctx.params;

        try {
          await ctx.call("email.sendWithTemplate", {
            to: email,
            templateName: "password_reset_confirmation",
            variables: {
              name,
              frontendUrl: this.settings.frontendUrl,
            },
          });

          this.logger.info(`✅ Password reset confirmation email sent to ${email}`);
        } catch (error) {
          this.logger.error(`❌ Failed to send password reset confirmation to ${email}:`, error);
        }
      },
    },

    /**
     * Send notification to admin when contact form is submitted
     */
    "contact.submitted": {
      async handler(ctx) {
        const { firstName, lastName, email, message } = ctx.params;

        try {
          await ctx.call("email.send", {
            to: process.env.USER_MAIL, // Admin email
            subject: `New Contact Form Submission from ${firstName} ${lastName}`,
            html: `
              <h2>New Contact Form Submission</h2>
              <p><strong>From:</strong> ${firstName} ${lastName}</p>
              <p><strong>Email:</strong> ${email}</p>
              <p><strong>Message:</strong></p>
              <p>${message}</p>
              <hr>
              <p><small>Submitted at ${new Date().toLocaleString()}</small></p>
            `,
          });

          this.logger.info(`✅ Contact form notification sent to admin`);
        } catch (error) {
          this.logger.error(`❌ Failed to send contact notification:`, error);
        }
      },
    },
  },

  // ═══════════════════════════════════════════════
  // METHODS
  // ═══════════════════════════════════════════════

  methods: {
    /**
     * Get or create nodemailer transporter
     */
    getTransporter() {
      if (!this.transporter) {
        this.transporter = require("nodemailer").createTransport(this.settings.smtp);
      }
      return this.transporter;
    },

    /**
     * ENHANCEMENT 1: Send email with retry logic
     */
    async sendWithRetry(mailOptions) {
      const transporter = this.getTransporter();
      const maxAttempts = this.settings.retryAttempts;
      const delays = this.settings.retryDelays;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          const info = await transporter.sendMail(mailOptions);

          if (attempt > 0) {
            this.logger.info(`✅ Email sent to ${mailOptions.to} on attempt ${attempt + 1}`);
          } else {
            this.logger.info(`✅ Email sent to ${mailOptions.to}: ${mailOptions.subject}`);
          }

          return {
            success: true,
            messageId: info.messageId,
            accepted: info.accepted,
            attempt: attempt + 1,
          };
        } catch (error) {
          const isLastAttempt = attempt === maxAttempts - 1;
          
          if (isLastAttempt) {
            this.logger.error(`❌ Failed to send email to ${mailOptions.to} after ${maxAttempts} attempts:`, error);
            throw new MoleculerClientError(
              `Failed to send email after ${maxAttempts} attempts: ${error.message}`,
              500,
              "EMAIL_SEND_FAILED"
            );
          }

          // Wait before retrying with exponential backoff
          const delay = delays[attempt] || 5000;
          this.logger.warn(`⚠️ Email send attempt ${attempt + 1} failed. Retrying in ${delay}ms...`);
          await this.sleep(delay);
        }
      }
    },

    /**
     * ENHANCEMENT 2: Check if rate limit is exceeded
     */
    isRateLimited() {
      // Reset counter if hour has passed
      if (Date.now() >= this.emailCounterResetTime) {
        this.emailCounter = 0;
        this.emailCounterResetTime = Date.now() + 60 * 60 * 1000; // 1 hour from now
      }

      return this.emailCounter >= this.settings.maxEmailsPerHour;
    },

    /**
     * ENHANCEMENT 2: Increment email counter
     */
    incrementEmailCounter() {
      this.emailCounter++;
    },

    /**
     * Sleep helper for retry delays
     */
    sleep(ms) {
      return new Promise(resolve => setTimeout(resolve, ms));
    },

    /**
     * Render template using Handlebars
     */
    renderTemplate(template, variables = {}) {
      try {
        const compiledTemplate = Handlebars.compile(template);
        return compiledTemplate(variables);
      } catch (error) {
        this.logger.error("Template rendering error:", error);
        throw new Error(`Template rendering failed: ${error.message}`);
      }
    },

    /**
     * Strip HTML tags from string
     */
    stripHtml(html) {
      return html.replace(/<[^>]*>/g, "");
    },
  },

  // ═══════════════════════════════════════════════
  // LIFECYCLE HOOKS
  // ═══════════════════════════════════════════════

  async created() {
    // ENHANCEMENT 2: Initialize rate limiting counters
    this.emailCounter = 0;
    this.emailCounterResetTime = Date.now() + 60 * 60 * 1000; // 1 hour from now
  },

  async started() {
    this.logger.info("✅ Email service started (Enhanced with retry & rate limiting)");
    this.logger.info(`SMTP: ${this.settings.smtp.host}:${this.settings.smtp.port} (secure=${this.settings.smtp.secure})`);
    this.logger.info(`Auth user: ${this.settings.smtp.auth.user || "NOT SET"}`);
    this.logger.info(`Auth pass: ${this.settings.smtp.auth.pass ? "****SET****" : "NOT SET"}`);
    this.logger.info(`From: ${this.settings.from}`);
    this.logger.info(`Rate Limit: ${this.settings.maxEmailsPerHour} emails/hour`);
    this.logger.info(`Retry Attempts: ${this.settings.retryAttempts} with exponential backoff`);

    // Test connection on startup
    try {
      await this.actions.testConnection();
      this.logger.info("✅ SMTP connection test PASSED");
    } catch (error) {
      this.logger.warn("⚠️ SMTP connection test FAILED:", error.message);
    }
  },

  async stopped() {
    if (this.transporter) {
      this.transporter.close();
    }
  },
};