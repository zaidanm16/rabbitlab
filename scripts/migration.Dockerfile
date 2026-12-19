ARG PG_IMAGE=postgres:17-alpine@sha256:a14efa697bb582f59212a4f2005ba9429e8d5d1211c0473420c5355b81413006
FROM ${PG_IMAGE} AS content
WORKDIR /lab
COPY apps/order/migrations ./apps/order/migrations
COPY apps/notification/migrations ./apps/notification/migrations
COPY apps/inventory/migrations ./apps/inventory/migrations
COPY apps/audit/migrations ./apps/audit/migrations
COPY apps/payment/migrations ./apps/payment/migrations
COPY apps/provider/migrations ./apps/provider/migrations
COPY scripts/migrate.sh ./scripts/migrate.sh
COPY contracts/catalog.json ./contracts/catalog.json

FROM ${PG_IMAGE}
RUN apk add --no-cache bash python3
WORKDIR /lab
COPY --from=content /lab/ ./
USER 10001:10001
ENTRYPOINT ["bash","scripts/migrate.sh"]
