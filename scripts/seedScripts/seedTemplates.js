// scripts/seedScripts/seedTemplates.js
// Seed default email templates for BUFC Backend
"use strict";

require("dotenv").config();
const { ServiceBroker } = require("moleculer");
const { templates } = require("./templateData");
const { passwordTemplates } = require("./passwordTemplates");

const allTemplates = [...templates, ...passwordTemplates];

async function seedTemplates() {
  const broker = new ServiceBroker({
    logger: console,
    logLevel: "info",
  });

  try {
    // Load model service
    broker.loadService("./services/models/template/template.model.js");
    
    await broker.start();
    
    console.log("\n🌱 Starting template seeding...\n");

    for (const template of allTemplates) {
      try {
        // Check if template already exists
        const existing = await broker.call("template.model.find", {
          query: { name: template.name },
        });

        if (existing && existing.length > 0) {
          console.log(`⏭️  Template "${template.name}" already exists, skipping...`);
          continue;
        }

        // Create template
        await broker.call("template.model.insert", { entity: template });
        console.log(`✅ Created template: "${template.name}"`);
      } catch (error) {
        console.error(`❌ Failed to create template "${template.name}":`, error.message);
      }
    }

    console.log("\n✨ Template seeding completed!\n");

    await broker.stop();
    process.exit(0);
  } catch (error) {
    console.error("\n❌ Template seeding failed:", error);
    await broker.stop();
    process.exit(1);
  }
}

seedTemplates();
