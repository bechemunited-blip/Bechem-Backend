// More templates - Part 2
const passwordTemplates = [
  {
    name: "password_reset",
    subject: "Reset Your Password - Bechem United FC",
    type: "email",
    category: "transactional",
    content: `<!DOCTYPE html><html><head><style>body{font-family:Arial,sans-serif;line-height:1.6;color:#333}.container{max-width:600px;margin:0 auto;padding:20px}.header{background:#1a472a;color:white;padding:30px;text-align:center}.content{background:#f9f9f9;padding:30px}.button{display:inline-block;padding:12px 30px;background:#1a472a;color:white;text-decoration:none;border-radius:5px;margin:20px 0}.warning{background:#fff3cd;border-left:4px solid #ffc107;padding:15px;margin:20px 0}.footer{text-align:center;padding:20px;color:#666;font-size:12px}</style></head><body><div class="container"><div class="header"><h1>Password Reset</h1></div><div class="content"><p>Hi {{name}},</p><p>Reset your password:</p><p style="text-align:center;"><a href="{{resetLink}}" class="button">Reset Password</a></p><div class="warning"><strong>⚠️ Expires in 1 hour</strong></div></div><div class="footer"><p>&copy; 2025 Bechem United FC</p></div></div></body></html>`,
    variables: [
      { name: "name", description: "User's name", required: true },
      { name: "resetLink", description: "Password reset link", required: true },
    ],
    isActive: true,
    isSystem: true,
  },

  {
    name: "password_reset_confirmation",
    subject: "Password Changed - Bechem United FC",
    type: "email",
    category: "transactional",
    content: `<!DOCTYPE html><html><head><style>body{font-family:Arial,sans-serif;line-height:1.6;color:#333}.container{max-width:600px;margin:0 auto;padding:20px}.header{background:#28a745;color:white;padding:30px;text-align:center}.content{background:#f9f9f9;padding:30px}.footer{text-align:center;padding:20px;color:#666;font-size:12px}</style></head><body><div class="container"><div class="header"><h1>✓ Password Changed</h1></div><div class="content"><p>Hi {{name}},</p><p>Your password was changed successfully.</p><p>If you didn't make this change, contact support immediately.</p></div><div class="footer"><p>&copy; 2025 Bechem United FC</p></div></div></body></html>`,
    variables: [
      { name: "name", description: "User's name", required: true },
    ],
    isActive: true,
    isSystem: true,
  },

  {
    name: "contact_notification",
    subject: "New Contact Submission",
    type: "email",
    category: "notification",
    content: `<!DOCTYPE html><html><head><style>body{font-family:Arial,sans-serif}.container{max-width:600px;margin:0 auto;padding:20px}.header{background:#007bff;color:white;padding:20px;text-align:center}.content{background:#f9f9f9;padding:20px}.info-box{background:white;border:1px solid #ddd;padding:15px;margin:15px 0}</style></head><body><div class="container"><div class="header"><h1>New Contact</h1></div><div class="content"><div class="info-box"><p><strong>From:</strong> {{firstName}} {{lastName}}</p><p><strong>Email:</strong> {{email}}</p><p><strong>Phone:</strong> {{phone}}</p></div><div class="info-box"><p><strong>Message:</strong></p><p>{{message}}</p></div></div></div></body></html>`,
    variables: [
      { name: "firstName", description: "First name", required: true },
      { name: "lastName", description: "Last name", required: true },
      { name: "email", description: "Email", required: true },
      { name: "phone", description: "Phone", required: false },
      { name: "message", description: "Message", required: true },
    ],
    isActive: true,
    isSystem: true,
  },
];

module.exports = { passwordTemplates };
