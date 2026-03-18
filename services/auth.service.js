// services/auth.service.js - BUFC Backend Users/Auth Service (ENHANCED)
// Handles authentication, registration, login, password management, user profile, and Google OAuth
"use strict";

const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { MoleculerClientError } = require("moleculer").Errors;

module.exports = {
  name: "users",

  dependencies: ["user.model"],

  settings: {
    JWT_SECRET: process.env.JWT_SECRET,
    JWT_EXPIRY: process.env.JWT_EXPIRY || "24h",
    REFRESH_TOKEN_EXPIRY: process.env.REFRESH_TOKEN_EXPIRY || "7d",
    FRONTEND_URL: process.env.FRONTEND_URL,
    
    // Google OAuth
    googleAuth: {
      clientID: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      callbackURL: process.env.GOOGLE_CALLBACK_URL || "http://localhost:3001/api/auth/google/callback",
    },
  },

  actions: {
    // ═══════════════════════════════════════════════
    // REGISTRATION
    // ═══════════════════════════════════════════════

    register: {
      params: {
        name: { type: "string", min: 2, max: 100 },
        email: { type: "email" },
        password: { type: "string", min: 6 },
      },
      async handler(ctx) {
        // Strip HTML tags to prevent stored XSS
        const name = ctx.params.name.replace(/<[^>]*>/g, "").trim();
        const { email, password } = ctx.params;

        // Check if email already exists
        const existingUser = await ctx.call("user.model.findOne", {
          query: { email: email.toLowerCase() },
        });

        if (existingUser) {
          throw new MoleculerClientError(
            "Email already registered",
            409,
            "EMAIL_EXISTS"
          );
        }

        // Generate email verification token
        const verificationToken = crypto.randomBytes(32).toString("hex");
        const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

        // Create user (password will be hashed by pre-save hook)
        const user = await ctx.call("user.model.create", {
          name,
          email: email.toLowerCase(),
          password,
          role: "fan", // Default role
          isActive: true,
          isEmailVerified: false,
          emailVerificationToken: verificationToken,
          emailVerificationExpires: verificationExpires,
        });

        // Emit event for verification email
        ctx.emit("user.registered", {
          userId: user._id,
          name: user.name,
          email: user.email,
          verificationToken,
        });

        return {
          success: true,
          message: "Registration successful! Please check your email to verify your account.",
          user: this.sanitizeUser(user),
        };
      },
    },

    // ═══════════════════════════════════════════════
    // LOGIN
    // ═══════════════════════════════════════════════

    login: {
      params: {
        email: { type: "email" },
        password: { type: "string" },
      },
      async handler(ctx) {
        const { email, password } = ctx.params;

        // Find user
        const user = await ctx.call("user.model.findOne", {
          query: { email: email.toLowerCase() },
        });

        if (!user) {
          throw new MoleculerClientError(
            "Invalid credentials",
            401,
            "INVALID_CREDENTIALS"
          );
        }

        // PRIORITY 1: Check if account is locked
        if (user.isLocked()) {
          const minutesLeft = Math.ceil((user.lockUntil - Date.now()) / 60000);
          throw new MoleculerClientError(
            `Account locked due to too many failed login attempts. Try again in ${minutesLeft} minutes.`,
            423,
            "ACCOUNT_LOCKED"
          );
        }

        // Check if account is active
        if (!user.isActive) {
          throw new MoleculerClientError(
            "Account is deactivated. Please contact support.",
            403,
            "ACCOUNT_INACTIVE"
          );
        }

        // PRIORITY 2: Check if email is verified
        if (!user.isEmailVerified) {
          throw new MoleculerClientError(
            "Please verify your email before logging in",
            403,
            "EMAIL_NOT_VERIFIED"
          );
        }

        // Verify password
        const isValidPassword = await bcrypt.compare(password, user.password);
        if (!isValidPassword) {
          // PRIORITY 1: Increment login attempts on failed password
          await user.incLoginAttempts();
          throw new MoleculerClientError(
            "Invalid credentials",
            401,
            "INVALID_CREDENTIALS"
          );
        }

        // PRIORITY 1: Reset login attempts on successful login
        if (user.loginAttempts > 0) {
          await user.resetLoginAttempts();
        }

        // Update last login
        await ctx.call("user.model.updateById", {
          id: user._id,
          lastLogin: new Date(),
        });

        // Generate JWT token
        const token = this.generateToken(user);
        const refreshToken = this.generateRefreshToken(user);

        return {
          success: true,
          message: "Login successful",
          token,
          refreshToken,
          user: this.sanitizeUser(user),
        };
      },
    },

    // ═══════════════════════════════════════════════
    // GOOGLE OAUTH LOGIN
    // ═══════════════════════════════════════════════

    googleLogin: {
      params: {
        googleId: { type: "string" },
        email: { type: "email" },
        name: { type: "string" },
        avatar: { type: "string", optional: true },
        firstName: { type: "string", optional: true },
        lastName: { type: "string", optional: true },
      },
      async handler(ctx) {
        const { googleId, email, name, avatar, firstName, lastName } = ctx.params;

        // Check if user exists with Google ID
        let user = await ctx.call("user.model.findOne", {
          query: { googleId }
        });

        if (user) {
          // Existing OAuth user - update last login
          await ctx.call("user.model.updateById", {
            id: user._id,
            lastLogin: new Date(),
          });
        } else {
          // Check if email exists (link to existing account)
          const existingEmail = await ctx.call("user.model.findOne", {
            query: { email: email.toLowerCase() }
          });

          if (existingEmail) {
            // Link Google account to existing user
            user = await ctx.call("user.model.updateById", {
              id: existingEmail._id,
              googleId,
              oauthProvider: "google",
              avatar: avatar || existingEmail.avatar,
              isEmailVerified: true, // OAuth emails are pre-verified
              lastLogin: new Date(),
            });
          } else {
            // Create new user
            user = await ctx.call("user.model.create", {
              googleId,
              email: email.toLowerCase(),
              name,
              firstName,
              lastName,
              avatar,
              oauthProvider: "google",
              role: "fan",
              isEmailVerified: true, // OAuth emails are pre-verified
              isActive: true,
              loginAttempts: 0,
              lastLogin: new Date(),
            });

            // Emit welcome event for new OAuth users
            ctx.emit("user.oauth.registered", {
              userId: user._id,
              name: user.name,
              email: user.email,
              provider: "google",
            });
          }
        }

        // Generate tokens
        const token = this.generateToken(user);
        const refreshToken = this.generateRefreshToken(user);

        return {
          success: true,
          message: "Google login successful",
          token,
          refreshToken,
          user: this.sanitizeUser(user),
        };
      },
    },

    // ═══════════════════════════════════════════════
    // VERIFY TOKEN
    // ═══════════════════════════════════════════════

    verifyToken: {
      params: {
        token: { type: "string" },
      },
      async handler(ctx) {
        const { token } = ctx.params;

        try {
          const decoded = jwt.verify(token, this.settings.JWT_SECRET);

          // Get fresh user data
          const user = await ctx.call("user.model.get", { id: decoded.id });

          if (!user) {
            throw new MoleculerClientError(
              "User not found",
              404,
              "USER_NOT_FOUND"
            );
          }

          if (!user.isActive) {
            throw new MoleculerClientError(
              "Account is deactivated",
              403,
              "ACCOUNT_INACTIVE"
            );
          }

          return {
            id: decoded.id,
            email: decoded.email,
            role: decoded.role,
            name: user.name,
          };
        } catch (error) {
          if (error.name === "TokenExpiredError") {
            throw new MoleculerClientError(
              "Token expired",
              401,
              "TOKEN_EXPIRED"
            );
          }
          throw new MoleculerClientError(
            "Invalid token",
            401,
            "INVALID_TOKEN"
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // FORGOT PASSWORD
    // ═══════════════════════════════════════════════

    forgotPassword: {
      params: {
        email: { type: "email" },
      },
      async handler(ctx) {
        const { email } = ctx.params;

        // Find user
        const user = await ctx.call("user.model.findOne", {
          query: { email: email.toLowerCase() },
        });

        // Don't reveal if email exists or not (security best practice)
        if (!user) {
          return {
            success: true,
            message:
              "If the email exists, a password reset link has been sent.",
          };
        }

        // Generate reset token
        const resetToken = crypto.randomBytes(32).toString("hex");
        const resetTokenExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

        // Update user with reset token
        await ctx.call("user.model.updateById", {
          id: user._id,
          resetPasswordToken: resetToken,
          resetPasswordExpires: resetTokenExpiry,
        });

        // Emit event for password reset email
        ctx.emit("user.password.reset.requested", {
          userId: user._id,
          name: user.name,
          email: user.email,
          resetToken,
        });

        return {
          success: true,
          message:
            "If the email exists, a password reset link has been sent.",
        };
      },
    },

    // ═══════════════════════════════════════════════
    // RESET PASSWORD
    // ═══════════════════════════════════════════════

    resetPassword: {
      params: {
        token: { type: "string" },
        newPassword: { type: "string", min: 6 },
      },
      async handler(ctx) {
        const { token, newPassword } = ctx.params;

        // Find user with valid reset token
        const user = await ctx.call("user.model.findOne", {
          query: {
            resetPasswordToken: token,
            resetPasswordExpires: { $gt: new Date() },
          },
        });

        if (!user) {
          throw new MoleculerClientError(
            "Invalid or expired reset token",
            400,
            "INVALID_TOKEN"
          );
        }

        // Hash new password
        const hashedPassword = await bcrypt.hash(newPassword, 10);

        // Update password and clear reset token
        await ctx.call("user.model.updateById", {
          id: user._id,
          password: hashedPassword,
          resetPasswordToken: null,
          resetPasswordExpires: null,
        });

        // Emit event for confirmation email
        ctx.emit("user.password.reset.completed", {
          userId: user._id,
          name: user.name,
          email: user.email,
        });

        return {
          success: true,
          message:
            "Password reset successful. You can now log in with your new password.",
        };
      },
    },

    // ═══════════════════════════════════════════════
    // GET PROFILE (Authenticated)
    // ═══════════════════════════════════════════════

    getProfile: {
      async handler(ctx) {
        const userId = ctx.meta.user?.id;

        if (!userId) {
          throw new MoleculerClientError(
            "Authentication required",
            401,
            "UNAUTHORIZED"
          );
        }

        const user = await ctx.call("user.model.get", { id: userId });

        if (!user) {
          throw new MoleculerClientError(
            "User not found",
            404,
            "USER_NOT_FOUND"
          );
        }

        return {
          success: true,
          user: this.sanitizeUser(user),
        };
      },
    },

    // ═══════════════════════════════════════════════
    // UPDATE PROFILE (Authenticated)
    // ═══════════════════════════════════════════════

    updateProfile: {
      params: {
        name: { type: "string", optional: true, min: 2, max: 100 },
        avatar: { type: "string", optional: true },
        headerImage: { type: "string", optional: true },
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

        const updates = {};
        if (ctx.params.name) {
          // Strip HTML tags to prevent stored XSS
          updates.name = ctx.params.name.replace(/<[^>]*>/g, "").trim();
          if (updates.name.length < 2) {
            throw new MoleculerClientError(
              "Name must be at least 2 characters after removing invalid characters",
              400,
              "VALIDATION_ERROR"
            );
          }
        }
        if (ctx.params.avatar) updates.avatar = ctx.params.avatar;
        if (ctx.params.headerImage) updates.headerImage = ctx.params.headerImage;

        const user = await ctx.call("user.model.updateById", {
          id: userId,
          ...updates,
        });

        return {
          success: true,
          message: "Profile updated successfully",
          user: this.sanitizeUser(user),
        };
      },
    },

    // ═══════════════════════════════════════════════
    // UPLOAD AVATAR (Authenticated - Multipart)
    // ═══════════════════════════════════════════════

    uploadAvatar: {
      auth: "required",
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
          // Delegate the file upload to the media service
          // ctx.params is the file stream, ctx.meta has filename/mimetype
          // We inject the entityType and category for the correct folder path
          ctx.meta.$multipart = {
            ...(ctx.meta.$multipart || {}),
            type: "image",
            entityType: "users",
            category: "avatars",
          };

          const uploadResult = await ctx.call("media.upload", ctx.params, {
            meta: ctx.meta,
          });

          if (!uploadResult.success) {
            throw new MoleculerClientError(
              "Avatar upload failed",
              400,
              "UPLOAD_FAILED"
            );
          }

          // Update user's avatar field with the Cloudinary URL
          const user = await ctx.call("user.model.updateById", {
            id: userId,
            avatar: uploadResult.file.url,
          });

          this.logger.info(`Avatar uploaded for user ${userId}: ${uploadResult.file.url}`);

          return {
            success: true,
            message: "Avatar uploaded successfully",
            user: this.sanitizeUser(user),
          };
        } catch (error) {
          this.logger.error("Avatar upload failed:", error);
          throw new MoleculerClientError(
            error.message || "Avatar upload failed",
            error.code || 400,
            error.type || "AVATAR_UPLOAD_FAILED"
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // CHANGE PASSWORD (Authenticated)
    // ═══════════════════════════════════════════════

    changePassword: {
      params: {
        currentPassword: { type: "string" },
        newPassword: { type: "string", min: 6 },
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

        const { currentPassword, newPassword } = ctx.params;

        // Get user (use findOne to include password field)
        const user = await ctx.call("user.model.findOne", {
          query: { _id: userId },
        });

        // Verify current password
        const isValidPassword = await bcrypt.compare(
          currentPassword,
          user.password
        );
        if (!isValidPassword) {
          throw new MoleculerClientError(
            "Current password is incorrect",
            401,
            "INVALID_PASSWORD"
          );
        }

        // Hash new password
        const hashedPassword = await bcrypt.hash(newPassword, 10);

        // Update password
        await ctx.call("user.model.updateById", {
          id: userId,
          password: hashedPassword,
        });

        return {
          success: true,
          message: "Password changed successfully",
        };
      },
    },

    // ═══════════════════════════════════════════════
    // VERIFY EMAIL
    // ═══════════════════════════════════════════════

    verifyEmail: {
      async handler(ctx) {
        const { token } = ctx.params;

        // Find user with valid token
        const user = await ctx.call("user.model.findOne", {
          query: {
            emailVerificationToken: token,
            emailVerificationExpires: { $gt: new Date() },
          },
        });

        if (!user) {
          throw new MoleculerClientError(
            "Invalid or expired verification token",
            400,
            "INVALID_TOKEN"
          );
        }

        // Update user
        await ctx.call("user.model.updateById", {
          id: user._id,
          isEmailVerified: true,
          emailVerificationToken: null,
          emailVerificationExpires: null,
        });

        // Emit event for welcome email
        ctx.emit("user.verified", {
          userId: user._id,
          name: user.name,
          email: user.email,
        });

        // Generate token for auto-login
        const jwtToken = this.generateToken(user);

        return {
          success: true,
          message: "Email verified successfully!",
          token: jwtToken,
        };
      },
    },

    // ═══════════════════════════════════════════════
    // RESEND VERIFICATION EMAIL
    // ═══════════════════════════════════════════════

    resendVerification: {
      params: {
        email: { type: "email" },
      },
      async handler(ctx) {
        const { email } = ctx.params;

        const user = await ctx.call("user.model.findOne", {
          query: { email: email.toLowerCase() },
        });

        // Don't reveal if email exists
        if (!user) {
          return {
            success: true,
            message: "If the email exists and is unverified, a verification email has been sent.",
          };
        }

        // Check if already verified
        if (user.isEmailVerified) {
          return {
            success: true,
            message: "Email is already verified.",
          };
        }

        // Generate new token
        const verificationToken = crypto.randomBytes(32).toString("hex");
        const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

        await ctx.call("user.model.updateById", {
          id: user._id,
          emailVerificationToken: verificationToken,
          emailVerificationExpires: verificationExpires,
        });

        // Emit event
        ctx.emit("user.verification.resent", {
          userId: user._id,
          name: user.name,
          email: user.email,
          verificationToken,
        });

        return {
          success: true,
          message: "Verification email sent successfully!",
        };
      },
    },

    // ═══════════════════════════════════════════════
    // LOGOUT (Authenticated) - Placeholder
    // ═══════════════════════════════════════════════

    logout: {
      async handler(ctx) {
        // JWT is stateless, so logout is handled client-side
        // This endpoint exists for consistency and future token blacklisting
        return {
          success: true,
          message: "Logged out successfully",
        };
      },
    },

    // ═══════════════════════════════════════════════
    // REFRESH TOKEN
    // ═══════════════════════════════════════════════

    refreshToken: {
      params: {
        refreshToken: { type: "string" },
      },
      async handler(ctx) {
        const { refreshToken } = ctx.params;

        try {
          const decoded = jwt.verify(refreshToken, this.settings.JWT_SECRET);
          
          const user = await ctx.call("user.model.get", { id: decoded.id });
          
          if (!user || !user.isActive) {
            throw new Error("User not found or inactive");
          }
          
          const newToken = this.generateToken(user);
          
          return {
            success: true,
            token: newToken,
          };
        } catch (error) {
          throw new MoleculerClientError(
            "Invalid or expired refresh token",
            401,
            "INVALID_REFRESH_TOKEN"
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: LIST ALL USERS
    // ═══════════════════════════════════════════════

    listUsers: {
      auth: "admin",
      params: {
        page: { type: "number", optional: true, default: 1, positive: true, integer: true, convert: true },
        limit: { type: "number", optional: true, default: 20, positive: true, integer: true, min: 1, max: 100, convert: true },
        role: { type: "string", optional: true, enum: ["admin", "fan"] },
      },
      async handler(ctx) {
        const page = parseInt(ctx.params.page) || 1;
        const limit = parseInt(ctx.params.limit) || 20;
        const { role } = ctx.params;

        // Build query
        const query = {};
        if (role) query.role = role;

        // Calculate pagination
        const offset = (page - 1) * limit;

        // Get users
        const users = await ctx.call("user.model.find", {
          query,
          limit,
          offset,
          sort: "-createdAt",
        });

        // Get total count
        const total = await ctx.call("user.model.count", { query });

        return {
          success: true,
          users: users.map((u) => this.sanitizeUser(u)),
          pagination: {
            page,
            limit,
            total,
            pages: Math.ceil(total / limit),
          },
        };
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: GET SINGLE USER BY ID
    // ═══════════════════════════════════════════════

    getUser: {
      auth: "admin",
      params: {
        id: { type: "string", pattern: /^[0-9a-fA-F]{24}$/ },
      },
      async handler(ctx) {
        const { id } = ctx.params;

        const user = await ctx.call("user.model.get", { id });

        if (!user) {
          throw new MoleculerClientError(
            "User not found",
            404,
            "USER_NOT_FOUND"
          );
        }

        return {
          success: true,
          user: this.sanitizeUser(user),
        };
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: UPDATE ANY USER
    // ═══════════════════════════════════════════════

    updateUser: {
      auth: "admin",
      params: {
        id: { type: "string", pattern: /^[0-9a-fA-F]{24}$/ },
        name: { type: "string", optional: true, min: 2 },
        email: { type: "email", optional: true },
        firstName: { type: "string", optional: true },
        lastName: { type: "string", optional: true },
        phone: { type: "string", optional: true },
        location: { type: "string", optional: true },
        avatar: { type: "string", optional: true },
        role: { type: "enum", values: ["admin", "fan"], optional: true },
        isActive: { type: "boolean", optional: true, convert: true },
      },
      async handler(ctx) {
        const { id, name, email, firstName, lastName, phone, location, avatar, role, isActive } = ctx.params;

        // Check if user exists
        const user = await ctx.call("user.model.get", { id });

        if (!user) {
          throw new MoleculerClientError(
            "User not found",
            404,
            "USER_NOT_FOUND"
          );
        }

        // If changing email, check if new email already exists
        if (email && email !== user.email) {
          const existingEmail = await ctx.call("user.model.findOne", {
            query: { email: email.toLowerCase() },
          });

          if (existingEmail) {
            throw new MoleculerClientError(
              "Email already in use",
              409,
              "EMAIL_EXISTS"
            );
          }
        }

        // Build updates
        const updates = {};
        if (name) updates.name = name;
        if (email) updates.email = email.toLowerCase();
        if (firstName) updates.firstName = firstName;
        if (lastName) updates.lastName = lastName;
        if (phone) updates.phone = phone;
        if (location) updates.location = location;
        if (avatar) updates.avatar = avatar;
        if (role) updates.role = role;
        if (isActive !== undefined) updates.isActive = isActive;

        // Update user
        const updatedUser = await ctx.call("user.model.updateById", {
          id,
          ...updates,
        });

        this.logger.info(`Admin updated user: ${updatedUser.email}`);

        return {
          success: true,
          message: "User updated successfully",
          user: this.sanitizeUser(updatedUser),
        };
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: DELETE USER (Soft Delete)
    // ═══════════════════════════════════════════════

    deleteUser: {
      auth: "admin",
      params: {
        id: { type: "string", pattern: /^[0-9a-fA-F]{24}$/ },
      },
      async handler(ctx) {
        const { id } = ctx.params;

        // Check if user exists
        const user = await ctx.call("user.model.get", { id });

        if (!user) {
          throw new MoleculerClientError(
            "User not found",
            404,
            "USER_NOT_FOUND"
          );
        }

        // Prevent admin from deleting themselves
        if (ctx.meta.user && ctx.meta.user.id === id) {
          throw new MoleculerClientError(
            "You cannot delete your own account",
            400,
            "CANNOT_DELETE_SELF"
          );
        }

        // Soft delete (set isActive to false)
        await ctx.call("user.model.updateById", {
          id,
          isActive: false,
        });

        this.logger.info(`Admin deleted user: ${user.email}`);

        return {
          success: true,
          message: "User deleted successfully",
        };
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: GET USER STATISTICS
    // ═══════════════════════════════════════════════

    getStats: {
      auth: "admin",
      async handler(ctx) {
        // Total users
        const totalUsers = await ctx.call("user.model.count", { query: {} });

        // Active users
        const activeUsers = await ctx.call("user.model.count", {
          query: { isActive: true },
        });

        // Users by role
        const admins = await ctx.call("user.model.count", {
          query: { role: "admin" },
        });

        const fans = await ctx.call("user.model.count", {
          query: { role: "fan" },
        });

        // Verified users
        const verifiedUsers = await ctx.call("user.model.count", {
          query: { isEmailVerified: true },
        });

        // New users this month
        const startOfMonth = new Date();
        startOfMonth.setDate(1);
        startOfMonth.setHours(0, 0, 0, 0);

        const newThisMonth = await ctx.call("user.model.count", {
          query: {
            createdAt: { $gte: startOfMonth },
          },
        });

        // New users this week
        const startOfWeek = new Date();
        startOfWeek.setDate(startOfWeek.getDate() - 7);

        const newThisWeek = await ctx.call("user.model.count", {
          query: {
            createdAt: { $gte: startOfWeek },
          },
        });

        return {
          success: true,
          stats: {
            total: totalUsers,
            active: activeUsers,
            inactive: totalUsers - activeUsers,
            admins,
            fans,
            verified: verifiedUsers,
            unverified: totalUsers - verifiedUsers,
            newThisMonth,
            newThisWeek,
          },
        };
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: SEARCH USERS
    // ═══════════════════════════════════════════════

    searchUsers: {
      auth: "admin",
      params: {
        query: { type: "string", min: 1 },
        role: { type: "enum", values: ["admin", "fan"], optional: true },
        isActive: { type: "boolean", optional: true, convert: true },
        page: { type: "number", optional: true, default: 1, positive: true, integer: true, convert: true },
        limit: { type: "number", optional: true, default: 20, positive: true, integer: true, min: 1, max: 100, convert: true },
      },
      async handler(ctx) {
        const { query, role, isActive } = ctx.params;
        const page = parseInt(ctx.params.page) || 1;
        const limit = parseInt(ctx.params.limit) || 20;

        // Build search query
        const searchQuery = {
          $or: [
            { email: { $regex: query, $options: "i" } },
            { name: { $regex: query, $options: "i" } },
          ],
        };

        if (role) searchQuery.role = role;
        if (isActive !== undefined) searchQuery.isActive = isActive;

        // Calculate pagination
        const offset = (page - 1) * limit;

        // Search users
        const users = await ctx.call("user.model.find", {
          query: searchQuery,
          limit,
          offset,
          sort: "-createdAt",
        });

        // Get total count
        const total = await ctx.call("user.model.count", { query: searchQuery });

        return {
          success: true,
          users: users.map((u) => this.sanitizeUser(u)),
          pagination: {
            page,
            limit,
            total,
            pages: Math.ceil(total / limit),
          },
        };
      },
    },
  },

  // ═══════════════════════════════════════════════
  // METHODS
  // ═══════════════════════════════════════════════

  methods: {
    /**
     * Generate JWT token for user
     */
    generateToken(user) {
      return jwt.sign(
        {
          id: user._id.toString(),
          email: user.email,
          role: user.role,
        },
        this.settings.JWT_SECRET,
        { expiresIn: this.settings.JWT_EXPIRY }
      );
    },

    /**
     * Generate refresh token for user
     */
    generateRefreshToken(user) {
      return jwt.sign(
        { id: user._id.toString() },
        this.settings.JWT_SECRET,
        { expiresIn: this.settings.REFRESH_TOKEN_EXPIRY }
      );
    },

    /**
     * Remove sensitive fields from user object
     */
    sanitizeUser(user) {
      // Handle both Mongoose document and plain object
      const userData = user._doc || user;
      
      return {
        id: userData._id || userData.id,
        name: userData.name,
        email: userData.email,
        role: userData.role,
        avatar: userData.avatar,
        headerImage: userData.headerImage || null,
        isActive: userData.isActive,
        isEmailVerified: userData.isEmailVerified,
        lastLogin: userData.lastLogin,
        createdAt: userData.createdAt,
        updatedAt: userData.updatedAt,
      };
    },
  },

  // ═══════════════════════════════════════════════
  // LIFECYCLE HOOKS
  // ═══════════════════════════════════════════════

  started() {
    this.logger.info("✅ Users/Auth service started (Enhanced with OAuth)");
    this.logger.info(`JWT Expiry: ${this.settings.JWT_EXPIRY}`);
    this.logger.info(`Google OAuth: ${this.settings.googleAuth.clientID ? 'Configured' : 'Not configured'}`);
  },
};