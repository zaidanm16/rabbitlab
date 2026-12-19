ARG NODE_IMAGE=node:26.13.1-bookworm-slim@sha256:40168539433ce47c04c4106f8ca42aee6f493cff42c08dede9e1f2ca0398b05b
FROM ${NODE_IMAGE} AS dependencies
WORKDIR /src
COPY apps/node/package*.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM ${NODE_IMAGE}
WORKDIR /opt/rabbitlab
ENV NODE_ENV=production
COPY --from=dependencies /src/node_modules ./apps/node/node_modules
COPY apps/node/package.json ./apps/node/
COPY apps/node/src ./apps/node/src
COPY contracts ./contracts
USER 1000:1000
EXPOSE 8080
CMD ["node","apps/node/src/main.ts"]
