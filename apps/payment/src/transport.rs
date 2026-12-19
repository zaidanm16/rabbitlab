use crate::{
    model::{decode, schema, Event},
    Error,
};
use futures_util::StreamExt;
use lapin::{
    message::Delivery,
    options::*,
    publisher_confirm::Confirmation,
    types::{AMQPValue, FieldTable},
    BasicProperties, Channel, Connection, ConnectionProperties,
};
use serde_json::{json, Value};
use sqlx::PgPool;
use std::time::Duration;
use uuid::Uuid;

pub async fn consume(db: PgPool, url: String) {
    let contract = schema();
    loop {
        if let Err(err) = consumer(&db, &url, &contract).await {
            tracing::warn!(class=?std::mem::discriminant(&err),"AMQP consumer reconnecting");
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}

async fn open(url: &str) -> Result<Connection, Error> {
    Ok(tokio::time::timeout(
        Duration::from_secs(5),
        Connection::connect(url, ConnectionProperties::default()),
    )
    .await??)
}
async fn consumer(db: &PgPool, url: &str, contract: &jsonschema::JSONSchema) -> Result<(), Error> {
    let conn = open(url).await?;
    let channel = conn.create_channel().await?;
    channel.basic_qos(1, BasicQosOptions::default()).await?;
    let mut stream = channel
        .basic_consume(
            "commerce.payment.v1",
            "",
            BasicConsumeOptions::default(),
            FieldTable::default(),
        )
        .await?;
    while let Some(message) = stream.next().await {
        let message = message?;
        if let Err(error) = handle(db, contract, message).await {
            let _ = conn.close(200, "retry later").await;
            return Err(error);
        }
    }
    Ok(())
}

async fn handle(
    db: &PgPool,
    contract: &jsonschema::JSONSchema,
    message: Delivery,
) -> Result<(), Error> {
    let event = decode(contract, &message.data);
    let event = event.filter(|value| {
        value.kind == "inventory.reserved.v1"
            && message
                .properties
                .message_id()
                .as_ref()
                .is_some_and(|id| id.as_str() == value.id.to_string())
            && message
                .properties
                .correlation_id()
                .as_ref()
                .is_some_and(|id| id.as_str() == value.subject.to_string())
            && (message.exchange.as_str() != "commerce.events"
                || message.routing_key.as_str() == value.kind)
    });
    let attempt = match message
        .properties
        .headers()
        .as_ref()
        .and_then(|h| h.inner().get("attempt"))
    {
        None => Some(0),
        Some(AMQPValue::ShortShortInt(n)) => Some(i32::from(*n)),
        Some(AMQPValue::ShortInt(n)) => Some(i32::from(*n)),
        Some(AMQPValue::LongInt(n)) => Some(*n),
        _ => None,
    }
    .filter(|n| (0..=3).contains(n));
    let (Some(input), Some(attempt)) = (event, attempt) else {
        message
            .nack(BasicNackOptions {
                multiple: false,
                requeue: false,
            })
            .await?;
        return Ok(());
    };
    let cycle = match message
        .properties
        .headers()
        .as_ref()
        .and_then(|header| header.inner().get("cycle"))
    {
        None => Some(Uuid::nil()),
        Some(AMQPValue::LongString(value)) => std::str::from_utf8(value.as_bytes())
            .ok()
            .and_then(|text| Uuid::parse_str(text).ok()),
        _ => None,
    };
    let Some(cycle) = cycle else {
        message
            .nack(BasicNackOptions {
                multiple: false,
                requeue: false,
            })
            .await?;
        return Ok(());
    };
    let body: Value = serde_json::from_slice(&message.data)?;
    if save(db, &input, &body).await.is_err() {
        let mut tx = db.begin().await?;
        let inserted=sqlx::query("INSERT INTO retry_handoff(consumer,source,event_id,attempt,cycle) VALUES('payment',$1,$2,$3,$4) ON CONFLICT DO NOTHING")
            .bind(&input.source).bind(input.id).bind(attempt).bind(cycle).execute(&mut *tx).await?;
        if inserted.rows_affected() == 1 {
            let route = ["retry.5", "retry.30", "retry.120", "dead"][attempt as usize];
            sqlx::query("INSERT INTO outbox(id,exchange,routing,body,headers) VALUES($1,'commerce.payment.control',$2,$3,$4)")
                .bind(Uuid::new_v4()).bind(route).bind(body).bind(json!({"attempt":(attempt+1).min(3),"cycle":cycle})).execute(&mut *tx).await?;
        }
        tx.commit().await?;
    } else if std::env::var("LAB_EXIT_AFTER_COMMIT").as_deref() == Ok("payment") {
        std::process::exit(73);
    }
    message.ack(BasicAckOptions::default()).await?;
    Ok(())
}
async fn save(db: &PgPool, input: &Event, body: &Value) -> Result<(), Error> {
    let mut tx = db.begin().await?;
    let record=sqlx::query("INSERT INTO inbox(consumer,source,event_id) VALUES('payment',$1,$2) ON CONFLICT DO NOTHING")
        .bind(&input.source).bind(input.id).execute(&mut *tx).await?;
    if record.rows_affected() == 1 {
        let amount = input
            .data
            .get("total")
            .and_then(Value::as_i64)
            .ok_or(Error::Contract)?;
        sqlx::query("INSERT INTO intents(order_id,reference,input,amount) VALUES($1,$1,$2,$3) ON CONFLICT DO NOTHING")
            .bind(input.subject).bind(body).bind(amount).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(())
}

#[derive(sqlx::FromRow)]
struct Outbox {
    id: Uuid,
    exchange: String,
    routing: String,
    body: Value,
    headers: Value,
}
pub async fn relay(db: PgPool, url: String) {
    loop {
        if let Err(err) = publish_loop(&db, &url).await {
            tracing::warn!(class=?std::mem::discriminant(&err),"AMQP relay reconnecting");
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}
async fn publish_loop(db: &PgPool, url: &str) -> Result<(), Error> {
    let conn = open(url).await?;
    let channel = conn.create_channel().await?;
    channel
        .confirm_select(ConfirmSelectOptions::default())
        .await?;
    while channel.status().connected() {
        let lease = Uuid::new_v4();
        let row:Option<Outbox>=sqlx::query_as("WITH next AS (SELECT id FROM outbox WHERE sent_at IS NULL AND available_at<=now()
            AND (lease_until IS NULL OR lease_until<now()) ORDER BY available_at,created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
          UPDATE outbox SET lease_until=now()+interval '20 seconds',lease_token=$1,attempts=attempts+1 FROM next
          WHERE outbox.id=next.id RETURNING outbox.id,exchange,routing,body,headers")
            .bind(lease).fetch_optional(db).await?;
        let Some(row) = row else {
            tokio::time::sleep(Duration::from_millis(250)).await;
            continue;
        };
        let published = tokio::time::timeout(Duration::from_secs(5), send(&channel, &row)).await;
        if !matches!(published, Ok(Ok(()))) {
            let _=sqlx::query("UPDATE outbox SET lease_until=NULL,lease_token=NULL,
                 available_at=now()+(LEAST(60,power(2,LEAST(attempts,6)))+random())*interval '1 second' WHERE id=$1 AND lease_token=$2")
                .bind(row.id).bind(lease).execute(db).await;
            let _ = conn.close(200, "publish ambiguous").await;
            return Err(Error::Publish);
        }
        if std::env::var("LAB_EXIT_AFTER_PUBLISH").as_deref() == Ok("payment") {
            std::process::exit(74);
        }
        sqlx::query("UPDATE outbox SET sent_at=clock_timestamp() WHERE id=$1 AND lease_token=$2")
            .bind(row.id)
            .bind(lease)
            .execute(db)
            .await?;
    }
    Ok(())
}
async fn send(channel: &Channel, row: &Outbox) -> Result<(), Error> {
    let event: Event = serde_json::from_value(row.body.clone())?;
    let mut headers = FieldTable::default();
    headers.insert(
        "attempt".into(),
        AMQPValue::LongInt(row.headers["attempt"].as_i64().unwrap_or(0) as i32),
    );
    if let Some(cycle) = row.headers["cycle"].as_str() {
        headers.insert(
            "cycle".into(),
            AMQPValue::LongString(cycle.to_owned().into()),
        );
    }
    headers.insert(
        "outboxId".into(),
        AMQPValue::LongString(row.id.to_string().into()),
    );
    for (key, value) in [
        ("causationid", event.causationid.map(|id| id.to_string())),
        ("traceparent", event.traceparent),
        ("tracestate", event.tracestate),
    ] {
        if let Some(value) = value {
            headers.insert(key.into(), AMQPValue::LongString(value.into()));
        }
    }
    let payload = serde_json::to_vec(&row.body)?;
    let properties = BasicProperties::default()
        .with_content_type("application/cloudevents+json".into())
        .with_delivery_mode(2)
        .with_message_id(event.id.to_string().into())
        .with_correlation_id(event.subject.to_string().into())
        .with_type(event.kind.into())
        .with_headers(headers);
    let confirmed = channel
        .basic_publish(
            &row.exchange,
            &row.routing,
            BasicPublishOptions {
                mandatory: true,
                immediate: false,
            },
            &payload,
            properties,
        )
        .await?
        .await?;
    match confirmed {
        Confirmation::Ack(None) => Ok(()),
        _ => Err(Error::Publish),
    }
}

pub async fn benchmark(url: &str, total: usize) -> Result<(), Error> {
    let conn = open(url).await?;
    let channel = conn.create_channel().await?;
    channel.basic_qos(1, BasicQosOptions::default()).await?;
    let mut stream = channel
        .basic_consume(
            &std::env::var("LAB_BENCH_QUEUE").map_err(|_| Error::Contract)?,
            "benchmark",
            BasicConsumeOptions::default(),
            FieldTable::default(),
        )
        .await?;
    let contract = schema();
    let mut started = std::time::Instant::now();
    let mut samples = Vec::with_capacity(total - 100);
    let mut seen = std::collections::HashSet::with_capacity(total);
    let mut duplicates = 0;
    for n in 0..total {
        let message = stream.next().await.ok_or(Error::Contract)??;
        let from = std::time::Instant::now();
        if n == 100 {
            started = from;
        }
        let event = decode(&contract, &message.data).ok_or(Error::Contract)?;
        if !seen.insert(event.id) {
            duplicates += 1;
        }
        message.ack(BasicAckOptions::default()).await?;
        if n >= 100 {
            samples.push(from.elapsed().as_secs_f64() * 1_000_000.0);
        }
    }
    let seconds = started.elapsed().as_secs_f64();
    samples.sort_by(f64::total_cmp);
    let p = |x: f64| samples[(samples.len() as f64 * x) as usize];
    println!(
        "{}",
        json!({"language":"rust","duplicates":duplicates,"count":samples.len(),"seconds":seconds,"p50":p(0.5),"p95":p(0.95),"p99":p(0.99)})
    );
    channel
        .basic_cancel("benchmark", BasicCancelOptions::default())
        .await?;
    channel.close(200, "benchmark complete").await?;
    conn.close(200, "benchmark complete").await?;
    Ok(())
}
