use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};

use super::read::origin;

pub async fn robots_txt(headers: HeaderMap) -> impl IntoResponse {
    let sitemap = origin(&headers)
        .map(|origin| format!("\nSitemap: {origin}/sitemap.xml\n"))
        .unwrap_or_default();
    (
        [(header::CONTENT_TYPE, "text/plain; charset=utf-8")],
        format!("User-agent: *\nDisallow:\n{sitemap}"),
    )
}

pub async fn sitemap_xml(headers: HeaderMap) -> Response {
    let Some(origin) = origin(&headers) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let body = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n  \
         <url><loc>{origin}/</loc></url>\n\
         </urlset>\n"
    );
    (
        [(header::CONTENT_TYPE, "application/xml; charset=utf-8")],
        body,
    )
        .into_response()
}
