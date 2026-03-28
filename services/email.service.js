// services/email.service.js - BUFC Backend Email Service
// Primary: Nodemailer SMTP (requires Render Starter plan for port 587)
// Fallback: SendGrid HTTP API (port 443) when SENDGRID_API_KEY is set
"use strict";

const Handlebars = require("handlebars");
const { MoleculerClientError } = require("moleculer").Errors;

module.exports = {
  name: "email",

  dependencies: ["template.model"],

  settings: {
    // Provider selection: SMTP (Nodemailer) primary, SendGrid as fallback
    // SMTP is preferred because it requires only Render Starter ($7/mo) — no extra email service cost
    // SendGrid fallback activates only if SMTP credentials are missing
    provider: process.env.SMTP_HOST || process.env.USER_MAIL ? "smtp" : "sendgrid",

    // Fallback provider: set to "sendgrid" if SENDGRID_API_KEY exists, otherwise none
    fallbackProvider: process.env.SENDGRID_API_KEY ? "sendgrid" : null,

    // SendGrid config (fallback)
    sendgrid: {
      apiKey: process.env.SENDGRID_API_KEY,
      apiUrl: "https://api.sendgrid.com/v3/mail/send",
    },

    // SMTP primary config (Nodemailer — requires Render Starter for port 587)
    smtp: {
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: parseInt(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === "true",
      auth: {
        user: process.env.USER_MAIL,
        pass: process.env.USER_PASSWORD,
      },
      connectionTimeout: 30000,
      greetingTimeout: 30000,
      socketTimeout: 30000,
      tls: { rejectUnauthorized: false },
    },

    // From address
    from: process.env.FROM_EMAIL || process.env.USER_MAIL,

    // URLs
    frontendUrl: process.env.FRONTEND_URL,
    baseUrl: process.env.BASE_URL,

    // Rate limiting
    maxEmailsPerHour: 100,

    // Retry configuration
    retryAttempts: 3,
    retryDelays: [2000, 5000, 10000],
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

        const result = await this.sendWithRetry(mailOptions);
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

          const renderedContent = this.renderTemplate(template.content, variables);
          const subject = this.renderTemplate(template.subject, variables);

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
          if (this.settings.provider === "sendgrid") {
            // Validate SendGrid API key by calling the /v3/scopes endpoint
            const https = require("https");
            const result = await new Promise((resolve, reject) => {
              const req = https.request("https://api.sendgrid.com/v3/scopes", {
                method: "GET",
                headers: {
                  "Authorization": `Bearer ${this.settings.sendgrid.apiKey}`,
                },
                timeout: 10000,
              }, (res) => {
                let data = "";
                res.on("data", (chunk) => data += chunk);
                res.on("end", () => {
                  if (res.statusCode === 200) {
                    resolve({ success: true });
                  } else {
                    reject(new Error(`SendGrid API returned ${res.statusCode}: ${data}`));
                  }
                });
              });
              req.on("error", reject);
              req.on("timeout", () => { req.destroy(); reject(new Error("SendGrid API timeout")); });
              req.end();
            });

            this.logger.info("[EMAIL] SendGrid API connection verified");
            return {
              success: true,
              message: "SendGrid email service configured correctly",
              config: { provider: "sendgrid", from: this.settings.from },
            };
          } else {
            // SMTP test
            const transporter = this.getTransporter();
            await transporter.verify();
            this.logger.info("[EMAIL] SMTP connection verified");
            return {
              success: true,
              message: "SMTP email service configured correctly",
              config: {
                provider: "smtp",
                host: this.settings.smtp.host,
                port: this.settings.smtp.port,
                from: this.settings.from,
              },
            };
          }
        } catch (error) {
          this.logger.error(`[EMAIL] Connection test failed: ${error.message}`);
          throw new MoleculerClientError(
            `Email service connection failed: ${error.message}`,
            500,
            "EMAIL_CONNECTION_FAILED"
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // GET EMAIL STATS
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
    /**
     * Send email via SendGrid v3 HTTP API (uses native https — no npm dependency needed)
     */
    async sendViaSendGrid(mailOptions) {
      const https = require("https");

      const payload = JSON.stringify({
        personalizations: [{ to: [{ email: mailOptions.to }] }],
        from: { email: mailOptions.from },
        subject: mailOptions.subject,
        content: [
          ...(mailOptions.text ? [{ type: "text/plain", value: mailOptions.text }] : []),
          ...(mailOptions.html ? [{ type: "text/html", value: mailOptions.html }] : []),
        ],
      });

      return new Promise((resolve, reject) => {
        const req = https.request("https://api.sendgrid.com/v3/mail/send", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${this.settings.sendgrid.apiKey}`,
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(payload),
          },
          timeout: 15000,
        }, (res) => {
          let data = "";
          res.on("data", (chunk) => data += chunk);
          res.on("end", () => {
            // SendGrid returns 202 Accepted on success (empty body)
            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve({
                success: true,
                messageId: res.headers["x-message-id"] || "sendgrid-accepted",
                accepted: [mailOptions.to],
              });
            } else {
              let errorMsg;
              try {
                const json = JSON.parse(data);
                errorMsg = json.errors ? json.errors.map(e => e.message).join("; ") : data;
              } catch (e) {
                errorMsg = data || `HTTP ${res.statusCode}`;
              }
              reject(new Error(`SendGrid API error (${res.statusCode}): ${errorMsg}`));
            }
          });
        });

        req.on("error", reject);
        req.on("timeout", () => {
          req.destroy();
          reject(new Error("SendGrid API request timeout"));
        });
        req.write(payload);
        req.end();
      });
    },

    /**
     * Send email via Nodemailer SMTP (primary provider)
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
     * Get or create Nodemailer transporter (SMTP only)
     */
    getTransporter() {
      if (!this.transporter) {
        const nodemailer = require("nodemailer");
        this.transporter = nodemailer.createTransport(this.settings.smtp);
      }
      return this.transporter;
    },

    /**
     * Send with retry logic — tries primary provider, then falls back
     * Primary: SMTP (Nodemailer) — retries up to retryAttempts times
     * Fallback: SendGrid (if configured) — single attempt after all SMTP retries fail
     */
    async sendWithRetry(mailOptions) {
      const maxAttempts = this.settings.retryAttempts;
      const delays = this.settings.retryDelays;
      const provider = this.settings.provider;
      const fallback = this.settings.fallbackProvider;

      // ── Try primary provider with retries ──
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          let result;
          if (provider === "smtp") {
            result = await this.sendViaSMTP(mailOptions);
          } else {
            result = await this.sendViaSendGrid(mailOptions);
          }

          result.attempt = attempt + 1;
          result.provider = provider;

          if (attempt > 0) {
            this.logger.info(`Email sent to ${mailOptions.to} on attempt ${attempt + 1} via ${provider}`);
          } else {
            this.logger.info(`Email sent to ${mailOptions.to}: "${mailOptions.subject}" via ${provider}`);
          }

          return result;
        } catch (error) {
          const isLastAttempt = attempt === maxAttempts - 1;

          if (isLastAttempt) {
            this.logger.error(`Primary provider (${provider}) failed after ${maxAttempts} attempts: ${error.message}`);
            break; // Fall through to fallback
          }

          const delay = delays[attempt] || 2000;
          this.logger.warn(`Email attempt ${attempt + 1} failed via ${provider}: ${error.message}. Retrying in ${delay}ms...`);
          await this.sleep(delay);
        }
      }

      // ── Try fallback provider (single attempt) ──
      if (fallback && fallback !== provider) {
        this.logger.info(`Attempting fallback provider: ${fallback}`);
        try {
          let result;
          if (fallback === "sendgrid") {
            result = await this.sendViaSendGrid(mailOptions);
          } else {
            result = await this.sendViaSMTP(mailOptions);
          }

          result.attempt = maxAttempts + 1;
          result.provider = fallback;
          result.wasFallback = true;

          this.logger.info(`Email sent to ${mailOptions.to} via fallback (${fallback})`);
          return result;
        } catch (fallbackError) {
          this.logger.error(`Fallback provider (${fallback}) also failed: ${fallbackError.message}`);
          throw new MoleculerClientError(
            `Failed to send email via both ${provider} and ${fallback}: ${fallbackError.message}`,
            500,
            "EMAIL_SEND_FAILED"
          );
        }
      }

      // No fallback available — throw final error
      throw new MoleculerClientError(
        `Failed to send email after ${maxAttempts} attempts via ${provider} (no fallback configured)`,
        500,
        "EMAIL_SEND_FAILED"
      );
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
    const provider = this.settings.provider;
    const fallback = this.settings.fallbackProvider;
    this.logger.info(`Email service started — primary: ${provider.toUpperCase()}, fallback: ${fallback ? fallback.toUpperCase() : "NONE"}`);

    // Log SMTP config (primary)
    if (provider === "smtp" || fallback === "smtp") {
      const { host, port, secure, auth } = this.settings.smtp;
      this.logger.info(`SMTP: ${host}:${port} secure=${secure}`);
      this.logger.info(`SMTP auth: ${auth.user || "NOT SET"}`);
    }

    // Log SendGrid config (fallback)
    if (provider === "sendgrid" || fallback === "sendgrid") {
      this.logger.info(`SendGrid API Key: ${this.settings.sendgrid.apiKey ? "****SET****" : "NOT SET"}`);
    }

    this.logger.info(`From: ${this.settings.from}`);
    this.logger.info(`Rate Limit: ${this.settings.maxEmailsPerHour}/hour, Retries: ${this.settings.retryAttempts}`);

    // Test connection on startup
    try {
      await this.actions.testConnection();
      this.logger.info(`Email connection test PASSED (${provider})`);
    } catch (error) {
      this.logger.warn(`Email connection test FAILED (${provider}): ${error.message}`);
    }
  },

  async stopped() {
    if (this.transporter) {
      this.transporter.close();
    }
  },
};
