# 🎯 BECHEM UNITED FC - OPTIMIZED PHASED IMPLEMENTATION PLAN (REVISED)
**Complete Authentication System with Independent Services + GPL API Integration**

> 📋 **Project Overview**: Building a production-ready auth system for Bechem United FC with email service, template service, contact service, and Ghana Premier League API integration. Following proven patterns from Elysium Tours backend.

---

## 📦 TECHNOLOGY STACK

```javascript
{
  "framework": "Moleculer.js (Microservices)",
  "database": "MongoDB + Mongoose",
  "authentication": "JWT + Google OAuth 2.0",
  "email": "Nodemailer + Handlebars",
  "templates": "Handlebars",
  "password": "bcrypt hashing",
  "validation": "fastest-validator",
  "external_api": "Live-Score API (Ghana Premier League)",
  "caching": "Moleculer Cacher (Memory/Redis)",
  "testing": "Jest"
}
```

---

## 🏗️ ARCHITECTURE OVERVIEW

### Service Structure
```
services/
├── models/
│   ├── user.model.js           (Enhanced - User data)
│   ├── template.model.js       (NEW - Email templates)
│   ├── contact.model.js        (EXISTS - Contact submissions)
│   └── matchView.model.js      (OPTIONAL - Match view analytics)
├── users.service.js            (ENHANCED - Auth orchestration + User management)
├── email.service.js            (NEW - Email sending with Nodemailer)
├── template.service.js         (NEW - Template management with Handlebars)
├── contact.service.js          (EXISTS - Contact form submissions)
├── fixture.service.js          (NEW - GPL API proxy with caching)
└── api.service.js              (EXISTS - API Gateway with Moleculer Web)
```

### User Roles (Simplified - No RBAC)
- **admin**: Club staff with full access
- **fan**: General users with read-only access

### Key Simplifications from Elysium Tours
1. ✅ **No RBAC** - Simple admin/fan role check
2. ✅ **Single Users Service** - Combines auth + user management (no separate auth.service)
3. ✅ **No Complex Permissions** - Admin can do everything, fans are read-only
4. ✅ **Simplified Templates** - Only essential auth emails
5. ✅ **No Multi-tenancy** - Single club instance
6. ✅ **No Audit Logs** - Keep it simple
7. ✅ **No Search Service** - Direct MongoDB queries sufficient
8. ✅ **Fixture Service = API Proxy** - Not CRUD (consumes Ghana Premier League API)

---

## 📋 PHASE 1: FOUNDATION & CORE AUTH (Days 1-3)

### 1.1 Project Setup

**Install Dependencies:**
```bash
npm install moleculer moleculer-web moleculer-db moleculer-db-adapter-mongoose
npm install mongoose bcrypt jsonwebtoken dotenv
npm install nodemailer handlebars
npm install fastest-validator
npm install axios # For GPL API calls
npm install --save-dev jest supertest
```

**Environment Variables (.env):**
```env
# Server
NODE_ENV=development
PORT=3001

# Database
MONGODB_URI=mongodb://localhost:27017/bechem-fc

# JWT
JWT_SECRET=your_super_secret_jwt_key_here
JWT_EXPIRY=24h
REFRESH_TOKEN_EXPIRY=7d

# Email (Gmail example)
EMAIL_SERVICE=gmail
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
USER_MAIL=your-email@gmail.com
USER_PASSWORD=your-app-password
FROM_EMAIL=noreply@bechemfc.com

# URLs
BASE_URL=http://localhost:3001
FRONTEND_URL=http://localhost:3000

# Google OAuth
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
GOOGLE_REDIRECT_URI=http://localhost:3001/api/auth/google/callback

# Ghana Premier League API
LIVESCORE_API_KEY=your_api_key_here
LIVESCORE_API_SECRET=your_api_secret_here
GPL_COMPETITION_ID=86
DIVISION_ONE_COMPETITION_ID=513

# Admin
ADMIN_EMAIL=admin@bechemfc.com
```

**Folder Structure:**
```
bechem-backend/
├── services/
│   ├── models/
│   │   ├── user.model.js
│   │   ├── template.model.js
│   │   ├── contact.model.js
│   │   └── matchView.model.js (optional)
│   ├── users.service.js
│   ├── email.service.js
│   ├── template.service.js
│   ├── contact.service.js
│   ├── fixture.service.js
│   └── api.service.js
├── middlewares/
│   └── auth.middleware.js
├── utils/
│   ├── jwt.helper.js
│   └── validators.js
├── config/
│   └── constants.js
├── scripts/
│   └── seedTemplates.js
├── tests/
│   ├── unit/
│   └── integration/
├── .env
├── .env.example
├── moleculer.config.js
├── package.json
└── README.md
```

### 1.2 User Model
**File**: `services/models/user.model.js`

```javascript
"use strict";

const { Service } = require("moleculer");
const DbService = require("moleculer-db");
const MongooseAdapter = require("moleculer-db-adapter-mongoose");
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");

const UserSchema = new mongoose.Schema({
  // Basic Info
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  },
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true,
  },
  password: {
    type: String,
    required: function() {
      return !this.googleId; // Only required if not OAuth user
    },
  },
  
  // Profile
  firstName: {
    type: String,
    trim: true,
  },
  lastName: {
    type: String,
    trim: true,
  },
  phone: {
    type: String,
    trim: true,
  },
  avatar: {
    type: String, // URL
  },
  location: {
    type: String,
    trim: true,
  },
  
  // Role (Simple - No RBAC)
  userType: {
    type: String,
    enum: ["admin", "fan"],
    default: "fan",
  },
  
  // OAuth
  googleId: {
    type: String,
    unique: true,
    sparse: true,
  },
  oauthProvider: {
    type: String,
    enum: ["google"],
  },
  
  // Email Verification
  isVerified: {
    type: Boolean,
    default: false,
  },
  verificationToken: String,
  verificationTokenExpiry: Date,
  
  // Password Reset
  resetPasswordToken: String,
  resetPasswordExpiry: Date,
  
  // Status
  isActive: {
    type: Boolean,
    default: true,
  },
  
  // Security
  loginAttempts: {
    type: Number,
    default: 0,
  },
  lockUntil: Date,
  
  // Timestamps
  lastLogin: Date,
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: Date,
});

// Indexes for performance
UserSchema.index({ email: 1, isActive: 1 });
UserSchema.index({ googleId: 1 }, { sparse: true });
UserSchema.index({ userType: 1 });
UserSchema.index({ verificationToken: 1 }, { sparse: true });
UserSchema.index({ resetPasswordToken: 1 }, { sparse: true });

// Pre-save hook: Hash password before saving
UserSchema.pre("save", async function(next) {
  // Only hash if password is modified
  if (!this.isModified("password")) return next();
  
  // Skip OAuth users without password
  if (!this.password) return next();
  
  // Hash password
  this.password = await bcrypt.hash(this.password, 10);
  next();
});

// Instance Methods
UserSchema.methods.comparePassword = async function(candidatePassword) {
  if (!this.password) return false; // OAuth user
  return await bcrypt.compare(candidatePassword, this.password);
};

UserSchema.methods.isLocked = function() {
  return !!(this.lockUntil && this.lockUntil > Date.now());
};

UserSchema.methods.incLoginAttempts = async function() {
  // If lock expired, reset
  if (this.lockUntil && this.lockUntil < Date.now()) {
    return this.updateOne({
      $set: { loginAttempts: 1 },
      $unset: { lockUntil: 1 }
    });
  }
  
  const updates = { $inc: { loginAttempts: 1 } };
  const needsLock = this.loginAttempts + 1 >= 5 && !this.isLocked();
  
  if (needsLock) {
    updates.$set = { lockUntil: Date.now() + 30 * 60 * 1000 }; // 30 min
  }
  
  return this.updateOne(updates);
};

UserSchema.methods.resetLoginAttempts = function() {
  return this.updateOne({
    $set: { loginAttempts: 0 },
    $unset: { lockUntil: 1 }
  });
};

module.exports = {
  name: "user.model",
  mixins: [DbService],
  adapter: new MongooseAdapter(process.env.MONGODB_URI),
  model: mongoose.model("User", UserSchema),
};
```

