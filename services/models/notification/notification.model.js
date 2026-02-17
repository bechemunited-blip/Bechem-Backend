// services/models/notification/notification.model.js - BUFC Backend
// User notifications model
"use strict";

const DbService = require("../../../mixins/db.mixin");
const mongoose = require("mongoose");
const Schema = mongoose.Schema;

/**
 * Notification Schema
 * 
 * Stores all types of notifications for users:
 * - System announcements
 * - Match reminders (upcoming fixtures)
 * - Match results
 * - Community/CSR project updates
 * - Contact form responses (for submitters)
 * - Admin notifications
 */
const NotificationSchema = new Schema(
  {
    // Target user
    userId: { 
      type: Schema.Types.ObjectId, 
      ref: "User", 
      required: true,
      index: true 
    },

    // Notification type
    type: {
      type: String,
      enum: [
        "system",           // System-wide announcements
        "match_reminder",   // Upcoming match notification
        "match_result",     // Match result posted
        "community_update", // New CSR project published
        "contact_response", // Admin responded to contact form
        "admin_alert",      // Admin-only alerts
        "welcome",          // Welcome message for new users
      ],
      required: true,
      index: true,
    },

    // Notification content
    title: { 
      type: String, 
      required: true, 
      trim: true,
      maxlength: 200 
    },
    
    message: { 
      type: String, 
      required: true, 
      trim: true,
      maxlength: 1000 
    },

    // Optional action/link
    actionUrl: { 
      type: String, 
      trim: true 
    },
    
    actionLabel: { 
      type: String, 
      trim: true,
      maxlength: 50 
    },

    // Related entity (for context)
    relatedEntityType: {
      type: String,
      enum: ["match", "community", "contact", "user", "system"],
      sparse: true,
    },
    
    relatedEntityId: { 
      type: String,
      sparse: true 
    },

    // Status
    isRead: { 
      type: Boolean, 
      default: false,
      index: true 
    },
    
    readAt: Date,

    // Priority
    priority: {
      type: String,
      enum: ["low", "normal", "high", "urgent"],
      default: "normal",
    },

    // Delivery channels
    channels: {
      inApp: { type: Boolean, default: true },
      email: { type: Boolean, default: false },
      push: { type: Boolean, default: false },
    },

    // Email delivery tracking
    emailSent: { type: Boolean, default: false },
    emailSentAt: Date,
    emailError: String,

    // Expiry (for temporary notifications)
    expiresAt: Date,

    // Metadata
    metadata: { type: Schema.Types.Mixed },

    // Created by (for admin-created notifications)
    createdBy: { 
      type: Schema.Types.ObjectId, 
      ref: "User" 
    },
  },
  { 
    timestamps: true, 
    collection: "notifications" 
  }
);

// Indexes for performance
NotificationSchema.index({ userId: 1, createdAt: -1 });
NotificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });
NotificationSchema.index({ type: 1, createdAt: -1 });
NotificationSchema.index({ expiresAt: 1 }, { sparse: true });

// TTL index to auto-delete expired notifications
NotificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const NotificationModel =
  mongoose.models.Notification ||
  mongoose.model("Notification", NotificationSchema);

module.exports = {
  name: "notification.model",
  mixins: [DbService("notifications")],
  model: NotificationModel,
  
  settings: {
    fields: [
      "_id", "userId", "type", "title", "message",
      "actionUrl", "actionLabel", "relatedEntityType", "relatedEntityId",
      "isRead", "readAt", "priority", "channels",
      "emailSent", "emailSentAt", "emailError",
      "expiresAt", "metadata", "createdBy",
      "createdAt", "updatedAt",
    ],
  },

  started() {
    this.logger.info("✅ BUFC Notification model service started");
  },
};
