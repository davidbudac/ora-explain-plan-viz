# syntax=docker/dockerfile:1
FROM node:22-alpine AS builder

WORKDIR /app

# Workspace manifests first so `npm ci` stays cached until dependencies change.
COPY package.json package-lock.json ./
COPY packages/ora-plan-core/package.json packages/ora-plan-core/
RUN npm ci --no-audit --no-fund

COPY . .

# Serve the app under a sub-path, e.g. /planviz/ (slashes are normalised).
ARG APP_BASE_PATH=/
# Optional: build the UI with the local DB-connect agent integration enabled.
ARG VITE_ENABLE_DB_AGENT=
ENV APP_BASE_PATH=$APP_BASE_PATH \
    VITE_ENABLE_DB_AGENT=$VITE_ENABLE_DB_AGENT

# Build, then lay the output out under the same base path the bundle expects
# and stamp that path into the nginx config (same normalisation as vite.config.ts).
RUN npm run build \
 && base="$(node -p "const v=(process.env.APP_BASE_PATH||'').trim().replace(/^\//,'').replace(/\/$/,''); v ? '/'+v+'/' : '/'")" \
 && mkdir -p "/out/html$base" \
 && cp -R dist/. "/out/html$base" \
 && sed "s#__BASE__#$base#g" nginx.conf > /out/default.conf \
 && if [ "$base" != "/" ]; then sed -i 's/# __ROOT_REDIRECT__ //' /out/default.conf; fi \
 && echo "Built $(node -p "require('./package.json').version") for base path $base"

FROM nginx:1.30-alpine AS runtime

COPY --from=builder /out/default.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /out/html /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
