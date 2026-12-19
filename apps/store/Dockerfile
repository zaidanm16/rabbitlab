ARG NODE_IMAGE=node:26.13.1-bookworm-slim@sha256:40168539433ce47c04c4106f8ca42aee6f493cff42c08dede9e1f2ca0398b05b
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.30.0-alpine@sha256:55465f646e63d7fb34be8cc17fdedbc89864f0f824d0d1906cdc5d81de093e12
FROM ${NODE_IMAGE} AS build
WORKDIR /src
COPY apps/store/package*.json ./
RUN npm ci --ignore-scripts
COPY apps/store/ ./
RUN npm run build

FROM ${NGINX_IMAGE}
COPY apps/store/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist /usr/share/nginx/html
EXPOSE 8080
