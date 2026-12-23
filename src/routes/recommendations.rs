use axum::Json;
use axum::extract::{Query, State};
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use crate::AppState;
use crate::error::Result;
use crate::models::{Comic, ComicWithTags};

const AUTHOR_WEIGHT: f64 = 4.0;
const KEYWORD_WEIGHT: f64 = 0.5;
const ESPANOL_TAG: &str = "en-espanol";

#[derive(Deserialize)]
pub struct RecommendationsQuery {
    pub selected: Option<String>,
    pub limit: Option<usize>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recommendation {
    #[serde(flatten)]
    pub comic: ComicWithTags,
    pub because_of: String,
}

pub async fn get_recommendations(
    State(state): State<Arc<AppState>>,
    Query(query): Query<RecommendationsQuery>,
) -> Result<Json<Vec<Recommendation>>> {
    let selected: Vec<&str> = query
        .selected
        .as_deref()
        .unwrap_or("")
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();

    Ok(Json(recommend(
        &state.comics,
        &state.tags,
        &selected,
        query.limit.unwrap_or(10),
    )))
}

struct Traits<'a> {
    author: Option<&'a str>,
    tags: HashSet<&'a str>,
    keywords: HashSet<String>,
}

impl<'a> Traits<'a> {
    fn of(comic: &'a Comic, tags: &'a HashMap<String, Vec<String>>) -> Self {
        Self {
            author: comic.author.as_deref(),
            tags: tags
                .get(&comic.endpoint)
                .into_iter()
                .flatten()
                .map(String::as_str)
                .collect(),
            keywords: comic.keywords.iter().map(|k| k.to_lowercase()).collect(),
        }
    }

    fn similarity(&self, other: &Self, rarity: &Rarity) -> f64 {
        let tags: f64 = self
            .tags
            .intersection(&other.tags)
            .map(|t| rarity.tag(t))
            .sum();
        let keywords: f64 = self
            .keywords
            .intersection(&other.keywords)
            .map(|k| rarity.keyword(k))
            .sum();
        let same_author = self.author.is_some() && self.author == other.author;
        tags + KEYWORD_WEIGHT * keywords + if same_author { AUTHOR_WEIGHT } else { 0.0 }
    }
}

struct Rarity<'a> {
    total: f64,
    tags: HashMap<&'a str, usize>,
    keywords: HashMap<&'a str, usize>,
}

impl<'a> Rarity<'a> {
    fn new<'t: 'a>(traits: &'a [Traits<'t>]) -> Self {
        let mut tags = HashMap::new();
        let mut keywords = HashMap::new();
        for t in traits {
            for tag in &t.tags {
                *tags.entry(*tag).or_insert(0) += 1;
            }
            for keyword in &t.keywords {
                *keywords.entry(keyword.as_str()).or_insert(0) += 1;
            }
        }
        Self {
            total: traits.len() as f64,
            tags,
            keywords,
        }
    }

    fn weight(&self, count: Option<&usize>) -> f64 {
        count.map_or(0.0, |&n| (self.total / n as f64).ln())
    }

    fn tag(&self, tag: &str) -> f64 {
        self.weight(self.tags.get(tag))
    }

    fn keyword(&self, keyword: &str) -> f64 {
        self.weight(self.keywords.get(keyword))
    }
}

