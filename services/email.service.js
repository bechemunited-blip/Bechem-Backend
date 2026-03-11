// services/email.service.js - BUFC Backend Email Service
// Uses Resend HTTP API (not SMTP) — works on Render free tier where SMTP ports are blocked
// Falls back to Nodemailer SMTP if RESEND_API_KEY is not set (for local dev)
"use strict";

const Handlebars = require("handlebars");
const { MoleculerClientError } = require("moleculer").Errors;

module.exports = {
  name: "email",

  dependencies: ["template.model"],

  settings: {
    // Email provider: "resend" (HTTP API, works everywhere) or "smtp" (direct SMTP, blocked on Render free tier)
    provider: process.env.RESEND_API_KEY ? "resend" : "smtp",

    // Resend HTTP API config
    resend: {
      apiKey: process.env.RESEND_API_KEY,
      apiUrl: "https://api.resend.com/emails",
    },

    // SMTP fallback config (for local development only)
    smtp: {
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: parseInt(process.env.SMTP_PORT) || 465,
      secure: process.env.SMTP_SECURE === "true" || !process.env.SMTP_PORT || parseInt(process.env.SMTP_PORT) === 465,
      auth: {
        user: process.env.USER_MAIL,
        pass: process.env.USER_PASSWORD,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    },

    // From address — Resend requires a verified domain or onboarding@resend.dev
    // When using Resend: MUST use onboarding@resend.dev (free tier) or a verified custom domain
    // When using SMTP: use FROM_EMAIL or USER_MAIL (gmail)
    from: process.env.RESEND_API_KEY
      ? (process.env.RESEND_FROM_EMAIL || "Bechem United FC <onboarding@resend.dev>")
      : (process.env.FROM_EMAIL || process.env.USER_MAIL),

    // URLs
    frontendUrl: process.env.FRONTEND_URL,
    baseUrl: process.env.BASE_URL,

    // Rate limiting
    maxEmailsPerHour: 100,

    // Retry configuration
    retryAttempts: 3,
    retryDelays: [2000, 5000, 10000], // Faster retries for HTTP API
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
    // TEST CONNECTION
    // ═══════════════════════════════════════════════

    testConnection: {
      async handler(ctx) {
        try {
          if (this.settings.provider === "resend") {
            // Test Resend API by checking the API key validity
            const https = require("https");
            const result = await new Promise((resolve, reject) => {
              const req = https.request("https://api.resend.com/domains", {
                method: "GET",
                headers: {
                  "Authorization": `Bearer ${this.settings.resend.apiKey}`,
                },
                timeout: 10000,
              }, (res) => {
                let data = "";
                res.on("data", (chunk) => data += chunk);
                res.on("end", () => {
                  if (res.statusCode === 200) {
                    resolve({ success: true });
                  } else {
                    reject(new Error(`Resend API returned status ${res.statusCode}: ${data}`));
                  }
                });
              });
              req.on("error", reject);
              req.on("timeout", () => { req.destroy(); reject(new Error("Resend API timeout")); });
              req.end();
            });

            this.logger.info("Email service (Resend HTTP API) connection verified");
            return {
              success: true,
              message: "Resend email service is configured correctly",
              config: {
                provider: "resend",
                from: this.settings.from,
              },
            };
          } else {
            // SMTP test
            const transporter = this.getTransporter();
            await transporter.verify();

            this.logger.info("Email service (SMTP) connection verified");
            return {
              success: true,
              message: "SMTP email service is configured correctly",
              config: {
                provider: "smtp",
                host: this.settings.smtp.host,
                port: this.settings.smtp.port,
                secure: this.settings.smtp.secure,
                from: this.settings.from,
              },
            };
          }
        } catch (error) {
          this.logger.error("Email service connection failed:", error);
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
            provider: this.settings.provider,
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

          this.logger.info(`Verification email sent to ${email}`);
        } catch (error) {
          this.logger.error(`Failed to send verification email to ${email}:`, error);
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

          this.logger.info(`Welcome email sent to ${email}`);
        } catch (error) {
          this.logger.error(`Failed to send welcome email to ${email}:`, error);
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

          this.logger.info(`Welcome email sent to OAuth user ${email}`);
        } catch (error) {
          this.logger.error(`Failed to send OAuth welcome email to ${email}:`, error);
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

          this.logger.info(`Verification email resent to ${email}`);
        } catch (error) {
          this.logger.error(`Failed to resend verification email to ${email}:`, error);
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

          this.logger.info(`Password reset email sent to ${email}`);
        } catch (error) {
          this.logger.error(`Failed to send password reset email to ${email}:`, error);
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

          this.logger.info(`Password reset confirmation email sent to ${email}`);
        } catch (error) {
          this.logger.error(`Failed to send password reset confirmation to ${email}:`, error);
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
    /**
     * Send email via Resend HTTP API (uses native https, no extra dependency)
     */
    async sendViaResend(mailOptions) {
      const https = require("https");

      const payload = JSON.stringify({
        from: mailOptions.from,
        to: [mailOptions.to],
        subject: mailOptions.subject,
        html: mailOptions.html,
        text: mailOptions.text,
      });

      return new Promise((resolve, reject) => {
        const req = https.request("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${this.settings.resend.apiKey}`,
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(payload),
          },
          timeout: 15000,
        }, (res) => {
          let data = "";
          res.on("data", (chunk) => data += chunk);
          res.on("end", () => {
            try {
              const json = JSON.parse(data);
              if (res.statusCode >= 200 && res.statusCode < 300) {
                resolve({
                  success: true,
                  messageId: json.id,
                  accepted: [mailOptions.to],
                });
              } else {
                reject(new Error(`Resend API error (${res.statusCode}): ${json.message || data}`));
              }
            } catch (e) {
              reject(new Error(`Resend API parse error: ${data}`));
            }
          });
        });

        req.on("error", reject);
        req.on("timeout", () => {
          req.destroy();
          reject(new Error("Resend API request timeout"));
        });
        req.write(payload);
        req.end();
      });
    },

    /**
     * Send email via Nodemailer SMTP (fallback for local dev)
     */
    async sendViaSMTP(mailOptions) {
      const transporter = this.getTransporter();
      const info = await transporter.sendMail(mailOptions);
      return {
        success: true,
        messageId: info.messageId,
        accepted: info.accepted,
      };
    },

    /**
     * Get or create nodemailer transporter (SMTP fallback only)
     */
    getTransporter() {
      if (!this.transporter) {
        const nodemailer = require("nodemailer");
        this.transporter = nodemailer.createTransport(this.settings.smtp);
      }
      return this.transporter;
    },

    /**
     * Send email with retry logic — routes to Resend or SMTP based on provider config
     */
    async sendWithRetry(mailOptions) {
      const maxAttempts = this.settings.retryAttempts;
      const delays = this.settings.retryDelays;
      const provider = this.settings.provider;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          let result;
          if (provider === "resend") {
            result = await this.sendViaResend(mailOptions);
          } else {
            result = await this.sendViaSMTP(mailOptions);
          }

          result.attempt = attempt + 1;

          if (attempt > 0) {
            this.logger.info(`Email sent to ${mailOptions.to} on attempt ${attempt + 1} via ${provider}`);
          } else {
            this.logger.info(`Email sent to ${mailOptions.to}: ${mailOptions.subject} via ${provider}`);
          }

          return result;
        } catch (error) {
          const isLastAttempt = attempt === maxAttempts - 1;

          if (isLastAttempt) {
            this.logger.error(`Failed to send email to ${mailOptions.to} after ${maxAttempts} attempts via ${provider}:`, error);
            throw new MoleculerClientError(
              `Failed to send email after ${maxAttempts} attempts: ${error.message}`,
              500,
              "EMAIL_SEND_FAILED"
            );
          }

          const delay = delays[attempt] || 2000;
          this.logger.warn(`Email send attempt ${attempt + 1} failed via ${provider}. Retrying in ${delay}ms...`);
          await this.sleep(delay);
        }
      }
    },

    /**
     * Check if rate limit is exceeded
     */
    isRateLimited() {
      if (Date.now() >= this.emailCounterResetTime) {
        this.emailCounter = 0;
        this.emailCounterResetTime = Date.now() + 60 * 60 * 1000;
      }
      return this.emailCounter >= this.settings.maxEmailsPerHour;
    },

    /**
     * Increment email counter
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
    this.emailCounter = 0;
    this.emailCounterResetTime = Date.now() + 60 * 60 * 1000;
  },

  async started() {
    const provider = this.settings.provider;
    this.logger.info(`Email service started — provider: ${provider.toUpperCase()}`);

    if (provider === "resend") {
      this.logger.info(`Resend API Key: ${this.settings.resend.apiKey ? "****SET****" : "NOT SET"}`);
    } else {
      this.logger.info(`SMTP: ${this.settings.smtp.host}:${this.settings.smtp.port} (secure=${this.settings.smtp.secure})`);
      this.logger.info(`SMTP auth user: ${this.settings.smtp.auth.user || "NOT SET"}`);
      this.logger.info(`SMTP auth pass: ${this.settings.smtp.auth.pass ? "****SET****" : "NOT SET"}`);
    }

    this.logger.info(`From: ${this.settings.from}`);
    this.logger.info(`Rate Limit: ${this.settings.maxEmailsPerHour} emails/hour`);
    this.logger.info(`Retry Attempts: ${this.settings.retryAttempts}`);

    // Test connection on startup
    try {
      await this.actions.testConnection();
      this.logger.info(`Email connection test PASSED (${provider})`);
    } catch (error) {
      this.logger.warn(`Email connection test FAILED (${provider}):`, error.message);
    }
  },

  async stopped() {
    if (this.transporter) {
      this.transporter.close();
    }
  },
};
