use crate::model::Event;
use chrono::Utc;
use serde_json::json;
use std::sync::OnceLock;
use tokio::sync::mpsc::{self, Sender};
use uuid::Uuid;

static SENDER: OnceLock<Option<Sender<serde_json::Value>>> = OnceLock::new();

pub fn span(cause: &mut Event) -> impl FnOnce(bool) + use<> {
    let prior = cause.traceparent.clone();
    let trace = prior
        .as_ref()
        .and_then(|x| x.get(3..35))
        .map(str::to_owned)
        .unwrap_or_else(|| Uuid::new_v4().simple().to_string());
    let parent = prior
        .as_ref()
        .and_then(|x| x.get(36..52))
        .map(str::to_owned);
    let id = Uuid::new_v4().simple().to_string()[..16].to_owned();
    cause.traceparent = Some(format!("00-{trace}-{id}-01"));
    let started = now();
    let order = cause.subject;
    move |failed| {
        if let Some(queue) = SENDER.get_or_init(exporter) {
            let mut value = json!({"traceId":trace,"spanId":id,"kind":1,"name":"payment.reconcile",
                "startTimeUnixNano":started,"endTimeUnixNano":now(),"status":{"code":if failed {2}else{1}},
                "attributes":[{"key":"order_id","value":{"stringValue":order}}]});
            if let Some(parent) = parent {
                value["parentSpanId"] = json!(parent);
            }
            let _ = queue.try_send(value);
        }
    }
}
fn now() -> String {
    Utc::now()
        .timestamp_nanos_opt()
        .unwrap_or_default()
        .to_string()
}
fn exporter() -> Option<Sender<serde_json::Value>> {
    let endpoint = std::env::var("OTEL_EXPORTER_OTLP_ENDPOINT").ok()?;
    let (sender, mut queue) = mpsc::channel(128);
    tokio::spawn(async move {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(2))
            .build()
            .expect("OTLP client");
        while let Some(span) = queue.recv().await {
            let mut spans = vec![span];
            while spans.len() < 32 {
                match queue.try_recv() {
                    Ok(span) => spans.push(span),
                    Err(_) => break,
                }
            }
            let _=client.post(format!("{endpoint}/v1/traces")).json(&json!({"resourceSpans":[{
                "resource":{"attributes":[{"key":"service.name","value":{"stringValue":"payment"}}]},
                "scopeSpans":[{"scope":{"name":"rabbitlab.rust"},"spans":spans}]}]})).send().await;
        }
    });
    Some(sender)
}