fn recommend(
    comics: &[Comic],
    tags: &HashMap<String, Vec<String>>,
    selected: &[&str],
    limit: usize,
) -> Vec<Recommendation> {
    let traits: Vec<Traits> = comics.iter().map(|c| Traits::of(c, tags)).collect();
    let rarity = Rarity::new(&traits);

    let mut seen = HashSet::new();
    let picks: Vec<usize> = selected
        .iter()
        .filter(|ep| seen.insert(**ep))
        .filter_map(|ep| comics.iter().position(|c| c.endpoint == *ep))
        .collect();
    let has_espanol = picks.iter().any(|&p| traits[p].tags.contains(ESPANOL_TAG));

    let mut matches: Vec<Vec<(f64, usize)>> = vec![Vec::new(); picks.len()];
    for (i, comic) in comics.iter().enumerate() {
        if !comic.available
            || seen.contains(comic.endpoint.as_str())
            || (!has_espanol && traits[i].tags.contains(ESPANOL_TAG))
        {
            continue;
        }
        let mut best = (0.0, 0);
        for (slot, &p) in picks.iter().enumerate() {
            let score = traits[i].similarity(&traits[p], &rarity);
            if score > best.0 {
                best = (score, slot);
            }
        }
        if best.0 > 0.0 {
            matches[best.1].push((best.0, i));
        }
    }

    let mut ranked: Vec<(usize, f64, usize, usize)> = Vec::new();
    for (slot, group) in matches.iter_mut().enumerate() {
        group.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(Ordering::Equal));
        ranked.extend(
            group
                .iter()
                .enumerate()
                .map(|(turn, &(score, i))| (turn, score, slot, i)),
        );
    }
    ranked.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then(b.1.partial_cmp(&a.1).unwrap_or(Ordering::Equal))
    });

    ranked
        .into_iter()
        .take(limit)
        .map(|(_, _, slot, i)| Recommendation {
            comic: ComicWithTags {
                comic: comics[i].clone(),
                tags: tags.get(&comics[i].endpoint).cloned().unwrap_or_default(),
            },
            because_of: comics[picks[slot]].endpoint.clone(),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn comic(endpoint: &str, author: &str) -> Comic {
        Comic {
            endpoint: endpoint.to_string(),
            title: endpoint.to_string(),
            author: Some(author.to_string()),
            available: true,
            start_date: None,
            source: "test".to_string(),
            keywords: vec![],
        }
    }

    fn catalog(entries: &[(&str, &[&str])]) -> (Vec<Comic>, HashMap<String, Vec<String>>) {
        let comics = entries.iter().map(|(ep, _)| comic(ep, ep)).collect();
        let tags = entries
            .iter()
            .map(|(ep, tags)| (ep.to_string(), tags.iter().map(|t| t.to_string()).collect()))
            .collect();
        (comics, tags)
    }

    fn pairs(recs: &[Recommendation]) -> Vec<(&str, &str)> {
        recs.iter()
            .map(|r| (r.comic.comic.endpoint.as_str(), r.because_of.as_str()))
            .collect()
    }

    #[test]
    fn rare_tags_outrank_common_ones() {
        let (comics, tags) = catalog(&[
            ("picked", &["humor", "classic", "science"]),
            ("a", &["humor", "classic"]),
            ("b", &["humor", "classic"]),
            ("c", &["humor", "classic"]),
            ("lab", &["humor", "science"]),
            ("other", &["humor"]),
        ]);
        let recs = recommend(&comics, &tags, &["picked"], 1);
        assert_eq!(pairs(&recs), [("lab", "picked")]);
    }

    #[test]
    fn takes_turns_between_selected_comics() {
        let (comics, tags) = catalog(&[
            ("cat", &["animals"]),
            ("lab", &["science"]),
            ("dog", &["animals"]),
            ("bird", &["animals"]),
            ("fish", &["animals"]),
            ("atom", &["science"]),
        ]);
        let recs = recommend(&comics, &tags, &["cat", "lab"], 2);
        let mut got = pairs(&recs);
        got.sort();
        assert_eq!(got, [("atom", "lab"), ("dog", "cat")]);
    }

    #[test]
    fn skips_selected_unavailable_and_untranslated_comics() {
        let (mut comics, tags) = catalog(&[
            ("cat", &["animals"]),
            ("gone", &["animals"]),
            ("gato", &["animals", ESPANOL_TAG]),
            ("dog", &["animals"]),
            ("filler", &["office"]),
        ]);
        comics[1].available = false;
        let recs = recommend(&comics, &tags, &["cat", "cat", "unknown"], 10);
        assert_eq!(pairs(&recs), [("dog", "cat")]);
    }

    #[test]
    fn nothing_selected_recommends_nothing() {
        let (comics, tags) = catalog(&[("cat", &["animals"]), ("dog", &["animals"])]);
        assert!(recommend(&comics, &tags, &[], 10).is_empty());
    }
}
