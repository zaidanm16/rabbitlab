use chrono::{SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Event {
    pub specversion: String,
    pub id: Uuid,
    pub source: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub subject: Uuid,
    pub time: String,
    pub datacontenttype: String,
    pub data: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub causationid: Option<Uuid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub traceparent: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tracestate: Option<String>,
}

impl Event {
    pub fn payment(kind: &str, input: &Self, reference: Uuid) -> Self {
        Self {
            specversion: "1.0".into(),
            id: Uuid::new_v4(),
            source: "/rabbitlab/payment".into(),
            kind: kind.into(),
            subject: input.subject,
            time: Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true),
            datacontenttype: "application/json".into(),
            data: json!({"reference":reference}),
            causationid: Some(input.id),
            traceparent: input.traceparent.clone(),
            tracestate: input.tracestate.clone(),
        }
    }
}

pub fn schema() -> jsonschema::JSONSchema {
    let raw: Value = serde_json::from_str(include_str!("../../../contracts/schemas/event.json"))
        .expect("event schema JSON");
    jsonschema::JSONSchema::options()
        .with_draft(jsonschema::Draft::Draft7)
        .should_validate_formats(true)
        .compile(&raw)
        .expect("event schema")
}

pub fn decode(contract: &jsonschema::JSONSchema, bytes: &[u8]) -> Option<Event> {
    if bytes.len() > 65_536 {
        return None;
    }
    let value: Value = serde_json::from_slice(bytes).ok()?;
    if !contract.is_valid(&value) {
        return None;
    }
    serde_json::from_value(value).ok()
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Outcome {
    Captured,
    Declined,
}
impl Outcome {
    pub fn status(self) -> &'static str {
        match self {
            Self::Captured => "CAPTURED",
            Self::Declined => "DECLINED",
        }
    }
    pub fn event(self) -> &'static str {
        match self {
            Self::Captured => "payment.captured.v1",
            Self::Declined => "payment.declined.v1",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn golden_contract() {
        let schema = schema();
        for fixture in [
            include_bytes!("../../../contracts/fixtures/order-created.json").as_slice(),
            include_bytes!("../../../contracts/fixtures/order-created-additive.json").as_slice(),
        ] {
            assert_eq!(decode(&schema, fixture).unwrap().kind, "order.created.v1");
        }
        assert!(decode(
            &schema,
            include_bytes!("../../../contracts/fixtures/order-created-invalid.json")
        )
        .is_none());
        assert!(decode(&schema, &vec![b' '; 65_537]).is_none());
    }
}
