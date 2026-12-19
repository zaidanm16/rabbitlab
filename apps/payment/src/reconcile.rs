use crate::{
    model::{Event, Outcome},
    provider::{Charge, ResultRecord},
};
use serde_json::Value;
use sqlx::PgPool;
use std::time::Duration;
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Intent {
    order_id: Uuid,
    reference: Uuid,
    amount: i64,
    input: Value,
    status: String,
    attempts: i32,
    expired: bool,
}

pub async fn run(db: PgPool, base: String) {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
        .expect("provider client");
    loop {
        if let Err(error) = step(&db, &client, &base).await {
            tracing::warn!(class=?std::mem::discriminant(&error),"reconciliation deferred");
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

async fn provider(
    client: &reqwest::Client,
    base: &str,
    intent: &Intent,
    cause: &Event,
) -> Option<Outcome> {
    let url = format!("{base}/internal/charges/{}", intent.reference);
    let trace = cause.traceparent.as_deref().unwrap_or_default();
    let mut response = client
        .get(&url)
        .header("traceparent", trace)
        .send()
        .await
        .ok()?;
    if response.status() == reqwest::StatusCode::NOT_FOUND && !intent.expired {
        let mode = cause.data.get("mode")?.as_str()?.to_owned();
        response = client
            .post(&url)
            .header("traceparent", trace)
            .json(&Charge {
                amount: intent.amount,
                mode,
            })
            .send()
            .await
            .ok()?;
    }
    let record = response
        .error_for_status()
        .ok()?
        .json::<ResultRecord>()
        .await
        .ok()?;
    if record.reference == intent.reference && record.amount == intent.amount {
        Some(record.outcome)
    } else {
        None
    }
}

async fn step(db: &PgPool, client: &reqwest::Client, base: &str) -> Result<(), crate::Error> {
    let lease = Uuid::new_v4();
    let intent:Option<Intent>=sqlx::query_as("
      WITH next AS (SELECT order_id FROM intents WHERE status IN ('PENDING','REVIEW','ESCALATED')
        AND due_at<=now() AND (lease_until IS NULL OR lease_until<now())
        ORDER BY due_at LIMIT 1 FOR UPDATE SKIP LOCKED)
      UPDATE intents SET lease_until=now()+interval '25 seconds',lease_token=$1,attempts=attempts+1 FROM next
      WHERE intents.order_id=next.order_id
      RETURNING intents.order_id,reference,amount,input,status,attempts,(created_at<now()-interval '10 minutes') AS expired")
        .bind(lease).fetch_optional(db).await?;
    let Some(intent) = intent else { return Ok(()) };
    let mut cause: Event = serde_json::from_value(intent.input.clone())?;
    let span = crate::telemetry::span(&mut cause);
    let outcome = provider(client, base, &intent, &cause).await;
    span(outcome.is_none());
    let (next, emit, delay) = match outcome {
        Some(result) => (result.status(), Some(result.event()), 0),
        None if intent.expired => ("ESCALATED", None, 60),
        None => (
            "REVIEW",
            (intent.status == "PENDING").then_some("payment.uncertain.v1"),
            5_i32.saturating_mul(intent.attempts).min(60),
        ),
    };
    let mut tx = db.begin().await?;
    let updated=sqlx::query("UPDATE intents SET status=$3,due_at=now()+$4*interval '1 second',lease_until=NULL,lease_token=NULL WHERE order_id=$1 AND lease_token=$2")
        .bind(intent.order_id).bind(lease).bind(next).bind(delay).execute(&mut *tx).await?;
    if updated.rows_affected() == 1 {
        if let Some(kind) = emit {
            let event = Event::payment(kind, &cause, intent.reference);
            sqlx::query(
                "INSERT INTO outbox(id,exchange,routing,body) VALUES($1,'commerce.events',$2,$3)",
            )
            .bind(event.id)
            .bind(kind)
            .bind(serde_json::to_value(event)?)
            .execute(&mut *tx)
            .await?;
        }
        if next == "ESCALATED" && intent.status != "ESCALATED" {
            tracing::error!(order_id=%intent.order_id, "payment requires operator reconciliation");
        }
    }
    tx.commit().await?;
    tracing::info!(order_id=%intent.order_id,attempt=intent.attempts,traceparent=?cause.traceparent,status=next,"payment intent reviewed");
    Ok(())
}
