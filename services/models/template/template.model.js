// services/models/template/template.model.js - BUFC Backend
// Simplified from SRT
"use strict";

const DbService = require("../../../mixins/db.mixin");
const mongoose = require("mongoose");
const Schema = mongoose.Schema;

const TemplateSchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    subject: { type: String, required: true },
    type: {
      type: String,
      enum: ["email", "in_app"],
      default: "email",
    },
    category: {
      type: String,
      enum: ["transactional", "notification", "marketing"],
      default: "transactional",
    },
    content: { type: String, required: true },
    variables: [{ name: String, description: String, required: Boolean }],
    isActive: { type: Boolean, default: true },
    isSystem: { type: Boolean, default: false },
  },
  { timestamps: true, collection: "templates" }
);

TemplateSchema.index({ name: 1 });
TemplateSchema.index({ type: 1, category: 1 });

const TemplateModel =
  mongoose.models.Template ||
  mongoose.model("Template", TemplateSchema);

module.exports = {
  name: "template.model",
  mixins: [DbService("templates")],
  model: TemplateModel,
  settings: {
    fields: [
      "_id", "name", "subject", "type", "category",
      "content", "variables", "isActive", "isSystem",
      "createdAt", "updatedAt",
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
    this.logger.info("✅ BUFC Template model service started");
  },
};
