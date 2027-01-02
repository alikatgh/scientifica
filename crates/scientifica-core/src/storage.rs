// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Local-First SQLite WAL + FTS5 Store for Scientifica Desktop, CLI, and Native Bindings.

use crate::citations::Publication;
use crate::integrity::{LabEntry, PrismaDecision, RebuttalItem, ScreeningRecord};
use rusqlite::{params, Connection, Result as SqlResult};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfHighlight {
    pub id: String,
    pub publication_id: String,
    pub page_index: usize,
    pub color: String, // "amber" | "sage" | "slate" | "ochre" | "rose"
    pub quote: String,
    pub note: String,
    pub created_at: String,
}

pub struct ScientificaStore {
    conn: Connection,
}

impl ScientificaStore {
    pub fn open_file(path: &Path) -> SqlResult<Self> {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open(path)?;
        let store = Self { conn };
        store.init_schema()?;
        Ok(store)
    }

    pub fn open_in_memory() -> SqlResult<Self> {
        let conn = Connection::open_in_memory()?;
        let store = Self { conn };
        store.init_schema()?;
        Ok(store)
    }

    fn init_schema(&self) -> SqlResult<()> {
        self.conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA busy_timeout = 15000;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS app_meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS publications (
                id TEXT PRIMARY KEY,
                citekey TEXT NOT NULL,
                title TEXT NOT NULL,
                authors_json TEXT NOT NULL,
                year INTEGER NOT NULL,
                venue TEXT NOT NULL,
                volume TEXT NOT NULL DEFAULT '',
                pages TEXT NOT NULL DEFAULT '',
                doi TEXT NOT NULL DEFAULT '',
                arxiv_id TEXT NOT NULL DEFAULT '',
                abstract_text TEXT NOT NULL DEFAULT '',
                notes TEXT NOT NULL DEFAULT '',
                tags_json TEXT NOT NULL DEFAULT '[]',
                pdf_path TEXT,
                is_favorite INTEGER NOT NULL DEFAULT 0,
                in_reading_queue INTEGER NOT NULL DEFAULT 0,
                is_retracted INTEGER NOT NULL DEFAULT 0,
                added_at TEXT NOT NULL
            );

            CREATE VIRTUAL TABLE IF NOT EXISTS publications_fts USING fts5(
                id UNINDEXED,
                title,
                authors,
                abstract_text,
                notes,
                tags
            );

            CREATE TABLE IF NOT EXISTS pdf_highlights (
                id TEXT PRIMARY KEY,
                publication_id TEXT NOT NULL,
                page_index INTEGER NOT NULL,
                color TEXT NOT NULL,
                quote TEXT NOT NULL,
                note TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS prisma_records (
                id TEXT PRIMARY KEY,
                publication_id TEXT NOT NULL,
                title TEXT NOT NULL,
                stage TEXT NOT NULL,
                reviewer_a TEXT NOT NULL,
                reviewer_b TEXT NOT NULL,
                exclusion_reason TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS lab_entries (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                hypothesis TEXT NOT NULL,
                protocol TEXT NOT NULL,
                observations TEXT NOT NULL,
                parameters_json TEXT NOT NULL,
                status TEXT NOT NULL,
                sealed_sha256 TEXT,
                sealed_at TEXT,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS rebuttal_items (
                id TEXT PRIMARY KEY,
                reviewer_code TEXT NOT NULL,
                severity TEXT NOT NULL,
                status TEXT NOT NULL,
                comment TEXT NOT NULL,
                response TEXT NOT NULL,
                citekeys_json TEXT NOT NULL
            );
            ",
        )?;
        Ok(())
    }

    pub fn upsert_publication(&self, p: &Publication) -> SqlResult<()> {
        let authors_json = serde_json::to_string(&p.authors).unwrap_or_else(|_| "[]".into());
        let tags_json = serde_json::to_string(&p.tags).unwrap_or_else(|_| "[]".into());
        self.conn.execute_batch("BEGIN IMMEDIATE")?;
        let res = (|| -> SqlResult<()> {
            self.conn.execute(
                "INSERT OR REPLACE INTO publications
                 (id, citekey, title, authors_json, year, venue, volume, pages, doi, arxiv_id,
                  abstract_text, notes, tags_json, pdf_path, is_favorite, in_reading_queue, is_retracted, added_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18)",
                params![
                    p.id,
                    p.citekey,
                    p.title,
                    authors_json,
                    p.year,
                    p.venue,
                    p.volume,
                    p.pages,
                    p.doi,
                    p.arxiv_id,
                    p.abstract_text,
                    p.notes,
                    tags_json,
                    p.pdf_path,
                    p.is_favorite as i32,
                    p.in_reading_queue as i32,
                    p.is_retracted as i32,
                    p.added_at,
                ],
            )?;
            self.conn.execute("DELETE FROM publications_fts WHERE id = ?1", params![p.id])?;
            self.conn.execute(
                "INSERT INTO publications_fts (id, title, authors, abstract_text, notes, tags)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    p.id,
                    p.title,
                    p.authors.join(" "),
                    p.abstract_text,
                    p.notes,
                    p.tags.join(" "),
                ],
            )?;
            Ok(())
        })();
        match res {
            Ok(()) => self.conn.execute_batch("COMMIT"),
            Err(e) => {
                let _ = self.conn.execute_batch("ROLLBACK");
                Err(e)
            }
        }
    }

    pub fn get_publication(&self, id: &str) -> SqlResult<Option<Publication>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, citekey, title, authors_json, year, venue, volume, pages, doi, arxiv_id,
                    abstract_text, notes, tags_json, pdf_path, is_favorite, in_reading_queue, is_retracted, added_at
             FROM publications WHERE id = ?1",
        )?;
        let mut rows = stmt.query_map(params![id], row_to_pub)?;
        match rows.next() {
            Some(r) => Ok(Some(r?)),
            None => Ok(None),
        }
    }

    pub fn delete_publication(&self, id: &str) -> SqlResult<()> {
        self.conn.execute_batch("BEGIN IMMEDIATE")?;
        let res = (|| -> SqlResult<()> {
            self.conn.execute("DELETE FROM publications WHERE id = ?1", params![id])?;
            self.conn.execute("DELETE FROM publications_fts WHERE id = ?1", params![id])?;
            self.conn.execute("DELETE FROM pdf_highlights WHERE publication_id = ?1", params![id])?;
            self.conn.execute("DELETE FROM prisma_records WHERE publication_id = ?1", params![id])?;
            Ok(())
        })();
        match res {
            Ok(()) => self.conn.execute_batch("COMMIT"),
            Err(e) => {
                let _ = self.conn.execute_batch("ROLLBACK");
                Err(e)
            }
        }
    }

    pub fn attach_pdf(&self, publication_id: &str, pdf_path: &str) -> SqlResult<usize> {
        self.conn.execute(
            "UPDATE publications SET pdf_path = ?1 WHERE id = ?2",
            params![pdf_path, publication_id],
        )
    }

    pub fn delete_highlight(&self, id: &str) -> SqlResult<()> {
        self.conn.execute("DELETE FROM pdf_highlights WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn delete_prisma(&self, id: &str) -> SqlResult<()> {
        self.conn.execute("DELETE FROM prisma_records WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn delete_lab_entry(&self, id: &str) -> SqlResult<()> {
        self.conn.execute("DELETE FROM lab_entries WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn delete_rebuttal(&self, id: &str) -> SqlResult<()> {
        self.conn.execute("DELETE FROM rebuttal_items WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn get_meta(&self, key: &str) -> SqlResult<Option<String>> {
        let mut stmt = self.conn.prepare("SELECT value FROM app_meta WHERE key = ?1")?;
        let mut rows = stmt.query_map(params![key], |r| r.get::<_, String>(0))?;
        match rows.next() {
            Some(v) => Ok(Some(v?)),
            None => Ok(None),
        }
    }

    pub fn set_meta(&self, key: &str, value: &str) -> SqlResult<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO app_meta (key, value) VALUES (?1, ?2)",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn list_publications(&self) -> SqlResult<Vec<Publication>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, citekey, title, authors_json, year, venue, volume, pages, doi, arxiv_id,
                    abstract_text, notes, tags_json, pdf_path, is_favorite, in_reading_queue, is_retracted, added_at
             FROM publications ORDER BY year DESC, title ASC",
        )?;
        let rows = stmt.query_map([], row_to_pub)?;
        rows.collect()
    }

    pub fn search_publications(&self, query: &str) -> SqlResult<Vec<Publication>> {
        let q = query.trim();
        if q.is_empty() {
            return self.list_publications();
        }
        // Split on non-alphanumeric characters to match SQLite FTS5 unicode61 tokenization
        // (so hyphenated scientific terms like "Cryo-EM", "RNA-seq", "COVID-19" match accurately)
        let fts_tokens: Vec<String> = q
            .split(|c: char| !c.is_alphanumeric())
            .filter(|t| !t.is_empty())
            .map(|t| format!("\"{}\"*", t))
            .collect();
        if !fts_tokens.is_empty() {
            let fts_expr = fts_tokens.join(" AND ");
            let mut stmt = self.conn.prepare(
                "SELECT p.id, p.citekey, p.title, p.authors_json, p.year, p.venue, p.volume, p.pages,
                        p.doi, p.arxiv_id, p.abstract_text, p.notes, p.tags_json, p.pdf_path,
                        p.is_favorite, p.in_reading_queue, p.is_retracted, p.added_at
                 FROM publications p
                 INNER JOIN publications_fts f ON p.id = f.id
                 WHERE publications_fts MATCH ?1
                 ORDER BY bm25(publications_fts), p.year DESC",
            )?;
            if let Ok(mapped) = stmt.query_map(params![fts_expr], row_to_pub) {
                let hits: SqlResult<Vec<Publication>> = mapped.collect();
                if let Ok(list) = hits {
                    if !list.is_empty() {
                        return Ok(list);
                    }
                }
            };
        }
        let escaped = q.to_lowercase().replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_");
        let like = format!("%{}%", escaped);
        let mut stmt = self.conn.prepare(
            "SELECT id, citekey, title, authors_json, year, venue, volume, pages, doi, arxiv_id,
                    abstract_text, notes, tags_json, pdf_path, is_favorite, in_reading_queue, is_retracted, added_at
             FROM publications
             WHERE lower(title) LIKE ?1 ESCAPE '\\' OR lower(authors_json) LIKE ?1 ESCAPE '\\'
                OR lower(abstract_text) LIKE ?1 ESCAPE '\\' OR lower(notes) LIKE ?1 ESCAPE '\\'
                OR lower(citekey) LIKE ?1 ESCAPE '\\' OR lower(venue) LIKE ?1 ESCAPE '\\'
                OR lower(doi) LIKE ?1 ESCAPE '\\' OR lower(arxiv_id) LIKE ?1 ESCAPE '\\'
                OR lower(tags_json) LIKE ?1 ESCAPE '\\'
             ORDER BY year DESC, title ASC",
        )?;
        let rows = stmt.query_map(params![like], row_to_pub)?;
        rows.collect()
    }

    pub fn add_highlight(&self, h: &PdfHighlight) -> SqlResult<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO pdf_highlights (id, publication_id, page_index, color, quote, note, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![h.id, h.publication_id, h.page_index as i64, h.color, h.quote, h.note, h.created_at],
        )?;
        Ok(())
    }

    pub fn list_highlights(&self, publication_id: &str) -> SqlResult<Vec<PdfHighlight>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, publication_id, page_index, color, quote, note, created_at
             FROM pdf_highlights WHERE publication_id = ?1 ORDER BY page_index ASC, created_at ASC",
        )?;
        let rows = stmt.query_map(params![publication_id], |r| {
            Ok(PdfHighlight {
                id: r.get(0)?,
                publication_id: r.get(1)?,
                page_index: r.get::<_, i64>(2)? as usize,
                color: r.get(3)?,
                quote: r.get(4)?,
                note: r.get(5)?,
                created_at: r.get(6)?,
            })
        })?;
        rows.collect()
    }

    pub fn upsert_prisma(&self, rec: &ScreeningRecord) -> SqlResult<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO prisma_records (id, publication_id, title, stage, reviewer_a, reviewer_b, exclusion_reason)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                rec.id,
                rec.publication_id,
                rec.title,
                rec.stage,
                rec.reviewer_a.as_str(),
                rec.reviewer_b.as_str(),
                rec.exclusion_reason,
            ],
        )?;
        Ok(())
    }

    pub fn list_prisma(&self) -> SqlResult<Vec<ScreeningRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, publication_id, title, stage, reviewer_a, reviewer_b, exclusion_reason FROM prisma_records",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(ScreeningRecord {
                id: r.get(0)?,
                publication_id: r.get(1)?,
                title: r.get(2)?,
                stage: r.get(3)?,
                reviewer_a: PrismaDecision::from_str(&r.get::<_, String>(4)?),
                reviewer_b: PrismaDecision::from_str(&r.get::<_, String>(5)?),
                exclusion_reason: r.get(6)?,
            })
        })?;
        rows.collect()
    }

    pub fn upsert_lab_entry(&self, e: &LabEntry) -> SqlResult<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO lab_entries
             (id, title, hypothesis, protocol, observations, parameters_json, status, sealed_sha256, sealed_at, updated_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
            params![
                e.id,
                e.title,
                e.hypothesis,
                e.protocol,
                e.observations,
                e.parameters_json,
                e.status,
                e.sealed_sha256,
                e.sealed_at,
                e.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn list_lab_entries(&self) -> SqlResult<Vec<LabEntry>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, hypothesis, protocol, observations, parameters_json, status, sealed_sha256, sealed_at, updated_at
             FROM lab_entries ORDER BY updated_at DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(LabEntry {
                id: r.get(0)?,
                title: r.get(1)?,
                hypothesis: r.get(2)?,
                protocol: r.get(3)?,
                observations: r.get(4)?,
                parameters_json: r.get(5)?,
                status: r.get(6)?,
                sealed_sha256: r.get(7)?,
                sealed_at: r.get(8)?,
                updated_at: r.get(9)?,
            })
        })?;
        rows.collect()
    }

    pub fn upsert_rebuttal(&self, item: &RebuttalItem) -> SqlResult<()> {
        let cites = serde_json::to_string(&item.citekeys).unwrap_or_else(|_| "[]".into());
        self.conn.execute(
            "INSERT OR REPLACE INTO rebuttal_items (id, reviewer_code, severity, status, comment, response, citekeys_json)
             VALUES (?1,?2,?3,?4,?5,?6,?7)",
            params![item.id, item.reviewer_code, item.severity, item.status, item.comment, item.response, cites],
        )?;
        Ok(())
    }

    pub fn list_rebuttals(&self) -> SqlResult<Vec<RebuttalItem>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, reviewer_code, severity, status, comment, response, citekeys_json
             FROM rebuttal_items ORDER BY reviewer_code ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            let cites_raw: String = r.get(6)?;
            Ok(RebuttalItem {
                id: r.get(0)?,
                reviewer_code: r.get(1)?,
                severity: r.get(2)?,
                status: r.get(3)?,
                comment: r.get(4)?,
                response: r.get(5)?,
                citekeys: serde_json::from_str(&cites_raw).unwrap_or_default(),
            })
        })?;
        rows.collect()
    }

    /// Seed realistic starter scientific corpus ONLY once on brand-new database (never re-seeds if user deletes all papers).
    pub fn seed_if_empty(&self) -> SqlResult<()> {
        if self.get_meta("seeded_v1")?.is_some() || !self.list_publications()?.is_empty() {
            return Ok(());
        }
        self.set_meta("seeded_v1", "1")?;
        for p in starter_publications() {
            self.upsert_publication(&p)?;
        }
        for rec in starter_prisma() {
            self.upsert_prisma(&rec)?;
        }
        let mut eln = LabEntry {
            id: "eln-cryo-01".into(),
            title: "Cryo-EM Grid Blotting & Vitreous Ice Optimization".into(),
            hypothesis: "Reducing blot time from 5.0 s to 3.2 s at 4 °C increases thin vitreous ice (<35 nm) yield by >25%.".into(),
            protocol: "Quantifoil R1.2/1.3 Au 300 mesh, glow-discharged 45 s at 15 mA; Vitrobot Mark IV (4 °C, 100% RH, blot force -2).".into(),
            observations: "Measured 74% usable foil holes across 3 replicate grids; mean ice thickness 29.4 ± 4.1 nm by zero-loss energy filter.".into(),
            parameters_json: r#"{"blot_s":3.2,"temp_c":4,"rh_pct":100,"mesh":"Au300"}"#.into(),
            status: "Sealed".into(),
            sealed_sha256: None,
            sealed_at: None,
            updated_at: "2026-12-29T10:15:00Z".into(),
        };
        eln.seal("2026-12-29T10:15:00Z");
        self.upsert_lab_entry(&eln)?;

        self.upsert_rebuttal(&RebuttalItem {
            id: "reb-r1-1".into(),
            reviewer_code: "R1.1".into(),
            severity: "Major".into(),
            status: "Drafted".into(),
            comment: "Please report heterogeneity (I^2, tau^2) alongside pooled random-effects estimates and verify granularity of Table 2 means.".into(),
            response: "We added DerSimonian-Laird heterogeneity statistics (Q = 4.18, I^2 = 52.1%, tau^2 = 0.0114) to Table 2 and verified all integer-scale means via GRIM audit.".into(),
            citekeys: vec!["dersimonian1986".into(), "brown2017grim".into()],
        })?;
        Ok(())
    }
}

