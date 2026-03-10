# syntax=docker/dockerfile:1

# ─────────────────────────────────────────────────────────────────────────────
# Stage 1: Builder
# Installs native build tools required to compile bcrypt's C++ addon via
# node-gyp (node-addon-api). These tools are NOT present in the final image.
# ─────────────────────────────────────────────────────────────────────────────
FROM node:20-alpine AS builder

# bcrypt v6 native bindings require: python3, make, g++
RUN apk add --no-cache python3 make g++

WORKDIR /app

# Copy manifests BEFORE source code.
# If package*.json is unchanged between builds, Docker reuses the cached
# npm ci layer and skips the ~60s bcrypt compilation step.
COPY package.json package-lock.json ./

# Install ALL dependencies (including devDeps) so that node-gyp can compile
# bcrypt. devDeps are intentionally excluded from the production stage below.
RUN npm ci

# Copy the rest of the source (after npm ci for optimal layer caching)
COPY . .

# ─────────────────────────────────────────────────────────────────────────────
# Stage 2: Production
# Lean runtime image — no build tools, no devDependencies.
# bcrypt's compiled addon is already inside node_modules from Stage 1.
# ─────────────────────────────────────────────────────────────────────────────
FROM node:20-alpine AS production

ENV NODE_ENV=production

# Non-root user for security (UID/GID 1001)
RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 --ingroup nodejs nodeuser

WORKDIR /app

# Copy package manifests (needed at runtime by require() resolution)
COPY package.json package-lock.json ./

# Copy compiled node_modules from builder — bcrypt native addon already built
COPY --from=builder /app/node_modules ./node_modules

# Copy application source, owned by the non-root user
COPY --chown=nodeuser:nodejs . .

USER nodeuser

# Expose the default HTTP port. Overridden at runtime by the PORT env var.
# Only the api-gateway container routes external HTTP traffic.
EXPOSE 3001

# Health check targeting /api/health (already implemented in api.service.js).
# Render.com uses its own health check config; this is for local docker/compose.
# Worker containers will not serve HTTP so this check is benign for them.
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
    CMD wget -qO- http://localhost:${PORT:-3001}/api/health || exit 1

# runner.js reads the SERVICES env var to decide which Moleculer services to load:
#   SERVICES=api                           → API gateway (web service)
#   SERVICES=auth                          → Auth/Users worker
#   SERVICES=email,template                → Comms worker
#   SERVICES=contact,notification,fixture  → Ops worker
#   (unset)                                → All services, monolith dev mode
#
# Using exec form so Node.js is PID 1 and receives SIGTERM directly.
# runner.js registers SIGTERM/SIGINT handlers that call broker.stop().
CMD ["node", "runner.js"]
