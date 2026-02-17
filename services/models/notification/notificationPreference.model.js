// services/models/notification/notificationPreference.model.js - BUFC Backend
// User notification preferences model
"use strict";

const DbService = require("../../../mixins/db.mixin");
const mongoose = require("mongoose");
const Schema = mongoose.Schema;

/**
 * Notification Preference Schema
 * 
 * Allows users to customize which notifications they want to receive
 * and through which channels (in-app, email, push)
 */
const NotificationPreferenceSchema = new Schema(
  {
    userId: { 
      type: Schema.Types.ObjectId, 
      ref: "User", 
      required: true,
      unique: true,
      index: true 
    },

    // System notifications
    system: {
      inApp: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      push: { type: Boolean, default: false },
    },

    // Match notifications
    matchReminders: {
      enabled: { type: Boolean, default: true },
      inApp: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      push: { type: Boolean, default: false },
      reminderHours: { type: Number, default: 24 }, // Hours before match
    },

    matchResults: {
      enabled: { type: Boolean, default: true },
      inApp: { type: Boolean, default: true },
      email: { type: Boolean, default: false },
      push: { type: Boolean, default: false },
    },

    // Community/CSR updates
    communityUpdates: {
      enabled: { type: Boolean, default: true },
      inApp: { type: Boolean, default: true },
      email: { type: Boolean, default: false },
      push: { type: Boolean, default: false },
    },

    // Contact form responses
    contactResponses: {
      enabled: { type: Boolean, default: true },
      inApp: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      push: { type: Boolean, default: false },
    },

    // Admin alerts (for admin users only)
    adminAlerts: {
      enabled: { type: Boolean, default: true },
      inApp: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      push: { type: Boolean, default: false },
    },

    // Global settings
    muteAll: { type: Boolean, default: false },
    muteUntil: Date,
  },
  { 
    timestamps: true, 
    collection: "notificationPreferences" 
  }
);

const NotificationPreferenceModel =
  mongoose.models.NotificationPreference ||
  mongoose.model("NotificationPreference", NotificationPreferenceSchema);

module.exports = {
  name: "notificationPreference.model",
  mixins: [DbService("notificationPreferences")],
  model: NotificationPreferenceModel,
  
  settings: {
    fields: [
      "_id", "userId", 
      "system", "matchReminders", "matchResults",
      "communityUpdates", "contactResponses", "adminAlerts",
      "muteAll", "muteUntil",
      "createdAt", "updatedAt",
    ],
  },

  started() {
    this.logger.info("✅ BUFC NotificationPreference model service started");
  },
};
