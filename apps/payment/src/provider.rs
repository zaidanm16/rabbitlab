use crate::model::Outcome;
use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use std::time::Duration;
use uuid::Uuid;

#[derive(Clone, Deserialize, Serialize)]
pub struct Charge {
    pub amount: i64,
    pub mode: String,
}

#[derive(Deserialize, Serialize)]
pub struct ResultRecord {
    pub reference: Uuid,
    pub amount: i64,
    pub outcome: Outcome,
}

pub fn routes(db: PgPool) -> Router {
    Router::new()
        .route("/internal/charges/{id}", post(charge).get(get_charge))
        .route("/healthz", get(|| async { StatusCode::OK }))
        .route("/readyz", get(ready))
        .layer(axum::extract::DefaultBodyLimit::max(4096))
        .with_state(db)
}

async fn ready(State(db): State<PgPool>) -> StatusCode {
    match sqlx::query("SELECT 1 FROM provider_results LIMIT 0")
        .execute(&db)
        .await
    {
        Ok(_) => StatusCode::OK,
        Err(_) => StatusCode::SERVICE_UNAVAILABLE,
    }
}

async fn find(db: &PgPool, id: Uuid) -> Result<Option<ResultRecord>, sqlx::Error> {
    let record: Option<(i64, String)> =
        sqlx::query_as("SELECT amount,status FROM provider_results WHERE reference=$1")
            .bind(id)
            .fetch_optional(db)
            .await?;
    Ok(record.map(|(amount, status)| ResultRecord {
        reference: id,
        amount,
        outcome: if status == "captured" {
            Outcome::Captured
        } else {
            Outcome::Declined
        },
    }))
}

async fn get_charge(State(db): State<PgPool>, Path(id): Path<Uuid>) -> Response {
    match find(&db, id).await {
        Ok(Some(record)) => Json(record).into_response(),
        Ok(None) => StatusCode::NOT_FOUND.into_response(),
        Err(_) => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}

async fn charge(
    State(db): State<PgPool>,
    Path(id): Path<Uuid>,
    Json(payload): Json<Charge>,
) -> Response {
    if !(1..=10_000_000_000).contains(&payload.amount) {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let status = match payload.mode.as_str() {
        "decline" => "declined",
        "success" | "slow" | "drop" | "notification-delay" | "unavailable" => "captured",
        _ => return StatusCode::BAD_REQUEST.into_response(),
    };
    match find(&db, id).await {
        Ok(Some(record)) if record.amount == payload.amount => return Json(record).into_response(),
        Ok(Some(_)) => return StatusCode::CONFLICT.into_response(),
        Err(_) => return StatusCode::SERVICE_UNAVAILABLE.into_response(),
        Ok(None) => {}
    }
    if payload.mode == "unavailable" {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    if payload.mode == "slow" {
        tokio::time::sleep(Duration::from_secs(4)).await;
    }
    let result=sqlx::query("INSERT INTO provider_results(reference,amount,status) VALUES($1,$2,$3) ON CONFLICT DO NOTHING")
        .bind(id).bind(payload.amount).bind(status).execute(&db).await;
    let Ok(inserted) = result else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    if payload.mode == "drop" && inserted.rows_affected() == 1 {
        // Reset the response body after committing the durable outcome.
        let stream = futures_util::stream::once(async {
            Err::<axum::body::Bytes, _>(std::io::Error::new(
                std::io::ErrorKind::ConnectionReset,
                "simulated response loss",
            ))
        });
        return Response::new(axum::body::Body::from_stream(stream));
    }
    match find(&db, id).await {
        Ok(Some(record)) if record.amount == payload.amount => Json(record).into_response(),
        Ok(Some(_)) => StatusCode::CONFLICT.into_response(),
        _ => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}
