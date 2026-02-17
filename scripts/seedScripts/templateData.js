// scripts/seedScripts/seedTemplates.js - Part 1
// Seed default email templates for BUFC Backend
"use strict";

require("dotenv").config();
const { ServiceBroker } = require("moleculer");

const templates = [
  {
    name: "email_verification",
    subject: "Verify Your Email - Bechem United FC",
    type: "email",
    category: "transactional",
    content: `<!DOCTYPE html><html><head><style>body{font-family:Arial,sans-serif;line-height:1.6;color:#333}.container{max-width:600px;margin:0 auto;padding:20px}.header{background:#1a472a;color:white;padding:30px;text-align:center}.content{background:#f9f9f9;padding:30px}.button{display:inline-block;padding:12px 30px;background:#1a472a;color:white;text-decoration:none;border-radius:5px;margin:20px 0}.footer{text-align:center;padding:20px;color:#666;font-size:12px}</style></head><body><div class="container"><div class="header"><h1>Welcome to Bechem United FC!</h1></div><div class="content"><p>Hi {{name}},</p><p>Thank you for joining! Please verify your email address.</p><p style="text-align:center;"><a href="{{verificationLink}}" class="button">Verify Email</a></p><p>Link: {{verificationLink}}</p><p><strong>Expires in 24 hours.</strong></p></div><div class="footer"><p>&copy; 2025 Bechem United FC</p></div></div></body></html>`,
    variables: [
      { name: "name", description: "User's name", required: true },
      { name: "verificationLink", description: "Email verification link", required: true },
    ],
    isActive: true,
    isSystem: true,
  },

  {
    name: "welcome",
    subject: "Welcome to Bechem United FC!",
    type: "email",
    category: "transactional",
    content: `<!DOCTYPE html><html><head><style>body{font-family:Arial,sans-serif;line-height:1.6;color:#333}.container{max-width:600px;margin:0 auto;padding:20px}.header{background:#1a472a;color:white;padding:30px;text-align:center}.content{background:#f9f9f9;padding:30px}.button{display:inline-block;padding:12px 30px;background:#1a472a;color:white;text-decoration:none;border-radius:5px;margin:20px 0}.footer{text-align:center;padding:20px;color:#666;font-size:12px}</style></head><body><div class="container"><div class="header"><h1>Welcome!</h1></div><div class="content"><p>Hi {{name}},</p><p>Your email is verified! Welcome to Bechem United FC.</p><p style="text-align:center;"><a href="{{frontendUrl}}" class="button">Visit Website</a></p></div><div class="footer"><p>&copy; 2025 Bechem United FC</p></div></div></body></html>`,
    variables: [
      { name: "name", description: "User's name", required: true },
      { name: "frontendUrl", description: "Frontend URL", required: true },
    ],
    isActive: true,
    isSystem: true,
  },
];

module.exports = { templates };
