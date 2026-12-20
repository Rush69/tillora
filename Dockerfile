# Tillora — Node stdlib, tanpa dependency npm.
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=4173 \
    HOST=0.0.0.0

WORKDIR /app

# Hanya file runtime; test/screenshot/brand tidak ikut image.
COPY package.json server.js ./
COPY lib ./lib
COPY public ./public

USER node

EXPOSE 4173

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" || exit 1

CMD ["node", "server.js"]