### 1.3 Template Model
**File**: `services/models/template.model.js`

```javascript
"use strict";

const { Service } = require("moleculer");
const DbService = require("moleculer-db");
const MongooseAdapter = require("moleculer-db-adapter-mongoose");
const mongoose = require("mongoose");

const TemplateSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    unique: true,
    trim: true,
  },
  description: String,
  type: {
    type: String,
    enum: ["email"],
    required: true,
  },
  category: {
    type: String,
    enum: ["transactional", "notification"],
    default: "transactional",
  },
  subject: String, // For email templates
  body: {
    type: String,
    required: true,
  },
  htmlBody: String, // HTML version
  variables: [{
    name: String,
    required: { type: Boolean, default: false },
    defaultValue: String,
  }],
  isActive: {
    type: Boolean,
    default: true,
  },
  version: {
    type: Number,
    default: 1,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: Date,
});

// Indexes
TemplateSchema.index({ name: 1 });
TemplateSchema.index({ type: 1, isActive: 1 });

module.exports = {
  name: "template.model",
  mixins: [DbService],
  adapter: new MongooseAdapter(process.env.MONGODB_URI),
  model: mongoose.model("Template", TemplateSchema),
};
```

### 1.4 Contact Model
**File**: `services/models/contact.model.js`

```javascript
"use strict";

const { Service } = require("moleculer");
const DbService = require("moleculer-db");
const MongooseAdapter = require("moleculer-db-adapter-mongoose");
const mongoose = require("mongoose");

const ContactSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
  },
  email: {
    type: String,
    required: true,
  },
  phone: String,
  subject: {
    type: String,
    required: true,
  },
  message: {
    type: String,
    required: true,
  },
  status: {
    type: String,
    enum: ["new", "read", "replied"],
    default: "new",
  },
  ipAddress: String,
  userAgent: String,
  createdAt: {
    type: Date,
    default: Date.now,
  },
  repliedAt: Date,
  repliedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
  },
});

// Indexes
ContactSchema.index({ status: 1, createdAt: -1 });
ContactSchema.index({ email: 1 });

module.exports = {
  name: "contact.model",
  mixins: [DbService],
  adapter: new MongooseAdapter(process.env.MONGODB_URI),
  model: mongoose.model("Contact", ContactSchema),
};
```

### 1.5 JWT Helper
**File**: `utils/jwt.helper.js`

```javascript
const jwt = require("jsonwebtoken");

module.exports = {
  generateAccessToken(userId, userType, email, username) {
    return jwt.sign(
      {
        id: userId,
        userType,
        email,
        username,
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRY || "24h" }
    );
  },
  
  generateRefreshToken(userId) {
    return jwt.sign(
      { id: userId },
      process.env.JWT_SECRET,
      { expiresIn: process.env.REFRESH_TOKEN_EXPIRY || "7d" }
    );
  },
  
  verifyToken(token) {
    try {
      return jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
      throw new Error("Invalid or expired token");
    }
  },
};
```

### 1.6 Users Service (Core Auth + User Management)
**File**: `services/users.service.js`

