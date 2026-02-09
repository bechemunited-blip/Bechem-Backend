// utils/db.utils.js
"use strict";

const { Types } = require("mongoose");

/**
 * Database-agnostic ID utilities
 * Handles both MongoDB ObjectIds and file-based database string IDs
 */
module.exports = {
  /**
   * Validate ID based on database type
   * Works with both MongoDB ObjectId and file-based database string IDs
   */
  isValidId(id) {
    if (!id) return false;

    const idStr = id.toString ? id.toString() : String(id);

    // Must be a non-empty string
    if (typeof idStr !== "string" || idStr.length === 0) {
      return false;
    }

    // ✅ IMPROVED: Detect actual database type being used
    if (process.env.MONGO_URI) {
      // MongoDB is configured, but we need to handle both:
      // 1. Actual MongoDB ObjectIds (24 hex chars)
      // 2. File-based IDs if MongoDB connection failed (16 alphanumeric)

      // Valid MongoDB ObjectId format
      const isMongoId = /^[a-f\d]{24}$/i.test(idStr);

      // Valid file-based ID format (NeDB/MemoryAdapter fallback)
      const isFileBasedId = /^[a-zA-Z0-9]{16}$/i.test(idStr);

      // Also check with Mongoose's built-in validator
      const isValidObjectId = Types.ObjectId.isValid(id);

      return isMongoId || isFileBasedId || isValidObjectId;
    }

    // In file-based DB (MemoryAdapter/NeDB), accept any non-empty string
    return true;
  },

  /**
   * Normalize ID to string format
   * Ensures consistent string representation across database types
   */
  normalizeId(id) {
    if (!id) return null;

    // Handle MongoDB ObjectId objects
    if (id._id) {
      return id._id.toString();
    }

    // Handle regular values
    return id.toString ? id.toString() : String(id);
  },

  /**
   * Compare two IDs (handles both MongoDB and file-based formats)
   */
  idsMatch(id1, id2) {
    if (!id1 || !id2) return false;
    return this.normalizeId(id1) === this.normalizeId(id2);
  },

  /**
   * Validate and normalize ID with error throwing
   * Use this in services for validation
   */
  validateAndNormalize(id, fieldName = "id") {
    if (!this.isValidId(id)) {
      const error = new Error(`Invalid ${fieldName} format`);
      error.code = "INVALID_ID";
      error.type = "VALIDATION_ERROR";
      error.data = { [fieldName]: id };
      throw error;
    }

    return this.normalizeId(id);
  },

  /**
   * Check if running with MongoDB
   */
  isMongoDb() {
    return !!process.env.MONGO_URI;
  },

  /**
   * Get database type string
   */
  getDbType() {
    return process.env.MONGO_URI ? "mongodb" : "memory";
  },
};
