# syntax=docker/dockerfile:1
FROM node:24.22.2-alpine AS build
WORKDIR /app

# Dependencies first so source edits do not invalidate this layer.
COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY scripts ./scripts
COPY src ./src
# check-pwa fails the image build if /api ever ends up precached.
RUN npx vite build && node scripts/check-pwa.mjs

FROM nginx:1.29.8-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