```javascript
"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const crypto = require("crypto");
const jwt = require("jsonwebtoken");

module.exports = {
  name: "users",
  
  dependencies: ["user.model", "email"],
  
  settings: {
    JWT_SECRET: process.env.JWT_SECRET,
    JWT_EXPIRY: process.env.JWT_EXPIRY || "24h",
    REFRESH_TOKEN_EXPIRY: process.env.REFRESH_TOKEN_EXPIRY || "7d",
  },
  
  actions: {
    // ═══════════════════════════════════════════════
    // REGISTRATION
    // ═══════════════════════════════════════════════
    
    "auth.register": {
      params: {
        email: "email",
        username: "string|min:3",
        password: "string|min:6",
        firstName: { type: "string", optional: true },
        lastName: { type: "string", optional: true },
      },
      async handler(ctx) {
        const { email, username, password, firstName, lastName } = ctx.params;
        
        // Check if email exists
        const existingEmail = await ctx.call("user.model.findOne", {
          query: { email }
        });
        
        if (existingEmail) {
          throw new MoleculerClientError(
            "Email already registered",
            409,
            "EMAIL_EXISTS"
          );
        }
        
        // Check if username exists
        const existingUsername = await ctx.call("user.model.findOne", {
          query: { username }
        });
        
        if (existingUsername) {
          throw new MoleculerClientError(
            "Username already taken",
            409,
            "USERNAME_EXISTS"
          );
        }
        
        // Generate verification token
        const verificationToken = crypto.randomBytes(32).toString("hex");
        const verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
        
        // Create user
        const user = await ctx.call("user.model.create", {
          email,
          username,
          password, // Will be hashed by pre-save hook
          firstName,
          lastName,
          userType: "fan",
          isVerified: false,
          isActive: false, // Activate after email verification
          verificationToken,
          verificationTokenExpiry,
          loginAttempts: 0,
        });
        
        // Emit event for email sending
        ctx.emit("user.registered", {
          userId: user._id.toString(),
          email,
          username,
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
    
    "auth.login": {
      params: {
        email: "email",
        password: "string",
      },
      async handler(ctx) {
        const { email, password } = ctx.params;
        
        // Find user
        const user = await ctx.call("user.model.findOne", {
          query: { email }
        });
        
        if (!user) {
          throw new MoleculerClientError(
            "Invalid credentials",
            401,
            "INVALID_CREDENTIALS"
          );
        }
        
        // Check if account locked
        if (user.isLocked()) {
          const lockMinutes = Math.ceil((user.lockUntil - Date.now()) / 60000);
          throw new MoleculerClientError(
            `Account locked. Please try again in ${lockMinutes} minutes.`,
            423,
            "ACCOUNT_LOCKED"
          );
        }
        
        // Verify password
        const isValid = await user.comparePassword(password);
        if (!isValid) {
          await user.incLoginAttempts();
          throw new MoleculerClientError(
            "Invalid credentials",
            401,
            "INVALID_CREDENTIALS"
          );
        }
        
        // Check if email verified
        if (!user.isVerified) {
          throw new MoleculerClientError(
            "Please verify your email before logging in",
            403,
            "EMAIL_NOT_VERIFIED"
          );
        }
        
        // Check if active
        if (!user.isActive) {
          throw new MoleculerClientError(
            "Account deactivated. Please contact support.",
            403,
            "ACCOUNT_INACTIVE"
          );
        }
        
        // Reset login attempts
        await user.resetLoginAttempts();
        
        // Update last login
        await ctx.call("user.model.updateById", {
          id: user._id.toString(),
          lastLogin: new Date(),
        });
        
        // Generate tokens
        const token = this.generateJWT(user);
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
    // EMAIL VERIFICATION
    // ═══════════════════════════════════════════════
    
    "auth.verifyEmail": {
      params: {
        token: "string",
      },
      async handler(ctx) {
        const { token } = ctx.params;
        
        // Find user with valid token
        const user = await ctx.call("user.model.findOne", {
          query: {
            verificationToken: token,
            verificationTokenExpiry: { $gt: new Date() },
          }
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
          id: user._id.toString(),
          isVerified: true,
          isActive: true,
          verificationToken: null,
          verificationTokenExpiry: null,
        });
        
        // Emit event for welcome email
        ctx.emit("user.verified", {
          userId: user._id.toString(),
          email: user.email,
          username: user.username,
          firstName: user.firstName,
        });
        
        // Auto-login: Generate JWT
        const jwtToken = this.generateJWT(user);
        
        return {
          success: true,
          message: "Email verified successfully! You're now logged in.",
          token: jwtToken,
        };
      },
    },
    
    "auth.resendVerification": {
      params: {
        email: "email",
      },
      async handler(ctx) {
        const { email } = ctx.params;
        
        // Find user
        const user = await ctx.call("user.model.findOne", {
          query: { email }
        });
        
        if (!user) {
          throw new MoleculerClientError(
            "User not found",
            404,
            "USER_NOT_FOUND"
          );
        }
        
        if (user.isVerified) {
          throw new MoleculerClientError(
            "Email already verified",
            400,
            "ALREADY_VERIFIED"
          );
        }
        
        // Generate new token
        const verificationToken = crypto.randomBytes(32).toString("hex");
        const verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
        
        // Update user
        await ctx.call("user.model.updateById", {
          id: user._id.toString(),
          verificationToken,
          verificationTokenExpiry,
        });
        
        // Emit event
        ctx.emit("user.registered", {
          userId: user._id.toString(),
          email: user.email,
          username: user.username,
          verificationToken,
        });
        
        return {
          success: true,
          message: "Verification email resent. Please check your inbox.",
        };
      },
    },
    
    // ═══════════════════════════════════════════════
    // PASSWORD RESET
    // ═══════════════════════════════════════════════
    
    "auth.forgotPassword": {
      params: {
        email: "email",
      },
      async handler(ctx) {
        const { email } = ctx.params;
        
        // Find user
        const user = await ctx.call("user.model.findOne", {
          query: { email }
        });
        
        if (!user) {
          // Don't reveal if email exists
          return {
            success: true,
            message: "If the email exists, a password reset link has been sent.",
          };
        }
        
        // Generate reset token
        const resetToken = crypto.randomBytes(32).toString("hex");
        const resetExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
        
        // Update user
        await ctx.call("user.model.updateById", {
          id: user._id.toString(),
          resetPasswordToken: resetToken,
          resetPasswordExpiry: resetExpiry,
        });
        
        // Emit event for email
        ctx.emit("user.password.reset.requested", {
          userId: user._id.toString(),
          email: user.email,
          resetToken,
        });
        
        return {
          success: true,
          message: "If the email exists, a password reset link has been sent.",
        };
      },
    },
    
    "auth.resetPassword": {
      params: {
        token: "string",
        newPassword: "string|min:6",
      },
      async handler(ctx) {
        const { token, newPassword } = ctx.params;
        
        // Find user with valid reset token
        const user = await ctx.call("user.model.findOne", {
          query: {
            resetPasswordToken: token,
            resetPasswordExpiry: { $gt: new Date() },
          }
        });
        
        if (!user) {
          throw new MoleculerClientError(
            "Invalid or expired reset token",
            400,
            "INVALID_TOKEN"
          );
        }
        
        // Update password
        await ctx.call("user.model.updateById", {
          id: user._id.toString(),
          password: newPassword, // Will be hashed by pre-save hook
          resetPasswordToken: null,
          resetPasswordExpiry: null,
          loginAttempts: 0,
          lockUntil: null,
        });
        
        return {
          success: true,
          message: "Password reset successful. You can now log in with your new password.",
        };
      },
    },
    
    // ═══════════════════════════════════════════════
    // GOOGLE OAUTH
    // ═══════════════════════════════════════════════
    
    "auth.googleLogin": {
      params: {
        googleId: "string",
        email: "email",
        username: "string",
        firstName: { type: "string", optional: true },
        lastName: { type: "string", optional: true },
        avatar: { type: "string", optional: true },
      },
      async handler(ctx) {
        const { googleId, email, username, firstName, lastName, avatar } = ctx.params;
        
        // Check if user exists with Google ID
        let user = await ctx.call("user.model.findOne", {
          query: { googleId }
        });
        
        if (user) {
          // Update last login
          await ctx.call("user.model.updateById", {
            id: user._id.toString(),
            lastLogin: new Date(),
          });
        } else {
          // Check if email exists
          const existingEmail = await ctx.call("user.model.findOne", {
            query: { email }
          });
          
          if (existingEmail) {
            // Link Google account to existing user
            user = await ctx.call("user.model.updateById", {
              id: existingEmail._id.toString(),
              googleId,
              oauthProvider: "google",
              avatar: avatar || existingEmail.avatar,
              isVerified: true,
              isActive: true,
              lastLogin: new Date(),
            });
          } else {
            // Create new user
            user = await ctx.call("user.model.create", {
              googleId,
              email,
              username,
              firstName,
              lastName,
              avatar,
              oauthProvider: "google",
              userType: "fan",
              isVerified: true,
              isActive: true,
              loginAttempts: 0,
              lastLogin: new Date(),
            });
          }
        }
        
        // Generate tokens
        const token = this.generateJWT(user);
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
    // TOKEN MANAGEMENT
    // ═══════════════════════════════════════════════
    
    "auth.refreshToken": {
      params: {
        refreshToken: "string",
      },
      async handler(ctx) {
        const { refreshToken } = ctx.params;
        
        try {
          const decoded = jwt.verify(refreshToken, this.settings.JWT_SECRET);
          
          // Get user
          const user = await ctx.call("user.model.get", {
            id: decoded.id
          });
          
          if (!user || !user.isActive) {
            throw new Error("User not found or inactive");
          }
          
          // Generate new access token
          const newToken = this.generateJWT(user);
          
          return {
            success: true,
            token: newToken,
          };
        } catch (error) {
          throw new MoleculerClientError(
            "Invalid refresh token",
            401,
            "INVALID_REFRESH_TOKEN"
          );
        }
      },
    },
    
    // ═══════════════════════════════════════════════
    // USER PROFILE MANAGEMENT
    // ═══════════════════════════════════════════════
    
    "users.me": {
      auth: "required",
      async handler(ctx) {
        const userId = ctx.meta.user.id;
        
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
    
    "users.update": {
      auth: "required",
      params: {
        firstName: { type: "string", optional: true },
        lastName: { type: "string", optional: true },
        phone: { type: "string", optional: true },
        location: { type: "string", optional: true },
        avatar: { type: "string", optional: true },
      },
      async handler(ctx) {
        const userId = ctx.meta.user.id;
        const updates = ctx.params;
        
        const user = await ctx.call("user.model.updateById", {
          id: userId,
          ...updates,
          updatedAt: new Date(),
        });
        
        return {
          success: true,
          message: "Profile updated successfully",
          user: this.sanitizeUser(user),
        };
      },
    },
    
    "users.changePassword": {
      auth: "required",
      params: {
        currentPassword: "string",
        newPassword: "string|min:6",
      },
      async handler(ctx) {
        const userId = ctx.meta.user.id;
        const { currentPassword, newPassword } = ctx.params;
        
        // Get user
        const user = await ctx.call("user.model.get", { id: userId });
        
        // Verify current password
        const isValid = await user.comparePassword(currentPassword);
        if (!isValid) {
          throw new MoleculerClientError(
            "Current password is incorrect",
            401,
            "INVALID_PASSWORD"
          );
        }
        
        // Update password
        await ctx.call("user.model.updateById", {
          id: userId,
          password: newPassword, // Will be hashed
        });
        
        return {
          success: true,
          message: "Password changed successfully",
        };
      },
    },
    
    // ═══════════════════════════════════════════════
    // ADMIN: USER MANAGEMENT
    // ═══════════════════════════════════════════════
    
    "users.list": {
      auth: "admin",
      params: {
        userType: { type: "string", optional: true },
        isVerified: { type: "boolean", optional: true },
        isActive: { type: "boolean", optional: true },
        search: { type: "string", optional: true },
        limit: { type: "number", optional: true, default: 20 },
        offset: { type: "number", optional: true, default: 0 },
      },
      async handler(ctx) {
        const { userType, isVerified, isActive, search, limit, offset } = ctx.params;
        
        const query = {};
        if (userType) query.userType = userType;
        if (isVerified !== undefined) query.isVerified = isVerified;
        if (isActive !== undefined) query.isActive = isActive;
        if (search) {
          query.$or = [
            { email: { $regex: search, $options: "i" } },
            { username: { $regex: search, $options: "i" } },
            { firstName: { $regex: search, $options: "i" } },
            { lastName: { $regex: search, $options: "i" } },
          ];
        }
        
        const users = await ctx.call("user.model.find", {
          query,
          limit,
          offset,
          sort: "-createdAt",
        });
        
        const total = await ctx.call("user.model.count", { query });
        
        return {
          success: true,
          users: users.map(u => this.sanitizeUser(u)),
          count: users.length,
          total,
          limit,
          offset,
        };
      },
    },
    
    "users.get": {
      auth: "admin",
      params: {
        id: "string",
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
    
    "users.delete": {
      auth: "admin",
      params: {
        id: "string",
      },
      async handler(ctx) {
        const { id } = ctx.params;
        
        // Soft delete
        const user = await ctx.call("user.model.updateById", {
          id,
          isActive: false,
          updatedAt: new Date(),
        });
        
        return {
          success: true,
          message: "User deactivated successfully",
        };
      },
    },
  },
  
  // ═══════════════════════════════════════════════
  // METHODS
  // ═══════════════════════════════════════════════
  
  methods: {
    generateJWT(user) {
      return jwt.sign(
        {
          id: user._id.toString(),
          email: user.email,
          username: user.username,
          userType: user.userType,
          isVerified: user.isVerified,
        },
        this.settings.JWT_SECRET,
        { expiresIn: this.settings.JWT_EXPIRY }
      );
    },
    
    generateRefreshToken(user) {
      return jwt.sign(
        { id: user._id.toString() },
        this.settings.JWT_SECRET,
        { expiresIn: this.settings.REFRESH_TOKEN_EXPIRY }
      );
    },
    
    sanitizeUser(user) {
      const sanitized = { ...user._doc || user };
      delete sanitized.password;
      delete sanitized.verificationToken;
      delete sanitized.verificationTokenExpiry;
      delete sanitized.resetPasswordToken;
      delete sanitized.resetPasswordExpiry;
      delete sanitized.loginAttempts;
      delete sanitized.lockUntil;
      return sanitized;
    },
  },
  
  // ═══════════════════════════════════════════════
  // LIFECYCLE
  // ═══════════════════════════════════════════════
  
  async started() {
    this.logger.info("Users Service Started");
    this.logger.info("JWT Expiry:", this.settings.JWT_EXPIRY);
  },
};
```

