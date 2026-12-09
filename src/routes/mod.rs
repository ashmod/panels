pub mod comics;
pub mod proxy;
pub mod read;
pub mod recommendations;
pub mod seo;
pub mod strips;

use axum::Router;
use axum::http::{HeaderName, HeaderValue, header};
use axum::routing::{get, get_service};
use std::sync::Arc;
use tower_http::cors::CorsLayer;
use tower_http::services::{ServeDir, ServeFile};
use tower_http::set_header::SetResponseHeaderLayer;
use tower_http::trace::TraceLayer;

use crate::AppState;

pub fn build_router(state: Arc<AppState>) -> Router {
    let badges_dir = format!("{}/badges", state.config.data_dir);

    Router::new()
        .route("/api/health", get(health))
        .route("/api/comics", get(comics::list_comics))
        .route(
            "/api/recommendations",
            get(recommendations::get_recommendations),
        )
        .route("/api/comics/{endpoint}/{date}", get(strips::get_strip))
        .route(
            "/api/comics/{endpoint}/{date}/image",
            get(proxy::proxy_image).layer(noindex()),
        )
        .nest_service("/api/badges", ServeDir::new(badges_dir))
        .route_service("/feed", ServeFile::new("web/index.html"))
        .route_service("/", ServeFile::new(read::INDEX_HTML))
        .route(
            "/favorites",
            get_service(ServeFile::new(read::INDEX_HTML)).layer(noindex()),
        )
        .route("/read/{endpoint}/{date}", get(read::legacy_reader_link))
        .route(
            "/strip/{endpoint}/{date}",
            get(read::strip_page).layer(noindex()),
        )
        .route("/robots.txt", get(seo::robots_txt))
        .route("/sitemap.xml", get(seo::sitemap_xml))
        .fallback_service(ServeDir::new("web").not_found_service(ServeFile::new(read::INDEX_HTML)))
        // The page's ES modules import each other, so a browser mixing a freshly fetched module
        // with a heuristically cached one breaks the app outright after an update.
        .layer(SetResponseHeaderLayer::if_not_present(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-cache"),
        ))
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

fn noindex() -> SetResponseHeaderLayer<HeaderValue> {
    SetResponseHeaderLayer::overriding(
        HeaderName::from_static("x-robots-tag"),
        HeaderValue::from_static("noindex"),
    )
}

async fn health() -> axum::Json<serde_json::Value> {
    axum::Json(serde_json::json!({ "status": "ok" }))
}
