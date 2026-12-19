ARG GO_IMAGE=golang:1.25.11-bookworm@sha256:49be5c3f5f2b766e5ba74e0bb690fea4fa03ebf5df8fe94665d42dfa727acf31
ARG RUNTIME_IMAGE=debian:bookworm-slim@sha256:89752e4ca018819124905ecbc6990f385c0e2aab3b7cf7ccb104d7ad3fc5ab5b
FROM ${GO_IMAGE} AS build
WORKDIR /src
COPY apps/go/go.* ./
RUN go mod download
COPY apps/go/ ./
RUN CGO_ENABLED=0 go build -mod=readonly -trimpath -o /worker ./cmd/worker

FROM ${RUNTIME_IMAGE}
COPY --from=build /worker /usr/local/bin/worker
COPY contracts /contracts
ENV EVENT_SCHEMA=/contracts/schemas/event.json
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/worker"]