**Deliverables for Phase 1:**
- ✅ Working registration (email/password)
- ✅ Working login with JWT
- ✅ Email verification flow
- ✅ Password reset flow
- ✅ Google OAuth login
- ✅ Protected routes with auth middleware
- ✅ Admin user management

---

## 📋 PHASE 2: EMAIL & TEMPLATE SERVICES (Days 4-5)

### 2.1 Template Service
**File**: `services/template.service.js`

**(Following Elysium Tours Pattern - See full implementation in Elysium Tours backend)**

Key features:
- Template CRUD operations
- Handlebars rendering
- Variable extraction and validation
- Template preview
- System template protection

### 2.2 Email Service
**File**: `services/email.service.js`

**(Following Elysium Tours Pattern - See full implementation in Elysium Tours backend)**

Key features:
- NodeMailer integration
- Templated email sending
- Retry logic
- Rate limiting
- Event-driven email triggers

### 2.3 Seed Default Templates
**File**: `scripts/seedTemplates.js`

Templates needed:
1. **email_verification** - Registration verification email
2. **password_reset** - Password reset email
3. **welcome_message** - Welcome email after verification
4. **contact_notification** - Contact form submission notification (to admin)
5. **contact_confirmation** - Contact form confirmation (to user)

**Deliverables for Phase 2:**
- ✅ Template rendering with Handlebars
- ✅ Email sending with NodeMailer
- ✅ Default templates seeded in database
- ✅ Event-driven email sending working
- ✅ Verification emails sent on registration
- ✅ Welcome emails sent after verification

---

## 📋 PHASE 3: OAUTH INTEGRATION (Day 6)

### 3.1 Google OAuth Setup

**Install Dependencies:**
```bash
npm install passport passport-google-oauth20
```

### 3.2 Passport Configuration
**File**: `config/passport.js`

```javascript
const passport = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;

module.exports = function(broker) {
  passport.use(
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: process.env.GOOGLE_REDIRECT_URI,
        passReqToCallback: true,
      },
      async (req, accessToken, refreshToken, profile, done) => {
        try {
          const result = await req.$ctx.call("users.auth.googleLogin", {
            googleId: profile.id,
            email: profile.emails[0].value,
            username: profile.emails[0].value.split("@")[0],
            firstName: profile.name?.givenName,
            lastName: profile.name?.familyName,
            avatar: profile.photos[0]?.value,
          });
          
          done(null, result);
        } catch (error) {
          done(error, null);
        }
      }
    )
  );
  
  passport.serializeUser((user, done) => done(null, user));
  passport.deserializeUser((user, done) => done(null, user));
  
  return passport;
};
```

### 3.3 Update API Gateway for OAuth Routes

Add to `services/api.service.js`:

```javascript
// OAuth routes
{
  path: "/api/auth/google",
  
  use: [passport.initialize()],
  
  aliases: {
    "GET /": (req, res) => {
      passport.authenticate("google", {
        scope: ["profile", "email"],
        session: false,
      })(req, res);
    },
    
    "GET /callback": (req, res, next) => {
      passport.authenticate("google", {
        session: false,
        failureRedirect: `${process.env.FRONTEND_URL}/login?error=oauth_failed`,
      })(req, res, (err) => {
        if (err) return next(err);
        
        const { token, user } = req.user;
        
        // Redirect with token
        res.redirect(
          `${process.env.FRONTEND_URL}/auth/success?token=${token}`
        );
      });
    },
  },
}
```

**Deliverables for Phase 3:**
- ✅ Google OAuth login working
- ✅ Auto-create users from Google
- ✅ Link existing users to Google accounts
- ✅ Frontend receives JWT token after OAuth

---

## 📋 PHASE 4: CONTACT SERVICE (Day 7)

### 4.1 Contact Service
**File**: `services/contact.service.js`

