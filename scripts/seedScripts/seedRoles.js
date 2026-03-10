"use strict";

/**
 * seedRoles.js — No-op stub
 *
 * Roles in BUFC are NOT stored as a separate MongoDB collection.
 * They are enum values baked directly into the User schema:
 *   role: { type: String, enum: ["admin", "fan"], default: "fan" }
 *
 * This stub exists solely to prevent `npm run seed:all` from failing
 * (which chains: seed:roles && seed:admin && seed:templates).
 */

console.log("[seed:roles] Roles are schema enums (admin, fan) — no DB seeding required.");
process.exit(0);
