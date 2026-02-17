// scripts/seedScripts/seedAdmin.js
// Creates initial admin user for BUFC backend
"use strict";

require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");

// Admin credentials from environment or defaults
const ADMIN_CREDENTIALS = {
  name: process.env.ADMIN_NAME || "BUFC Admin",
  email: process.env.ADMIN_EMAIL || "admin@bechemfc.com",
  password: process.env.ADMIN_PASSWORD || "Admin@BUFC2024",
  role: "admin",
};

async function seedAdmin() {
  try {
    console.log("🔄 Starting admin seed process...");
    console.log("═══════════════════════════════════════════════════\n");
    
    // Connect to MongoDB
    console.log("📡 Connecting to MongoDB...");
    await mongoose.connect(process.env.MONGO_URI);
    console.log("✅ Connected to MongoDB successfully!\n");

    // Define User schema (since we're not loading the full service)
    const UserSchema = new mongoose.Schema({
      name: String,
      email: String,
      password: String,
      role: String,
      isActive: Boolean,
      isEmailVerified: Boolean,
      loginAttempts: Number,
      avatar: String,
      googleId: String,
      oauthProvider: String,
      resetPasswordToken: String,
      resetPasswordExpires: Date,
      emailVerificationToken: String,
      emailVerificationExpires: Date,
      lockUntil: Date,
      lastLogin: Date,
    }, { timestamps: true, collection: "users" });

    const User = mongoose.models.User || mongoose.model("User", UserSchema);

    // Check if admin already exists
    console.log("🔍 Checking for existing admin account...");
    const existingAdmin = await User.findOne({
      email: ADMIN_CREDENTIALS.email,
    });

    if (existingAdmin) {
      console.log("⚠️  ADMIN ALREADY EXISTS!");
      console.log("═══════════════════════════════════════════════════");
      console.log("📧 Email:     ", existingAdmin.email);
      console.log("👤 Role:      ", existingAdmin.role);
      console.log("🆔 ID:        ", existingAdmin._id);
      console.log("📅 Created:   ", existingAdmin.createdAt);
      console.log("✅ Active:    ", existingAdmin.isActive);
      console.log("═══════════════════════════════════════════════════\n");
      console.log("ℹ️  To reset this admin account:");
      console.log("   1. Delete the user from MongoDB");
      console.log("   2. Run this script again\n");
      
      await mongoose.connection.close();
      process.exit(0);
    }

    console.log("✓ No existing admin found. Creating new admin...\n");

    // Hash password
    console.log("🔐 Hashing password...");
    const hashedPassword = await bcrypt.hash(ADMIN_CREDENTIALS.password, 10);
    console.log("✅ Password hashed successfully!\n");

    // Create admin user
    console.log("👤 Creating admin user in database...");
    const admin = await User.create({
      name: ADMIN_CREDENTIALS.name,
      email: ADMIN_CREDENTIALS.email,
      password: hashedPassword,
      role: "admin",
      isActive: true,
      isEmailVerified: true,
      loginAttempts: 0,
      lastLogin: new Date(),
    });

    console.log("✅ Admin user created successfully!\n");

    // Display success message
    console.log("╔════════════════════════════════════════════════════╗");
    console.log("║                                                    ║");
    console.log("║          ✅ ADMIN ACCOUNT CREATED!                 ║");
    console.log("║                                                    ║");
    console.log("╚════════════════════════════════════════════════════╝");
    console.log("\n📋 ADMIN ACCOUNT DETAILS:");
    console.log("═══════════════════════════════════════════════════");
    console.log("📧 Email:        ", admin.email);
    console.log("🔑 Password:     ", ADMIN_CREDENTIALS.password);
    console.log("👤 Name:         ", admin.name);
    console.log("🎭 Role:         ", admin.role);
    console.log("🆔 User ID:      ", admin._id);
    console.log("📅 Created At:   ", admin.createdAt);
    console.log("✅ Active:       ", admin.isActive);
    console.log("✉️  Verified:     ", admin.isEmailVerified);
    console.log("═══════════════════════════════════════════════════\n");

    // Security warnings
    console.log("⚠️  IMPORTANT SECURITY NOTICES:");
    console.log("───────────────────────────────────────────────────");
    console.log("1. 🔐 Change this password immediately after first login!");
    console.log("2. 🌐 Use POST /api/user/change-password endpoint");
    console.log("3. 🔒 Never commit .env file with real credentials");
    console.log("4. 📝 Store credentials in secure password manager");
    console.log("5. 🚫 Do not share admin credentials via email/chat");
    console.log("───────────────────────────────────────────────────\n");

    // Test login instructions
    console.log("🧪 TO TEST ADMIN LOGIN:");
    console.log("───────────────────────────────────────────────────");
    console.log("POST http://localhost:3001/api/auth/login");
    console.log("Content-Type: application/json\n");
    console.log(JSON.stringify({
      email: admin.email,
      password: ADMIN_CREDENTIALS.password
    }, null, 2));
    console.log("───────────────────────────────────────────────────\n");

    await mongoose.connection.close();
    console.log("✅ Database connection closed");
    console.log("🎉 Seed process completed successfully!\n");
    
    process.exit(0);
  } catch (error) {
    console.error("\n❌ ERROR SEEDING ADMIN:");
    console.error("═══════════════════════════════════════════════════");
    console.error(error);
    console.error("═══════════════════════════════════════════════════\n");
    
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.close();
    }
    
    process.exit(1);
  }
}

// Run the seed function
seedAdmin();
