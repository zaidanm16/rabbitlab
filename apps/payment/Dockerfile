ARG RUST_IMAGE=rust:1.96-bookworm@sha256:d99f7b31f49909348dc59b51f3c95d1efded1701ffb222f095aaab7de3c4abd8
ARG RUNTIME_IMAGE=debian:bookworm-slim@sha256:89752e4ca018819124905ecbc6990f385c0e2aab3b7cf7ccb104d7ad3fc5ab5b
FROM ${RUST_IMAGE} AS build
WORKDIR /project
COPY contracts ./contracts
COPY apps/payment ./apps/payment
RUN cargo build --release --locked --manifest-path apps/payment/Cargo.toml

FROM ${RUNTIME_IMAGE}
RUN apt-get update && apt-get install --no-install-recommends -y ca-certificates libssl3 && apt-get clean
COPY --from=build /project/apps/payment/target/release/rabbitlab-payment /usr/local/bin/worker
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/worker"]
