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
    password: {
      type: String,
      required: false, // Optional for OAuth users
      minlength: 6,
    },
    role: {
      type: String,
      required: true,
      enum: ["admin", "fan"],
      default: "fan",
    },
    avatar: {
      type: String,
      default: null,
    },
    // OAuth
    googleId: {
      type: String,
      unique: true,
      sparse: true,
    },
    // Password reset
    resetPasswordToken: String,
    resetPasswordExpires: Date,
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
UserSchema.index({ email: 1 });
UserSchema.index({ role: 1 });
UserSchema.index({ googleId: 1 });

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
      "email",
      "role",
      "avatar",
      "googleId",
      "isActive",
      "lastLogin",
      "createdAt",
      "updatedAt",
    ],
    // Never expose password in API responses
    excludeFields: ["password", "resetPasswordToken", "resetPasswordExpires"],
  },

  started() {
    this.logger.info("✅ BUFC User model service started");
  },
};
