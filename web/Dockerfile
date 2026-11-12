# syntax=docker/dockerfile:1
FROM node:24.22.2-alpine AS build
WORKDIR /app

# pnpm comes from corepack and the packageManager field in package.json, so the
# lockfile is always read by the same pnpm version that wrote it.
RUN corepack enable

# Dependencies first so source edits do not invalidate this layer.
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY scripts ./scripts
COPY src ./src
# `build` runs tsc, vite build and check-pwa: the image build fails if /api ever
# ends up precached.
RUN pnpm run build

FROM nginx:1.29.8-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
