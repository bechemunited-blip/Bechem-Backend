// services/models/community/communityProject.model.js - BUFC Backend
// NEW: CSR community project posts (replaces SRT's community.model.js)
"use strict";

const DbService = require("../../../mixins/db.mixin");
const mongoose = require("mongoose");
const Schema = mongoose.Schema;

/**
 * BUFC Community Project Model
 * For the club to post about CSR / community outreach activities
 */
const CommunityProjectSchema = new Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    description: {
      type: String,
      required: true,
      maxlength: 5000,
    },
    summary: {
      type: String,
      maxlength: 300,
    },
    category: {
      type: String,
      required: true,
      enum: [
        "youth_development",
        "education",
        "health",
        "environment",
        "sports_development",
        "charity",
        "community_engagement",
        "other",
      ],
    },
    coverImage: {
      url: String,
      alt: String,
    },
    images: [
      {
        url: String,
        alt: String,
        caption: String,
      },
    ],
    location: { type: String },
    projectDate: { type: Date, required: true },
    status: {
      type: String,
      enum: ["draft", "published", "archived"],
      default: "draft",
    },
    publishedAt: Date,
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    tags: [String],
    featured: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    collection: "communityProjects",
  }
);

// Indexes
CommunityProjectSchema.index({ status: 1, publishedAt: -1 });
CommunityProjectSchema.index({ category: 1, status: 1 });
CommunityProjectSchema.index({ slug: 1 });
CommunityProjectSchema.index({ featured: 1, status: 1 });
CommunityProjectSchema.index({ createdBy: 1 });

const CommunityProjectModel =
  mongoose.models.CommunityProject ||
  mongoose.model("CommunityProject", CommunityProjectSchema);

module.exports = {
  name: "communityProject.model",

  mixins: [DbService("communityProjects")],

  model: CommunityProjectModel,

  settings: {
    fields: [
      "_id", "title", "slug", "description", "summary",
      "category", "coverImage", "images", "location",
      "projectDate", "status", "publishedAt", "createdBy",
      "tags", "featured", "createdAt", "updatedAt",
    ],
  },

  started() {
    this.logger.info("✅ BUFC CommunityProject model service started");
  },
};
