FROM oven/bun:1-slim

WORKDIR /app
ENV NODE_ENV=production

# Prisma's migration engine needs OpenSSL, which the slim image lacks.
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*

# postinstall runs `prisma generate`, so the schema must be present before install.
COPY package.json bun.lock prisma.config.ts ./
COPY prisma ./prisma
RUN bun install --frozen-lockfile --production

COPY tsconfig.json ./
COPY src ./src

USER bun

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD ["bun", "-e", "fetch('http://localhost:3000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

# Applies pending migrations, then starts the bot.
CMD ["bun", "run", "start"]
