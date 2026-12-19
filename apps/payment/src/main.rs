mod metrics;
mod model;
mod provider;
mod reconcile;
mod telemetry;
mod transport;

use axum::{extract::State, http::StatusCode, routing::get, Router};
use sqlx::{postgres::PgPoolOptions, PgPool};
use std::{env, time::Duration};

#[derive(Debug, thiserror::Error)]
enum Error {
    #[error("database operation failed")]
    Db(#[from] sqlx::Error),
    #[error("AMQP operation failed")]
    Amqp(#[from] lapin::Error),
    #[error("event encoding failed")]
    Json(#[from] serde_json::Error),
    #[error("invalid event contract")]
    Contract,
    #[error("AMQP publish failed or was returned")]
    Publish,
    #[error("operation timed out")]
    Timeout(#[from] tokio::time::error::Elapsed),
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt().json().init();
    if env::var("ROLE").as_deref() == Ok("benchmark") {
        let url = env::var("LAB_BENCH_URL").expect("LAB_BENCH_URL");
        assert!(url.starts_with("amqps://"), "benchmark requires AMQPS");
        let count = env::var("LAB_BENCH_COUNT")
            .expect("LAB_BENCH_COUNT")
            .parse::<usize>()
            .expect("integer count");
        assert!((101..=100000).contains(&count), "invalid benchmark count");
        transport::benchmark(&url, count)
            .await
            .expect("benchmark failed");
        return;
    }
    let db = PgPoolOptions::new()
        .max_connections(5)
        .acquire_timeout(Duration::from_secs(3))
        .after_connect(|conn, _| {
            Box::pin(async move {
                for statement in [
                    "SET statement_timeout='5s'",
                    "SET lock_timeout='2s'",
                    "SET idle_in_transaction_session_timeout='8s'",
                ] {
                    sqlx::query(statement).execute(&mut *conn).await?;
                }
                Ok(())
            })
        })
        .connect_lazy(&env::var("DATABASE_URL").expect("DATABASE_URL"))
        .unwrap_or_else(|_| panic!("invalid DATABASE_URL"));
    metrics::serve(db.clone(), &env::var("ROLE").unwrap_or_default());
    let router = match env::var("ROLE").as_deref() {
        Ok("provider") => provider::routes(db),
        Ok("payment") => {
            let amqp = env::var("AMQP_URL").expect("AMQP_URL");
            assert!(
                amqp.starts_with("amqps://")
                    || (amqp.starts_with("amqp://") && env::var("LAB_LOCAL").as_deref() == Ok("1")),
                "AMQPS required"
            );
            let base = env::var("PROVIDER_URL").expect("PROVIDER_URL");
            tokio::spawn(transport::consume(db.clone(), amqp.clone()));
            let publisher = env::var("AMQP_PUBLISH_URL").unwrap_or(amqp);
            assert!(
                publisher.starts_with("amqps://")
                    || (publisher.starts_with("amqp://")
                        && env::var("LAB_LOCAL").as_deref() == Ok("1")),
                "AMQPS required"
            );
            tokio::spawn(transport::relay(db.clone(), publisher));
            tokio::spawn(reconcile::run(db.clone(), base));
            Router::new()
                .route("/healthz", get(|| async { StatusCode::OK }))
                .route(
                    "/readyz",
                    get(|State(pool): State<PgPool>| async move {
                        if sqlx::query("SELECT 1 FROM intents LIMIT 0")
                            .execute(&pool)
                            .await
                            .is_ok()
                        {
                            StatusCode::OK
                        } else {
                            StatusCode::SERVICE_UNAVAILABLE
                        }
                    }),
                )
                .with_state(db)
        }
        _ => panic!("invalid ROLE"),
    };
    let listener = tokio::net::TcpListener::bind(format!(
        "{}:{}",
        env::var("HTTP_HOST").unwrap_or_else(|_| "0.0.0.0".into()),
        env::var("PORT").unwrap_or_else(|_| "8080".into())
    ))
    .await
    .expect("bind HTTP");
    axum::serve(listener, router)
        .with_graceful_shutdown(async {
            #[cfg(unix)]
            {
                let mut term =
                    tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
                        .expect("SIGTERM");
                tokio::select! { _=term.recv()=>{}, _=tokio::signal::ctrl_c()=>{} }
            }
            #[cfg(not(unix))]
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
        .expect("serve HTTP");
}
