// mixins/db.mixin.js - BUFC Backend
// Adapted from SRT backend - simplified collection list
"use strict";

require("dotenv").config();

const path = require("path");
const mkdir = require("mkdirp").sync;
const DbService = require("moleculer-db");

// ══════════════════════════════════════════════════════
// BUFC MongoDB Collections (Mongoose schemas)
// ══════════════════════════════════════════════════════
const MONGOOSE_COLLECTIONS = [
  // Auth & Users
  "users",

  // RBAC (simplified)
  "entities",
  "roles",
  "permissions",
  "permissionScopes",
  "entityRoles",
  "rolePermissions",
  "entityTypes",

  // Contact
  "contactSubmissions",

  // Community (CSR Projects)
  "communityProjects",

  // Templates
  "templates",

  // Notifications
  "notifications",
  "notificationPreferences",
];

module.exports = function (collection) {
  const normalizedCollection = collection.toLowerCase();
  const hasMongooseSchema = MONGOOSE_COLLECTIONS.some(
    (c) => c.toLowerCase() === normalizedCollection
  );

  // Use MongoDB with Mongoose adapter for collections with schemas
  if (process.env.MONGO_URI && hasMongooseSchema) {
    const MongooseAdapter = require("./mongoose-adapter-fixed");

    return {
      mixins: [DbService],
      adapter: new MongooseAdapter(process.env.MONGO_URI, {
        useNewUrlParser: true,
        useUnifiedTopology: true,
        maxPoolSize: 20,
        minPoolSize: 5,
        connectTimeoutMS: 30000,
        serverSelectionTimeoutMS: 30000,
        socketTimeoutMS: 60000,
      }),
      collection,
    };
  }

  // Use MongoDB adapter without schema
  if (process.env.MONGO_URI) {
    const MongoAdapter = require("moleculer-db-adapter-mongo");

    return {
      mixins: [DbService],
      adapter: new MongoAdapter(process.env.MONGO_URI),
      collection,
    };
  }

  // Fallback to file-based storage (NeDB) for development without MongoDB
  mkdir(path.resolve("./data"));

  return {
    mixins: [DbService],
    adapter: new DbService.MemoryAdapter({
      filename: `./data/${collection}.db`,
    }),
  };
};
