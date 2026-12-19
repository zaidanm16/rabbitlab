use axum::{
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use sqlx::PgPool;

pub fn serve(db: PgPool, role: &str) {
    let Ok(port) = std::env::var("METRICS_PORT") else {
        return;
    };
    let payment = role == "payment";
    tokio::spawn(async move {
        let Ok(listener) = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}")).await else {
            return;
        };
        let router = Router::new()
            .route("/metrics", get(handler))
            .with_state((db, payment));
        let _ = axum::serve(listener, router).await;
    });
}

async fn handler(State((db, payment)): State<(PgPool, bool)>) -> Response {
    let mut output = format!("rabbitlab_db_pool_connections {}\n", db.size());
    if payment {
        let result:Result<(i64,f64),sqlx::Error>=sqlx::query_as(
             "SELECT count(*),COALESCE(extract(epoch FROM now()-min(created_at)),0)::float8 FROM outbox WHERE sent_at IS NULL").fetch_one(&db).await;
        let Ok((pending, oldest)) = result else {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        };
        output += &format!(
            "rabbitlab_outbox_pending {pending}\nrabbitlab_outbox_oldest_seconds {oldest}\n"
        );
        let intents: Result<Vec<(String, i64)>, sqlx::Error> =
            sqlx::query_as("SELECT status,count(*) FROM intents GROUP BY status")
                .fetch_all(&db)
                .await;
        let Ok(intents) = intents else {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        };
        for (status, count) in intents {
            output += &format!("rabbitlab_payment_intents{{status=\"{status}\"}} {count}\n");
        }
    }
    output.into_response()
}
