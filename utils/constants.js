// utils/constants.js - BUFC Backend
"use strict";

module.exports = {
  // User roles
  ROLES: {
    ADMIN: "admin",
    FAN: "fan",
  },

  // Community project categories
  COMMUNITY_CATEGORIES: [
    "youth_development",
    "education",
    "health",
    "environment",
    "sports_development",
    "charity",
    "community_engagement",
    "other",
  ],

  // Community project statuses
  COMMUNITY_STATUS: {
    DRAFT: "draft",
    PUBLISHED: "published",
    ARCHIVED: "archived",
  },

  // Contact submission statuses
  CONTACT_STATUS: {
    NEW: "new",
    READ: "read",
    RESPONDED: "responded",
  },

  // Error codes
  ERROR_CODES: {
    UNAUTHORIZED: "UNAUTHORIZED",
    FORBIDDEN: "FORBIDDEN",
    NOT_FOUND: "NOT_FOUND",
    VALIDATION_ERROR: "VALIDATION_ERROR",
    DUPLICATE: "DUPLICATE",
    INTERNAL_ERROR: "INTERNAL_ERROR",
  },
};