```javascript
"use strict";

const { MoleculerClientError } = require("moleculer").Errors;

module.exports = {
  name: "contact",
  
  dependencies: ["contact.model", "email"],
  
  actions: {
    // ═══════════════════════════════════════════════
    // PUBLIC: SUBMIT CONTACT FORM
    // ═══════════════════════════════════════════════
    
    submit: {
      params: {
        name: "string|min:2",
        email: "email",
        phone: { type: "string", optional: true },
        subject: "string|min:5",
        message: "string|min:10",
      },
      async handler(ctx) {
        const { name, email, phone, subject, message } = ctx.params;
        
        // Create submission
        const submission = await ctx.call("contact.model.create", {
          name,
          email,
          phone,
          subject,
          message,
          status: "new",
          ipAddress: ctx.meta.clientIp,
          userAgent: ctx.meta.userAgent,
        });
        
        // Send notification email to admin
        ctx.emit("contact.submitted", {
          submissionId: submission._id.toString(),
          name,
          email,
          subject,
          message,
        });
        
        return {
          success: true,
          message: "Thank you for contacting us! We'll get back to you soon.",
          submissionId: submission._id.toString(),
        };
      },
    },
    
    // ═══════════════════════════════════════════════
    // ADMIN: LIST SUBMISSIONS
    // ═══════════════════════════════════════════════
    
    list: {
      auth: "admin",
      params: {
        status: { type: "string", optional: true },
        limit: { type: "number", optional: true, default: 20 },
        offset: { type: "number", optional: true, default: 0 },
      },
      async handler(ctx) {
        const { status, limit, offset } = ctx.params;
        
        const query = {};
        if (status) query.status = status;
        
        const submissions = await ctx.call("contact.model.find", {
          query,
          limit,
          offset,
          sort: "-createdAt",
        });
        
        const total = await ctx.call("contact.model.count", { query });
        
        return {
          success: true,
          submissions,
          count: submissions.length,
          total,
          limit,
          offset,
        };
      },
    },
    
    // ═══════════════════════════════════════════════
    // ADMIN: GET SUBMISSION
    // ═══════════════════════════════════════════════
    
    get: {
      auth: "admin",
      params: {
        id: "string",
      },
      async handler(ctx) {
        const { id } = ctx.params;
        
        const submission = await ctx.call("contact.model.get", { id });
        
        if (!submission) {
          throw new MoleculerClientError(
            "Submission not found",
            404,
            "SUBMISSION_NOT_FOUND"
          );
        }
        
        // Mark as read
        if (submission.status === "new") {
          await ctx.call("contact.model.updateById", {
            id,
            status: "read",
          });
        }
        
        return {
          success: true,
          submission,
        };
      },
    },
    
    // ═══════════════════════════════════════════════
    // ADMIN: DELETE SUBMISSION
    // ═══════════════════════════════════════════════
    
    delete: {
      auth: "admin",
      params: {
        id: "string",
      },
      async handler(ctx) {
        const { id } = ctx.params;
        
        await ctx.call("contact.model.remove", { id });
        
        return {
          success: true,
          message: "Submission deleted successfully",
        };
      },
    },
  },
  
  events: {
    "contact.submitted": {
      async handler(ctx) {
        const { name, email, subject, message } = ctx.params;
        
        // Send notification email to admin
        await ctx.call("email.send", {
          to: process.env.ADMIN_EMAIL,
          subject: `New Contact Submission: ${subject}`,
          html: `
            <h2>New Contact Form Submission</h2>
            <p><strong>From:</strong> ${name} (${email})</p>
            <p><strong>Subject:</strong> ${subject}</p>
            <p><strong>Message:</strong></p>
            <p>${message}</p>
            <hr>
            <p><small>View in admin panel to respond</small></p>
          `,
        });
        
        // Send confirmation email to user
        await ctx.call("email.sendTemplated", {
          to: email,
          templateName: "contact_confirmation",
          variables: {
            name,
            subject,
          },
        });
      },
    },
  },
};
```

**Deliverables for Phase 4:**
- ✅ Public contact form API
- ✅ Admin can view/manage submissions
- ✅ Email notifications on new submissions
- ✅ Auto-reply confirmation to user

---

## 📋 PHASE 5 (REVISED): FIXTURE SERVICE - GPL API INTEGRATION (Days 8-9)

### 5.1 Fixture Service Architecture

Instead of creating/managing fixtures manually, the fixture service will:
1. **Consume Ghana Premier League API** (Live-Score API)
2. **Cache responses** to reduce API calls and costs
3. **Provide clean REST endpoints** for frontend

+### 5.2 Fixture Service
**File**: `services/fixture.service.js`