fn row_to_pub(r: &rusqlite::Row<'_>) -> SqlResult<Publication> {
    let authors_raw: String = r.get(3)?;
    let tags_raw: String = r.get(12)?;
    Ok(Publication {
        id: r.get(0)?,
        citekey: r.get(1)?,
        title: r.get(2)?,
        authors: serde_json::from_str(&authors_raw).unwrap_or_default(),
        year: r.get(4)?,
        venue: r.get(5)?,
        volume: r.get(6)?,
        pages: r.get(7)?,
        doi: r.get(8)?,
        arxiv_id: r.get(9)?,
        abstract_text: r.get(10)?,
        notes: r.get(11)?,
        tags: serde_json::from_str(&tags_raw).unwrap_or_default(),
        pdf_path: r.get(13)?,
        is_favorite: r.get::<_, i32>(14)? != 0,
        in_reading_queue: r.get::<_, i32>(15)? != 0,
        is_retracted: r.get::<_, i32>(16)? != 0,
        added_at: r.get(17)?,
    })
}

pub fn starter_publications() -> Vec<Publication> {
    vec![
        Publication {
            id: "pub-jumper-2021".into(),
            citekey: "jumper2021alphafold".into(),
            title: "Highly accurate protein structure prediction with AlphaFold".into(),
            authors: vec!["Jumper, J.".into(), "Evans, R.".into(), "Pritzel, A.".into(), "Hassabis, D.".into()],
            year: 2021,
            venue: "Nature".into(),
            volume: "596".into(),
            pages: "583–589".into(),
            doi: "10.1038/s41586-021-03819-2".into(),
            arxiv_id: String::new(),
            abstract_text: "Demonstrates atomic-accuracy protein structure prediction via Evoformer attention over multiple sequence alignments and invariant point attention. Code: https://github.com/google-deepmind/alphafold".into(),
            notes: "Key benchmark for CASP14 median backbone accuracy (0.96 Å r.m.s.d.95).".into(),
            tags: vec!["structural-biology".into(), "deep-learning".into(), "proteins".into()],
            pdf_path: None,
            is_favorite: true,
            in_reading_queue: false,
            is_retracted: false,
            added_at: "2026-12-29".into(),
        },
        Publication {
            id: "pub-page-2021".into(),
            citekey: "page2021prisma".into(),
            title: "The PRISMA 2020 statement: an updated guideline for reporting systematic reviews".into(),
            authors: vec!["Page, M. J.".into(), "McKenzie, J. E.".into(), "Bossuyt, P. M.".into(), "Moher, D.".into()],
            year: 2021,
            venue: "BMJ".into(),
            volume: "372".into(),
            pages: "n71".into(),
            doi: "10.1136/bmj.n71".into(),
            arxiv_id: String::new(),
            abstract_text: "Updated 27-item reporting checklist and flow diagram specification for transparent systematic reviews and meta-analyses.".into(),
            notes: "Reference standard for Scientifica's dual-reviewer screening and SVG flow diagram.".into(),
            tags: vec!["prisma".into(), "systematic-review".into(), "methodology".into()],
            pdf_path: None,
            is_favorite: true,
            in_reading_queue: true,
            is_retracted: false,
            added_at: "2026-12-29".into(),
        },
        Publication {
            id: "pub-vaswani-2017".into(),
            citekey: "vaswani2017attention".into(),
            title: "Attention Is All You Need".into(),
            authors: vec!["Vaswani, A.".into(), "Shazeer, N.".into(), "Parmar, N.".into(), "Uszkoreit, J.".into()],
            year: 2017,
            venue: "NeurIPS".into(),
            volume: "30".into(),
            pages: "5998–6008".into(),
            doi: "10.48550/arXiv.1706.03762".into(),
            arxiv_id: "1706.03762".into(),
            abstract_text: "Introduces the Transformer architecture based solely on multi-head self-attention mechanisms, dispensing with recurrence and convolutions entirely.".into(),
            notes: "Baseline scaling reference for Chinchilla FLOPs and attention KV cache sizing.".into(),
            tags: vec!["machine-learning".into(), "transformers".into()],
            pdf_path: None,
            is_favorite: false,
            in_reading_queue: true,
            is_retracted: false,
            added_at: "2026-12-29".into(),
        },
        Publication {
            id: "pub-brown-2017".into(),
            citekey: "brown2017grim".into(),
            title: "The GRIM Test: A Simple Technique Detects Numerous Anomalies in the Reporting of Results in Psychology".into(),
            authors: vec!["Brown, N. J. L.".into(), "Heathers, J. A. J.".into()],
            year: 2017,
            venue: "Social Psychological and Personality Science".into(),
            volume: "8".into(),
            pages: "363–369".into(),
            doi: "10.1177/1948550616673876".into(),
            arxiv_id: String::new(),
            abstract_text: "Granularity-related inconsistency of means (GRIM) verifies whether reported integer-scale means are mathematically possible for a given sample size N.".into(),
            notes: "Use during peer review before accepting summary tables.".into(),
            tags: vec!["reproducibility".into(), "peer-review".into(), "statistics".into()],
            pdf_path: None,
            is_favorite: false,
            in_reading_queue: false,
            is_retracted: false,
            added_at: "2026-12-29".into(),
        },
    ]
}

