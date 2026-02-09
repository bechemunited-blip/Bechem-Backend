// services/models/contact/contactSubmission.model.js - BUFC Backend
// NEW: Contact form submissions
"use strict";

const DbService = require("../../../mixins/db.mixin");
const mongoose = require("mongoose");
const Schema = mongoose.Schema;

const ContactSubmissionSchema = new Schema(
  {
    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, trim: true },
    message: { type: String, required: true, maxlength: 2000 },
    status: {
      type: String,
      enum: ["new", "read", "responded"],
      default: "new",
    },
    respondedBy: { type: Schema.Types.ObjectId, ref: "User" },
    respondedAt: Date,
  },
  { timestamps: true, collection: "contactSubmissions" }
);

ContactSubmissionSchema.index({ status: 1, createdAt: -1 });

const ContactSubmissionModel =
  mongoose.models.ContactSubmission ||
  mongoose.model("ContactSubmission", ContactSubmissionSchema);

module.exports = {
  name: "contactSubmission.model",
  mixins: [DbService("contactSubmissions")],
  model: ContactSubmissionModel,
  settings: {
    fields: [
      "_id", "firstName", "lastName", "email", "phone",
      "message", "status", "respondedBy", "respondedAt",
      "createdAt", "updatedAt",
    ],
  },
  started() {
    this.logger.info("✅ BUFC ContactSubmission model service started");
  },
};