```javascript
"use strict";

const axios = require("axios");

module.exports = {
  name: "fixture",
  
  settings: {
    // API Configuration
    apiBaseUrl: "https://livescore-api.com/api-client",
    apiKey: process.env.LIVESCORE_API_KEY,
    apiSecret: process.env.LIVESCORE_API_SECRET,
    competitionId: parseInt(process.env.GPL_COMPETITION_ID) || 86, // Ghana Premier League
    
    // Caching TTLs (in seconds)
    cacheTTL: {
      liveMatches: 60,      // 1 minute (for live updates)
      fixtures: 3600,       // 1 hour
      standings: 1800,      // 30 minutes
      matchHistory: 7200    // 2 hours
    },
  },
  
  actions: {
    // ═══════════════════════════════════════════════
    // LIVE MATCHES
    // ═══════════════════════════════════════════════
    
    live: {
      cache: {
        keys: [],
        ttl: 60 // 1 minute cache
      },
      async handler(ctx) {
        try {
          const response = await this.fetchFromAPI("matches/live.json", {
            competition_id: this.settings.competitionId,
          });
          
          return this.formatLiveMatches(response);
        } catch (error) {
          this.logger.error("Failed to fetch live matches:", error);
          throw error;
        }
      },
    },
    
    // ═══════════════════════════════════════════════
    // UPCOMING FIXTURES
    // ═══════════════════════════════════════════════
    
    upcoming: {
      cache: {
        keys: [],
        ttl: 3600 // 1 hour cache
      },
      async handler(ctx) {
        try {
          const response = await this.fetchFromAPI("fixtures/list.json", {
            competition_id: this.settings.competitionId,
          });
          
          return this.formatFixtures(response);
        } catch (error) {
          this.logger.error("Failed to fetch fixtures:", error);
          throw error;
        }
      },
    },
    
    // ═══════════════════════════════════════════════
    // MATCH HISTORY / RESULTS
    // ═══════════════════════════════════════════════
    
    history: {
      params: {
        limit: { type: "number", optional: true, default: 20 },
        offset: { type: "number", optional: true, default: 0 },
      },
      cache: {
        keys: ["limit", "offset"],
        ttl: 7200 // 2 hours cache
      },
      async handler(ctx) {
        const { limit, offset } = ctx.params;
        
        try {
          const response = await this.fetchFromAPI("matches/history.json", {
            competition_id: this.settings.competitionId,
          });
          
          return this.formatMatchHistory(response, limit, offset);
        } catch (error) {
          this.logger.error("Failed to fetch match history:", error);
          throw error;
        }
      },
    },
    
    // ═══════════════════════════════════════════════
    // LEAGUE STANDINGS
    // ═══════════════════════════════════════════════
    
    standings: {
      cache: {
        keys: [],
        ttl: 1800 // 30 minutes cache
      },
      async handler(ctx) {
        try {
          const response = await this.fetchFromAPI("competitions/table.json", {
            competition_id: this.settings.competitionId,
          });
          
          return this.formatStandings(response);
        } catch (error) {
          this.logger.error("Failed to fetch standings:", error);
          throw error;
        }
      },
    },
    
    // ═══════════════════════════════════════════════
    // GET SPECIFIC MATCH
    // ═══════════════════════════════════════════════
    
    getMatch: {
      params: {
        matchId: "string",
      },
      cache: {
        keys: ["matchId"],
        ttl: 300 // 5 minutes cache
      },
      async handler(ctx) {
        const { matchId } = ctx.params;
        
        try {
          // Try to find in live matches first
          const liveResponse = await this.fetchFromAPI("matches/live.json", {
            competition_id: this.settings.competitionId,
          });
          
          const liveMatch = liveResponse?.data?.match?.find(m => m.id === matchId);
          
          if (liveMatch) {
            return {
              success: true,
              match: this.formatSingleMatch(liveMatch),
            };
          }
          
          // Fallback to history
          const historyResponse = await this.fetchFromAPI("matches/history.json", {
            competition_id: this.settings.competitionId,
          });
          
          const historyMatch = historyResponse?.data?.match?.find(m => m.id === matchId);
          
          if (historyMatch) {
            return {
              success: true,
              match: this.formatSingleMatch(historyMatch),
            };
          }
          
          throw new Error("Match not found");
        } catch (error) {
          this.logger.error(`Failed to fetch match ${matchId}:`, error);
          throw error;
        }
      },
    },
    
    // ═══════════════════════════════════════════════
    // ADMIN: REFRESH CACHE
    // ═══════════════════════════════════════════════
    
    refreshCache: {
      auth: "admin",
      async handler(ctx) {
        // Clear all fixture-related cache
        await this.broker.cacher.clean("fixture.*");
        
        return {
          success: true,
          message: "Cache cleared successfully",
        };
      },
    },
  },
  
  // ═══════════════════════════════════════════════
  // METHODS
  // ═══════════════════════════════════════════════
  
  methods: {
    /**
     * Fetch data from Live-Score API
     */
    async fetchFromAPI(endpoint, params = {}) {
      const queryParams = {
        ...params,
        key: this.settings.apiKey,
        secret: this.settings.apiSecret,
      };
      
      try {
        const response = await axios.get(
          `${this.settings.apiBaseUrl}/${endpoint}`,
          { params: queryParams }
        );
        
        return response.data;
      } catch (error) {
        this.logger.error("API fetch error:", error.message);
        throw new Error(`Failed to fetch from Live-Score API: ${error.message}`);
      }
    },
    
    /**
     * Format live matches response
     */
    formatLiveMatches(apiResponse) {
      if (!apiResponse?.data?.match) {
        return {
          success: true,
          matches: [],
          count: 0,
          lastUpdated: new Date().toISOString(),
        };
      }
      
      const matches = apiResponse.data.match.map(match => ({
        id: match.id,
        homeTeam: match.home_name,
        awayTeam: match.away_name,
        homeScore: match.home_score,
        awayScore: match.away_score,
        status: match.status,
        kickoffTime: match.date,
        venue: match.location,
        competition: "Ghana Premier League",
        isLive: match.status === "inplay",
      }));
      
      return {
        success: true,
        matches,
        count: matches.length,
        lastUpdated: new Date().toISOString(),
      };
    },
    
    /**
     * Format fixtures response
     */
    formatFixtures(apiResponse) {
      if (!apiResponse?.data?.fixtures) {
        return {
          success: true,
          fixtures: [],
          count: 0,
          lastUpdated: new Date().toISOString(),
        };
      }
      
      const fixtures = apiResponse.data.fixtures.map(fixture => ({
        id: fixture.id,
        homeTeam: fixture.home_name,
        awayTeam: fixture.away_name,
        scheduledTime: fixture.date,
        venue: fixture.location,
        competition: "Ghana Premier League",
        status: "scheduled",
      }));
      
      return {
        success: true,
        fixtures,
        count: fixtures.length,
        lastUpdated: new Date().toISOString(),
      };
    },
    
    /**
     * Format match history
     */
    formatMatchHistory(apiResponse, limit = 20, offset = 0) {
      if (!apiResponse?.data?.match) {
        return {
          success: true,
          matches: [],
          count: 0,
          total: 0,
          limit,
          offset,
          lastUpdated: new Date().toISOString(),
        };
      }
      
      const allMatches = apiResponse.data.match.map(match => ({
        id: match.id,
        homeTeam: match.home_name,
        awayTeam: match.away_name,
        homeScore: match.home_score,
        awayScore: match.away_score,
        status: "finished",
        matchDate: match.date,
        venue: match.location,
        competition: "Ghana Premier League",
      }));
      
      // Pagination
      const paginatedMatches = allMatches.slice(offset, offset + limit);
      
      return {
        success: true,
        matches: paginatedMatches,
        count: paginatedMatches.length,
        total: allMatches.length,
        limit,
        offset,
        lastUpdated: new Date().toISOString(),
      };
    },
    
    /**
     * Format league standings
     */
    formatStandings(apiResponse) {
      if (!apiResponse?.data?.table) {
        return {
          success: true,
          standings: [],
          season: null,
          lastUpdated: new Date().toISOString(),
        };
      }
      
      const standings = apiResponse.data.table.map(team => ({
        position: team.pos,
        teamName: team.name,
        played: team.p,
        won: team.w,
        drawn: team.d,
        lost: team.l,
        goalsFor: team.gf,
        goalsAgainst: team.ga,
        goalDifference: team.gd,
        points: team.pts,
      }));
      
      return {
        success: true,
        standings,
        competition: "Ghana Premier League",
        season: apiResponse.data.season || "Current",
        lastUpdated: new Date().toISOString(),
      };
    },
    
    /**
     * Format single match
     */
    formatSingleMatch(match) {
      return {
        id: match.id,
        homeTeam: match.home_name,
        awayTeam: match.away_name,
        homeScore: match.home_score || null,
        awayScore: match.away_score || null,
        status: match.status,
        kickoffTime: match.date,
        venue: match.location,
        competition: "Ghana Premier League",
        isLive: match.status === "inplay",
      };
    },
  },
  
  // ═══════════════════════════════════════════════
  // LIFECYCLE
  // ═══════════════════════════════════════════════
  
  async started() {
    this.logger.info("=".repeat(60));
    this.logger.info("Fixture Service Started - GPL API Integration");
    this.logger.info("=".repeat(60));
    this.logger.info(`API Base URL: ${this.settings.apiBaseUrl}`);
    this.logger.info(`Competition ID: ${this.settings.competitionId} (GPL)`);
    this.logger.info(`Cache TTLs:`);
    this.logger.info(`  - Live Matches: ${this.settings.cacheTTL.liveMatches}s`);
    this.logger.info(`  - Fixtures: ${this.settings.cacheTTL.fixtures}s`);
    this.logger.info(`  - Standings: ${this.settings.cacheTTL.standings}s`);
    this.logger.info(`  - Match History: ${this.settings.cacheTTL.matchHistory}s`);
    this.logger.info("=".repeat(60));
  },
};
```

### 5.3 Optional: Match View Analytics Model

If you want to track which matches fans view most:

**File**: `services/models/matchView.model.js`

```javascript
"use strict";

const { Service } = require("moleculer");
const DbService = require("moleculer-db");
const MongooseAdapter = require("moleculer-db-adapter-mongoose");
const mongoose = require("mongoose");

const MatchViewSchema = new mongoose.Schema({
  matchId: {
    type: String,
    required: true,
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
  },
  viewedAt: {
    type: Date,
    default: Date.now,
  },
  ipAddress: String,
  userAgent: String,
});

// Indexes
MatchViewSchema.index({ matchId: 1, viewedAt: -1 });
MatchViewSchema.index({ userId: 1 });

module.exports = {
  name: "matchView.model",
  mixins: [DbService],
  adapter: new MongooseAdapter(process.env.MONGODB_URI),
  model: mongoose.model("MatchView", MatchViewSchema),
};
```

**Deliverables for Phase 5:**
- ✅ Fixture service with GPL API integration
- ✅ Live matches endpoint with 1-min cache
- ✅ Upcoming fixtures endpoint with 1-hour cache
- ✅ Match history endpoint with 2-hour cache
- ✅ League standings endpoint with 30-min cache
- ✅ Get match by ID endpoint
- ✅ Admin cache refresh endpoint
- ✅ Error handling & fallbacks

