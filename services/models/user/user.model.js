// services/models/user/user.model.js - BUFC Backend
// Simplified from SRT's 1,248-line multi-entity user model
"use strict";

const DbService = require("../../../mixins/db.mixin");
const mongoose = require("mongoose");
const Schema = mongoose.Schema;

/**
 * BUFC User Model
 * Two roles: admin (club staff) and fan (general users)
 * No multi-entity, no organization scoping
 */
const UserSchema = new Schema(
  {
    // Basic Info
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    username: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    password: {
      type: String,
      required: false, // Optional for OAuth users
      minlength: 6,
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
    location: {
      type: String,
      trim: true,
    },
    avatar: {
      type: String,
      default: null,
    },
    headerImage: {
      type: String,
      default: null,
    },
    
    // Role
    role: {
      type: String,
      required: true,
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
    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerificationToken: String,
    emailVerificationExpires: Date,
    
    // Password reset
    resetPasswordToken: String,
    resetPasswordExpires: Date,
    
    // Security
    loginAttempts: {
      type: Number,
      default: 0,
    },
    lockUntil: Date,
    
    // Account state
    isActive: {
      type: Boolean,
      default: true,
    },
    lastLogin: Date,
  },
  {
    timestamps: true,
    collection: "users",
  }
);

// Indexes
UserSchema.index({ email: 1, isActive: 1 });
UserSchema.index({ username: 1 }, { sparse: true });
UserSchema.index({ role: 1 });
UserSchema.index({ googleId: 1 }, { sparse: true });
UserSchema.index({ emailVerificationToken: 1 }, { sparse: true });
UserSchema.index({ resetPasswordToken: 1 }, { sparse: true });

// Pre-save hook: Hash password before saving
UserSchema.pre("save", async function(next) {
  // Only hash if password is modified
  if (!this.isModified("password")) return next();
  
  // Skip OAuth users without password
  if (!this.password) return next();
  
  // Hash password
  const bcrypt = require("bcrypt");
  this.password = await bcrypt.hash(this.password, 10);
  next();
});

// Instance Methods
UserSchema.methods.comparePassword = async function(candidatePassword) {
  if (!this.password) return false; // OAuth user
  const bcrypt = require("bcrypt");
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

const UserModel =
  mongoose.models.User || mongoose.model("User", UserSchema);

module.exports = {
  name: "user.model",

  mixins: [DbService("users")],

  model: UserModel,

  settings: {
    fields: [
      "_id",
      "name",
      "username",
      "email",
      "firstName",
      "lastName",
      "phone",
      "location",
      "role",
      "avatar",
      "googleId",
      "oauthProvider",
      "isEmailVerified",
      "isActive",
      "loginAttempts",
      "lockUntil",
      "lastLogin",
      "createdAt",
      "updatedAt",
    ],
    // Never expose password in API responses
    excludeFields: [
      "password",
      "resetPasswordToken",
      "resetPasswordExpires",
      "emailVerificationToken",
      "emailVerificationExpires",
      "loginAttempts",
      "lockUntil",
    ],
  },

  actions: {
    findOne: {
      async handler(ctx) {
        const { query } = ctx.params;
        const results = await this.adapter.find({ query, limit: 1 });
        return results.length > 0 ? results[0] : null;
      }
    },

    updateById: {
      async handler(ctx) {
        const { id, ...updates } = ctx.params;
        return await this.adapter.updateById(id, { $set: updates });
      }
    }
  },


  started() {
    this.logger.info("✅ BUFC User model service started");
  },
};