pub fn starter_prisma() -> Vec<ScreeningRecord> {
    vec![
        ScreeningRecord {
            id: "pr-1".into(),
            publication_id: "pub-jumper-2021".into(),
            title: "Highly accurate protein structure prediction with AlphaFold".into(),
            stage: "Full-Text".into(),
            reviewer_a: PrismaDecision::Include,
            reviewer_b: PrismaDecision::Include,
            exclusion_reason: String::new(),
        },
        ScreeningRecord {
            id: "pr-2".into(),
            publication_id: "pub-page-2021".into(),
            title: "The PRISMA 2020 statement: an updated guideline".into(),
            stage: "Full-Text".into(),
            reviewer_a: PrismaDecision::Include,
            reviewer_b: PrismaDecision::Include,
            exclusion_reason: String::new(),
        },
        ScreeningRecord {
            id: "pr-3".into(),
            publication_id: "pub-vaswani-2017".into(),
            title: "Attention Is All You Need".into(),
            stage: "Title/Abstract".into(),
            reviewer_a: PrismaDecision::Exclude,
            reviewer_b: PrismaDecision::Exclude,
            exclusion_reason: "Out of clinical domain".into(),
        },
        ScreeningRecord {
            id: "pr-4".into(),
            publication_id: "pub-brown-2017".into(),
            title: "The GRIM Test: Detecting Reporting Anomalies".into(),
            stage: "Title/Abstract".into(),
            reviewer_a: PrismaDecision::Include,
            reviewer_b: PrismaDecision::Pending,
            exclusion_reason: String::new(),
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sqlite_wal_store_crud_and_search_verify() {
        let store = ScientificaStore::open_in_memory().unwrap();
        store.seed_if_empty().unwrap();
        let all = store.list_publications().unwrap();
        assert_eq!(all.len(), 4);
        let hits = store.search_publications("AlphaFold").unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].citekey, "jumper2021alphafold");

        store
            .add_highlight(&PdfHighlight {
                id: "hl-1".into(),
                publication_id: "pub-jumper-2021".into(),
                page_index: 2,
                color: "amber".into(),
                quote: "median backbone accuracy of 0.96 Å r.m.s.d.95".into(),
                note: "Verify CASP14 Table 1".into(),
                created_at: "2026-12-29".into(),
            })
            .unwrap();
        assert_eq!(store.list_highlights("pub-jumper-2021").unwrap().len(), 1);
    }
}
