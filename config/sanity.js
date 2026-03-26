// config/sanity.js - BUFC Backend
// Sanity CMS client configuration
"use strict";

require("dotenv").config();

const { createClient } = require("@sanity/client");

const sanityClient = createClient({
  projectId: process.env.SANITY_PROJECT_ID,
  dataset: process.env.SANITY_DATASET || "production",
  apiVersion: process.env.SANITY_API_VERSION || "2024-01-01",
  token: process.env.SANITY_API_TOKEN,
  useCdn: false, // Backend does writes — must use API directly
});

module.exports = sanityClient;
