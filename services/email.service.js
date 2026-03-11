// services/email.service.js - BUFC Backend Email Service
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
    smtp: {
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: parseInt(process.env.SMTP_PORT) || 587,
      // secure=true means TLS on connect (port 465). secure=false means STARTTLS upgrade (port 587).
      secure: process.env.SMTP_SECURE === "true",
      auth: {
        user: process.env.USER_MAIL,
        pass: process.env.USER_PASSWORD,
      },
      // Timeouts
      connectionTimeout: 30000,  // 30s — give Render enough time
      greetingTimeout: 30000,
      socketTimeout: 30000,
      // TLS options — allow self-signed certs and force TLS upgrade on port 587
      tls: {
        rejectUnauthorized: false,
      },
      // Debug — enable SMTP protocol logging
      debug: process.env.SMTP_DEBUG === "true",
      logger: process.env.SMTP_DEBUG === "true",
    },
    from: process.env.FROM_EMAIL || process.env.USER_MAIL,

    // URLs
    frontendUrl: process.env.FRONTEND_URL,
    baseUrl: process.env.BASE_URL,

    // Rate limiting
    maxEmailsPerHour: 100,

    // Retry configuration
    retryAttempts: 3,
    retryDelays: [5000, 10000, 20000],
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

        // Check rate limit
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

        // Send with retry logic
        const result = await this.sendWithRetry(mailOptions);

        // Increment email counter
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
          this.logger.error(`Failed to send templated email to ${to}:`, error);
          throw error;
        }
      },
    },

    // ═══════════════════════════════════════════════
    // TEST CONNECTION (ENHANCED DIAGNOSTICS)
    // ═══════════════════════════════════════════════

    testConnection: {
      async handler(ctx) {
        const { host, port, secure } = this.settings.smtp;
        this.logger.info(`[SMTP-DIAG] Testing connection to ${host}:${port} (secure=${secure})...`);

        try {
          // First, test raw TCP connectivity using net module
          const net = require("net");
          const tcpResult = await new Promise((resolve, reject) => {
            const socket = net.createConnection({ host, port, timeout: 15000 }, () => {
              this.logger.info(`[SMTP-DIAG] TCP connection to ${host}:${port} SUCCEEDED`);
              socket.destroy();
              resolve(true);
            });
            socket.on("timeout", () => {
              this.logger.error(`[SMTP-DIAG] TCP connection to ${host}:${port} TIMED OUT after 15s`);
              socket.destroy();
              reject(new Error(`TCP connection to ${host}:${port} timed out`));
            });
            socket.on("error", (err) => {
              this.logger.error(`[SMTP-DIAG] TCP connection to ${host}:${port} FAILED: ${err.message}`);
              reject(err);
            });
          });

          // If TCP works, test SMTP handshake via Nodemailer
          this.logger.info(`[SMTP-DIAG] TCP OK. Now testing SMTP handshake...`);
          const transporter = this.getTransporter();
          await transporter.verify();
          this.logger.info(`[SMTP-DIAG] SMTP verify PASSED`);

          return {
            success: true,
            message: "Email service connection verified",
            config: { host, port, secure, from: this.settings.from },
          };
        } catch (error) {
          this.logger.error(`[SMTP-DIAG] Connection test FAILED: ${error.message}`);
          this.logger.error(`[SMTP-DIAG] Error code: ${error.code || "none"}, command: ${error.command || "none"}`);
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
    "user.registered": {
      async handler(ctx) {
        const { name, email, verificationToken } = ctx.params;
        const verificationLink = `${this.settings.frontendUrl}/verify-email?token=${verificationToken}`;

        try {
          await ctx.call("email.sendWithTemplate", {
            to: email,
            templateName: "email_verification",
            variables: { name, verificationLink, frontendUrl: this.settings.frontendUrl },
          });
          this.logger.info(`Verification email sent to ${email}`);
        } catch (error) {
          this.logger.error(`Failed to send verification email to ${email}:`, error);
        }
      },
    },

    "user.verified": {
      async handler(ctx) {
        const { name, email } = ctx.params;
        try {
          await ctx.call("email.sendWithTemplate", {
            to: email,
            templateName: "welcome",
            variables: { name, frontendUrl: this.settings.frontendUrl },
          });
          this.logger.info(`Welcome email sent to ${email}`);
        } catch (error) {
          this.logger.error(`Failed to send welcome email to ${email}:`, error);
        }
      },
    },

    "user.oauth.registered": {
      async handler(ctx) {
        const { name, email, provider } = ctx.params;
        try {
          await ctx.call("email.sendWithTemplate", {
            to: email,
            templateName: "welcome",
            variables: { name, frontendUrl: this.settings.frontendUrl, oauthProvider: provider },
          });
          this.logger.info(`Welcome email sent to OAuth user ${email}`);
        } catch (error) {
          this.logger.error(`Failed to send OAuth welcome email to ${email}:`, error);
        }
      },
    },

    "user.verification.resent": {
      async handler(ctx) {
        const { name, email, verificationToken } = ctx.params;
        const verificationLink = `${this.settings.frontendUrl}/verify-email?token=${verificationToken}`;

        try {
          await ctx.call("email.sendWithTemplate", {
            to: email,
            templateName: "email_verification",
            variables: { name, verificationLink, frontendUrl: this.settings.frontendUrl },
          });
          this.logger.info(`Verification email resent to ${email}`);
        } catch (error) {
          this.logger.error(`Failed to resend verification email to ${email}:`, error);
        }
      },
    },

    "user.password.reset.requested": {
      async handler(ctx) {
        const { name, email, resetToken } = ctx.params;
        const resetLink = `${this.settings.frontendUrl}/reset-password?token=${resetToken}`;

        try {
          await ctx.call("email.sendWithTemplate", {
            to: email,
            templateName: "password_reset",
            variables: { name, resetLink, frontendUrl: this.settings.frontendUrl },
          });
          this.logger.info(`Password reset email sent to ${email}`);
        } catch (error) {
          this.logger.error(`Failed to send password reset email to ${email}:`, error);
        }
      },
    },

    "user.password.reset.completed": {
      async handler(ctx) {
        const { name, email } = ctx.params;
        try {
          await ctx.call("email.sendWithTemplate", {
            to: email,
            templateName: "password_reset_confirmation",
            variables: { name, frontendUrl: this.settings.frontendUrl },
          });
          this.logger.info(`Password reset confirmation email sent to ${email}`);
        } catch (error) {
          this.logger.error(`Failed to send password reset confirmation to ${email}:`, error);
        }
      },
    },

    "contact.submitted": {
      async handler(ctx) {
        const { firstName, lastName, email, message } = ctx.params;
        try {
          await ctx.call("email.send", {
            to: process.env.USER_MAIL,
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
          this.logger.info(`Contact form notification sent to admin`);
        } catch (error) {
          this.logger.error(`Failed to send contact notification:`, error);
        }
      },
    },
  },

  // ═══════════════════════════════════════════════
  // METHODS
  // ═══════════════════════════════════════════════

  methods: {
    getTransporter() {
      if (!this.transporter) {
        this.transporter = nodemailer.createTransport(this.settings.smtp);
      }
      return this.transporter;
    },

    async sendWithRetry(mailOptions) {
      const maxAttempts = this.settings.retryAttempts;
      const delays = this.settings.retryDelays;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          const transporter = this.getTransporter();
          const info = await transporter.sendMail(mailOptions);

          if (attempt > 0) {
            this.logger.info(`Email sent to ${mailOptions.to} on attempt ${attempt + 1}`);
          } else {
            this.logger.info(`Email sent to ${mailOptions.to}: ${mailOptions.subject}`);
          }

          return {
            success: true,
            messageId: info.messageId,
            accepted: info.accepted,
            attempt: attempt + 1,
          };
        } catch (error) {
          const isLastAttempt = attempt === maxAttempts - 1;

          // Log detailed error info
          this.logger.warn(`[SMTP-SEND] Attempt ${attempt + 1} failed: ${error.message} (code=${error.code || "none"}, command=${error.command || "none"})`);

          if (isLastAttempt) {
            this.logger.error(`Failed to send email to ${mailOptions.to} after ${maxAttempts} attempts:`, error);

            // Recreate transporter on final failure (connection may be stale)
            if (this.transporter) {
              this.transporter.close();
              this.transporter = null;
            }

            throw new MoleculerClientError(
              `Failed to send email after ${maxAttempts} attempts: ${error.message}`,
              500,
              "EMAIL_SEND_FAILED"
            );
          }

          // Recreate transporter between retries if connection error
          if (error.code === "ETIMEDOUT" || error.code === "ECONNREFUSED" || error.code === "ESOCKET") {
            this.logger.warn(`[SMTP-SEND] Recreating transporter due to connection error...`);
            if (this.transporter) {
              this.transporter.close();
              this.transporter = null;
            }
          }

          const delay = delays[attempt] || 5000;
          this.logger.warn(`Retrying in ${delay}ms...`);
          await this.sleep(delay);
        }
      }
    },

    isRateLimited() {
      if (Date.now() >= this.emailCounterResetTime) {
        this.emailCounter = 0;
        this.emailCounterResetTime = Date.now() + 60 * 60 * 1000;
      }
      return this.emailCounter >= this.settings.maxEmailsPerHour;
    },

    incrementEmailCounter() {
      this.emailCounter++;
    },

    sleep(ms) {
      return new Promise(resolve => setTimeout(resolve, ms));
    },

    renderTemplate(template, variables = {}) {
      try {
        const compiledTemplate = Handlebars.compile(template);
        return compiledTemplate(variables);
      } catch (error) {
        this.logger.error("Template rendering error:", error);
        throw new Error(`Template rendering failed: ${error.message}`);
      }
    },

    stripHtml(html) {
      return html.replace(/<[^>]*>/g, "");
    },
  },

  // ═══════════════════════════════════════════════
  // LIFECYCLE HOOKS
  // ═══════════════════════════════════════════════

  async created() {
    this.emailCounter = 0;
    this.emailCounterResetTime = Date.now() + 60 * 60 * 1000;
  },

  async started() {
    const { host, port, secure, auth } = this.settings.smtp;
    this.logger.info(`Email service started (Nodemailer SMTP)`);
    this.logger.info(`SMTP config: ${host}:${port} secure=${secure}`);
    this.logger.info(`SMTP auth user: ${auth.user || "NOT SET"}`);
    this.logger.info(`SMTP auth pass: ${auth.pass ? "****SET****" : "NOT SET"}`);
    this.logger.info(`SMTP pass length: ${auth.pass ? auth.pass.length : 0} chars`);
    this.logger.info(`From: ${this.settings.from}`);
    this.logger.info(`Rate Limit: ${this.settings.maxEmailsPerHour}/hour, Retries: ${this.settings.retryAttempts}`);

    // Test connection on startup
    try {
      await this.actions.testConnection();
    } catch (error) {
      this.logger.warn(`SMTP startup test failed: ${error.message}`);
      this.logger.warn(`This may be a transient issue — emails will retry on send.`);
    }
  },

  async stopped() {
    if (this.transporter) {
      this.transporter.close();
    }
  },
};
