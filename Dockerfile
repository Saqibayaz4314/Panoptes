# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# Panoptes — production image (Next.js standalone output)
# Multi-stage: deps -> build -> runner. Final image contains only the
# self-contained .next/standalone server, static assets and public/.
# ---------------------------------------------------------------------------

# --- 1. deps: install node_modules once, cache-friendly layer ---------------
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# --- 2. build: compile the Next.js app (standalone output) ------------------
FROM node:22-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# public/ may not exist in the repo — ensure it does so the runner COPY works.
RUN mkdir -p public
RUN NEXTAUTH_SECRET="$(node -p "require('crypto').randomBytes(32).toString('hex')")" \
    CREDENTIAL_ENCRYPTION_KEY="$(node -p "require('crypto').randomBytes(32).toString('hex')")" \
    NEXTAUTH_URL=http://localhost:3000 npm run build

# --- 3. runner: minimal production runtime ----------------------------------
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# Run as the unprivileged node user that ships with Next standalone images.
RUN addgroup -S nodejs && adduser -S nextjs -G nodejs

COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build --chown=nextjs:nodejs /app/public ./public

USER nextjs
EXPOSE 3000

# Environment (MONGODB_URI, NEXTAUTH_SECRET, CREDENTIAL_ENCRYPTION_KEY, ...)
# is injected at runtime — see docker-compose.yml.
CMD ["node", "server.js"]