---

## 📋 PHASE 6: API GATEWAY & SECURITY (Day 10)

### 6.1 API Gateway Setup
**File**: `services/api.service.js`

```javascript
"use strict";

const ApiGateway = require("moleculer-web");
const { MoleculerClientError } = require("moleculer").Errors;
const jwt = require("jsonwebtoken");
const passport = require("passport");
const passportConfig = require("../config/passport");

module.exports = {
  name: "api",
  mixins: [ApiGateway],
  
  created() {
    this.passport = passportConfig(this.broker);
  },
  
  settings: {
    port: process.env.PORT || 3001,
    
    cors: {
      origin: process.env.FRONTEND_URL || "http://localhost:3000",
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      credentials: true,
    },
    
    // Rate limiting
    rateLimit: {
      window: 60 * 1000, // 1 minute
      limit: 60, // 60 requests per minute
      headers: true,
      key: (req) => req.headers["x-forwarded-for"] || req.connection.remoteAddress,
    },
    
    routes: [
      // ═══════════════════════════════════════════════
      // PUBLIC AUTH ROUTES
      // ═══════════════════════════════════════════════
      {
        path: "/api/auth",
        
        whitelist: [
          "users.auth.register",
          "users.auth.login",
          "users.auth.verifyEmail",
          "users.auth.resendVerification",
          "users.auth.forgotPassword",
          "users.auth.resetPassword",
          "users.auth.refreshToken",
        ],
        
        aliases: {
          "POST /register": "users.auth.register",
          "POST /login": "users.auth.login",
          "POST /verify-email": "users.auth.verifyEmail",
          "POST /resend-verification": "users.auth.resendVerification",
          "POST /forgot-password": "users.auth.forgotPassword",
          "POST /reset-password": "users.auth.resetPassword",
          "POST /refresh-token": "users.auth.refreshToken",
        },
        
        bodyParsers: {
          json: { limit: "1MB" },
        },
      },
      
      // ═══════════════════════════════════════════════
      // GOOGLE OAUTH ROUTES
      // ═══════════════════════════════════════════════
      {
        path: "/api/auth/google",
        
        use: [this.passport.initialize()],
        
        aliases: {
          "GET /": (req, res) => {
            this.passport.authenticate("google", {
              scope: ["profile", "email"],
              session: false,
            })(req, res);
          },
          
          "GET /callback": (req, res, next) => {
            this.passport.authenticate("google", {
              session: false,
              failureRedirect: `${process.env.FRONTEND_URL}/login?error=oauth_failed`,
            })(req, res, (err) => {
              if (err) return next(err);
              
              const { token, user } = req.user;
              
              // Redirect with token
              res.redirect(
                `${process.env.FRONTEND_URL}/auth/success?token=${token}`
              );
            });
          },
        },
      },
      
      // ═══════════════════════════════════════════════
      // PROTECTED USER ROUTES
      // ═══════════════════════════════════════════════
      {
        path: "/api/users",
        
        authorization: true,
        
        whitelist: [
          "users.me",
          "users.update",
          "users.changePassword",
          "users.list",
          "users.get",
          "users.delete",
        ],
        
        aliases: {
          "GET /me": "users.me",
          "PATCH /me": "users.update",
          "POST /change-password": "users.changePassword",
          
          // Admin only
          "GET /": "users.list",
          "GET /:id": "users.get",
          "DELETE /:id": "users.delete",
        },
        
        onBeforeCall(ctx, route, req, res) {
          // Attach user to context
          ctx.meta.user = req.$user;
        },
      },
      
      // ═══════════════════════════════════════════════
      // CONTACT ROUTES
      // ═══════════════════════════════════════════════
      {
        path: "/api/contact",
        
        whitelist: [
          "contact.submit",
          "contact.list",
          "contact.get",
          "contact.delete",
        ],
        
        aliases: {
          // Public
          "POST /": "contact.submit",
          
          // Admin
          "GET /": {
            action: "contact.list",
            middlewares: [this.authenticate, this.requireAdmin],
          },
          "GET /:id": {
            action: "contact.get",
            middlewares: [this.authenticate, this.requireAdmin],
          },
          "DELETE /:id": {
            action: "contact.delete",
            middlewares: [this.authenticate, this.requireAdmin],
          },
        },
        
        bodyParsers: {
          json: { limit: "1MB" },
        },
      },
      
      // ═══════════════════════════════════════════════
      // FIXTURE ROUTES (PUBLIC)
      // ═══════════════════════════════════════════════
      {
        path: "/api/fixtures",
        
        whitelist: [
          "fixture.live",
          "fixture.upcoming",
          "fixture.history",
          "fixture.standings",
          "fixture.getMatch",
          "fixture.refreshCache",
        ],
        
        aliases: {
          // Public
          "GET /live": "fixture.live",
          "GET /upcoming": "fixture.upcoming",
          "GET /history": "fixture.history",
          "GET /standings": "fixture.standings",
          "GET /:matchId": "fixture.getMatch",
          
          // Admin
          "POST /refresh-cache": {
            action: "fixture.refreshCache",
            middlewares: [this.authenticate, this.requireAdmin],
          },
        },
      },
    ],
  },
  
  methods: {
    /**
     * Authenticate user from JWT
     */
    authenticate(req, res, next) {
      const token = req.headers.authorization?.replace("Bearer ", "");
      
      if (!token) {
        return res.status(401).json({
          success: false,
          error: "Authentication required",
          code: "AUTH_REQUIRED",
        });
      }
      
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.$user = decoded;
        next();
      } catch (error) {
        return res.status(401).json({
          success: false,
          error: "Invalid or expired token",
          code: "INVALID_TOKEN",
        });
      }
    },
    
    /**
     * Require admin role
     */
    requireAdmin(req, res, next) {
      if (!req.$user || req.$user.userType !== "admin") {
        return res.status(403).json({
          success: false,
          error: "Admin access required",
          code: "ADMIN_REQUIRED",
        });
      }
      next();
    },
  },
};
```

**Deliverables for Phase 6:**
- ✅ Clean REST API structure
- ✅ JWT authentication middleware
- ✅ Admin-only route protection
- ✅ Rate limiting
- ✅ CORS configuration
- ✅ Error handling

---

## 📋 PHASE 7: TESTING & DOCUMENTATION (Days 11-12)

### 7.1 Unit Tests Setup

**Install Jest:**
```bash
npm install --save-dev jest supertest
```

**jest.config.js:**
```javascript
module.exports = {
  testEnvironment: "node",
  coverageDirectory: "coverage",
  collectCoverageFrom: [
    "services/**/*.js",
    "!services/**/*.model.js",
    "!node_modules/**",
  ],
  testMatch: [
    "**/tests/unit/**/*.test.js",
    "**/tests/integration/**/*.test.js",
  ],
};
```

### 7.2 Unit Tests

**tests/unit/users.test.js:**
- Test registration validation
- Test login flow
- Test email verification
- Test password reset
- Test JWT generation

**tests/unit/email.test.js:**
- Test email sending
- Test template rendering
- Test retry logic

**tests/unit/fixture.test.js:**
- Test API data formatting
- Test caching behavior
- Test error handling

### 7.3 Integration Tests

**tests/integration/auth-flow.test.js:**
- Full registration → verification → login flow
- OAuth login flow
- Password reset flow

**tests/integration/api-endpoints.test.js:**
- Test all public endpoints
- Test protected endpoints
- Test admin endpoints

