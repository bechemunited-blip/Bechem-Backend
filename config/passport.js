// config/passport.js - Google OAuth Configuration for BUFC Backend
"use strict";

const passport = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;

module.exports = function(broker) {
  /**
   * Google OAuth Strategy
   */
  passport.use(
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: process.env.GOOGLE_CALLBACK_URL || "http://localhost:3001/api/auth/google/callback",
        passReqToCallback: false, // Changed to false since we'll use broker directly
      },
      async (accessToken, refreshToken, profile, done) => {
        try {
          // Extract user data from Google profile
          const googleData = {
            googleId: profile.id,
            email: profile.emails[0].value,
            name: profile.displayName,
            firstName: profile.name?.givenName,
            lastName: profile.name?.familyName,
            avatar: profile.photos[0]?.value,
          };

          // Call the auth service to handle OAuth login using broker
          const result = await broker.call("users.googleLogin", googleData);

          done(null, result);
        } catch (error) {
          console.error("Passport OAuth error:", error);
          done(error, null);
        }
      }
    )
  );

  /**
   * Serialize user for session (not used for JWT but required by passport)
   */
  passport.serializeUser((user, done) => {
    done(null, user);
  });

  /**
   * Deserialize user from session (not used for JWT but required by passport)
   */
  passport.deserializeUser((user, done) => {
    done(null, user);
  });

  return passport;
};