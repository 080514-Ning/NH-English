from __future__ import annotations

import hashlib
import json
import re
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone
from typing import Any

from .config import DB_PATH, DEFAULT_SETTINGS
from .difficulty_utils import compute_difficulty_profile

CN_TZ = timezone(timedelta(hours=8))


def _now_cn() -> datetime:
    """Unified Asia/Shanghai (UTC+8) naive wall clock across local Windows & UTC cloud servers."""
    return datetime.now(CN_TZ).replace(tzinfo=None)


def sanitize_space(raw: str | None) -> str:
    val = (raw or "").strip()
    if not val:
        return "default"
    cleaned = re.sub(r"[^A-Za-z0-9_\-\u4e00-\u9fff]", "", val)[:40]
    return cleaned or "default"


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    conn = get_conn()
    cur = conn.cursor()

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS passages (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            subtitle TEXT DEFAULT '',
            category TEXT NOT NULL,
            discipline TEXT NOT NULL,
            discipline_label TEXT DEFAULT '',
            difficulty TEXT DEFAULT 'IELTS 6.5-7.5',
            word_count INTEGER DEFAULT 0,
            paragraphs_json TEXT NOT NULL,
            vocab_json TEXT NOT NULL,
            writing_prompt TEXT NOT NULL,
            writing_hint TEXT DEFAULT '',
            sample_rewrite TEXT DEFAULT '',
            source_note TEXT DEFAULT '',
            is_custom INTEGER DEFAULT 0,
            user_space TEXT NOT NULL DEFAULT 'global',
            created_at TEXT NOT NULL
        )
        """
    )

    p_cols = {r["name"] for r in cur.execute("PRAGMA table_info(passages)").fetchall()}
    if "source_note" not in p_cols:
        cur.execute("ALTER TABLE passages ADD COLUMN source_note TEXT DEFAULT ''")
    if "user_space" not in p_cols:
        cur.execute("ALTER TABLE passages ADD COLUMN user_space TEXT NOT NULL DEFAULT 'global'")
        cur.execute("UPDATE passages SET user_space = 'default' WHERE is_custom = 1")
    if "questions_json" not in p_cols:
        cur.execute("ALTER TABLE passages ADD COLUMN questions_json TEXT DEFAULT '[]'")

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS cards (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_space TEXT NOT NULL DEFAULT 'default',
            front TEXT NOT NULL,
            back TEXT NOT NULL,
            phonetic TEXT DEFAULT '',
            context_sentence TEXT DEFAULT '',
            tag TEXT DEFAULT 'Academic',
            passage_id TEXT DEFAULT '',
            ease_factor REAL DEFAULT 2.5,
            interval_days INTEGER DEFAULT 0,
            repetitions INTEGER DEFAULT 0,
            next_review TEXT NOT NULL,
            last_reviewed TEXT DEFAULT '',
            created_at TEXT NOT NULL
        )
        """
    )
    c_cols = {r["name"] for r in cur.execute("PRAGMA table_info(cards)").fetchall()}
    if "user_space" not in c_cols:
        cur.execute("ALTER TABLE cards ADD COLUMN user_space TEXT NOT NULL DEFAULT 'default'")

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS writing_submissions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_space TEXT NOT NULL DEFAULT 'default',
            passage_id TEXT NOT NULL,
            prompt TEXT NOT NULL,
            user_text TEXT NOT NULL,
            feedback_json TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )
    w_cols = {r["name"] for r in cur.execute("PRAGMA table_info(writing_submissions)").fetchall()}
    if "user_space" not in w_cols:
        cur.execute("ALTER TABLE writing_submissions ADD COLUMN user_space TEXT NOT NULL DEFAULT 'default'")

    # Multi-user study_progress (migrate legacy table seamlessly if needed)
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS study_progress_v2 (
            user_space TEXT NOT NULL DEFAULT 'default',
            passage_id TEXT NOT NULL,
            step_listen INTEGER DEFAULT 0,
            step_read INTEGER DEFAULT 0,
            step_write INTEGER DEFAULT 0,
            step_review INTEGER DEFAULT 0,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (user_space, passage_id)
        )
        """
    )
    old_sp = cur.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='study_progress'"
    ).fetchone()
    if old_sp:
        cur.execute(
            """
            INSERT OR IGNORE INTO study_progress_v2
                (user_space, passage_id, step_listen, step_read, step_write, step_review, updated_at)
            SELECT 'default', passage_id, step_listen, step_read, step_write, step_review, updated_at
            FROM study_progress
            """
        )
        cur.execute("DROP TABLE study_progress")

    # Multi-user daily_rhythm (migrate legacy table seamlessly if needed)
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS daily_rhythm_v2 (
            user_space TEXT NOT NULL DEFAULT 'default',
            date_str TEXT NOT NULL,
            minutes_logged INTEGER DEFAULT 0,
            cards_reviewed INTEGER DEFAULT 0,
            passages_touched INTEGER DEFAULT 0,
            note TEXT DEFAULT '',
            PRIMARY KEY (user_space, date_str)
        )
        """
    )
    old_dr = cur.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='daily_rhythm'"
    ).fetchone()
    if old_dr:
        cur.execute(
            """
            INSERT OR IGNORE INTO daily_rhythm_v2
                (user_space, date_str, minutes_logged, cards_reviewed, passages_touched, note)
            SELECT 'default', date_str, minutes_logged, cards_reviewed, passages_touched, note
            FROM daily_rhythm
            """
        )
        cur.execute("DROP TABLE daily_rhythm")

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS expression_cache (
            expr_key TEXT PRIMARY KEY,
            draft_json TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS exam_practice_records (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_space TEXT NOT NULL DEFAULT 'default',
            mode TEXT NOT NULL,              -- ielts_writing | cet6_writing | cet6_translation
            prompt_title TEXT NOT NULL,
            prompt_text TEXT NOT NULL,
            source_zh TEXT DEFAULT '',
            user_text TEXT NOT NULL,
            feedback_json TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS exam_custom_prompts (
            id TEXT PRIMARY KEY,
            user_space TEXT NOT NULL DEFAULT 'default',
            mode TEXT NOT NULL,
            badge TEXT NOT NULL,
            title TEXT NOT NULL,
            prompt TEXT NOT NULL,
            source_zh TEXT DEFAULT '',
            tip TEXT DEFAULT '',
            source_type TEXT NOT NULL DEFAULT 'ai_mock',
            source_url TEXT DEFAULT '',
            created_at TEXT NOT NULL
        )
        """
    )
    ecp_cols = {r["name"] for r in cur.execute("PRAGMA table_info(exam_custom_prompts)").fetchall()}
    if "source_type" not in ecp_cols:
        cur.execute("ALTER TABLE exam_custom_prompts ADD COLUMN source_type TEXT NOT NULL DEFAULT 'ai_mock'")
    if "source_url" not in ecp_cols:
        cur.execute("ALTER TABLE exam_custom_prompts ADD COLUMN source_url TEXT DEFAULT ''")

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS exam_custom_drills (
            id TEXT PRIMARY KEY,
            user_space TEXT NOT NULL DEFAULT 'default',
            exam TEXT NOT NULL,
            skill TEXT NOT NULL,
            year_group TEXT NOT NULL,
            badge TEXT NOT NULL,
            title TEXT NOT NULL,
            voice TEXT NOT NULL DEFAULT 'en-GB-SoniaNeural',
            source_note TEXT DEFAULT '',
            passage_text TEXT NOT NULL,
            questions_json TEXT NOT NULL,
            source_type TEXT NOT NULL DEFAULT 'ai_mock',
            source_url TEXT DEFAULT '',
            created_at TEXT NOT NULL
        )
        """
    )
    ecd_cols = {r["name"] for r in cur.execute("PRAGMA table_info(exam_custom_drills)").fetchall()}
    if "source_type" not in ecd_cols:
        cur.execute("ALTER TABLE exam_custom_drills ADD COLUMN source_type TEXT NOT NULL DEFAULT 'ai_mock'")
    if "source_url" not in ecd_cols:
        cur.execute("ALTER TABLE exam_custom_drills ADD COLUMN source_url TEXT DEFAULT ''")
    if "drill_type" not in ecd_cols:
        cur.execute("ALTER TABLE exam_custom_drills ADD COLUMN drill_type TEXT NOT NULL DEFAULT 'mcq'")
    if "extra_json" not in ecd_cols:
        cur.execute("ALTER TABLE exam_custom_drills ADD COLUMN extra_json TEXT DEFAULT '{}'")

    ep_cols = {r["name"] for r in cur.execute("PRAGMA table_info(exam_custom_prompts)").fetchall()}
    if "chart_json" not in ep_cols:
        cur.execute("ALTER TABLE exam_custom_prompts ADD COLUMN chart_json TEXT DEFAULT ''")

    sp_cols = {r["name"] for r in cur.execute("PRAGMA table_info(study_progress_v2)").fetchall()}
    if "mastered" not in sp_cols:
        cur.execute("ALTER TABLE study_progress_v2 ADD COLUMN mastered INTEGER DEFAULT 0")

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS completion_records (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_space TEXT NOT NULL DEFAULT 'default',
            module TEXT NOT NULL,
            item_id TEXT NOT NULL,
            title TEXT NOT NULL,
            subtitle TEXT DEFAULT '',
            score_badge TEXT DEFAULT '',
            mastery TEXT NOT NULL DEFAULT 'done',
            note TEXT DEFAULT '',
            snapshot_json TEXT DEFAULT '{}',
            completed_at TEXT NOT NULL
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS deleted_tombstones (
            user_space TEXT NOT NULL DEFAULT 'default',
            entity_type TEXT NOT NULL,
            entity_key TEXT NOT NULL,
            deleted_at TEXT NOT NULL,
            PRIMARY KEY (user_space, entity_type, entity_key)
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS user_books (
            id TEXT PRIMARY KEY,
            user_space TEXT NOT NULL DEFAULT 'default',
            title TEXT NOT NULL,
            author TEXT DEFAULT '',
            level_badge TEXT DEFAULT '',
            source_type TEXT NOT NULL,
            source_id TEXT DEFAULT '',
            source_url TEXT DEFAULT '',
            local_file TEXT DEFAULT '',
            toc_json TEXT NOT NULL DEFAULT '[]',
            total_chapters INTEGER NOT NULL DEFAULT 1,
            current_chapter INTEGER NOT NULL DEFAULT 0,
            current_progress REAL NOT NULL DEFAULT 0.0,
            reading_mode TEXT NOT NULL DEFAULT 'scroll',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS book_chapters (
            user_space TEXT NOT NULL DEFAULT 'default',
            book_id TEXT NOT NULL,
            chapter_index INTEGER NOT NULL,
            title TEXT NOT NULL,
            paragraphs_json TEXT NOT NULL,
            word_count INTEGER DEFAULT 0,
            fetched_at TEXT NOT NULL,
            PRIMARY KEY (user_space, book_id, chapter_index)
        )
        """
    )

    # Composite indexes for fast multi-space queries as library/cards/history grow
    for idx_sql in (
        "CREATE INDEX IF NOT EXISTS idx_cards_space_review ON cards (user_space, next_review)",
        "CREATE INDEX IF NOT EXISTS idx_cards_space_tag ON cards (user_space, tag)",
        "CREATE INDEX IF NOT EXISTS idx_passages_space_custom ON passages (user_space, is_custom)",
        "CREATE INDEX IF NOT EXISTS idx_progress_space_mastered ON study_progress_v2 (user_space, mastered)",
        "CREATE INDEX IF NOT EXISTS idx_completions_space_mod_id ON completion_records (user_space, module, id DESC)",
        "CREATE INDEX IF NOT EXISTS idx_exam_prac_space_mode_id ON exam_practice_records (user_space, mode, id DESC)",
        "CREATE INDEX IF NOT EXISTS idx_custom_drills_space_exam ON exam_custom_drills (user_space, exam)",
        "CREATE INDEX IF NOT EXISTS idx_custom_prompts_space_mode ON exam_custom_prompts (user_space, mode)",
        "CREATE INDEX IF NOT EXISTS idx_user_books_space_upd ON user_books (user_space, updated_at DESC)",
    ):
        cur.execute(idx_sql)

    for key, value in DEFAULT_SETTINGS.items():
        cur.execute(
            "INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)",
            (key, str(value)),
        )

    conn.commit()
    conn.close()


def seed_passages_if_empty(passages: list[dict[str, Any]]) -> None:
    conn = get_conn()
    cur = conn.cursor()
    now = datetime.now().isoformat(timespec="seconds")
    valid_builtin_ids = {p["id"] for p in passages}

    existing_builtins = [
        r["id"]
        for r in cur.execute("SELECT id FROM passages WHERE is_custom = 0").fetchall()
    ]
    for old_id in existing_builtins:
        if old_id not in valid_builtin_ids:
            cur.execute("DELETE FROM passages WHERE id = ? AND is_custom = 0", (old_id,))

    for p in passages:
        q_json = json.dumps(p.get("questions", []), ensure_ascii=False)
        cur.execute("SELECT id FROM passages WHERE id = ?", (p["id"],))
        if cur.fetchone() is not None:
            cur.execute(
                "UPDATE passages SET sample_rewrite = ?, subtitle = ?, writing_prompt = ?, difficulty = ?, source_note = ?, questions_json = ?, user_space = 'global' WHERE id = ? AND is_custom = 0",
                (
                    p.get("sample_rewrite", ""),
                    p.get("subtitle", ""),
                    p.get("writing_prompt", ""),
                    p.get("difficulty", "IELTS 6.5-7.5"),
                    p.get("source_note", ""),
                    q_json,
                    p["id"],
                ),
            )
            continue
        word_count = sum(len(s["text"].split()) for s in p["sentences"])
        cur.execute(
            """
            INSERT INTO passages (
                id, title, subtitle, category, discipline, discipline_label,
                difficulty, word_count, paragraphs_json, vocab_json,
                writing_prompt, writing_hint, sample_rewrite, source_note, questions_json, is_custom, user_space, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'global', ?)
            """,
            (
                p["id"],
                p["title"],
                p.get("subtitle", ""),
                p["category"],
                p["discipline"],
                p.get("discipline_label", ""),
                p.get("difficulty", "IELTS 6.5-7.5"),
                word_count,
                json.dumps(p["sentences"], ensure_ascii=False),
                json.dumps(p["vocab"], ensure_ascii=False),
                p["writing_prompt"],
                p.get("writing_hint", ""),
                p.get("sample_rewrite", ""),
                p.get("source_note", ""),
                q_json,
                now,
            ),
        )
    conn.commit()
    conn.close()


def _row_to_passage(row: sqlite3.Row, include_detail: bool = True) -> dict[str, Any]:
    sentences = json.loads(row["paragraphs_json"])
    vocab = json.loads(row["vocab_json"])
    diff_profile = compute_difficulty_profile(
        sentences=sentences,
        vocab=vocab,
        category=row["category"],
        difficulty_str=row["difficulty"],
        passage_id=row["id"],
        source_note=row["source_note"] or "",
        subtitle=row["subtitle"] or "",
    )
    item: dict[str, Any] = {
        "id": row["id"],
        "title": row["title"],
        "subtitle": row["subtitle"],
        "category": row["category"],
        "discipline": row["discipline"],
        "discipline_label": row["discipline_label"],
        "difficulty": row["difficulty"],
        "difficulty_profile": diff_profile,
        "word_count": diff_profile["word_count"],
        "source_note": row["source_note"] or "",
        "is_custom": bool(row["is_custom"]),
        "created_at": row["created_at"],
    }
    if include_detail:
        item["sentences"] = sentences
        item["vocab"] = vocab
        item["writing_prompt"] = row["writing_prompt"]
        item["writing_hint"] = row["writing_hint"]
        item["sample_rewrite"] = row["sample_rewrite"]
        try:
            q_raw = row["questions_json"] if "questions_json" in row.keys() else "[]"
            item["questions"] = json.loads(q_raw or "[]")
        except Exception:
            item["questions"] = []
    return item


def list_passages(
    user_space: str = "default",
    category: str | None = None,
    discipline: str | None = None,
    level: str | None = None,
    material: str | None = None,
) -> list[dict[str, Any]]:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    query = (
        "SELECT p.*, sp.step_listen, sp.step_read, sp.step_write, sp.step_review, sp.mastered "
        "FROM passages p "
        "LEFT JOIN study_progress_v2 sp ON p.id = sp.passage_id AND sp.user_space = ? "
        "WHERE (p.is_custom = 0 OR p.user_space = ?)"
    )
    params: list[Any] = [space, space]
    if category and category != "all":
        query += " AND p.category = ?"
        params.append(category)
    if discipline and discipline != "all":
        query += " AND p.discipline = ?"
        params.append(discipline)
    query += (
        " ORDER BY p.is_custom DESC, "
        "CASE WHEN p.id LIKE 'listen_%' THEN 0 ELSE 1 END ASC, "
        "CASE p.category WHEN 'ielts' THEN 1 WHEN 'cet6' THEN 2 WHEN 'academic' THEN 3 ELSE 4 END ASC, "
        "p.id ASC"
    )
    rows = cur.execute(query, params).fetchall()
    conn.close()

    results = []
    for row in rows:
        item = _row_to_passage(row, include_detail=False)
        if level and level != "all":
            try:
                if item["difficulty_profile"]["rank"] != int(level):
                    continue
            except ValueError:
                pass
        if material and material != "all":
            mtype = item["difficulty_profile"].get("material_type", "reading")
            if material == "listening" and mtype != "listening":
                continue
            if material == "reading" and mtype == "listening":
                continue
        item["progress"] = {
            "listen": bool(row["step_listen"]),
            "read": bool(row["step_read"]),
            "write": bool(row["step_write"]),
            "review": bool(row["step_review"]),
            "mastered": bool(row["mastered"]),
        }
        results.append(item)
    return results


def get_passage(passage_id: str, user_space: str = "default") -> dict[str, Any] | None:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    row = cur.execute(
        "SELECT * FROM passages WHERE id = ? AND (is_custom = 0 OR user_space = ?)",
        (passage_id, space),
    ).fetchone()
    if not row:
        conn.close()
        return None
    prog = cur.execute(
        "SELECT * FROM study_progress_v2 WHERE passage_id = ? AND user_space = ?",
        (passage_id, space),
    ).fetchone()
    submissions = cur.execute(
        "SELECT * FROM writing_submissions WHERE passage_id = ? AND user_space = ? ORDER BY id DESC LIMIT 5",
        (passage_id, space),
    ).fetchall()
    conn.close()

    item = _row_to_passage(row, include_detail=True)
    item["progress"] = {
        "listen": bool(prog["step_listen"]) if prog else False,
        "read": bool(prog["step_read"]) if prog else False,
        "write": bool(prog["step_write"]) if prog else False,
        "review": bool(prog["step_review"]) if prog else False,
        "mastered": bool(prog["mastered"]) if prog and "mastered" in prog.keys() else False,
    }
    item["submissions"] = [
        {
            "id": s["id"],
            "user_text": s["user_text"],
            "feedback": json.loads(s["feedback_json"]),
            "created_at": s["created_at"],
        }
        for s in submissions
    ]
    return item


def insert_custom_passage(passage: dict[str, Any], user_space: str = "default") -> dict[str, Any]:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    now = datetime.now().isoformat(timespec="seconds")
    word_count = sum(len(s["text"].split()) for s in passage["sentences"])
    cur.execute(
        """
        INSERT OR REPLACE INTO passages (
            id, title, subtitle, category, discipline, discipline_label,
            difficulty, word_count, paragraphs_json, vocab_json,
            writing_prompt, writing_hint, sample_rewrite, source_note,
            questions_json, is_custom, user_space, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        """,
        (
            passage["id"],
            passage["title"],
            passage.get("subtitle", ""),
            passage.get("category", "custom"),
            passage.get("discipline", "general"),
            passage.get("discipline_label", ""),
            passage.get("difficulty", "IELTS 7.0"),
            word_count,
            json.dumps(passage["sentences"], ensure_ascii=False),
            json.dumps(passage.get("vocab", []), ensure_ascii=False),
            passage["writing_prompt"],
            passage.get("writing_hint", ""),
            passage.get("sample_rewrite", ""),
            passage.get("source_note", ""),
            json.dumps(passage.get("questions", []), ensure_ascii=False),
            space,
            now,
        ),
    )
    conn.commit()
    conn.close()
    return get_passage(passage["id"], user_space=space)  # type: ignore[return-value]


def update_passage_sentence(passage_id: str, sentence_idx: int, enriched: dict[str, Any]) -> dict[str, Any] | None:
    conn = get_conn()
    cur = conn.cursor()
    row = cur.execute("SELECT paragraphs_json FROM passages WHERE id = ?", (passage_id,)).fetchone()
    if not row:
        conn.close()
        return None
    sentences = json.loads(row["paragraphs_json"])
    if 0 <= sentence_idx < len(sentences):
        sentences[sentence_idx].update(enriched)
        cur.execute(
            "UPDATE passages SET paragraphs_json = ? WHERE id = ?",
            (json.dumps(sentences, ensure_ascii=False), passage_id),
        )
        conn.commit()
    conn.close()
    return sentences[sentence_idx] if 0 <= sentence_idx < len(sentences) else None


def update_passage_full_analysis(
    passage_id: str,
    enriched: dict[str, Any],
    user_space: str = "default",
) -> dict[str, Any] | None:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    row = cur.execute(
        "SELECT * FROM passages WHERE id = ? AND (is_custom = 0 OR user_space = ?)",
        (passage_id, space),
    ).fetchone()
    if not row:
        conn.close()
        return None

    sentences = enriched.get("sentences")
    vocab = enriched.get("vocab")
    subtitle = enriched.get("subtitle")
    writing_prompt = enriched.get("writing_prompt")
    writing_hint = enriched.get("writing_hint")
    sample_rewrite = enriched.get("sample_rewrite")
    source_note = enriched.get("source_note")
    questions = enriched.get("questions")

    updates: list[str] = []
    params: list[Any] = []
    if isinstance(sentences, list) and sentences:
        updates.append("paragraphs_json = ?")
        params.append(json.dumps(sentences, ensure_ascii=False))
        updates.append("word_count = ?")
        params.append(sum(len(str(s.get("text") or "").split()) for s in sentences))
    if isinstance(vocab, list) and vocab:
        updates.append("vocab_json = ?")
        params.append(json.dumps(vocab, ensure_ascii=False))
    if isinstance(subtitle, str) and subtitle.strip():
        updates.append("subtitle = ?")
        params.append(subtitle.strip())
    if isinstance(writing_prompt, str) and writing_prompt.strip():
        updates.append("writing_prompt = ?")
        params.append(writing_prompt.strip())
    if isinstance(writing_hint, str) and writing_hint.strip():
        updates.append("writing_hint = ?")
        params.append(writing_hint.strip())
    if isinstance(sample_rewrite, str) and sample_rewrite.strip():
        updates.append("sample_rewrite = ?")
        params.append(sample_rewrite.strip())
    if isinstance(source_note, str) and source_note.strip():
        updates.append("source_note = ?")
        params.append(source_note.strip())
    if isinstance(questions, list):
        updates.append("questions_json = ?")
        params.append(json.dumps(questions, ensure_ascii=False))

    if updates:
        params.append(passage_id)
        cur.execute(f"UPDATE passages SET {', '.join(updates)} WHERE id = ?", params)
        conn.commit()
    conn.close()
    return get_passage(passage_id, user_space=space)


def delete_custom_passage(passage_id: str, user_space: str = "default") -> bool:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        "DELETE FROM passages WHERE id = ? AND is_custom = 1 AND user_space = ?",
        (passage_id, space),
    )
    deleted = cur.rowcount > 0
    conn.commit()
    conn.close()
    return deleted


def update_progress(passage_id: str, step: str, done: bool = True, user_space: str = "default") -> dict[str, bool]:
    valid = {"listen": "step_listen", "read": "step_read", "write": "step_write", "review": "step_review"}
    if step not in valid:
        raise ValueError(f"Unknown step: {step}")
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    now = datetime.now().isoformat(timespec="seconds")
    cur.execute(
        "INSERT OR IGNORE INTO study_progress_v2 (user_space, passage_id, updated_at) VALUES (?, ?, ?)",
        (space, passage_id, now),
    )
    cur.execute(
        f"UPDATE study_progress_v2 SET {valid[step]} = ?, updated_at = ? WHERE user_space = ? AND passage_id = ?",
        (1 if done else 0, now, space, passage_id),
    )
    today = datetime.now().strftime("%Y-%m-%d")
    cur.execute("INSERT OR IGNORE INTO daily_rhythm_v2 (user_space, date_str) VALUES (?, ?)", (space, today))
    if done:
        cur.execute(
            "UPDATE daily_rhythm_v2 SET passages_touched = passages_touched + 1 WHERE user_space = ? AND date_str = ?",
            (space, today),
        )
    row = cur.execute(
        "SELECT * FROM study_progress_v2 WHERE user_space = ? AND passage_id = ?",
        (space, passage_id),
    ).fetchone()
    conn.commit()
    conn.close()
    return {
        "listen": bool(row["step_listen"]),
        "read": bool(row["step_read"]),
        "write": bool(row["step_write"]),
        "review": bool(row["step_review"]),
        "mastered": bool(row["mastered"]) if "mastered" in row.keys() else False,
    }


_DAILY_MODULE_COL_MAP = {
    "daily_listen": "step_listen",
    "daily_read": "step_read",
    "daily_write": "step_write",
    "daily_review": "step_review",
    "daily_mastered": "mastered",
}


def _completion_natural_key(module: str, item_id: str, completed_at: str, title: str, score_badge: str) -> str:
    return json.dumps(
        [
            str(module or ""),
            str(item_id or ""),
            str(completed_at or ""),
            str(title or ""),
            str(score_badge or ""),
        ],
        ensure_ascii=False,
    )


def _read_passage_progress_row(cur: sqlite3.Cursor, space: str, passage_id: str) -> dict[str, bool]:
    row = cur.execute(
        "SELECT * FROM study_progress_v2 WHERE user_space = ? AND passage_id = ?",
        (space, passage_id),
    ).fetchone()
    if not row:
        return {"listen": False, "read": False, "write": False, "review": False, "mastered": False}
    return {
        "listen": bool(row["step_listen"]),
        "read": bool(row["step_read"]),
        "write": bool(row["step_write"]),
        "review": bool(row["step_review"]),
        "mastered": bool(row["mastered"]) if "mastered" in row.keys() else False,
    }


def reset_passage_progress(
    passage_id: str,
    step: str = "all",
    user_space: str = "default",
) -> dict[str, bool]:
    """
    Reset a passage's progress scoped to a single module step ('listen', 'read', 'write', 'review', 'mastered')
    so redoing one module NEVER clears other completed steps of the same passage.
    Passing step='all' resets all 4 steps and mastered flag.
    """
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    now = datetime.now().isoformat(timespec="seconds")
    cur.execute(
        "INSERT OR IGNORE INTO study_progress_v2 (user_space, passage_id, updated_at) VALUES (?, ?, ?)",
        (space, passage_id, now),
    )
    step_col = {
        "listen": "step_listen",
        "read": "step_read",
        "write": "step_write",
        "review": "step_review",
        "mastered": "mastered",
    }.get((step or "all").strip().lower())
    if step_col:
        cur.execute(
            f"UPDATE study_progress_v2 SET {step_col} = 0, updated_at = ? WHERE user_space = ? AND passage_id = ?",
            (now, space, passage_id),
        )
    else:
        cur.execute(
            """
            UPDATE study_progress_v2
            SET step_listen = 0, step_read = 0, step_write = 0, step_review = 0, mastered = 0, updated_at = ?
            WHERE user_space = ? AND passage_id = ?
            """,
            (now, space, passage_id),
        )
    progress = _read_passage_progress_row(cur, space, passage_id)
    conn.commit()
    conn.close()
    return progress


def save_completion_record(
    module: str,
    item_id: str,
    title: str,
    subtitle: str = "",
    score_badge: str = "",
    mastery: str = "done",
    note: str = "",
    snapshot: dict[str, Any] | None = None,
    user_space: str = "default",
) -> tuple[dict[str, Any], dict[str, bool] | None]:
    """Save an explicit user completion/mastery record and sync passage progress dots when applicable."""
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    now = datetime.now().isoformat(timespec="seconds")
    snap_json = json.dumps(snapshot or {}, ensure_ascii=False)
    cur.execute(
        """
        INSERT INTO completion_records (
            user_space, module, item_id, title, subtitle,
            score_badge, mastery, note, snapshot_json, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (space, module, item_id, title, subtitle, score_badge, mastery, note, snap_json, now),
    )
    rec_id = cur.lastrowid

    progress_out: dict[str, bool] | None = None
    step_col_map = {
        "daily_listen": "step_listen",
        "daily_read": "step_read",
        "daily_write": "step_write",
        "daily_review": "step_review",
    }
    if module in step_col_map or module == "daily_mastered":
        cur.execute(
            "INSERT OR IGNORE INTO study_progress_v2 (user_space, passage_id, updated_at) VALUES (?, ?, ?)",
            (space, item_id, now),
        )
        if module == "daily_mastered":
            cur.execute(
                """
                UPDATE study_progress_v2
                SET mastered = 1, updated_at = ?
                WHERE user_space = ? AND passage_id = ?
                """,
                (now, space, item_id),
            )
        else:
            col = step_col_map[module]
            cur.execute(
                f"UPDATE study_progress_v2 SET {col} = 1, updated_at = ? WHERE user_space = ? AND passage_id = ?",
                (now, space, item_id),
            )
        prow = cur.execute(
            "SELECT * FROM study_progress_v2 WHERE user_space = ? AND passage_id = ?",
            (space, item_id),
        ).fetchone()
        if prow:
            progress_out = {
                "listen": bool(prow["step_listen"]),
                "read": bool(prow["step_read"]),
                "write": bool(prow["step_write"]),
                "review": bool(prow["step_review"]),
                "mastered": bool(prow["mastered"]) if "mastered" in prow.keys() else False,
            }

    row = cur.execute("SELECT * FROM completion_records WHERE id = ?", (rec_id,)).fetchone()
    conn.commit()
    conn.close()
    record = {
        "id": row["id"],
        "module": row["module"],
        "item_id": row["item_id"],
        "title": row["title"],
        "subtitle": row["subtitle"] or "",
        "score_badge": row["score_badge"] or "",
        "mastery": row["mastery"] or "done",
        "note": row["note"] or "",
        "snapshot": json.loads(row["snapshot_json"] or "{}"),
        "completed_at": row["completed_at"],
    }
    return record, progress_out


def _sync_missing_exam_records_to_completions(cur: sqlite3.Cursor, space: str) -> None:
    """Ensure any historical exam_practice_records also appear in completion_records (📜 足迹)."""
    rows = cur.execute(
        "SELECT * FROM exam_practice_records WHERE user_space = ? ORDER BY id ASC", (space,)
    ).fetchall()
    if not rows:
        return
    existing_ids = {
        r["item_id"]
        for r in cur.execute(
            "SELECT item_id FROM completion_records WHERE user_space = ? AND item_id LIKE 'examrec_%'",
            (space,),
        ).fetchall()
    }
    deleted_examrec_ids = {
        r["entity_key"]
        for r in cur.execute(
            "SELECT entity_key FROM deleted_tombstones WHERE user_space = ? AND entity_type = 'examrec'",
            (space,),
        ).fetchall()
    }
    mode_labels = {
        "ielts_writing": "雅思写作",
        "cet6_writing": "六级写作",
        "cet6_translation": "六级翻译",
        "ielts_speaking": "雅思口语",
    }
    inserted = False
    for r in rows:
        item_key = f"examrec_{r['id']}"
        if item_key in existing_ids or item_key in deleted_examrec_ids:
            continue
        try:
            fb = json.loads(r["feedback_json"] or "{}")
        except Exception:
            fb = {}
        mod = "exam_speaking" if r["mode"] == "ielts_speaking" else "exam_writing"
        snap = {
            "exam_record_id": r["id"],
            "exam_mode": r["mode"],
            "prompt_text": r["prompt_text"] or "",
            "source_zh": r["source_zh"] or "",
            "user_text": r["user_text"] or "",
            "topic_title": r["prompt_title"] or "",
        }
        cur.execute(
            """
            INSERT INTO completion_records (
                user_space, module, item_id, title, subtitle,
                score_badge, mastery, note, snapshot_json, completed_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'done', ?, ?, ?)
            """,
            (
                space,
                mod,
                item_key,
                r["prompt_title"] or mode_labels.get(r["mode"], "考场练习"),
                mode_labels.get(r["mode"], r["mode"]),
                str(fb.get("score_badge") or "已完成"),
                str(fb.get("overall_comment") or "")[:90],
                json.dumps(snap, ensure_ascii=False),
                r["created_at"],
            ),
        )
        inserted = True
    if inserted:
        cur.connection.commit()


def list_completion_records(
    module: str = "all",
    limit: int = 80,
    user_space: str = "default",
) -> dict[str, Any]:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    _sync_missing_exam_records_to_completions(cur, space)
    where = "WHERE user_space = ?"
    params: list[Any] = [space]
    if module == "daily":
        where += " AND module LIKE 'daily_%'"
    elif module == "exam_drill":
        where += " AND module = 'exam_drill'"
    elif module == "exam_output":
        where += " AND module IN ('exam_writing', 'exam_speaking')"
    elif module and module != "all":
        where += " AND module = ?"
        params.append(module)

    rows = cur.execute(
        f"SELECT * FROM completion_records {where} ORDER BY id DESC LIMIT ?",
        params + [max(1, min(200, int(limit)))],
    ).fetchall()
    total_records = cur.execute(
        "SELECT COUNT(*) FROM completion_records WHERE user_space = ?", (space,)
    ).fetchone()[0]
    mastered_passages = cur.execute(
        "SELECT COUNT(*) FROM study_progress_v2 WHERE user_space = ? AND mastered = 1", (space,)
    ).fetchone()[0]
    today_prefix = datetime.now().strftime("%Y-%m-%d")
    today_count = cur.execute(
        "SELECT COUNT(*) FROM completion_records WHERE user_space = ? AND completed_at LIKE ?",
        (space, f"{today_prefix}%"),
    ).fetchone()[0]
    conn.close()

    records = [
        {
            "id": r["id"],
            "module": r["module"],
            "item_id": r["item_id"],
            "title": r["title"],
            "subtitle": r["subtitle"] or "",
            "score_badge": r["score_badge"] or "",
            "mastery": r["mastery"] or "done",
            "note": r["note"] or "",
            "snapshot": json.loads(r["snapshot_json"] or "{}"),
            "completed_at": r["completed_at"],
        }
        for r in rows
    ]
    return {
        "records": records,
        "summary": {
            "total_records": total_records,
            "mastered_passages": mastered_passages,
            "today_count": today_count,
        },
    }


def delete_completion_record(record_id: int, user_space: str = "default") -> dict[str, Any] | None:
    """
    Permanently delete a completion record:
    1. Write tombstones so neither exam_practice_records backfill nor cloud sync can ever resurrect it.
    2. If the deleted record came from exam_practice_records (examrec_<id>), also delete that linked row.
    3. If the deleted record is a daily_* step and no other completion record remains for the same
       (passage, module), revert ONLY that module's progress flag in study_progress_v2 without touching
       other steps of the same passage.
    """
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    row = cur.execute(
        "SELECT * FROM completion_records WHERE id = ? AND user_space = ?",
        (record_id, space),
    ).fetchone()
    if not row:
        conn.close()
        return None

    now = datetime.now().isoformat(timespec="seconds")
    module = str(row["module"] or "")
    item_id = str(row["item_id"] or "")
    completed_at = str(row["completed_at"] or "")
    title = str(row["title"] or "")
    score_badge = str(row["score_badge"] or "")
    nat_key = _completion_natural_key(module, item_id, completed_at, title, score_badge)

    # 1. Persist tombstones so deletion is permanent across sync and backfill
    cur.execute(
        """
        INSERT OR REPLACE INTO deleted_tombstones (user_space, entity_type, entity_key, deleted_at)
        VALUES (?, 'completion', ?, ?)
        """,
        (space, nat_key, now),
    )
    if item_id.startswith("examrec_"):
        cur.execute(
            """
            INSERT OR REPLACE INTO deleted_tombstones (user_space, entity_type, entity_key, deleted_at)
            VALUES (?, 'examrec', ?, ?)
            """,
            (space, item_id, now),
        )
        raw_eid = item_id[len("examrec_") :]
        if raw_eid.isdigit():
            cur.execute(
                "DELETE FROM exam_practice_records WHERE id = ? AND user_space = ?",
                (int(raw_eid), space),
            )

    # 2. Delete the completion row itself
    cur.execute(
        "DELETE FROM completion_records WHERE id = ? AND user_space = ?",
        (record_id, space),
    )

    # 3. Revert ONLY the deleted module's completion flag if no other footprint remains for that (item_id, module)
    updated_progress: dict[str, bool] | None = None
    col = _DAILY_MODULE_COL_MAP.get(module)
    if col and item_id:
        remaining = cur.execute(
            "SELECT COUNT(*) FROM completion_records WHERE user_space = ? AND module = ? AND item_id = ?",
            (space, module, item_id),
        ).fetchone()[0]
        if remaining == 0:
            cur.execute(
                f"UPDATE study_progress_v2 SET {col} = 0, updated_at = ? WHERE user_space = ? AND passage_id = ?",
                (now, space, item_id),
            )
        updated_progress = _read_passage_progress_row(cur, space, item_id)

    conn.commit()
    conn.close()
    return {
        "deleted": True,
        "module": module,
        "item_id": item_id,
        "progress": updated_progress,
    }


def save_writing_submission(
    passage_id: str,
    prompt: str,
    user_text: str,
    feedback: dict[str, Any],
    user_space: str = "default",
) -> dict[str, Any]:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    now = datetime.now().isoformat(timespec="seconds")
    cur.execute(
        """
        INSERT INTO writing_submissions (user_space, passage_id, prompt, user_text, feedback_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (space, passage_id, prompt, user_text, json.dumps(feedback, ensure_ascii=False), now),
    )
    sub_id = cur.lastrowid
    conn.commit()
    conn.close()
    update_progress(passage_id, "write", True, user_space=space)
    return {
        "id": sub_id,
        "passage_id": passage_id,
        "user_text": user_text,
        "feedback": feedback,
        "created_at": now,
    }


def add_card(
    front: str,
    back: str,
    phonetic: str = "",
    context_sentence: str = "",
    tag: str = "Academic",
    passage_id: str = "",
    user_space: str = "default",
) -> dict[str, Any]:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    now = _now_cn().isoformat(timespec="seconds")
    existing = cur.execute(
        "SELECT * FROM cards WHERE user_space = ? AND LOWER(TRIM(front)) = LOWER(TRIM(?))",
        (space, front),
    ).fetchone()
    if existing:
        conn.close()
        return dict(existing)

    cur.execute(
        """
        INSERT INTO cards (user_space, front, back, phonetic, context_sentence, tag, passage_id, next_review, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (space, front.strip(), back.strip(), phonetic.strip(), context_sentence.strip(), tag.strip(), passage_id, now, now),
    )
    card_id = cur.lastrowid
    row = cur.execute("SELECT * FROM cards WHERE id = ?", (card_id,)).fetchone()
    conn.commit()
    conn.close()
    return dict(row)


def list_cards(user_space: str = "default", due_only: bool = False, tag: str | None = None) -> list[dict[str, Any]]:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    now = _now_cn().isoformat(timespec="seconds")
    query = "SELECT * FROM cards WHERE user_space = ?"
    params: list[Any] = [space]
    if due_only:
        query += " AND (next_review <= ? OR (repetitions = 0 AND (last_reviewed IS NULL OR last_reviewed = '')))"
        params.append(now)
    if tag and tag != "all":
        query += " AND tag = ?"
        params.append(tag)
    query += " ORDER BY next_review ASC, id DESC"
    rows = cur.execute(query, params).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def review_card_sm2(card_id: int, quality: int, user_space: str = "default") -> dict[str, Any] | None:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    row = cur.execute(
        "SELECT * FROM cards WHERE id = ? AND user_space = ?", (card_id, space)
    ).fetchone()
    if not row:
        conn.close()
        return None

    ef = float(row["ease_factor"])
    reps = int(row["repetitions"])
    interval = int(row["interval_days"])

    now_dt = _now_cn()
    if quality < 3:
        reps = 0
        interval = 0
        ef = max(1.3, ef - 0.15)
        next_dt = now_dt + timedelta(minutes=10)
    else:
        if reps == 0:
            interval = 1 if quality <= 4 else 3
        elif reps == 1:
            interval = 3 if quality == 3 else (6 if quality == 4 else 8)
        else:
            factor = ef * (0.85 if quality == 3 else (1.0 if quality == 4 else 1.25))
            interval = max(1, round(interval * factor))
        reps += 1
        ef = max(1.3, ef + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)))
        next_dt = now_dt + timedelta(days=interval)

    now_iso = now_dt.isoformat(timespec="seconds")
    next_iso = next_dt.isoformat(timespec="seconds")
    cur.execute(
        """
        UPDATE cards
        SET ease_factor = ?, interval_days = ?, repetitions = ?, next_review = ?, last_reviewed = ?
        WHERE id = ? AND user_space = ?
        """,
        (round(ef, 3), interval, reps, next_iso, now_iso, card_id, space),
    )

    today = now_dt.strftime("%Y-%m-%d")
    cur.execute("INSERT OR IGNORE INTO daily_rhythm_v2 (user_space, date_str) VALUES (?, ?)", (space, today))
    cur.execute(
        "UPDATE daily_rhythm_v2 SET cards_reviewed = cards_reviewed + 1 WHERE user_space = ? AND date_str = ?",
        (space, today),
    )

    updated = cur.execute("SELECT * FROM cards WHERE id = ?", (card_id,)).fetchone()
    conn.commit()
    conn.close()
    return dict(updated)


def delete_card(card_id: int, user_space: str = "default") -> bool:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    cur.execute("DELETE FROM cards WHERE id = ? AND user_space = ?", (card_id, space))
    ok = cur.rowcount > 0
    conn.commit()
    conn.close()
    return ok


def merge_sync_cards(incoming_cards: list[dict[str, Any]], user_space: str = "default") -> dict[str, Any]:
    """
    Bidirectional idempotent SM-2 flashcard merge by normalized front expression.
    - Inserts missing cards preserving full SM-2 state.
    - For existing cards, keeps the fresher review record (latest last_reviewed, or higher repetitions)
      and enriches empty phonetic / context_sentence fields without losing progress.
    """
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    now_iso = datetime.now().isoformat(timespec="seconds")

    existing_rows = cur.execute("SELECT * FROM cards WHERE user_space = ?", (space,)).fetchall()
    by_key: dict[str, dict[str, Any]] = {
        (r["front"] or "").strip().lower(): dict(r) for r in existing_rows
    }

    added = 0
    updated = 0
    for raw in incoming_cards or []:
        front = str(raw.get("front") or "").strip()
        back = str(raw.get("back") or "").strip()
        if not front or not back:
            continue
        key = front.lower()
        phonetic = str(raw.get("phonetic") or "").strip()
        ctx = str(raw.get("context_sentence") or "").strip()
        tag = str(raw.get("tag") or "Academic").strip() or "Academic"
        passage_id = str(raw.get("passage_id") or "").strip()
        try:
            ef = max(1.3, float(raw.get("ease_factor") or 2.5))
        except (TypeError, ValueError):
            ef = 2.5
        try:
            interval = max(0, int(raw.get("interval_days") or 0))
        except (TypeError, ValueError):
            interval = 0
        try:
            reps = max(0, int(raw.get("repetitions") or 0))
        except (TypeError, ValueError):
            reps = 0
        next_review = str(raw.get("next_review") or now_iso).strip() or now_iso
        last_reviewed = str(raw.get("last_reviewed") or "").strip()
        created_at = str(raw.get("created_at") or now_iso).strip() or now_iso

        cur_card = by_key.get(key)
        if not cur_card:
            cur.execute(
                """
                INSERT INTO cards (
                    user_space, front, back, phonetic, context_sentence, tag, passage_id,
                    ease_factor, interval_days, repetitions, next_review, last_reviewed, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    space,
                    front,
                    back,
                    phonetic,
                    ctx,
                    tag,
                    passage_id,
                    round(ef, 3),
                    interval,
                    reps,
                    next_review,
                    last_reviewed,
                    created_at,
                ),
            )
            added += 1
            by_key[key] = {
                "id": cur.lastrowid,
                "front": front,
                "back": back,
                "phonetic": phonetic,
                "context_sentence": ctx,
                "tag": tag,
                "ease_factor": round(ef, 3),
                "interval_days": interval,
                "repetitions": reps,
                "next_review": next_review,
                "last_reviewed": last_reviewed,
            }
        else:
            cur_last = str(cur_card.get("last_reviewed") or "")
            cur_reps = int(cur_card.get("repetitions") or 0)
            incoming_newer = (last_reviewed > cur_last) or (last_reviewed == cur_last and reps > cur_reps)
            merged_phonetic = cur_card.get("phonetic") or phonetic
            merged_ctx = cur_card.get("context_sentence") or ctx
            merged_back = back if (incoming_newer and len(back) >= len(cur_card.get("back") or "")) else (cur_card.get("back") or back)
            if incoming_newer or merged_phonetic != cur_card.get("phonetic") or merged_ctx != cur_card.get("context_sentence"):
                cur.execute(
                    """
                    UPDATE cards
                    SET back = ?, phonetic = ?, context_sentence = ?,
                        ease_factor = ?, interval_days = ?, repetitions = ?,
                        next_review = ?, last_reviewed = ?
                    WHERE id = ? AND user_space = ?
                    """,
                    (
                        merged_back,
                        merged_phonetic,
                        merged_ctx,
                        round(ef, 3) if incoming_newer else float(cur_card.get("ease_factor") or 2.5),
                        interval if incoming_newer else int(cur_card.get("interval_days") or 0),
                        reps if incoming_newer else cur_reps,
                        next_review if incoming_newer else str(cur_card.get("next_review") or now_iso),
                        last_reviewed if incoming_newer else cur_last,
                        cur_card["id"],
                        space,
                    ),
                )
                updated += 1

    conn.commit()
    rows = cur.execute(
        "SELECT * FROM cards WHERE user_space = ? ORDER BY next_review ASC, id DESC", (space,)
    ).fetchall()
    conn.close()
    return {
        "cards": [dict(r) for r in rows],
        "added": added,
        "updated": updated,
        "total": len(rows),
    }


_SPACE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz"


def generate_unique_space_id(prefix: str = "nh") -> str:
    token = "".join(secrets.choice(_SPACE_ALPHABET) for _ in range(6))
    return f"{prefix}_{token}"


def rename_user_space(old_space: str, new_space: str, update_local_default: bool = False) -> dict[str, Any]:
    """
    Losslessly migrate all 12 user-scoped tables from old_space to new_space.
    Safe against composite primary key collisions via UPDATE OR IGNORE + cleanup.
    """
    src = sanitize_space(old_space)
    dst = sanitize_space(new_space)
    if src == dst:
        if update_local_default:
            save_settings({"local_device_space": dst})
        return {"old_space": src, "new_space": dst, "moved_rows": 0}

    conn = get_conn()
    cur = conn.cursor()
    moved = 0

    # Simple single-key / autoincrement tables
    cur.execute("UPDATE passages SET user_space = ? WHERE is_custom = 1 AND user_space = ?", (dst, src))
    moved += cur.rowcount

    simple_tables = (
        "cards",
        "completion_records",
        "writing_submissions",
        "exam_practice_records",
        "exam_custom_prompts",
        "exam_custom_drills",
        "user_books",
    )
    for tbl in simple_tables:
        try:
            cur.execute(f"UPDATE {tbl} SET user_space = ? WHERE user_space = ?", (dst, src))
            moved += cur.rowcount
        except sqlite3.OperationalError:
            pass

    # Composite primary-key tables where user_space is part of PK
    composite_tables = (
        "study_progress_v2",
        "daily_rhythm_v2",
        "deleted_tombstones",
        "book_chapters",
    )
    for tbl in composite_tables:
        try:
            cur.execute(f"UPDATE OR IGNORE {tbl} SET user_space = ? WHERE user_space = ?", (dst, src))
            moved += cur.rowcount
            cur.execute(f"DELETE FROM {tbl} WHERE user_space = ?", (src,))
        except sqlite3.OperationalError:
            pass

    if update_local_default:
        cur.execute(
            "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('local_device_space', ?)",
            (dst,),
        )

    conn.commit()
    conn.close()
    return {"old_space": src, "new_space": dst, "moved_rows": moved}


def ensure_local_device_space() -> str:
    """
    Guarantee every local desktop installation has its own unique fixed study space ID (e.g. nh_k7m3p9)
    stored in app_settings, and losslessly migrate any legacy 'default' space rows into it once.
    """
    settings = get_settings()
    existing = sanitize_space(settings.get("local_device_space", ""))
    if not existing or existing == "default":
        existing = generate_unique_space_id("nh")
        save_settings({"local_device_space": existing})
    # Losslessly migrate any legacy 'default' data into this device's unique space
    rename_user_space("default", existing, update_local_default=True)
    return existing


def get_settings() -> dict[str, str]:
    conn = get_conn()
    rows = conn.execute("SELECT key, value FROM app_settings").fetchall()
    conn.close()
    merged = dict(DEFAULT_SETTINGS)
    for r in rows:
        merged[r["key"]] = r["value"]
    return merged


def save_settings(updates: dict[str, Any]) -> dict[str, str]:
    conn = get_conn()
    cur = conn.cursor()
    for k, v in updates.items():
        if k in DEFAULT_SETTINGS and v is not None:
            cur.execute(
                "INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)",
                (k, str(v)),
            )
    conn.commit()
    conn.close()
    return get_settings()


def get_stats(user_space: str = "default") -> dict[str, Any]:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    now_dt = _now_cn()
    now = now_dt.isoformat(timespec="seconds")
    today = now_dt.strftime("%Y-%m-%d")
    total_passages = cur.execute(
        "SELECT COUNT(*) FROM passages WHERE is_custom = 0 OR user_space = ?", (space,)
    ).fetchone()[0]
    completed_passages = cur.execute(
        "SELECT COUNT(*) FROM study_progress_v2 WHERE user_space = ? AND step_listen=1 AND step_read=1 AND step_write=1",
        (space,),
    ).fetchone()[0]
    total_cards = cur.execute("SELECT COUNT(*) FROM cards WHERE user_space = ?", (space,)).fetchone()[0]
    due_cards = cur.execute(
        "SELECT COUNT(*) FROM cards WHERE user_space = ? AND (next_review <= ? OR (repetitions = 0 AND (last_reviewed IS NULL OR last_reviewed = '')))",
        (space, now),
    ).fetchone()[0]
    total_writings = cur.execute(
        "SELECT COUNT(*) FROM writing_submissions WHERE user_space = ?", (space,)
    ).fetchone()[0]
    today_row = cur.execute(
        "SELECT * FROM daily_rhythm_v2 WHERE user_space = ? AND date_str = ?", (space, today)
    ).fetchone()
    _sync_missing_exam_records_to_completions(cur, space)
    completion_count = cur.execute(
        "SELECT COUNT(*) FROM completion_records WHERE user_space = ?", (space,)
    ).fetchone()[0]
    mastered_passages = cur.execute(
        "SELECT COUNT(*) FROM study_progress_v2 WHERE user_space = ? AND mastered = 1", (space,)
    ).fetchone()[0]
    conn.close()
    return {
        "user_space": space,
        "total_passages": total_passages,
        "completed_passages": completed_passages,
        "mastered_passages": mastered_passages,
        "completion_count": completion_count,
        "total_cards": total_cards,
        "due_cards": due_cards,
        "total_writings": total_writings,
        "today_cards_reviewed": today_row["cards_reviewed"] if today_row else 0,
        "today_note": today_row["note"] if today_row else "",
        "today_date": today,
    }


def save_today_note(note: str, user_space: str = "default") -> dict[str, str]:
    space = sanitize_space(user_space)
    today = _now_cn().strftime("%Y-%m-%d")
    conn = get_conn()
    cur = conn.cursor()
    cur.execute("INSERT OR IGNORE INTO daily_rhythm_v2 (user_space, date_str) VALUES (?, ?)", (space, today))
    cur.execute(
        "UPDATE daily_rhythm_v2 SET note = ? WHERE user_space = ? AND date_str = ?",
        (note, space, today),
    )
    conn.commit()
    conn.close()
    return {"date": today, "note": note, "user_space": space}


def get_cached_expression(expr: str) -> dict[str, Any] | None:
    key = " ".join(expr.strip().lower().split())
    conn = get_conn()
    row = conn.execute(
        "SELECT draft_json FROM expression_cache WHERE expr_key = ?", (key,)
    ).fetchone()
    conn.close()
    if not row:
        return None
    return json.loads(row["draft_json"])


def save_cached_expression(expr: str, draft: dict[str, Any]) -> None:
    key = " ".join(expr.strip().lower().split())
    now = datetime.now().isoformat(timespec="seconds")
    conn = get_conn()
    conn.execute(
        "INSERT OR REPLACE INTO expression_cache (expr_key, draft_json, created_at) VALUES (?, ?, ?)",
        (key, json.dumps(draft, ensure_ascii=False), now),
    )
    conn.commit()
    conn.close()


def save_exam_practice_record(
    mode: str,
    prompt_title: str,
    prompt_text: str,
    source_zh: str,
    user_text: str,
    feedback: dict[str, Any],
    user_space: str = "default",
    duration_sec: int = 0,
) -> dict[str, Any]:
    space = sanitize_space(user_space)
    dur = max(0, int(duration_sec or 0))
    now = datetime.now().isoformat(timespec="seconds")
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        """
        INSERT INTO exam_practice_records
            (user_space, mode, prompt_title, prompt_text, source_zh, user_text, feedback_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (space, mode, prompt_title, prompt_text, source_zh, user_text, json.dumps(feedback, ensure_ascii=False), now),
    )
    rec_id = cur.lastrowid
    mode_labels = {
        "ielts_writing": "雅思写作",
        "cet6_writing": "六级写作",
        "cet6_translation": "六级翻译",
        "ielts_speaking": "雅思口语",
    }
    comp_mod = "exam_speaking" if mode == "ielts_speaking" else "exam_writing"
    comp_snap: dict[str, Any] = {
        "exam_record_id": rec_id,
        "exam_mode": mode,
        "prompt_text": prompt_text or "",
        "source_zh": source_zh or "",
        "user_text": user_text or "",
        "topic_title": prompt_title or "",
    }
    if dur > 0:
        comp_snap["duration_sec"] = dur
    cur.execute(
        """
        INSERT INTO completion_records (
            user_space, module, item_id, title, subtitle,
            score_badge, mastery, note, snapshot_json, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'done', ?, ?, ?)
        """,
        (
            space,
            comp_mod,
            f"examrec_{rec_id}",
            prompt_title or mode_labels.get(mode, "考场练习"),
            mode_labels.get(mode, mode),
            str(feedback.get("score_badge") or "已完成"),
            str(feedback.get("overall_comment") or "")[:90],
            json.dumps(comp_snap, ensure_ascii=False),
            now,
        ),
    )
    conn.commit()
    conn.close()
    return {
        "id": rec_id,
        "mode": mode,
        "prompt_title": prompt_title,
        "prompt_text": prompt_text,
        "source_zh": source_zh,
        "user_text": user_text,
        "feedback": feedback,
        "duration_sec": dur,
        "created_at": now,
    }


def list_exam_practice_records(
    user_space: str = "default",
    mode: str | None = None,
    limit: int = 60,
) -> list[dict[str, Any]]:
    space = sanitize_space(user_space)
    conn = get_conn()
    query = "SELECT * FROM exam_practice_records WHERE user_space = ?"
    params: list[Any] = [space]
    if mode and mode != "all":
        query += " AND mode = ?"
        params.append(mode)
    query += " ORDER BY id DESC LIMIT ?"
    params.append(limit)
    rows = conn.execute(query, params).fetchall()
    dur_rows = conn.execute(
        "SELECT item_id, snapshot_json FROM completion_records WHERE user_space = ? AND item_id LIKE 'examrec_%'",
        (space,),
    ).fetchall()
    conn.close()
    dur_map: dict[int, int] = {}
    for dr in dur_rows:
        item_id = str(dr["item_id"] or "")
        if item_id.startswith("examrec_"):
            try:
                rid = int(item_id[len("examrec_") :])
                snap = json.loads(dr["snapshot_json"] or "{}")
                dval = int(snap.get("duration_sec") or 0)
                if dval > 0:
                    dur_map[rid] = dval
            except Exception:
                continue
    return [
        {
            "id": r["id"],
            "mode": r["mode"],
            "prompt_title": r["prompt_title"],
            "prompt_text": r["prompt_text"],
            "source_zh": r["source_zh"],
            "user_text": r["user_text"],
            "feedback": json.loads(r["feedback_json"]),
            "duration_sec": dur_map.get(r["id"], 0),
            "created_at": r["created_at"],
        }
        for r in rows
    ]


def delete_exam_practice_record(record_id: int, user_space: str = "default") -> bool:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        "DELETE FROM exam_practice_records WHERE id = ? AND user_space = ?",
        (record_id, space),
    )
    ok = cur.rowcount > 0
    conn.commit()
    conn.close()
    return ok


def save_custom_exam_prompt(
    prompt_id: str,
    mode: str,
    badge: str,
    title: str,
    prompt: str,
    source_zh: str = "",
    tip: str = "",
    user_space: str = "default",
    source_type: str = "ai_mock",
    source_url: str = "",
    chart_spec: dict[str, Any] | None = None,
) -> dict[str, Any]:
    space = sanitize_space(user_space)
    stype = source_type if source_type in ("web_real", "ai_mock") else "ai_mock"
    chart_json = json.dumps(chart_spec, ensure_ascii=False) if isinstance(chart_spec, dict) and chart_spec else ""
    now = datetime.now().isoformat(timespec="seconds")
    conn = get_conn()
    conn.execute(
        """
        INSERT INTO exam_custom_prompts
            (id, user_space, mode, badge, title, prompt, source_zh, tip, source_type, source_url, chart_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (prompt_id, space, mode, badge, title, prompt, source_zh, tip, stype, source_url, chart_json, now),
    )
    conn.commit()
    conn.close()
    return {
        "id": prompt_id,
        "mode": mode,
        "badge": badge,
        "title": title,
        "prompt": prompt,
        "source_zh": source_zh,
        "tip": tip,
        "source_type": stype,
        "source_url": source_url,
        "chart_spec": chart_spec if isinstance(chart_spec, dict) else None,
        "is_agent": stype == "ai_mock",
        "created_at": now,
    }


def list_custom_exam_prompts(user_space: str = "default", mode: str | None = None) -> list[dict[str, Any]]:
    space = sanitize_space(user_space)
    conn = get_conn()
    query = "SELECT * FROM exam_custom_prompts WHERE user_space = ?"
    params: list[Any] = [space]
    if mode and mode != "all":
        query += " AND mode = ?"
        params.append(mode)
    query += " ORDER BY created_at DESC"
    rows = conn.execute(query, params).fetchall()
    conn.close()
    out: list[dict[str, Any]] = []
    for r in rows:
        keys = set(r.keys())
        stype = r["source_type"] if "source_type" in keys and r["source_type"] else "ai_mock"
        surl = r["source_url"] if "source_url" in keys and r["source_url"] else ""
        raw_chart = r["chart_json"] if "chart_json" in keys else ""
        parsed_chart = _safe_json_loads(raw_chart, {}) if raw_chart else None
        out.append(
            {
                "id": r["id"],
                "mode": r["mode"],
                "badge": r["badge"],
                "title": r["title"],
                "prompt": r["prompt"],
                "source_zh": r["source_zh"],
                "tip": r["tip"],
                "source_type": stype,
                "source_url": surl,
                "chart_spec": parsed_chart if isinstance(parsed_chart, dict) and parsed_chart else None,
                "is_agent": stype == "ai_mock",
                "created_at": r["created_at"],
            }
        )
    return out


def save_custom_drill(
    drill_id: str,
    exam: str,
    skill: str,
    year_group: str,
    badge: str,
    title: str,
    passage_text: str,
    questions: list[dict[str, Any]],
    voice: str = "en-GB-SoniaNeural",
    source_note: str = "",
    user_space: str = "default",
    source_type: str = "ai_mock",
    source_url: str = "",
    drill_type: str = "mcq",
    word_bank: list[str] | None = None,
    para_letters: list[str] | None = None,
) -> dict[str, Any]:
    space = sanitize_space(user_space)
    stype = source_type if source_type in ("web_real", "ai_mock") else "ai_mock"
    dtype = drill_type if drill_type in ("mcq", "banked_cloze", "para_matching") else "mcq"
    extra: dict[str, Any] = {}
    if word_bank:
        extra["word_bank"] = list(word_bank)
    if para_letters:
        extra["para_letters"] = list(para_letters)
    now = datetime.now().isoformat(timespec="seconds")
    conn = get_conn()
    conn.execute(
        """
        INSERT INTO exam_custom_drills
            (id, user_space, exam, skill, year_group, badge, title, voice, source_note, passage_text, questions_json, source_type, source_url, drill_type, extra_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            drill_id,
            space,
            exam,
            skill,
            year_group,
            badge,
            title,
            voice,
            source_note,
            passage_text,
            json.dumps(questions, ensure_ascii=False),
            stype,
            source_url,
            dtype,
            json.dumps(extra, ensure_ascii=False),
            now,
        ),
    )
    conn.commit()
    conn.close()
    res: dict[str, Any] = {
        "id": drill_id,
        "exam": exam,
        "skill": skill,
        "year_group": year_group,
        "badge": badge,
        "title": title,
        "voice": voice,
        "source_note": source_note,
        "passage_text": passage_text,
        "questions": questions,
        "source_type": stype,
        "source_url": source_url,
        "drill_type": dtype,
        "is_agent": stype == "ai_mock",
        "created_at": now,
    }
    if word_bank:
        res["word_bank"] = list(word_bank)
    if para_letters:
        res["para_letters"] = list(para_letters)
    return res


def list_custom_drills(
    user_space: str = "default", exam: str = "all", skill: str = "all"
) -> list[dict[str, Any]]:
    space = sanitize_space(user_space)
    conn = get_conn()
    query = "SELECT * FROM exam_custom_drills WHERE user_space = ?"
    params: list[Any] = [space]
    if exam and exam != "all":
        query += " AND exam = ?"
        params.append(exam)
    if skill and skill != "all":
        query += " AND skill = ?"
        params.append(skill)
    query += " ORDER BY created_at DESC"
    rows = conn.execute(query, params).fetchall()
    conn.close()
    out: list[dict[str, Any]] = []
    for r in rows:
        keys = set(r.keys())
        stype = r["source_type"] if "source_type" in keys and r["source_type"] else "ai_mock"
        surl = r["source_url"] if "source_url" in keys and r["source_url"] else ""
        dtype = r["drill_type"] if "drill_type" in keys and r["drill_type"] else "mcq"
        extra: dict[str, Any] = {}
        if "extra_json" in keys and r["extra_json"]:
            try:
                extra = json.loads(r["extra_json"]) or {}
            except Exception:
                extra = {}
        item: dict[str, Any] = {
            "id": r["id"],
            "exam": r["exam"],
            "skill": r["skill"],
            "year_group": r["year_group"],
            "badge": r["badge"],
            "title": r["title"],
            "voice": r["voice"],
            "source_note": r["source_note"],
            "passage_text": r["passage_text"],
            "questions": json.loads(r["questions_json"]),
            "source_type": stype,
            "source_url": surl,
            "drill_type": dtype,
            "is_agent": stype == "ai_mock",
            "created_at": r["created_at"],
        }
        if extra.get("word_bank"):
            item["word_bank"] = extra["word_bank"]
        if extra.get("para_letters"):
            item["para_letters"] = extra["para_letters"]
        out.append(item)
    return out


def _passage_dedup_sig(title: str, sentences: list[dict[str, Any]]) -> tuple[str, str]:
    norm_title = " ".join(str(title or "").strip().lower().split())
    first_text = ""
    if isinstance(sentences, list) and sentences:
        first_item = sentences[0]
        if isinstance(first_item, dict):
            first_text = str(first_item.get("text") or "")
        else:
            first_text = str(first_item or "")
    norm_first = " ".join(first_text.strip().lower().split())[:120]
    return norm_title, norm_first


def _passage_richness(sentences: list[dict[str, Any]], vocab: list[Any], questions: list[Any]) -> int:
    score = 0
    if isinstance(sentences, list):
        score += len(sentences)
        for s in sentences:
            if isinstance(s, dict):
                zh = str(s.get("zh") or "").strip()
                if zh and "离线导入" not in zh and "暂未生成译文" not in zh:
                    score += 3
                if str(s.get("core") or "").strip() and "一键 AI 解析" not in str(s.get("core") or ""):
                    score += 2
                if str(s.get("grammar") or "").strip():
                    score += 1
    if isinstance(vocab, list):
        score += len(vocab) * 2
    if isinstance(questions, list):
        score += len(questions) * 2
    return score


def _safe_json_loads(raw: Any, default: Any) -> Any:
    if isinstance(raw, (list, dict)):
        return raw
    if not raw:
        return default
    try:
        parsed = json.loads(str(raw))
        return parsed if isinstance(parsed, type(default)) else default
    except Exception:
        return default


def export_space_snapshot(user_space: str = "default") -> dict[str, Any]:
    """Export all user-scoped syncable data for a study space (custom passages, progress, completions, SM-2 cards)."""
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    _sync_missing_exam_records_to_completions(cur, space)

    p_rows = cur.execute(
        "SELECT * FROM passages WHERE is_custom = 1 AND user_space = ? ORDER BY created_at ASC, id ASC",
        (space,),
    ).fetchall()
    passages: list[dict[str, Any]] = []
    for r in p_rows:
        keys = set(r.keys())
        passages.append(
            {
                "id": r["id"],
                "title": r["title"],
                "subtitle": r["subtitle"] or "",
                "category": r["category"] or "custom",
                "discipline": r["discipline"] or "general",
                "discipline_label": r["discipline_label"] or "",
                "difficulty": r["difficulty"] or "Custom · Academic",
                "word_count": int(r["word_count"] or 0),
                "sentences": _safe_json_loads(r["paragraphs_json"], []),
                "vocab": _safe_json_loads(r["vocab_json"], []),
                "writing_prompt": r["writing_prompt"] or "",
                "writing_hint": r["writing_hint"] or "",
                "sample_rewrite": r["sample_rewrite"] or "",
                "source_note": r["source_note"] or "",
                "questions": _safe_json_loads(r["questions_json"] if "questions_json" in keys else "[]", []),
                "created_at": r["created_at"],
            }
        )

    sp_rows = cur.execute(
        "SELECT * FROM study_progress_v2 WHERE user_space = ? ORDER BY updated_at ASC, passage_id ASC",
        (space,),
    ).fetchall()
    study_progress: list[dict[str, Any]] = []
    for r in sp_rows:
        keys = set(r.keys())
        study_progress.append(
            {
                "passage_id": r["passage_id"],
                "step_listen": int(bool(r["step_listen"])),
                "step_read": int(bool(r["step_read"])),
                "step_write": int(bool(r["step_write"])),
                "step_review": int(bool(r["step_review"])),
                "mastered": int(bool(r["mastered"])) if "mastered" in keys else 0,
                "updated_at": r["updated_at"] or "",
            }
        )

    comp_rows = cur.execute(
        "SELECT * FROM completion_records WHERE user_space = ? ORDER BY completed_at ASC, id ASC",
        (space,),
    ).fetchall()
    completions: list[dict[str, Any]] = [
        {
            "module": r["module"],
            "item_id": r["item_id"],
            "title": r["title"],
            "subtitle": r["subtitle"] or "",
            "score_badge": r["score_badge"] or "",
            "mastery": r["mastery"] or "done",
            "note": r["note"] or "",
            "snapshot": _safe_json_loads(r["snapshot_json"], {}),
            "completed_at": r["completed_at"] or "",
        }
        for r in comp_rows
    ]

    card_rows = cur.execute(
        "SELECT * FROM cards WHERE user_space = ? ORDER BY next_review ASC, id DESC",
        (space,),
    ).fetchall()
    cards = [dict(r) for r in card_rows]

    books = _export_books_for_sync(cur, space)

    tomb_rows = cur.execute(
        "SELECT entity_key, deleted_at FROM deleted_tombstones WHERE user_space = ? AND entity_type = 'completion'",
        (space,),
    ).fetchall()
    deleted_completions = [
        {"key": str(r["entity_key"] or ""), "deleted_at": str(r["deleted_at"] or "")}
        for r in tomb_rows
        if r["entity_key"]
    ]

    conn.close()
    return {
        "user_space": space,
        "passages": passages,
        "study_progress": study_progress,
        "completions": completions,
        "deleted_completions": deleted_completions,
        "cards": cards,
        "books": books,
    }


def merge_space_snapshot(incoming: dict[str, Any], user_space: str = "default") -> dict[str, Any]:
    """
    Bidirectional idempotent full-space merge:
    - Custom / exam-imported passages (deduplicated by ID or (title, first sentence), never downgrading AI analysis)
    - study_progress_v2 (logical OR on step flags & mastered, keeping newest updated_at)
    - completion_records (idempotent deduplication by natural key (module, item_id, completed_at, title, score_badge))
    - SM-2 cards (delegates to merge_sync_cards for 100% compatibility with /api/cards/sync and /m)
    """
    space = sanitize_space(user_space)
    now_iso = datetime.now().isoformat(timespec="seconds")

    # 1. Merge SM-2 flashcards first via battle-tested helper
    cards_res = merge_sync_cards(incoming.get("cards") or [], user_space=space)

    conn = get_conn()
    cur = conn.cursor()
    _sync_missing_exam_records_to_completions(cur, space)

    # 2. Merge custom passages
    passages_added = 0
    passages_updated = 0
    local_custom_rows = cur.execute(
        "SELECT * FROM passages WHERE is_custom = 1 AND user_space = ?",
        (space,),
    ).fetchall()
    local_by_id: dict[str, dict[str, Any]] = {r["id"]: dict(r) for r in local_custom_rows}
    local_by_sig: dict[tuple[str, str], str] = {}
    for pid, row in local_by_id.items():
        sents = _safe_json_loads(row.get("paragraphs_json"), [])
        sig = _passage_dedup_sig(row.get("title", ""), sents)
        if sig[0] or sig[1]:
            local_by_sig[sig] = pid

    builtin_ids = {
        r["id"] for r in cur.execute("SELECT id FROM passages WHERE is_custom = 0").fetchall()
    }
    id_remap: dict[str, str] = {}

    for raw in incoming.get("passages") or []:
        if not isinstance(raw, dict):
            continue
        orig_id = str(raw.get("id") or "").strip()
        title = str(raw.get("title") or "").strip()
        sentences = _safe_json_loads(
            raw.get("sentences") if raw.get("sentences") is not None else raw.get("paragraphs_json"),
            [],
        )
        if not title or not sentences:
            continue
        if orig_id in builtin_ids:
            continue

        vocab = _safe_json_loads(
            raw.get("vocab") if raw.get("vocab") is not None else raw.get("vocab_json"),
            [],
        )
        questions = _safe_json_loads(
            raw.get("questions") if raw.get("questions") is not None else raw.get("questions_json"),
            [],
        )
        subtitle = str(raw.get("subtitle") or "")
        category = str(raw.get("category") or "custom")
        discipline = str(raw.get("discipline") or "general")
        discipline_label = str(raw.get("discipline_label") or "")
        difficulty = str(raw.get("difficulty") or "Custom · Academic")
        writing_prompt = str(
            raw.get("writing_prompt")
            or "Summarize the main idea in 2-3 concise academic sentences."
        )
        writing_hint = str(raw.get("writing_hint") or "")
        sample_rewrite = str(raw.get("sample_rewrite") or "")
        source_note = str(raw.get("source_note") or "")
        created_at = str(raw.get("created_at") or now_iso).strip() or now_iso
        word_count = int(raw.get("word_count") or 0) or sum(
            len(str((s.get("text") if isinstance(s, dict) else s) or "").split()) for s in sentences
        )

        sig = _passage_dedup_sig(title, sentences)
        target_id = ""
        if orig_id and orig_id in local_by_id:
            target_id = orig_id
        elif (sig[0] or sig[1]) and sig in local_by_sig:
            target_id = local_by_sig[sig]

        if target_id:
            if orig_id and orig_id != target_id:
                id_remap[orig_id] = target_id
            cur_row = local_by_id[target_id]
            cur_sents = _safe_json_loads(cur_row.get("paragraphs_json"), [])
            cur_vocab = _safe_json_loads(cur_row.get("vocab_json"), [])
            cur_qs = _safe_json_loads(cur_row.get("questions_json"), [])
            inc_rich = _passage_richness(sentences, vocab, questions)
            cur_rich = _passage_richness(cur_sents, cur_vocab, cur_qs)
            merged_qs = questions if len(questions) > len(cur_qs) else cur_qs
            if inc_rich > cur_rich or len(merged_qs) > len(cur_qs):
                cur.execute(
                    """
                    UPDATE passages
                    SET title = ?, subtitle = ?, category = ?, discipline = ?, discipline_label = ?,
                        difficulty = ?, word_count = ?, paragraphs_json = ?, vocab_json = ?,
                        writing_prompt = ?, writing_hint = ?, sample_rewrite = ?, source_note = ?,
                        questions_json = ?
                    WHERE id = ? AND is_custom = 1 AND user_space = ?
                    """,
                    (
                        title or cur_row["title"],
                        subtitle or cur_row.get("subtitle", ""),
                        category or cur_row.get("category", "custom"),
                        discipline or cur_row.get("discipline", "general"),
                        discipline_label or cur_row.get("discipline_label", ""),
                        difficulty or cur_row.get("difficulty", "Custom · Academic"),
                        word_count if inc_rich > cur_rich else int(cur_row.get("word_count") or word_count),
                        json.dumps(sentences if inc_rich > cur_rich else cur_sents, ensure_ascii=False),
                        json.dumps(vocab if len(vocab) >= len(cur_vocab) else cur_vocab, ensure_ascii=False),
                        writing_prompt or cur_row.get("writing_prompt", ""),
                        writing_hint or cur_row.get("writing_hint", ""),
                        sample_rewrite or cur_row.get("sample_rewrite", ""),
                        source_note or cur_row.get("source_note", ""),
                        json.dumps(merged_qs, ensure_ascii=False),
                        target_id,
                        space,
                    ),
                )
                local_by_id[target_id].update(
                    {
                        "paragraphs_json": json.dumps(sentences if inc_rich > cur_rich else cur_sents, ensure_ascii=False),
                        "vocab_json": json.dumps(vocab if len(vocab) >= len(cur_vocab) else cur_vocab, ensure_ascii=False),
                        "questions_json": json.dumps(merged_qs, ensure_ascii=False),
                    }
                )
                passages_updated += 1
        else:
            # Allocate an ID without colliding with any other space's primary key
            cand_id = orig_id or f"sync_{hashlib.md5((title + '|' + sig[1]).encode('utf-8')).hexdigest()[:10]}"
            conflict = cur.execute("SELECT user_space FROM passages WHERE id = ?", (cand_id,)).fetchone()
            if conflict is not None and conflict["user_space"] != space:
                suffix = hashlib.md5(f"{space}:{cand_id}".encode("utf-8")).hexdigest()[:6]
                cand_id = f"{cand_id[:44]}_{suffix}"
                if cur.execute("SELECT 1 FROM passages WHERE id = ?", (cand_id,)).fetchone():
                    # Already imported under derived ID in this space
                    if orig_id:
                        id_remap[orig_id] = cand_id
                    continue
            if orig_id and orig_id != cand_id:
                id_remap[orig_id] = cand_id
            cur.execute(
                """
                INSERT INTO passages (
                    id, title, subtitle, category, discipline, discipline_label,
                    difficulty, word_count, paragraphs_json, vocab_json,
                    writing_prompt, writing_hint, sample_rewrite, source_note,
                    questions_json, is_custom, user_space, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                """,
                (
                    cand_id,
                    title,
                    subtitle,
                    category,
                    discipline,
                    discipline_label,
                    difficulty,
                    word_count,
                    json.dumps(sentences, ensure_ascii=False),
                    json.dumps(vocab, ensure_ascii=False),
                    writing_prompt,
                    writing_hint,
                    sample_rewrite,
                    source_note,
                    json.dumps(questions, ensure_ascii=False),
                    space,
                    created_at,
                ),
            )
            local_by_id[cand_id] = {
                "id": cand_id,
                "title": title,
                "subtitle": subtitle,
                "category": category,
                "discipline": discipline,
                "discipline_label": discipline_label,
                "difficulty": difficulty,
                "word_count": word_count,
                "paragraphs_json": json.dumps(sentences, ensure_ascii=False),
                "vocab_json": json.dumps(vocab, ensure_ascii=False),
                "writing_prompt": writing_prompt,
                "writing_hint": writing_hint,
                "sample_rewrite": sample_rewrite,
                "source_note": source_note,
                "questions_json": json.dumps(questions, ensure_ascii=False),
                "user_space": space,
                "created_at": created_at,
            }
            if sig[0] or sig[1]:
                local_by_sig[sig] = cand_id
            passages_added += 1

    # 3. Merge study_progress_v2 (logical OR on step completion & mastered)
    progress_added = 0
    progress_updated = 0
    existing_prog = {
        r["passage_id"]: dict(r)
        for r in cur.execute(
            "SELECT * FROM study_progress_v2 WHERE user_space = ?", (space,)
        ).fetchall()
    }
    for raw in incoming.get("study_progress") or []:
        if not isinstance(raw, dict):
            continue
        raw_pid = str(raw.get("passage_id") or "").strip()
        if not raw_pid:
            continue
        pid = id_remap.get(raw_pid, raw_pid)
        s_listen = 1 if raw.get("step_listen") else 0
        s_read = 1 if raw.get("step_read") else 0
        s_write = 1 if raw.get("step_write") else 0
        s_review = 1 if raw.get("step_review") else 0
        s_mastered = 1 if raw.get("mastered") else 0
        inc_upd = str(raw.get("updated_at") or now_iso).strip() or now_iso

        cur_p = existing_prog.get(pid)
        if not cur_p:
            cur.execute(
                """
                INSERT INTO study_progress_v2 (
                    user_space, passage_id, step_listen, step_read, step_write, step_review, mastered, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (space, pid, s_listen, s_read, s_write, s_review, s_mastered, inc_upd),
            )
            existing_prog[pid] = {
                "passage_id": pid,
                "step_listen": s_listen,
                "step_read": s_read,
                "step_write": s_write,
                "step_review": s_review,
                "mastered": s_mastered,
                "updated_at": inc_upd,
            }
            progress_added += 1
        else:
            m_listen = max(int(bool(cur_p.get("step_listen"))), s_listen)
            m_read = max(int(bool(cur_p.get("step_read"))), s_read)
            m_write = max(int(bool(cur_p.get("step_write"))), s_write)
            m_review = max(int(bool(cur_p.get("step_review"))), s_review)
            m_mastered = max(int(bool(cur_p.get("mastered"))), s_mastered)
            m_upd = max(str(cur_p.get("updated_at") or ""), inc_upd)
            changed = (
                m_listen != int(bool(cur_p.get("step_listen")))
                or m_read != int(bool(cur_p.get("step_read")))
                or m_write != int(bool(cur_p.get("step_write")))
                or m_review != int(bool(cur_p.get("step_review")))
                or m_mastered != int(bool(cur_p.get("mastered")))
            )
            if changed:
                cur.execute(
                    """
                    UPDATE study_progress_v2
                    SET step_listen = ?, step_read = ?, step_write = ?, step_review = ?, mastered = ?, updated_at = ?
                    WHERE user_space = ? AND passage_id = ?
                    """,
                    (m_listen, m_read, m_write, m_review, m_mastered, m_upd, space, pid),
                )
                existing_prog[pid].update(
                    {
                        "step_listen": m_listen,
                        "step_read": m_read,
                        "step_write": m_write,
                        "step_review": m_review,
                        "mastered": m_mastered,
                        "updated_at": m_upd,
                    }
                )
                progress_updated += 1

    # 4. Merge completion deletion tombstones first so deleted footprints NEVER resurrect across sync
    tombstone_keys: set[str] = {
        str(r["entity_key"] or "")
        for r in cur.execute(
            "SELECT entity_key FROM deleted_tombstones WHERE user_space = ? AND entity_type = 'completion'",
            (space,),
        ).fetchall()
        if r["entity_key"]
    }
    for raw_tomb in incoming.get("deleted_completions") or []:
        if isinstance(raw_tomb, str):
            t_key = raw_tomb.strip()
            t_at = now_iso
        elif isinstance(raw_tomb, dict):
            t_key = str(raw_tomb.get("key") or "").strip()
            t_at = str(raw_tomb.get("deleted_at") or now_iso).strip() or now_iso
        else:
            continue
        if not t_key:
            continue
        tombstone_keys.add(t_key)
        cur.execute(
            """
            INSERT OR REPLACE INTO deleted_tombstones (user_space, entity_type, entity_key, deleted_at)
            VALUES (?, 'completion', ?, ?)
            """,
            (space, t_key, t_at),
        )

    # Purge any local completion_records matching tombstones and revert only affected daily step flags if emptied
    if tombstone_keys:
        affected_daily: set[tuple[str, str]] = set()
        for r in cur.execute(
            "SELECT id, module, item_id, completed_at, title, score_badge FROM completion_records WHERE user_space = ?",
            (space,),
        ).fetchall():
            rk = _completion_natural_key(r["module"], r["item_id"], r["completed_at"], r["title"], r["score_badge"])
            if rk in tombstone_keys:
                cur.execute("DELETE FROM completion_records WHERE id = ? AND user_space = ?", (r["id"], space))
                if r["module"] in _DAILY_MODULE_COL_MAP and r["item_id"]:
                    affected_daily.add((str(r["module"]), str(r["item_id"])))
        for mod_name, pid_val in affected_daily:
            rem = cur.execute(
                "SELECT COUNT(*) FROM completion_records WHERE user_space = ? AND module = ? AND item_id = ?",
                (space, mod_name, pid_val),
            ).fetchone()[0]
            if rem == 0:
                col_name = _DAILY_MODULE_COL_MAP[mod_name]
                cur.execute(
                    f"UPDATE study_progress_v2 SET {col_name} = 0, updated_at = ? WHERE user_space = ? AND passage_id = ?",
                    (now_iso, space, pid_val),
                )

    # 4b. Merge completion_records idempotently by natural key (skipping any tombstoned records)
    completions_added = 0
    existing_comp_keys = {
        _completion_natural_key(r["module"], r["item_id"], r["completed_at"], r["title"], r["score_badge"])
        for r in cur.execute(
            "SELECT module, item_id, completed_at, title, score_badge FROM completion_records WHERE user_space = ?",
            (space,),
        ).fetchall()
    }
    for raw in incoming.get("completions") or []:
        if not isinstance(raw, dict):
            continue
        module = str(raw.get("module") or "").strip()
        raw_item_id = str(raw.get("item_id") or "").strip()
        title = str(raw.get("title") or "").strip()
        if not module or not raw_item_id or not title:
            continue
        item_id = id_remap.get(raw_item_id, raw_item_id)
        completed_at = str(raw.get("completed_at") or now_iso).strip() or now_iso
        subtitle = str(raw.get("subtitle") or "")
        score_badge = str(raw.get("score_badge") or "")
        mastery = str(raw.get("mastery") or "done")
        if mastery not in ("done", "mastered"):
            mastery = "done"
        note = str(raw.get("note") or "")
        snap = _safe_json_loads(
            raw.get("snapshot") if raw.get("snapshot") is not None else raw.get("snapshot_json"),
            {},
        )
        if isinstance(snap, dict) and snap.get("passage_id") in id_remap:
            snap = dict(snap)
            snap["passage_id"] = id_remap[snap["passage_id"]]

        dedup_key = _completion_natural_key(module, item_id, completed_at, title, score_badge)
        if dedup_key in existing_comp_keys or dedup_key in tombstone_keys:
            continue
        cur.execute(
            """
            INSERT INTO completion_records (
                user_space, module, item_id, title, subtitle,
                score_badge, mastery, note, snapshot_json, completed_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                space,
                module,
                item_id,
                title,
                subtitle,
                score_badge,
                mastery,
                note,
                json.dumps(snap, ensure_ascii=False),
                completed_at,
            ),
        )
        existing_comp_keys.add(dedup_key)
        completions_added += 1

    # 5. Merge library books & reading progress (lightweight metadata + TOC + position)
    books_added, books_updated = _merge_books_for_sync(cur, space, incoming.get("books") or [], now_iso)

    conn.commit()
    conn.close()

    snapshot = export_space_snapshot(user_space=space)
    return {
        "sync_code": space,
        "passages": snapshot["passages"],
        "study_progress": snapshot["study_progress"],
        "completions": snapshot["completions"],
        "deleted_completions": snapshot.get("deleted_completions") or [],
        "cards": snapshot["cards"],
        "books": snapshot["books"],
        "summary": {
            "passages_added": passages_added,
            "passages_updated": passages_updated,
            "passages_total": len(snapshot["passages"]),
            "progress_added": progress_added,
            "progress_updated": progress_updated,
            "progress_total": len(snapshot["study_progress"]),
            "completions_added": completions_added,
            "completions_total": len(snapshot["completions"]),
            "cards_added": cards_res["added"],
            "cards_updated": cards_res["updated"],
            "cards_total": cards_res["total"],
            "books_added": books_added,
            "books_updated": books_updated,
            "books_total": len(snapshot["books"]),
        },
        "stats": get_stats(user_space=space),
    }


# ==================== Book Library (Lazy Per-Chapter Storage & Sync) ====================


def _row_to_book(row: sqlite3.Row, cached_indices: list[int] | None = None) -> dict[str, Any]:
    toc = _safe_json_loads(row["toc_json"], [])
    total = max(1, int(row["total_chapters"] or len(toc) or 1))
    cur_ch = max(0, min(total - 1, int(row["current_chapter"] or 0)))
    cur_prog = max(0.0, min(1.0, float(row["current_progress"] or 0.0)))
    overall = min(1.0, (cur_ch + cur_prog) / total)
    return {
        "id": row["id"],
        "title": row["title"],
        "author": row["author"] or "",
        "level_badge": row["level_badge"] or "",
        "source_type": row["source_type"],
        "source_id": row["source_id"] or "",
        "source_url": row["source_url"] or "",
        "local_file": row["local_file"] or "",
        "toc": toc,
        "total_chapters": total,
        "current_chapter": cur_ch,
        "current_progress": round(cur_prog, 4),
        "overall_progress": round(overall, 4),
        "reading_mode": row["reading_mode"] if row["reading_mode"] in ("scroll", "page") else "scroll",
        "cached_chapters": sorted(cached_indices or []),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def list_books(user_space: str = "default") -> list[dict[str, Any]]:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    rows = cur.execute(
        "SELECT * FROM user_books WHERE user_space = ? ORDER BY updated_at DESC, created_at DESC",
        (space,),
    ).fetchall()
    cached_map: dict[str, list[int]] = {}
    for cr in cur.execute(
        "SELECT book_id, chapter_index FROM book_chapters WHERE user_space = ?",
        (space,),
    ).fetchall():
        cached_map.setdefault(cr["book_id"], []).append(int(cr["chapter_index"]))
    conn.close()
    return [_row_to_book(r, cached_map.get(r["id"], [])) for r in rows]


def get_book(book_id: str, user_space: str = "default") -> dict[str, Any] | None:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    row = cur.execute(
        "SELECT * FROM user_books WHERE id = ? AND user_space = ?",
        (book_id, space),
    ).fetchone()
    if not row:
        conn.close()
        return None
    cached = [
        int(r["chapter_index"])
        for r in cur.execute(
            "SELECT chapter_index FROM book_chapters WHERE user_space = ? AND book_id = ?",
            (space, book_id),
        ).fetchall()
    ]
    conn.close()
    return _row_to_book(row, cached)


def find_book_by_source(source_type: str, source_id: str, user_space: str = "default") -> dict[str, Any] | None:
    if not source_id:
        return None
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    row = cur.execute(
        "SELECT * FROM user_books WHERE user_space = ? AND source_type = ? AND source_id = ?",
        (space, source_type, source_id),
    ).fetchone()
    if not row:
        # Also match same source_id across standard_ebooks/remote_epub fallback
        row = cur.execute(
            "SELECT * FROM user_books WHERE user_space = ? AND source_id = ?",
            (space, source_id),
        ).fetchone()
    if not row:
        conn.close()
        return None
    cached = [
        int(r["chapter_index"])
        for r in cur.execute(
            "SELECT chapter_index FROM book_chapters WHERE user_space = ? AND book_id = ?",
            (space, row["id"]),
        ).fetchall()
    ]
    conn.close()
    return _row_to_book(row, cached)


def create_book_with_first_chapter(
    book_id: str,
    book_data: dict[str, Any],
    first_chapter: dict[str, Any],
    user_space: str = "default",
) -> dict[str, Any]:
    """Insert book metadata + TOC + ONLY Chapter 1 into SQLite (strict lazy chapter loading)."""
    space = sanitize_space(user_space)
    now = datetime.now().isoformat(timespec="seconds")
    toc = book_data.get("toc") or []
    total = max(1, len(toc))

    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        """
        INSERT INTO user_books (
            id, user_space, title, author, level_badge,
            source_type, source_id, source_url, local_file,
            toc_json, total_chapters, current_chapter, current_progress,
            reading_mode, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0.0, 'scroll', ?, ?)
        """,
        (
            book_id,
            space,
            str(book_data.get("title") or "Untitled Book"),
            str(book_data.get("author") or ""),
            str(book_data.get("level_badge") or ""),
            str(book_data.get("source_type") or "remote_epub"),
            str(book_data.get("source_id") or ""),
            str(book_data.get("source_url") or ""),
            str(book_data.get("local_file") or ""),
            json.dumps(toc, ensure_ascii=False),
            total,
            now,
            now,
        ),
    )
    ch_idx = int(first_chapter.get("chapter_index") or 0)
    ch_paras = first_chapter.get("paragraphs") or []
    ch_wc = int(first_chapter.get("word_count") or sum(len(str(p).split()) for p in ch_paras))
    cur.execute(
        """
        INSERT OR REPLACE INTO book_chapters (
            user_space, book_id, chapter_index, title, paragraphs_json, word_count, fetched_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            space,
            book_id,
            ch_idx,
            str(first_chapter.get("title") or f"Chapter {ch_idx + 1}"),
            json.dumps(ch_paras, ensure_ascii=False),
            ch_wc,
            now,
        ),
    )
    conn.commit()
    conn.close()
    return get_book(book_id, user_space=space) or {}


def get_book_chapter(book_id: str, chapter_index: int, user_space: str = "default") -> dict[str, Any] | None:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    row = cur.execute(
        """
        SELECT chapter_index, title, paragraphs_json, word_count, fetched_at
        FROM book_chapters
        WHERE user_space = ? AND book_id = ? AND chapter_index = ?
        """,
        (space, book_id, int(chapter_index)),
    ).fetchone()
    conn.close()
    if not row:
        return None
    return {
        "chapter_index": int(row["chapter_index"]),
        "title": row["title"],
        "paragraphs": _safe_json_loads(row["paragraphs_json"], []),
        "word_count": int(row["word_count"] or 0),
        "fetched_at": row["fetched_at"],
    }


def save_book_chapter(book_id: str, chapter: dict[str, Any], user_space: str = "default") -> dict[str, Any]:
    space = sanitize_space(user_space)
    now = datetime.now().isoformat(timespec="seconds")
    ch_idx = int(chapter.get("chapter_index") or 0)
    paras = chapter.get("paragraphs") or []
    wc = int(chapter.get("word_count") or sum(len(str(p).split()) for p in paras))
    title = str(chapter.get("title") or f"Chapter {ch_idx + 1}")
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        """
        INSERT OR REPLACE INTO book_chapters (
            user_space, book_id, chapter_index, title, paragraphs_json, word_count, fetched_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (space, book_id, ch_idx, title, json.dumps(paras, ensure_ascii=False), wc, now),
    )
    conn.commit()
    conn.close()
    return {
        "chapter_index": ch_idx,
        "title": title,
        "paragraphs": paras,
        "word_count": wc,
        "fetched_at": now,
    }


def update_book_progress(
    book_id: str,
    current_chapter: int,
    current_progress: float,
    reading_mode: str | None = None,
    user_space: str = "default",
) -> dict[str, Any] | None:
    space = sanitize_space(user_space)
    now = datetime.now().isoformat(timespec="seconds")
    conn = get_conn()
    cur = conn.cursor()
    row = cur.execute(
        "SELECT total_chapters, reading_mode FROM user_books WHERE id = ? AND user_space = ?",
        (book_id, space),
    ).fetchone()
    if not row:
        conn.close()
        return None
    total = max(1, int(row["total_chapters"] or 1))
    ch = max(0, min(total - 1, int(current_chapter)))
    prog = max(0.0, min(1.0, float(current_progress)))
    mode = reading_mode if reading_mode in ("scroll", "page") else row["reading_mode"]
    cur.execute(
        """
        UPDATE user_books
        SET current_chapter = ?, current_progress = ?, reading_mode = ?, updated_at = ?
        WHERE id = ? AND user_space = ?
        """,
        (ch, prog, mode, now, book_id, space),
    )
    conn.commit()
    conn.close()
    return get_book(book_id, user_space=space)


def delete_book(book_id: str, user_space: str = "default") -> dict[str, Any] | None:
    space = sanitize_space(user_space)
    conn = get_conn()
    cur = conn.cursor()
    row = cur.execute(
        "SELECT id, local_file FROM user_books WHERE id = ? AND user_space = ?",
        (book_id, space),
    ).fetchone()
    if not row:
        conn.close()
        return None
    deleted = {"id": row["id"], "local_file": row["local_file"] or ""}
    cur.execute("DELETE FROM book_chapters WHERE user_space = ? AND book_id = ?", (space, book_id))
    cur.execute("DELETE FROM user_books WHERE user_space = ? AND id = ?", (space, book_id))
    conn.commit()
    conn.close()
    return deleted


def _export_books_for_sync(cur: sqlite3.Cursor, space: str) -> list[dict[str, Any]]:
    rows = cur.execute(
        "SELECT * FROM user_books WHERE user_space = ? ORDER BY updated_at ASC, created_at ASC",
        (space,),
    ).fetchall()
    out: list[dict[str, Any]] = []
    for r in rows:
        item: dict[str, Any] = {
            "id": r["id"],
            "title": r["title"],
            "author": r["author"] or "",
            "level_badge": r["level_badge"] or "",
            "source_type": r["source_type"],
            "source_id": r["source_id"] or "",
            "source_url": r["source_url"] or "",
            "toc": _safe_json_loads(r["toc_json"], []),
            "total_chapters": int(r["total_chapters"] or 1),
            "current_chapter": int(r["current_chapter"] or 0),
            "current_progress": float(r["current_progress"] or 0.0),
            "reading_mode": r["reading_mode"] or "scroll",
            "created_at": r["created_at"],
            "updated_at": r["updated_at"],
        }
        # For locally uploaded books, attach ONLY the currently active chapter so another device can still read it
        if str(r["source_type"]).startswith("upload_"):
            ch_row = cur.execute(
                """
                SELECT chapter_index, title, paragraphs_json, word_count, fetched_at
                FROM book_chapters
                WHERE user_space = ? AND book_id = ? AND chapter_index = ?
                """,
                (space, r["id"], int(r["current_chapter"] or 0)),
            ).fetchone()
            if ch_row:
                item["active_chapter_cache"] = {
                    "chapter_index": int(ch_row["chapter_index"]),
                    "title": ch_row["title"],
                    "paragraphs": _safe_json_loads(ch_row["paragraphs_json"], []),
                    "word_count": int(ch_row["word_count"] or 0),
                    "fetched_at": ch_row["fetched_at"],
                }
        out.append(item)
    return out


def _merge_books_for_sync(
    cur: sqlite3.Cursor,
    space: str,
    incoming_books: list[dict[str, Any]],
    now_iso: str,
) -> tuple[int, int]:
    added = 0
    updated = 0
    existing_rows = cur.execute(
        "SELECT * FROM user_books WHERE user_space = ?",
        (space,),
    ).fetchall()
    by_id: dict[str, dict[str, Any]] = {r["id"]: dict(r) for r in existing_rows}
    by_src: dict[tuple[str, str], str] = {}
    for bid, r in by_id.items():
        if r.get("source_id"):
            by_src[(str(r.get("source_type") or ""), str(r.get("source_id") or ""))] = bid

    for raw in incoming_books:
        if not isinstance(raw, dict):
            continue
        title = str(raw.get("title") or "").strip()
        if not title:
            continue
        orig_id = str(raw.get("id") or "").strip()
        src_type = str(raw.get("source_type") or "remote_epub").strip()
        src_id = str(raw.get("source_id") or "").strip()
        src_url = str(raw.get("source_url") or "").strip()
        toc = _safe_json_loads(raw.get("toc") if raw.get("toc") is not None else raw.get("toc_json"), [])
        total = max(1, int(raw.get("total_chapters") or len(toc) or 1))
        cur_ch = max(0, min(total - 1, int(raw.get("current_chapter") or 0)))
        cur_prog = max(0.0, min(1.0, float(raw.get("current_progress") or 0.0)))
        mode = raw.get("reading_mode") if raw.get("reading_mode") in ("scroll", "page") else "scroll"
        created_at = str(raw.get("created_at") or now_iso).strip() or now_iso
        updated_at = str(raw.get("updated_at") or now_iso).strip() or now_iso

        target_id = ""
        if orig_id and orig_id in by_id:
            target_id = orig_id
        elif src_id and (src_type, src_id) in by_src:
            target_id = by_src[(src_type, src_id)]

        if target_id:
            cur_row = by_id[target_id]
            if updated_at > str(cur_row.get("updated_at") or ""):
                cur.execute(
                    """
                    UPDATE user_books
                    SET current_chapter = ?, current_progress = ?, reading_mode = ?, updated_at = ?
                    WHERE id = ? AND user_space = ?
                    """,
                    (cur_ch, cur_prog, mode, updated_at, target_id, space),
                )
                cur_row.update(
                    {
                        "current_chapter": cur_ch,
                        "current_progress": cur_prog,
                        "reading_mode": mode,
                        "updated_at": updated_at,
                    }
                )
                updated += 1
        else:
            cand_id = orig_id or f"book_{hashlib.md5((title + '|' + src_id).encode('utf-8')).hexdigest()[:10]}"
            conflict = cur.execute("SELECT user_space FROM user_books WHERE id = ?", (cand_id,)).fetchone()
            if conflict is not None and conflict["user_space"] != space:
                suffix = hashlib.md5(f"{space}:{cand_id}".encode("utf-8")).hexdigest()[:6]
                cand_id = f"{cand_id[:42]}_{suffix}"
                if cur.execute("SELECT 1 FROM user_books WHERE id = ?", (cand_id,)).fetchone():
                    continue
            cur.execute(
                """
                INSERT INTO user_books (
                    id, user_space, title, author, level_badge,
                    source_type, source_id, source_url, local_file,
                    toc_json, total_chapters, current_chapter, current_progress,
                    reading_mode, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    cand_id,
                    space,
                    title,
                    str(raw.get("author") or ""),
                    str(raw.get("level_badge") or ""),
                    src_type,
                    src_id,
                    src_url,
                    json.dumps(toc, ensure_ascii=False),
                    total,
                    cur_ch,
                    cur_prog,
                    mode,
                    created_at,
                    updated_at,
                ),
            )
            by_id[cand_id] = {
                "id": cand_id,
                "source_type": src_type,
                "source_id": src_id,
                "updated_at": updated_at,
            }
            if src_id:
                by_src[(src_type, src_id)] = cand_id
            target_id = cand_id
            added += 1

        # Store lightweight active chapter fallback if present
        active_ch = raw.get("active_chapter_cache")
        if isinstance(active_ch, dict) and active_ch.get("paragraphs"):
            ch_idx = int(active_ch.get("chapter_index") or 0)
            exists_ch = cur.execute(
                "SELECT 1 FROM book_chapters WHERE user_space = ? AND book_id = ? AND chapter_index = ?",
                (space, target_id, ch_idx),
            ).fetchone()
            if not exists_ch:
                paras = active_ch.get("paragraphs") or []
                cur.execute(
                    """
                    INSERT INTO book_chapters (
                        user_space, book_id, chapter_index, title, paragraphs_json, word_count, fetched_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        space,
                        target_id,
                        ch_idx,
                        str(active_ch.get("title") or f"Chapter {ch_idx + 1}"),
                        json.dumps(paras, ensure_ascii=False),
                        int(active_ch.get("word_count") or 0),
                        str(active_ch.get("fetched_at") or now_iso),
                    ),
                )

    return added, updated
