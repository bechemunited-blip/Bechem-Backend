"use strict";

/**
 * BUFC Backend — Distributed Service Runner
 *
 * Reads the SERVICES environment variable to determine which Moleculer
 * services to load in this process. This enables a single Docker image
 * to run as different "containers" on Render.com by varying SERVICES:
 *
 *   SERVICES=api               → API gateway only (web service, exposes port)
 *   SERVICES=auth              → Auth/Users worker
 *   SERVICES=email,template    → Comms worker
 *   SERVICES=contact,notification,fixture → Ops worker
 *   (unset)                    → All services, no transporter (local monolith dev)
 *
 * Requires TRANSPORTER env var in distributed mode:
 *   TRANSPORTER=redis://:<password>@<host>:<port>/0
 */

require("dotenv").config();

const { ServiceBroker } = require("moleculer");
const path = require("path");
const config = require("./moleculer.config");

const broker = new ServiceBroker(config);

const serviceNames = process.env.SERVICES
  ? process.env.SERVICES.split(",").map((s) => s.trim()).filter(Boolean)
  : null;

if (serviceNames) {
  // Distributed mode — load models + specified services
  broker.logger.info("Distributed mode. Loading models + services: %s", serviceNames.join(", "));
  
  // Always load all models in distributed mode (services depend on them)
  broker.loadServices(path.join(__dirname, "services/models"), "**/*.model.js");
  
  // Load the specified services
  serviceNames.forEach((name) => {
    const svcPath = path.join(__dirname, "services", `${name}.service.js`);
    broker.loadService(svcPath);
  });
} else {
  // Monolith mode — load all services (local development default, no transporter needed)
  broker.logger.info("Monolith mode. Loading all services.");

  // Load model services first (*.model.js) — other services depend on them
  broker.loadServices(path.join(__dirname, "services/models"), "**/*.model.js");

  // Then load all application services (*.service.js)
  broker.loadServices(path.join(__dirname, "services"), "**/*.service.js");
}

broker
  .start()
  .then(() =>
    broker.logger.info(
      "Broker started. SERVICES=%s | TRANSPORTER=%s",
      process.env.SERVICES || "ALL",
      process.env.TRANSPORTER || "none (in-process)"
    )
  )
  .catch((err) => {
    console.error("Broker failed to start:", err);
    process.exit(1);
  });

// Graceful shutdown — forward OS signals to broker.stop()
["SIGINT", "SIGTERM"].forEach((signal) =>
  process.once(signal, () => {
    broker.logger.info("Received %s — shutting down broker…", signal);
    broker.stop().then(() => process.exit(0));
  })
);
