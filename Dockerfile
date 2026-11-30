# Stage 1: Build the React + Vite frontend bundle
FROM node:22-alpine AS builder

WORKDIR /app

# Install all dependencies (including build devDependencies)
COPY package.json ./
RUN npm install --legacy-peer-deps

# Copy application source and build production static assets into dist/
COPY . .
RUN npm run build

# Stage 2: Lean production Node 22 runtime serving Express + dist/
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY package.json ./
RUN npm install --omit=dev --legacy-peer-deps

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/firebase-applet-config.json* ./

EXPOSE 3000

CMD ["node", "server.ts"]