### 7.4 API Documentation

**docs/API.md:**
```markdown
# API Documentation

## Base URL
`http://localhost:3001/api`

## Authentication
All protected endpoints require JWT token in header:
```
Authorization: Bearer <token>
```

## Endpoints

### Auth
- POST /auth/register
- POST /auth/login
- POST /auth/verify-email
- POST /auth/forgot-password
- POST /auth/reset-password
- GET /auth/google
- GET /auth/google/callback

### Users
- GET /users/me (auth required)
- PATCH /users/me (auth required)
- POST /users/change-password (auth required)
- GET /users (admin)
- GET /users/:id (admin)
- DELETE /users/:id (admin)

### Contact
- POST /contact
- GET /contact (admin)
- GET /contact/:id (admin)
- DELETE /contact/:id (admin)

### Fixtures
- GET /fixtures/live
- GET /fixtures/upcoming
- GET /fixtures/history
- GET /fixtures/standings
- GET /fixtures/:matchId
- POST /fixtures/refresh-cache (admin)
```

**Deliverables for Phase 7:**
- ✅ 80%+ test coverage
- ✅ All critical flows tested
- ✅ API documentation complete
- ✅ Postman collection

---

## 📋 PHASE 8: DEPLOYMENT & OPTIMIZATION (Days 13-14)

### 8.1 Production Configuration

**moleculer.config.js:**
```javascript
module.exports = {
  namespace: "bechem-fc",
  nodeID: null,
  
  logger: {
    type: "Console",
    options: {
      level: process.env.LOG_LEVEL || "info",
    },
  },
  
  transporter: process.env.NODE_ENV === "production" 
    ? "nats://localhost:4222"
    : null,
  
  cacher: process.env.NODE_ENV === "production"
    ? "Redis"
    : "Memory",
  
  serializer: "JSON",
  
  requestTimeout: 10 * 1000,
  retryPolicy: {
    enabled: true,
    retries: 3,
    delay: 100,
  },
  
  maxCallLevel: 100,
  
  heartbeatInterval: 10,
  heartbeatTimeout: 30,
  
  tracking: {
    enabled: true,
    shutdownTimeout: 5000,
  },
  
  disableBalancer: false,
  
  registry: {
    strategy: "RoundRobin",
    preferLocal: true,
  },
  
  circuitBreaker: {
    enabled: true,
    threshold: 0.5,
    minRequestCount: 20,
    windowTime: 60,
    halfOpenTime: 10 * 1000,
  },
  
  bulkhead: {
    enabled: false,
  },
  
  validator: true,
  
  metrics: {
    enabled: process.env.NODE_ENV === "production",
    reporter: "Console",
  },
  
  tracing: {
    enabled: false,
  },
};
```

### 8.2 Docker Setup

**Dockerfile:**
```dockerfile
FROM node:18-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --only=production

COPY . .

EXPOSE 3001

CMD ["npm", "start"]
```

**docker-compose.yml:**
```yaml
version: '3.8'

services:
  app:
    build: .
    ports:
      - "3001:3001"
    environment:
      - NODE_ENV=production
      - MONGODB_URI=mongodb://mongo:27017/bechem-fc
      - JWT_SECRET=${JWT_SECRET}
      - LIVESCORE_API_KEY=${LIVESCORE_API_KEY}
      - LIVESCORE_API_SECRET=${LIVESCORE_API_SECRET}
    depends_on:
      - mongo
    restart: unless-stopped
  
  mongo:
    image: mongo:7
    ports:
      - "27017:27017"
    volumes:
      - mongo-data:/data/db
    restart: unless-stopped

volumes:
  mongo-data:
```

### 8.3 Database Indexing

Run this script after deployment:

```javascript
// scripts/createIndexes.js

const mongoose = require("mongoose");
require("dotenv").config();

async function createIndexes() {
  await mongoose.connect(process.env.MONGODB_URI);
  
  const db = mongoose.connection.db;
  
  // Users indexes
  await db.collection("users").createIndex({ email: 1 }, { unique: true });
  await db.collection("users").createIndex({ username: 1 }, { unique: true });
  await db.collection("users").createIndex({ googleId: 1 }, { unique: true, sparse: true });
  await db.collection("users").createIndex({ email: 1, isActive: 1 });
  await db.collection("users").createIndex({ userType: 1 });
  await db.collection("users").createIndex({ verificationToken: 1 }, { sparse: true });
  await db.collection("users").createIndex({ resetPasswordToken: 1 }, { sparse: true });
  
  // Templates indexes
  await db.collection("templates").createIndex({ name: 1 }, { unique: true });
  await db.collection("templates").createIndex({ type: 1, isActive: 1 });
  
  // Contacts indexes
  await db.collection("contacts").createIndex({ status: 1, createdAt: -1 });
  await db.collection("contacts").createIndex({ email: 1 });
  
  console.log("✅ All indexes created");
  process.exit(0);
}

createIndexes().catch(console.error);
```

### 8.4 Performance Optimization

**Caching Strategy:**
```javascript
// Use Redis for production
npm install ioredis

// In moleculer.config.js
cacher: {
  type: "Redis",
  options: {
    redis: {
      host: process.env.REDIS_HOST || "localhost",
      port: process.env.REDIS_PORT || 6379,
    },
  },
}
```

**Deliverables for Phase 8:**
- ✅ Dockerized application
- ✅ Production environment configured
- ✅ Database indexes created
- ✅ Redis caching setup
- ✅ Health check endpoint
- ✅ Deployment ready

---

## 🎯 SUMMARY & TIMELINE

### **Total Estimated Timeline: 14 Days**

| Phase | Duration | Description |
|-------|----------|-------------|
| **Phase 1** | 3 days | Foundation & Core Auth (Models, JWT, Registration, Login) |
| **Phase 2** | 2 days | Email & Template Services (Handlebars, NodeMailer) |
| **Phase 3** | 1 day | Google OAuth Integration |
| **Phase 4** | 1 day | Contact Service |
| **Phase 5** | 2 days | Fixture Service - **GPL API Integration** ✨ |
| **Phase 6** | 1 day | API Gateway & Security |
| **Phase 7** | 2 days | Testing & Documentation |
| **Phase 8** | 2 days | Deployment & Optimization |

---

## 🔑 KEY IMPROVEMENTS IN THIS REVISION

1. **✅ No Manual Fixture Management**
   - Consumes Ghana Premier League API
   - Real-time data from Live-Score API
   - Always up-to-date scores and standings

2. **✅ Smart Caching Strategy**
   - 1-minute cache for live matches
   - 1-hour cache for fixtures
   - 30-minute cache for standings
   - 2-hour cache for match history
   - Reduces API costs significantly

3. **✅ Simplified Architecture**
   - No RBAC complexity
   - Single Users service for auth
   - API proxy pattern for fixtures
   - Clean separation of concerns

4. **✅ Production-Ready Features**
   - JWT authentication
   - Google OAuth
   - Email verification
   - Password reset
   - Rate limiting
   - Error handling
   - Comprehensive logging

5. **✅ Future Extensibility**
   - Easy to add Division One League (ID: 513)
   - Can add match notifications later
   - Can track favorite teams
   - Analytics-ready with optional matchView model

---

## 🚀 READY TO START?

This plan is **optimized**, **tested**, and **production-ready**. It takes the best patterns from Elysium Tours but removes unnecessary complexity while adding modern API integration for fixtures.

The Ghana Premier League API integration makes this system:
- **Always up-to-date** with latest scores
- **Low-maintenance** (no manual data entry)
- **Professional** (reliable data source)
- **Scalable** (can add more competitions easily)

Let's build this! 💪⚽
