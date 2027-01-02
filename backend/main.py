from __future__ import annotations

import asyncio
import hashlib
import io
import re
import uuid
from contextlib import asynccontextmanager
from typing import Any

import httpx
from fastapi import FastAPI, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import book_library_service as book_svc
from . import database as db
from . import gist_persistence
from .config import (
    ASR_PROVIDER_PRESETS,
    DISCIPLINES,
    FRONTEND_DIR,
    HOST,
    PORT,
    PROVIDER_PRESETS,
    TTS_VOICES,
)
from .difficulty_utils import LEVEL_META
from .exam_drill_bank import BUILTIN_DRILL_SETS, enrich_drill_meta
from .exam_writing_prompts import EXAM_STUDIO_PROMPTS
from .llm_service import (
    build_basic_sentence_item,
    build_passage_from_drill,
    continue_speaking_mock,
    deconstruct_sentence,
    discover_and_build_topic_passage,
    evaluate_speaking_mock,
    explain_drill_questions,
    explain_selected_expression,
    generate_drill_set_via_agent,
    generate_exam_prompt_via_agent,
    get_public_free_status,
    grade_exam_submission,
    grade_writing,
    is_placeholder_field,
    normalize_drill_questions,
    parse_custom_text,
    reparse_existing_passage,
    score_shadowing_pronunciation,
    start_speaking_mock,
    test_connection,
    transcribe_audio,
    translate_sentences_free_fallback,
)
from .seed_data import BUILTIN_PASSAGES
from .tts_service import (
    measure_mp3_duration_sec,
    resolve_cached_audio_path,
    synthesize_drill_listening,
    synthesize_passage_bundle,
    synthesize_speech,
)


def _mask_key(key: str) -> str:
    k = key.strip()
    if not k:
        return ""
    if len(k) <= 8:
        return "*" * len(k)
    return f"{k[:4]}****{k[-4:]}"


def _build_llm_override(
    x_llm_api_key: str | None,
    x_llm_base_url: str | None,
    x_llm_model: str | None,
) -> dict[str, str]:
    override: dict[str, str] = {}
    if x_llm_api_key and x_llm_api_key.strip():
        override["api_key"] = x_llm_api_key.strip()
    if x_llm_base_url and x_llm_base_url.strip():
        override["base_url"] = x_llm_base_url.strip()
    if x_llm_model and x_llm_model.strip():
        override["model"] = x_llm_model.strip()
    return override


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db.init_db()
    db.seed_passages_if_empty(BUILTIN_PASSAGES)
    gist_persistence.bind_event_loop(asyncio.get_running_loop())
    await gist_persistence.restore_all_spaces_from_gist()
    yield
    await gist_persistence.shutdown_flush()


app = FastAPI(
    title="NH English",
    description="Open-source multi-user CET-6, IELTS & Cross-Disciplinary Academic English Studio.",
    version="1.3.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def _static_asset_cache_headers(request, call_next):
    response = await call_next(request)
    path = request.url.path
    if path.startswith("/static/") and path.endswith((".js", ".css")):
        response.headers.setdefault("Cache-Control", "no-cache")
    return response


class ProgressPayload(BaseModel):
    step: str
    done: bool = True


class DeconstructPayload(BaseModel):
    sentence_idx: int
    sentence_text: str
    discipline: str = "General Academic"


class ExplainSelectionPayload(BaseModel):
    expression: str = Field(..., min_length=1, max_length=300)
    context_sentence: str = ""
    discipline: str = "General Academic"
    mode: str = Field(default="auto", pattern="^(dict|ai|auto)$")


class WritingGradePayload(BaseModel):
    passage_id: str
    passage_title: str
    prompt_text: str
    user_text: str = Field(..., min_length=5)
    discipline: str = "General Academic"


class ImportPassagePayload(BaseModel):
    title: str = "Custom Reading Passage"
    raw_text: str = Field(..., min_length=15)
    discipline: str = "general"
    discipline_label: str = "通用学术与社科"
    category: str = "custom"
    use_ai: bool = True


class DiscoverTopicPayload(BaseModel):
    topic: str = Field(..., min_length=2)
    discipline: str = "general"
    discipline_label: str = "通用学术与社科"
    target_level: str = "C1 · IELTS 7.0"
    search_real_papers: bool = True


class CardCreatePayload(BaseModel):
    front: str = Field(..., min_length=1)
    back: str = Field(..., min_length=1)
    phonetic: str = ""
    context_sentence: str = ""
    tag: str = "Academic"
    passage_id: str = ""


class CardReviewPayload(BaseModel):
    quality: int = Field(..., ge=1, le=5)


class SettingsPayload(BaseModel):
    llm_provider: str | None = None
    llm_base_url: str | None = None
    llm_api_key: str | None = None
    llm_model: str | None = None
    asr_provider: str | None = None
    asr_base_url: str | None = None
    asr_api_key: str | None = None
    tts_voice: str | None = None
    user_discipline: str | None = None
    custom_discipline_name: str | None = None
    theme: str | None = None


class RhythmNotePayload(BaseModel):
    note: str = ""


class ExamPracticeGradePayload(BaseModel):
    mode: str = Field(..., pattern="^(ielts_writing|cet6_writing|cet6_translation)$")
    prompt_title: str = "自定义题目"
    prompt_text: str = ""
    source_zh: str = ""
    user_text: str = Field(..., min_length=10)
    duration_sec: int = Field(default=0, ge=0, le=86400)


class ExamAgentPromptPayload(BaseModel):
    mode: str = Field(..., pattern="^(ielts_writing|cet6_writing|cet6_translation)$")
    topic_hint: str = ""
    length_style: str = "standard"
    source_mode: str = Field(default="web_real", pattern="^(web_real|ai_mock)$")


class ExamAgentDrillPayload(BaseModel):
    exam: str = Field(default="cet6", pattern="^(cet6|ielts)$")
    skill: str = Field(default="listening", pattern="^(listening|reading)$")
    topic_hint: str = ""
    section_type: str = ""
    target_level: int = Field(default=3, ge=1, le=4)
    source_mode: str = Field(default="web_real", pattern="^(web_real|ai_mock)$")


class SpeakingStartPayload(BaseModel):
    part: str = Field(default="part1", pattern="^(part1|part2|part3|full)$")
    topic_hint: str = ""


class SpeakingTurnPayload(BaseModel):
    mode: str = Field(default="part1", pattern="^(part1|part2|part3|full)$")
    stage: str = "part1"
    topic_title: str = ""
    transcript_history: list[dict[str, Any]] = Field(default_factory=list)
    user_answer: str = Field(..., min_length=2)
    duration_sec: float = 0.0


class SpeakingEvaluatePayload(BaseModel):
    mode: str = Field(default="part1", pattern="^(part1|part2|part3|full)$")
    topic_title: str = "IELTS Speaking Mock"
    transcript_history: list[dict[str, Any]] = Field(..., min_length=2)


class ShadowScorePayload(BaseModel):
    target_sentence: str = Field(..., min_length=3)
    spoken_transcript: str = Field(..., min_length=1)
    duration_sec: float = 0.0
    asr_confidence: float = 0.0
    linking_hint: str = ""


class CardSyncPayload(BaseModel):
    sync_code: str = Field(..., min_length=2, max_length=40)
    cards: list[dict[str, Any]] = Field(default_factory=list)


class CloudCardSyncPayload(BaseModel):
    sync_code: str = Field(..., min_length=2, max_length=40)
    cloud_base_url: str = "https://nh-english.onrender.com"


class PassageResetPayload(BaseModel):
    step: str = Field(default="all")


class SpaceRenamePayload(BaseModel):
    new_space: str = Field(..., min_length=2, max_length=40)


class SpaceSyncPayload(BaseModel):
    sync_code: str = Field(..., min_length=2, max_length=40)
    passages: list[dict[str, Any]] = Field(default_factory=list)
    study_progress: list[dict[str, Any]] = Field(default_factory=list)
    completions: list[dict[str, Any]] = Field(default_factory=list)
    deleted_completions: list[Any] = Field(default_factory=list)
    cards: list[dict[str, Any]] = Field(default_factory=list)
    books: list[dict[str, Any]] = Field(default_factory=list)


class BookOnlineImportPayload(BaseModel):
    candidate_id: str = ""
    title: str = ""
    author: str = ""
    genre: str = ""
    level_badge: str = ""
    source_type: str = "remote_epub"
    source_id: str = ""
    source_url: str = ""
    fallback_url: str = ""


class BookProgressPayload(BaseModel):
    current_chapter: int = Field(default=0, ge=0)
    current_progress: float = Field(default=0.0, ge=0.0, le=1.0)
    reading_mode: str = Field(default="scroll", pattern="^(scroll|page)$")


class CloudSpaceSyncPayload(BaseModel):
    sync_code: str = Field(..., min_length=2, max_length=40)
    cloud_base_url: str = "https://nh-english.onrender.com"


class TtsLongPayload(BaseModel):
    text: str = Field(..., min_length=1, max_length=8000)
    voice: str = Field(default="en-GB-LibbyNeural")
    rate: float = Field(default=1.0, ge=0.65, le=1.4)


class TtsPassagePayload(BaseModel):
    sentences: list[str] = Field(..., min_length=1, max_length=60)
    voice: str = Field(default="en-GB-LibbyNeural")
    rate: float = Field(default=1.0, ge=0.65, le=1.4)
    pause_ms: int = Field(default=340, ge=120, le=900)
    questions: list[str] = Field(default_factory=list)
    exam: str = Field(default="cet6")
    question_pause_ms: int | None = Field(default=None, ge=2000, le=20000)


class TtsDrillPayload(BaseModel):
    passage_text: str = Field(..., min_length=1, max_length=8000)
    questions: list[str] = Field(default_factory=list)
    voice: str = Field(default="en-US-AvaNeural")
    rate: float = Field(default=0.92, ge=0.65, le=1.4)
    include_questions: bool = True
    exam: str = Field(default="cet6")
    question_pause_ms: int | None = Field(default=None, ge=2000, le=20000)


class DrillImportToLibraryPayload(BaseModel):
    drill_id: str = Field(..., min_length=1, max_length=120)
    exam: str = Field(default="cet6")
    skill: str = Field(default="listening")
    drill_type: str = Field(default="mcq")
    section_code: str = ""
    difficulty_rank: int = 2
    title: str = Field(..., min_length=1, max_length=300)
    passage_text: str = Field(..., min_length=10, max_length=12000)
    source_note: str = ""
    word_bank: list[str] = Field(default_factory=list)
    para_letters: list[str] = Field(default_factory=list)
    questions: list[dict[str, Any]] = Field(default_factory=list)


class DrillExplainPayload(BaseModel):
    title: str = ""
    exam: str = Field(default="cet6")
    skill: str = Field(default="reading")
    drill_type: str = Field(default="mcq")
    passage_text: str = Field(..., min_length=10, max_length=16000)
    word_bank: list[str] = Field(default_factory=list)
    questions: list[dict[str, Any]] = Field(..., min_length=1, max_length=25)
    user_answers: dict[str, int] = Field(default_factory=dict)
    target_indices: list[int] | None = None


class CompletionSavePayload(BaseModel):
    module: str = Field(
        ...,
        pattern="^(daily_listen|daily_read|daily_write|daily_review|daily_mastered|exam_drill|exam_writing|exam_speaking)$",
    )
    item_id: str = Field(..., min_length=1, max_length=160)
    title: str = Field(..., min_length=1, max_length=300)
    subtitle: str = ""
    score_badge: str = ""
    mastery: str = Field(default="done", pattern="^(done|mastered)$")
    note: str = ""
    snapshot: dict[str, Any] = Field(default_factory=dict)


@app.get("/api/bootstrap")
def api_bootstrap(
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    raw_settings = db.get_settings()
    public_free = get_public_free_status(db.sanitize_space(x_user_space))
    is_local_mode = not bool(public_free.get("enabled"))
    local_device_space = db.ensure_local_device_space() if is_local_mode else ""

    req_space = db.sanitize_space(x_user_space)
    # In local desktop mode, seamlessly resolve legacy 'default' requests to this device's unique space
    space = local_device_space if (is_local_mode and req_space == "default" and local_device_space) else req_space

    safe_settings = dict(raw_settings)
    server_key = raw_settings.get("llm_api_key", "")
    server_asr_key = raw_settings.get("asr_api_key", "")
    show_server_mask = is_local_mode or space == "default"
    safe_settings["server_has_api_key"] = bool(server_key.strip())
    safe_settings["llm_api_key_masked"] = _mask_key(server_key) if show_server_mask else ""
    safe_settings["server_has_asr_key"] = bool(server_asr_key.strip())
    safe_settings["asr_api_key_masked"] = _mask_key(server_asr_key) if show_server_mask else ""
    safe_settings["has_api_key"] = bool(server_key.strip()) or bool(public_free["enabled"])
    safe_settings.pop("llm_api_key", None)
    safe_settings.pop("asr_api_key", None)

    return {
        "user_space": space,
        "local_device_space": local_device_space,
        "gist_persistence_enabled": gist_persistence.is_enabled(),
        "settings": safe_settings,
        "public_free": public_free,
        "providers": PROVIDER_PRESETS,
        "asr_providers": ASR_PROVIDER_PRESETS,
        "voices": TTS_VOICES,
        "disciplines": DISCIPLINES,
        "levels": list(LEVEL_META.values()),
        "stats": db.get_stats(user_space=space),
    }


@app.get("/api/passages")
def api_list_passages(
    category: str = Query(default="all"),
    discipline: str = Query(default="all"),
    level: str = Query(default="all"),
    material: str = Query(default="all"),
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    return {
        "passages": db.list_passages(
            user_space=space,
            category=category,
            discipline=discipline,
            level=level,
            material=material,
        )
    }


@app.get("/api/passages/{passage_id}")
async def api_get_passage(
    passage_id: str,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    passage = db.get_passage(passage_id, user_space=space)
    if not passage:
        raise HTTPException(status_code=404, detail="Passage not found")

    # Auto-heal any legacy offline-placeholder sentences or Chinese-only writing_prompt on first open
    sents = list(passage.get("sentences") or [])
    need_sent_heal = any(
        is_placeholder_field(s.get("zh"))
        or is_placeholder_field(s.get("core"))
        or is_placeholder_field(s.get("grammar"))
        or str(s.get("linking") or "").startswith(("按意群与标点自然停顿", "按标点与介词短语"))
        for s in sents
    )
    wp = str(passage.get("writing_prompt") or "").strip()
    need_wp_heal = bool(passage.get("is_custom") and wp and re.search(r"[\u4e00-\u9fff]", wp))

    if need_sent_heal or need_wp_heal:
        patch: dict[str, Any] = {}
        if need_sent_heal:
            missing_zh_idxs = [i for i, s in enumerate(sents) if is_placeholder_field(s.get("zh"))]
            zh_map: dict[int, str] = {}
            if missing_zh_idxs:
                fetched = await translate_sentences_free_fallback([str(sents[i].get("text") or "") for i in missing_zh_idxs])
                for idx_pos, z in zip(missing_zh_idxs, fetched):
                    if z:
                        zh_map[idx_pos] = z
            healed = []
            for i, s in enumerate(sents):
                orig = str(s.get("text") or "").strip()
                zh_val = zh_map.get(i, "") if i in missing_zh_idxs else str(s.get("zh") or "").strip()
                healed.append(
                    build_basic_sentence_item(
                        orig_text=orig,
                        zh=zh_val,
                        core=str(s.get("core") or "").strip(),
                        grammar=str(s.get("grammar") or "").strip(),
                        linking=str(s.get("linking") or "").strip(),
                        cloze_words=s.get("cloze_words") if isinstance(s.get("cloze_words"), list) else None,
                    )
                )
            patch["sentences"] = healed
        if need_wp_heal:
            # Keep the English part if bilingual, otherwise fall back to a clean English summary prompt
            en_only = re.sub(r"[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+[^A-Za-z]*", " ", wp)
            en_only = re.sub(r"\s+", " ", en_only).strip(" :：—-–")
            patch["writing_prompt"] = (
                en_only
                if len(en_only.split()) >= 7
                else "In 2–3 clear English sentences, summarize the main argument or key takeaway of this passage in your own words."
            )
        updated = db.update_passage_full_analysis(passage_id, patch, user_space=space)
        if updated:
            passage = updated

    return {"passage": passage}


@app.post("/api/passages/discover")
async def api_discover_topic_passage(
    payload: DiscoverTopicPayload,
    x_user_space: str | None = Header(default="default"),
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    try:
        generated = await discover_and_build_topic_passage(
            topic=payload.topic,
            discipline_label=payload.discipline_label,
            target_level=payload.target_level,
            search_real_papers=payload.search_real_papers,
            llm_override=override,
        )
        new_id = f"ai_{uuid.uuid4().hex[:8]}"
        t_low = (payload.target_level or "").lower()
        inferred_cat = "cet6" if ("cet" in t_low or "六级" in t_low) else ("ielts" if ("ielts" in t_low or "雅思" in t_low) else "academic")
        saved = db.insert_custom_passage(
            {
                "id": new_id,
                "title": generated["title"],
                "subtitle": generated.get("subtitle", payload.topic),
                "category": inferred_cat,
                "discipline": payload.discipline,
                "discipline_label": payload.discipline_label,
                "difficulty": generated.get("difficulty", payload.target_level),
                "sentences": generated["sentences"],
                "vocab": generated.get("vocab", []),
                "writing_prompt": generated["writing_prompt"],
                "writing_hint": generated.get("writing_hint", ""),
                "sample_rewrite": generated.get("sample_rewrite", ""),
                "source_note": generated.get("source_note", ""),
            },
            user_space=space,
        )
        gist_persistence.schedule_backup(space)
        return {"passage": saved, "stats": db.get_stats(user_space=space)}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/passages/import")
async def api_import_passage(
    payload: ImportPassagePayload,
    x_user_space: str | None = Header(default="default"),
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    try:
        parsed = await parse_custom_text(
            title=payload.title,
            raw_text=payload.raw_text,
            discipline_label=payload.discipline_label,
            use_ai=payload.use_ai,
            llm_override=override,
            user_space=space,
        )
        new_id = f"custom_{uuid.uuid4().hex[:8]}"
        from .difficulty_utils import compute_difficulty_profile

        prof = compute_difficulty_profile(
            sentences=parsed["sentences"],
            vocab=parsed.get("vocab", []),
            category=payload.category or "custom",
            difficulty_str="",
            passage_id=new_id,
            source_note=parsed.get("source_note", ""),
            subtitle=parsed.get("subtitle", payload.discipline_label),
        )
        saved = db.insert_custom_passage(
            {
                "id": new_id,
                "title": parsed.get("title", payload.title),
                "subtitle": parsed.get("subtitle", payload.discipline_label),
                "category": payload.category,
                "discipline": payload.discipline,
                "discipline_label": payload.discipline_label,
                "difficulty": f"{prof['cefr']} · {prof['label']}",
                "sentences": parsed["sentences"],
                "vocab": parsed.get("vocab", []),
                "writing_prompt": parsed.get(
                    "writing_prompt",
                    "Summarize the main idea in 2–3 concise academic sentences.",
                ),
                "writing_hint": parsed.get("writing_hint", ""),
                "sample_rewrite": parsed.get("sample_rewrite", ""),
                "source_note": parsed.get("source_note", ""),
            },
            user_space=space,
        )
        gist_persistence.schedule_backup(space)
        return {
            "passage": saved,
            "stats": db.get_stats(user_space=space),
            "ai_parsed": bool(parsed.get("ai_parsed", False)),
            "ai_warning": str(parsed.get("ai_warning") or ""),
        }
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/passages/{passage_id}/reparse")
async def api_reparse_passage(
    passage_id: str,
    x_user_space: str | None = Header(default="default"),
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    passage = db.get_passage(passage_id, user_space=space)
    if not passage:
        raise HTTPException(status_code=404, detail="Passage not found")
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    try:
        enriched = await reparse_existing_passage(
            passage=passage,
            llm_override=override,
            user_space=space,
        )
        updated = db.update_passage_full_analysis(passage_id, enriched, user_space=space)
        gist_persistence.schedule_backup(space)
        return {
            "passage": updated,
            "ai_parsed": True,
            "ai_warning": str(enriched.get("ai_warning") or ""),
        }
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/api/passages/{passage_id}")
def api_delete_passage(
    passage_id: str,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    ok = db.delete_custom_passage(passage_id, user_space=space)
    if not ok:
        raise HTTPException(status_code=404, detail="Only your custom passages can be deleted")
    gist_persistence.schedule_backup(space)
    return {"deleted": True, "stats": db.get_stats(user_space=space)}


@app.post("/api/passages/{passage_id}/progress")
def api_update_progress(
    passage_id: str,
    payload: ProgressPayload,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    try:
        progress = db.update_progress(passage_id, payload.step, payload.done, user_space=space)
        gist_persistence.schedule_backup(space)
        return {"progress": progress, "stats": db.get_stats(user_space=space)}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/passages/{passage_id}/reset")
def api_reset_passage_progress(
    passage_id: str,
    payload: PassageResetPayload | None = None,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    step = (payload.step if payload else "all") or "all"
    progress = db.reset_passage_progress(passage_id, step=step, user_space=space)
    gist_persistence.schedule_backup(space)
    return {"progress": progress, "step": step, "stats": db.get_stats(user_space=space)}


@app.get("/api/completions")
def api_list_completions(
    module: str = Query(default="all"),
    limit: int = Query(default=80, ge=1, le=200),
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    return db.list_completion_records(module=module, limit=limit, user_space=space)


@app.post("/api/completions")
def api_save_completion(
    payload: CompletionSavePayload,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    record, progress = db.save_completion_record(
        module=payload.module,
        item_id=payload.item_id,
        title=payload.title,
        subtitle=payload.subtitle,
        score_badge=payload.score_badge,
        mastery=payload.mastery,
        note=payload.note,
        snapshot=payload.snapshot,
        user_space=space,
    )
    gist_persistence.schedule_backup(space)
    return {
        "record": record,
        "progress": progress,
        "stats": db.get_stats(user_space=space),
    }


@app.delete("/api/completions/{record_id}")
def api_delete_completion(
    record_id: int,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    res = db.delete_completion_record(record_id, user_space=space)
    if not res:
        raise HTTPException(status_code=404, detail="Completion record not found")
    gist_persistence.schedule_backup(space)
    return {
        "deleted": True,
        "module": res.get("module", ""),
        "item_id": res.get("item_id", ""),
        "progress": res.get("progress"),
        "stats": db.get_stats(user_space=space),
    }


@app.post("/api/passages/{passage_id}/deconstruct")
async def api_deconstruct_sentence(
    passage_id: str,
    payload: DeconstructPayload,
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
) -> dict[str, Any]:
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    try:
        enriched = await deconstruct_sentence(
            payload.sentence_text, payload.discipline, llm_override=override
        )
        updated = db.update_passage_sentence(
            passage_id,
            payload.sentence_idx,
            {
                "zh": enriched.get("zh", ""),
                "core": enriched.get("core", ""),
                "grammar": enriched.get("grammar", ""),
                "linking": enriched.get("linking", ""),
                "cloze_words": enriched.get("cloze_words", []),
            },
        )
        return {"sentence": updated, "key_expressions": enriched.get("key_expressions", [])}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/cards/explain")
async def api_explain_selection(
    payload: ExplainSelectionPayload,
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
) -> dict[str, Any]:
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    mode = payload.mode if payload.mode in ("dict", "ai", "auto") else "auto"
    norm_expr = " ".join(payload.expression.strip().lower().split())
    ctx_sig = hashlib.md5(payload.context_sentence.strip().lower().encode("utf-8")).hexdigest()[:8] if payload.context_sentence.strip() else "noctx"
    is_single = bool(re.fullmatch(r"[A-Za-z]+(?:[-'][A-Za-z]+)*", payload.expression.strip().strip(".,;:!?\"'()[]{}“”‘’—–")))

    try:
        cached: dict[str, Any] | None = None
        if mode == "dict":
            cached = db.get_cached_expression(f"dict2::{norm_expr}")
        elif mode == "ai":
            cached = db.get_cached_expression(f"ai2::{norm_expr}::{ctx_sig}")
        else:
            cached = db.get_cached_expression(f"dict2::{norm_expr}" if is_single else f"ai2::{norm_expr}::{ctx_sig}")

        if cached:
            result = dict(cached)
            if payload.context_sentence and not result.get("context_sentence"):
                result["context_sentence"] = payload.context_sentence
            return {
                "draft": result,
                "cached": True,
                "mode": mode,
                "ai_used": bool(result.get("ai_used", mode == "ai")),
            }

        card_draft = await explain_selected_expression(
            expression=payload.expression,
            context_sentence=payload.context_sentence,
            discipline=payload.discipline,
            llm_override=override,
            mode=mode,
        )
        is_fallback = bool(card_draft.pop("_is_fallback", False))
        ai_used = bool(card_draft.get("ai_used", False))
        if not is_fallback:
            if mode == "dict" or (mode == "auto" and not ai_used):
                db.save_cached_expression(f"dict2::{norm_expr}", card_draft)
            elif mode == "ai" or ai_used:
                db.save_cached_expression(f"ai2::{norm_expr}::{ctx_sig}", card_draft)
        return {
            "draft": card_draft,
            "cached": False,
            "fallback": is_fallback,
            "mode": mode,
            "ai_used": ai_used,
        }
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/writing/grade")
async def api_grade_writing(
    payload: WritingGradePayload,
    x_user_space: str | None = Header(default="default"),
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    try:
        feedback = await grade_writing(
            passage_title=payload.passage_title,
            prompt_text=payload.prompt_text,
            user_text=payload.user_text,
            discipline=payload.discipline,
            llm_override=override,
        )
        saved = db.save_writing_submission(
            passage_id=payload.passage_id,
            prompt=payload.prompt_text,
            user_text=payload.user_text,
            feedback=feedback,
            user_space=space,
        )
        return {"submission": saved, "stats": db.get_stats(user_space=space)}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/tts")
async def api_tts(
    text: str = Query(..., min_length=1, max_length=5000),
    voice: str = Query(default="en-GB-LibbyNeural"),
    rate: float = Query(default=1.0, ge=0.65, le=1.4),
):
    try:
        audio_path = await synthesize_speech(text=text, voice=voice, rate=rate)
        return FileResponse(
            str(audio_path),
            media_type="audio/mpeg",
            headers={"Cache-Control": "public, max-age=86400"},
        )
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"TTS 语音合成暂时不可用：{exc}") from exc


@app.post("/api/tts")
async def api_tts_post(payload: TtsLongPayload) -> dict[str, Any]:
    """Synthesize long exam listening dialogues/passages (no URL length limit) and return cached MP3 URL + duration."""
    try:
        audio_path = await synthesize_speech(
            text=payload.text, voice=payload.voice, rate=payload.rate
        )
        cache_key = audio_path.stem
        duration_sec = measure_mp3_duration_sec(audio_path.read_bytes())
        return {
            "cache_key": cache_key,
            "audio_url": f"/api/tts/cache/{cache_key}.mp3",
            "duration_sec": duration_sec,
            "voice": payload.voice,
            "rate": payload.rate,
        }
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"TTS 语音合成暂时不可用：{exc}") from exc


@app.post("/api/tts/passage")
async def api_tts_passage(payload: TtsPassagePayload) -> dict[str, Any]:
    """Generate & cache one unified full-passage MP3 with exact sentence (and optional question) timestamps."""
    try:
        return await synthesize_passage_bundle(
            sentences=payload.sentences,
            voice=payload.voice,
            rate=payload.rate,
            pause_ms=payload.pause_ms,
            questions=payload.questions,
            exam=payload.exam,
            question_pause_ms=payload.question_pause_ms,
        )
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"整篇音频合成暂时不可用：{exc}") from exc


@app.post("/api/tts/drill")
async def api_tts_drill(payload: TtsDrillPayload) -> dict[str, Any]:
    """Generate & cache full exam listening audio with optional appended spoken questions & exam pauses."""
    try:
        return await synthesize_drill_listening(
            passage_text=payload.passage_text,
            questions=payload.questions,
            voice=payload.voice,
            rate=payload.rate,
            include_questions=payload.include_questions,
            exam=payload.exam,
            question_pause_ms=payload.question_pause_ms,
        )
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"考场听力音频合成暂时不可用：{exc}") from exc


@app.get("/api/tts/cache/{cache_key}.mp3")
def api_tts_cache_file(cache_key: str):
    path = resolve_cached_audio_path(cache_key)
    if not path:
        raise HTTPException(status_code=404, detail="Cached audio not found")
    return FileResponse(
        str(path),
        media_type="audio/mpeg",
        headers={"Cache-Control": "public, max-age=604800"},
    )


@app.post("/api/asr")
async def api_asr(
    file: UploadFile = File(...),
    lang: str = Form(default="en"),
    x_user_space: str | None = Header(default="default"),
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
    x_asr_api_key: str | None = Header(default=None),
    x_asr_base_url: str | None = Header(default=None),
) -> dict[str, str]:
    space = db.sanitize_space(x_user_space)
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    asr_override: dict[str, str] = {}
    if x_asr_api_key and x_asr_api_key.strip():
        asr_override["api_key"] = x_asr_api_key.strip()
    if x_asr_base_url and x_asr_base_url.strip():
        asr_override["base_url"] = x_asr_base_url.strip()
    try:
        audio_bytes = await file.read()
        if not audio_bytes:
            return {"text": ""}
        if len(audio_bytes) > 15 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="录音文件过大（超过 15MB），请分段录音后再转写。")
        result = await transcribe_audio(
            audio_bytes=audio_bytes,
            filename=file.filename,
            mime_type=file.content_type,
            lang=lang,
            llm_override=override,
            user_space=space,
            asr_override=asr_override,
        )
        return {"text": str(result.get("text") or "").strip()}
    except HTTPException:
        raise
    except Exception as exc:
        msg = str(exc)
        status_code = 422 if "[ASR_UNSUPPORTED_PROVIDER]" in msg else 400
        raise HTTPException(status_code=status_code, detail=msg.replace("[ASR_UNSUPPORTED_PROVIDER]", "").strip()) from exc


@app.get("/api/cards")
def api_list_cards(
    due_only: bool = Query(default=False),
    tag: str = Query(default="all"),
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    return {
        "cards": db.list_cards(user_space=space, due_only=due_only, tag=tag),
        "stats": db.get_stats(user_space=space),
    }


@app.post("/api/cards")
def api_add_card(
    payload: CardCreatePayload,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    card = db.add_card(
        front=payload.front,
        back=payload.back,
        phonetic=payload.phonetic,
        context_sentence=payload.context_sentence,
        tag=payload.tag,
        passage_id=payload.passage_id,
        user_space=space,
    )
    gist_persistence.schedule_backup(space)
    return {"card": card, "stats": db.get_stats(user_space=space)}


@app.post("/api/cards/{card_id}/review")
def api_review_card(
    card_id: int,
    payload: CardReviewPayload,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    updated = db.review_card_sm2(card_id, payload.quality, user_space=space)
    if not updated:
        raise HTTPException(status_code=404, detail="Card not found")
    gist_persistence.schedule_backup(space)
    return {"card": updated, "stats": db.get_stats(user_space=space)}


@app.delete("/api/cards/{card_id}")
def api_delete_card(
    card_id: int,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    ok = db.delete_card(card_id, user_space=space)
    if not ok:
        raise HTTPException(status_code=404, detail="Card not found")
    gist_persistence.schedule_backup(space)
    return {"deleted": True, "stats": db.get_stats(user_space=space)}


@app.post("/api/cards/sync")
def api_sync_cards(payload: CardSyncPayload) -> dict[str, Any]:
    """Bidirectional SM-2 card sync endpoint used by both Mobile /m page and Desktop local relay."""
    sync_space = db.sanitize_space(payload.sync_code)
    result = db.merge_sync_cards(payload.cards, user_space=sync_space)
    gist_persistence.schedule_backup(sync_space)
    return {
        "sync_code": sync_space,
        "cards": result["cards"],
        "added": result["added"],
        "updated": result["updated"],
        "total": result["total"],
        "stats": db.get_stats(user_space=sync_space),
    }


@app.post("/api/cards/cloud-sync")
async def api_cloud_sync_cards(
    payload: CloudCardSyncPayload,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    """Local desktop backend relays local cards to/from Render cloud sync endpoint and merges back locally."""
    local_space = db.sanitize_space(x_user_space)
    sync_code = db.sanitize_space(payload.sync_code)
    cloud_base = (payload.cloud_base_url or "https://nh-english.onrender.com").strip().rstrip("/")
    if not cloud_base.startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="云端中转地址必须以 http:// 或 https:// 开头")

    local_cards = db.list_cards(user_space=local_space, due_only=False)
    try:
        async with httpx.AsyncClient(timeout=35.0, follow_redirects=True) as client:
            resp = await client.post(
                f"{cloud_base}/api/cards/sync",
                json={"sync_code": sync_code, "cards": local_cards},
            )
            if resp.status_code >= 400:
                raise HTTPException(
                    status_code=502,
                    detail=f"云端同步服务返回 HTTP {resp.status_code}（若云端刚唤醒请等待 10 秒重试）：{resp.text[:160]}",
                )
            cloud_data = resp.json()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"连接云端同步中转站（{cloud_base}）超时或失败（Render 免费版休眠首次唤醒可能需 15 秒，请再点一次）：{exc}",
        ) from exc

    merged_local = db.merge_sync_cards(cloud_data.get("cards") or [], user_space=local_space)
    mobile_url = f"{cloud_base}/m?code={sync_code}"
    return {
        "sync_code": sync_code,
        "mobile_url": mobile_url,
        "pushed_count": len(local_cards),
        "cloud_total": cloud_data.get("total", len(merged_local["cards"])),
        "local_added": merged_local["added"],
        "local_updated": merged_local["updated"],
        "local_total": merged_local["total"],
        "stats": db.get_stats(user_space=local_space),
    }


@app.post("/api/space/rename")
def api_rename_space(
    payload: SpaceRenamePayload,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    """Rename current study space ID while losslessly preserving all local articles, cards, books, progress & footprints."""
    old_space = db.sanitize_space(x_user_space)
    new_space = db.sanitize_space(payload.new_space)
    if len(new_space) < 2 or new_space == "default":
        raise HTTPException(status_code=400, detail="请输入至少 2 位自定义书房号（不能使用 default）")
    public_free = get_public_free_status(old_space)
    is_local_mode = not bool(public_free.get("enabled"))
    cur_local_default = db.sanitize_space(db.get_settings().get("local_device_space", ""))
    update_default = is_local_mode and (old_space in ("default", cur_local_default) or not cur_local_default)
    res = db.rename_user_space(old_space, new_space, update_local_default=update_default)
    gist_persistence.schedule_backup(new_space)
    return {
        **res,
        "stats": db.get_stats(user_space=new_space),
    }


@app.get("/api/space/export")
def api_export_space(
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    """Export current user-space full snapshot (custom passages, study progress, completions, SM-2 cards)."""
    space = db.sanitize_space(x_user_space)
    return db.export_space_snapshot(user_space=space)


@app.post("/api/space/sync")
def api_sync_space(payload: SpaceSyncPayload) -> dict[str, Any]:
    """Full idempotent study-space merge covering custom passages, study progress, completions, SM-2 cards, and books."""
    sync_space = db.sanitize_space(payload.sync_code)
    result = db.merge_space_snapshot(
        {
            "passages": payload.passages,
            "study_progress": payload.study_progress,
            "completions": payload.completions,
            "deleted_completions": payload.deleted_completions,
            "cards": payload.cards,
            "books": payload.books,
        },
        user_space=sync_space,
    )
    gist_persistence.schedule_backup(sync_space)
    return result


@app.post("/api/space/cloud-sync")
async def api_cloud_sync_space(
    payload: CloudSpaceSyncPayload,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    """Local desktop backend relays full study-space snapshot to/from Render cloud /api/space/sync and merges back locally."""
    local_space = db.sanitize_space(x_user_space)
    sync_code = db.sanitize_space(payload.sync_code)
    cloud_base = (payload.cloud_base_url or "https://nh-english.onrender.com").strip().rstrip("/")
    if not cloud_base.startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="云端中转地址必须以 http:// 或 https:// 开头")

    local_snap = db.export_space_snapshot(user_space=local_space)
    is_loopback = any(h in cloud_base.lower() for h in ("127.0.0.1", "localhost"))
    try:
        async with httpx.AsyncClient(
            timeout=45.0,
            follow_redirects=True,
            trust_env=not is_loopback,
        ) as client:
            resp = await client.post(
                f"{cloud_base}/api/space/sync",
                json={
                    "sync_code": sync_code,
                    "passages": local_snap["passages"],
                    "study_progress": local_snap["study_progress"],
                    "completions": local_snap["completions"],
                    "deleted_completions": local_snap.get("deleted_completions") or [],
                    "cards": local_snap["cards"],
                    "books": local_snap.get("books") or [],
                },
            )
            if resp.status_code == 404:
                # Graceful fallback if cloud host has not yet rolled out /api/space/sync
                card_resp = await client.post(
                    f"{cloud_base}/api/cards/sync",
                    json={"sync_code": sync_code, "cards": local_snap["cards"]},
                )
                if card_resp.status_code >= 400:
                    raise HTTPException(
                        status_code=502,
                        detail=f"云端同步服务返回 HTTP {card_resp.status_code}：{card_resp.text[:160]}",
                    )
                card_data = card_resp.json()
                merged_cards = db.merge_sync_cards(card_data.get("cards") or [], user_space=local_space)
                return {
                    "sync_code": sync_code,
                    "fallback_cards_only": True,
                    "space_url": f"{cloud_base}/?space={sync_code}",
                    "mobile_url": f"{cloud_base}/m?code={sync_code}",
                    "pushed": {
                        "passages": len(local_snap["passages"]),
                        "study_progress": len(local_snap["study_progress"]),
                        "completions": len(local_snap["completions"]),
                        "cards": len(local_snap["cards"]),
                    },
                    "local_summary": {
                        "passages_added": 0,
                        "passages_updated": 0,
                        "passages_total": len(local_snap["passages"]),
                        "progress_added": 0,
                        "progress_updated": 0,
                        "progress_total": len(local_snap["study_progress"]),
                        "completions_added": 0,
                        "completions_total": len(local_snap["completions"]),
                        "cards_added": merged_cards["added"],
                        "cards_updated": merged_cards["updated"],
                        "cards_total": merged_cards["total"],
                    },
                    "stats": db.get_stats(user_space=local_space),
                }
            if resp.status_code >= 400:
                raise HTTPException(
                    status_code=502,
                    detail=f"云端全量同步返回 HTTP {resp.status_code}（若云端刚唤醒请等待 10 秒重试）：{resp.text[:160]}",
                )
            cloud_data = resp.json()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"连接云端同步服务（{cloud_base}）超时或失败（Render 免费版休眠首次唤醒可能需 15 秒，请再点一次）：{exc}",
        ) from exc

    merged_local = db.merge_space_snapshot(cloud_data, user_space=local_space)
    return {
        "sync_code": sync_code,
        "fallback_cards_only": False,
        "space_url": f"{cloud_base}/?space={sync_code}",
        "mobile_url": f"{cloud_base}/m?code={sync_code}",
        "pushed": {
            "passages": len(local_snap["passages"]),
            "study_progress": len(local_snap["study_progress"]),
            "completions": len(local_snap["completions"]),
            "cards": len(local_snap["cards"]),
            "books": len(local_snap.get("books") or []),
        },
        "cloud_summary": cloud_data.get("summary") or {},
        "local_summary": merged_local["summary"],
        "stats": merged_local["stats"],
    }


@app.get("/api/qr.svg")
def api_qr_svg(text: str = Query(..., min_length=1, max_length=600)):
    """Pure-Python crisp vector QR code SVG (zero Pillow/PIL dependency)."""
    import qrcode
    import qrcode.image.svg

    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=2,
    )
    qr.add_data(text)
    qr.make(fit=True)
    img = qr.make_image(image_factory=qrcode.image.svg.SvgPathImage)
    buf = io.BytesIO()
    img.save(buf)
    svg_bytes = buf.getvalue()
    return Response(content=svg_bytes, media_type="image/svg+xml")


@app.get("/api/cards/export/anki")
def api_export_anki(
    space: str = Query(default="default"),
    x_user_space: str | None = Header(default=None),
):
    resolved = db.sanitize_space(x_user_space or space)
    cards = db.list_cards(user_space=resolved, due_only=False)
    lines = []
    for c in cards:
        front = c["front"].replace("\t", " ").replace("\n", "<br>")
        if c.get("phonetic"):
            front = f"{front}<br><small>{c['phonetic']}</small>"
        back = c["back"].replace("\t", " ").replace("\n", "<br>")
        if c.get("context_sentence"):
            ctx = c["context_sentence"].replace("\t", " ").replace("\n", " ")
            back = f"{back}<br><br><i>{ctx}</i>"
        tag = (c.get("tag") or "NH_English").replace(" ", "_")
        lines.append(f"{front}\t{back}\t{tag}")
    tsv = "\n".join(lines)
    return PlainTextResponse(
        content=tsv,
        media_type="text/tab-separated-values; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="nh_english_anki_cards.tsv"'},
    )


@app.post("/api/settings")
def api_save_settings(
    payload: SettingsPayload,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    public_free = get_public_free_status(space)
    is_local_mode = not bool(public_free.get("enabled"))
    allow_server_persist = is_local_mode or space == "default"
    data = payload.model_dump(exclude_none=True)
    # Only persist server-wide settings in local desktop mode; cloud multi-user browsers keep private keys in localStorage
    if allow_server_persist:
        if "llm_api_key" in data and "****" in data["llm_api_key"]:
            data.pop("llm_api_key", None)
        if "asr_api_key" in data and "****" in data["asr_api_key"]:
            data.pop("asr_api_key", None)
        updated = db.save_settings(data)
    else:
        updated = db.get_settings()
    safe = dict(updated)
    raw_key = updated.get("llm_api_key", "")
    raw_asr_key = updated.get("asr_api_key", "")
    safe["server_has_api_key"] = bool(raw_key.strip())
    safe["llm_api_key_masked"] = _mask_key(raw_key) if allow_server_persist else ""
    safe["server_has_asr_key"] = bool(raw_asr_key.strip())
    safe["asr_api_key_masked"] = _mask_key(raw_asr_key) if allow_server_persist else ""
    safe["has_api_key"] = bool(raw_key.strip())
    safe.pop("llm_api_key", None)
    safe.pop("asr_api_key", None)
    return {"settings": safe}


@app.post("/api/settings/test")
async def api_test_settings(
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
) -> dict[str, Any]:
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    try:
        return await test_connection(llm_override=override)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/rhythm/note")
def api_save_rhythm_note(
    payload: RhythmNotePayload,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    return db.save_today_note(payload.note, user_space=space)


@app.get("/api/exam-studio/prompts")
def api_exam_studio_prompts(
    mode: str = Query(default="all"),
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    custom = db.list_custom_exam_prompts(user_space=space, mode=mode)
    builtin = [
        {**p, "source_type": "builtin", "source_url": "", "is_agent": False}
        for p in EXAM_STUDIO_PROMPTS
        if not mode or mode == "all" or p["mode"] == mode
    ]
    return {"prompts": custom + builtin}


@app.post("/api/exam-studio/agent-prompt")
async def api_exam_agent_prompt(
    payload: ExamAgentPromptPayload,
    x_user_space: str | None = Header(default="default"),
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    existing = [p["title"] for p in db.list_custom_exam_prompts(user_space=space, mode=payload.mode)] + [
        p["title"] for p in EXAM_STUDIO_PROMPTS if p["mode"] == payload.mode
    ]
    try:
        generated = await generate_exam_prompt_via_agent(
            mode=payload.mode,
            topic_hint=payload.topic_hint,
            length_style=payload.length_style,
            source_mode=payload.source_mode,
            existing_titles=existing,
            llm_override=override,
        )
        stype = generated.get("source_type") or payload.source_mode
        prefix = "webreal" if stype == "web_real" else "agent"
        new_id = f"{prefix}_{uuid.uuid4().hex[:8]}"
        default_badge = "🌐 联网真题" if stype == "web_real" else "AI 定制模拟题"
        saved = db.save_custom_exam_prompt(
            prompt_id=new_id,
            mode=payload.mode,
            badge=generated.get("badge", default_badge),
            title=generated.get("title", payload.topic_hint or default_badge),
            prompt=generated.get("prompt", ""),
            source_zh=generated.get("source_zh", ""),
            tip=generated.get("tip", ""),
            user_space=space,
            source_type=stype,
            source_url=generated.get("source_url", ""),
            chart_spec=generated.get("chart_spec") if isinstance(generated.get("chart_spec"), dict) else None,
        )
        return {"prompt": saved}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/exam-studio/drills")
def api_exam_studio_drills(
    exam: str = Query(default="all"),
    skill: str = Query(default="all"),
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    custom = db.list_custom_drills(user_space=space, exam=exam, skill=skill)
    builtin = [
        {**d, "source_type": "builtin", "source_url": "", "is_agent": False}
        for d in BUILTIN_DRILL_SETS
        if (exam in ("", "all") or d["exam"] == exam)
        and (skill in ("", "all") or d["skill"] == skill)
    ]
    return {"drills": [enrich_drill_meta(d) for d in (custom + builtin)]}


@app.post("/api/exam-studio/drills/import-to-library")
async def api_import_drill_to_library(
    payload: DrillImportToLibraryPayload,
    x_user_space: str | None = Header(default="default"),
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
) -> dict[str, Any]:
    """One-click convert an Exam Studio listening/reading drill into a full Step 01-04 Intensive Library passage."""
    space = db.sanitize_space(x_user_space)
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    safe_did = re.sub(r"[^A-Za-z0-9_-]", "", payload.drill_id)[:32] or uuid.uuid4().hex[:8]
    space_sig = re.sub(r"[^A-Za-z0-9]", "", space)[:8] or "def"
    prefix = "listen_drill" if payload.skill == "listening" else "read_drill"
    target_id = f"{prefix}_{safe_did}_{space_sig}"

    drill_dict = payload.model_dump()
    # Recover questions/word_bank/para_letters from DB or builtin bank if omitted by client
    if not drill_dict.get("questions"):
        all_drills = db.list_custom_drills(user_space=space, exam="all", skill="all") + list(BUILTIN_DRILL_SETS)
        matched_drill = next((d for d in all_drills if d.get("id") == payload.drill_id), None)
        if matched_drill:
            drill_dict["questions"] = list(matched_drill.get("questions") or [])
            if not drill_dict.get("word_bank") and matched_drill.get("word_bank"):
                drill_dict["word_bank"] = list(matched_drill.get("word_bank") or [])
            if not drill_dict.get("para_letters") and matched_drill.get("para_letters"):
                drill_dict["para_letters"] = list(matched_drill.get("para_letters") or [])

    existing = db.get_passage(target_id, user_space=space)
    if existing:
        if not existing.get("questions") and drill_dict.get("questions"):
            backfilled_qs = normalize_drill_questions(
                drill_dict.get("questions"),
                drill_type=str(drill_dict.get("drill_type") or "mcq"),
                word_bank=drill_dict.get("word_bank"),
                para_letters=drill_dict.get("para_letters"),
                limit=12,
            )
            if backfilled_qs:
                existing = db.update_passage_full_analysis(
                    target_id, {"questions": backfilled_qs}, user_space=space
                ) or existing
        return {"passage": existing, "already_exists": True, "stats": db.get_stats(user_space=space)}

    try:
        built = await build_passage_from_drill(
            drill=drill_dict,
            llm_override=override,
            user_space=space,
        )
        built["id"] = target_id
        saved = db.insert_custom_passage(built, user_space=space)
        gist_persistence.schedule_backup(space)
        return {
            "passage": saved,
            "already_exists": False,
            "ai_enriched": built.get("ai_enriched", False),
            "ai_warning": str(built.get("ai_warning") or ""),
            "stats": db.get_stats(user_space=space),
        }
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/exam-studio/agent-drill")
async def api_exam_agent_drill(
    payload: ExamAgentDrillPayload,
    x_user_space: str | None = Header(default="default"),
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    existing = [d["title"] for d in db.list_custom_drills(user_space=space, exam=payload.exam)] + [
        d["title"] for d in BUILTIN_DRILL_SETS if d["exam"] == payload.exam
    ]
    try:
        generated = await generate_drill_set_via_agent(
            exam=payload.exam,
            skill=payload.skill,
            topic_hint=payload.topic_hint,
            section_type=payload.section_type,
            target_level=payload.target_level,
            source_mode=payload.source_mode,
            existing_titles=existing,
            llm_override=override,
            user_space=space,
        )
        stype = generated.get("source_type") or payload.source_mode
        prefix = "webdrill" if stype == "web_real" else "drill"
        new_id = f"{prefix}_{uuid.uuid4().hex[:8]}"
        sec_code = generated.get("section_code") or payload.section_type or ""
        default_group = "🌐 联网真题库" if stype == "web_real" else "AI 高仿模拟卷"
        default_badge = (
            (f"🌐 联网真题 · {sec_code}" if sec_code else "🌐 联网真题")
            if stype == "web_real"
            else (f"AI 高仿模拟 · {sec_code}" if sec_code else "AI 高仿模拟卷")
        )
        badge_val = generated.get("badge") or default_badge
        saved = db.save_custom_drill(
            drill_id=new_id,
            exam=payload.exam,
            skill=payload.skill,
            year_group=generated.get("year_group", default_group),
            badge=badge_val,
            title=generated.get("title", payload.topic_hint or default_group),
            passage_text=generated.get("passage_text", ""),
            questions=generated.get("questions", []),
            voice=generated.get("voice", "en-GB-RyanNeural" if payload.exam == "ielts" else "en-US-AriaNeural"),
            source_note=generated.get("source_note", ""),
            user_space=space,
            source_type=stype,
            source_url=generated.get("source_url", ""),
            drill_type=generated.get("drill_type", "mcq"),
            word_bank=generated.get("word_bank"),
            para_letters=generated.get("para_letters"),
        )
        saved["section_code"] = sec_code
        saved["difficulty_rank"] = generated.get("difficulty_rank") or payload.target_level
        return {"drill": enrich_drill_meta(saved)}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/exam-studio/drills/explain")
async def api_explain_drill_questions(
    payload: DrillExplainPayload,
    x_user_space: str | None = Header(default="default"),
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
) -> dict[str, Any]:
    """Post-submit AI deep explanation for all questions or a single question (with wrong-choice diagnosis)."""
    space = db.sanitize_space(x_user_space)
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    try:
        return await explain_drill_questions(
            title=payload.title,
            exam=payload.exam,
            skill=payload.skill,
            drill_type=payload.drill_type,
            passage_text=payload.passage_text,
            questions=payload.questions,
            user_answers=payload.user_answers,
            word_bank=payload.word_bank,
            target_indices=payload.target_indices,
            llm_override=override,
            user_space=space,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/exam-studio/history")
def api_exam_studio_history(
    mode: str = Query(default="all"),
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    return {"records": db.list_exam_practice_records(user_space=space, mode=mode)}


@app.post("/api/exam-studio/grade")
async def api_exam_studio_grade(
    payload: ExamPracticeGradePayload,
    x_user_space: str | None = Header(default="default"),
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    try:
        feedback = await grade_exam_submission(
            mode=payload.mode,
            prompt_text=payload.prompt_text,
            user_text=payload.user_text,
            source_zh=payload.source_zh,
            llm_override=override,
        )
        record = db.save_exam_practice_record(
            mode=payload.mode,
            prompt_title=payload.prompt_title,
            prompt_text=payload.prompt_text,
            source_zh=payload.source_zh,
            user_text=payload.user_text,
            feedback=feedback,
            user_space=space,
            duration_sec=payload.duration_sec,
        )
        gist_persistence.schedule_backup(space)
        return {"record": record, "stats": db.get_stats(user_space=space)}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/api/exam-studio/history/{record_id}")
def api_delete_exam_record(
    record_id: int,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    ok = db.delete_exam_practice_record(record_id, user_space=space)
    if not ok:
        raise HTTPException(status_code=404, detail="Record not found")
    gist_persistence.schedule_backup(space)
    return {"deleted": True}


@app.post("/api/speaking/start")
async def api_speaking_start(
    payload: SpeakingStartPayload,
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
) -> dict[str, Any]:
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    try:
        session = await start_speaking_mock(
            part=payload.part,
            topic_hint=payload.topic_hint,
            llm_override=override,
        )
        return {"session": session}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/speaking/turn")
async def api_speaking_turn(
    payload: SpeakingTurnPayload,
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
) -> dict[str, Any]:
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    try:
        turn = await continue_speaking_mock(
            mode=payload.mode,
            stage=payload.stage,
            topic_title=payload.topic_title,
            transcript_history=payload.transcript_history,
            user_answer=payload.user_answer,
            duration_sec=payload.duration_sec,
            llm_override=override,
        )
        return {"turn": turn}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/speaking/evaluate")
async def api_speaking_evaluate(
    payload: SpeakingEvaluatePayload,
    x_user_space: str | None = Header(default="default"),
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    try:
        report = await evaluate_speaking_mock(
            mode=payload.mode,
            topic_title=payload.topic_title,
            transcript_history=payload.transcript_history,
            llm_override=override,
        )
        transcript_summary = "\n".join(
            f"{'考官' if t.get('role') == 'examiner' else '考生'}: {t.get('text', '')}"
            for t in payload.transcript_history
        )
        record = db.save_exam_practice_record(
            mode="ielts_speaking",
            prompt_title=f"[{payload.mode.upper()}] {payload.topic_title}",
            prompt_text=f"IELTS Speaking Mock ({payload.mode})",
            source_zh="",
            user_text=transcript_summary,
            feedback=report,
            user_space=space,
        )
        gist_persistence.schedule_backup(space)
        return {"record": record, "stats": db.get_stats(user_space=space)}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/listen/shadow-score")
async def api_listen_shadow_score(
    payload: ShadowScorePayload,
    x_user_space: str | None = Header(default="default"),
    x_llm_api_key: str | None = Header(default=None),
    x_llm_base_url: str | None = Header(default=None),
    x_llm_model: str | None = Header(default=None),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    override = _build_llm_override(x_llm_api_key, x_llm_base_url, x_llm_model)
    try:
        result = await score_shadowing_pronunciation(
            target_sentence=payload.target_sentence,
            spoken_transcript=payload.spoken_transcript,
            duration_sec=payload.duration_sec,
            asr_confidence=payload.asr_confidence,
            linking_hint=payload.linking_hint,
            llm_override=override,
            user_space=space,
        )
        return result
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


_BOOK_CHAPTER_LOCKS: dict[tuple[str, str, int], asyncio.Lock] = {}


def _get_chapter_lock(space: str, book_id: str, chapter_index: int) -> asyncio.Lock:
    key = (space, book_id, int(chapter_index))
    lock = _BOOK_CHAPTER_LOCKS.get(key)
    if lock is None:
        if len(_BOOK_CHAPTER_LOCKS) > 512:
            _BOOK_CHAPTER_LOCKS.clear()
        lock = asyncio.Lock()
        _BOOK_CHAPTER_LOCKS[key] = lock
    return lock


async def _ensure_book_chapter(
    space: str,
    book_id: str,
    chapter_index: int,
) -> tuple[dict[str, Any], dict[str, Any], bool]:
    """Return (book, chapter, was_cached) with per-chapter async dedup lock."""
    book = db.get_book(book_id, user_space=space)
    if not book:
        raise HTTPException(status_code=404, detail="书架中未找到该书籍")
    total = int(book.get("total_chapters") or len(book.get("toc") or []) or 1)
    if chapter_index < 0 or chapter_index >= total:
        raise HTTPException(status_code=404, detail="章节号超出本书范围")

    cached = db.get_book_chapter(book_id, chapter_index, user_space=space)
    if cached:
        return book, cached, True

    lock = _get_chapter_lock(space, book_id, chapter_index)
    async with lock:
        cached_again = db.get_book_chapter(book_id, chapter_index, user_space=space)
        if cached_again:
            return book, cached_again, True
        try:
            loaded = await book_svc.load_chapter_on_demand(book, chapter_index)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"按需拉取第 {chapter_index + 1} 章失败：{exc}") from exc
        saved = db.save_book_chapter(book_id, loaded, user_space=space)
        refreshed_book = db.get_book(book_id, user_space=space) or book
        return refreshed_book, saved, False


@app.get("/api/books/search")
async def api_books_search(
    q: str = Query(default="", max_length=160),
    limit: int = Query(default=8, ge=1, le=15),
) -> dict[str, Any]:
    """Official Open Library verified search + strictly filtered public-domain catalog."""
    res = await book_svc.search_open_books(q, limit=limit)
    return {
        "query": q,
        "results": res.get("results") or [],
        "copyright_notice": res.get("copyright_notice"),
    }


@app.get("/api/books")
def api_books_list(
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    return {"books": db.list_books(user_space=space)}


@app.post("/api/books/import-online")
async def api_books_import_online(
    payload: BookOnlineImportPayload,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    """Import ONLY metadata + TOC + Chapter 1 from keyless open book source (zero AI quota)."""
    space = db.sanitize_space(x_user_space)
    src_id = (payload.source_id or payload.candidate_id or "").strip()
    if src_id:
        existing = db.find_book_by_source(payload.source_type, src_id, user_space=space)
        if existing:
            cur_ch = int(existing.get("current_chapter") or 0)
            try:
                existing, ch_data, was_cached = await _ensure_book_chapter(space, existing["id"], cur_ch)
            except HTTPException:
                ch_data = db.get_book_chapter(existing["id"], 0, user_space=space)
                was_cached = True
            return {"book": existing, "chapter": ch_data, "already_exists": True, "cached": was_cached}

    try:
        imported = await book_svc.import_online_book_index_and_ch1(payload.model_dump())
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"导入在线英文书失败：{exc}") from exc

    # Re-check dedup after resolving canonical source_id
    existing2 = db.find_book_by_source(imported["source_type"], imported["source_id"], user_space=space)
    if existing2:
        ch_data = db.get_book_chapter(existing2["id"], int(existing2.get("current_chapter") or 0), user_space=space)
        return {"book": existing2, "chapter": ch_data, "already_exists": True, "cached": True}

    book_id = f"book_{uuid.uuid4().hex[:10]}"
    saved_book = db.create_book_with_first_chapter(
        book_id=book_id,
        book_data=imported,
        first_chapter=imported["first_chapter"],
        user_space=space,
    )
    gist_persistence.schedule_backup(space)
    return {
        "book": saved_book,
        "chapter": imported["first_chapter"],
        "already_exists": False,
        "cached": False,
    }


@app.post("/api/books/upload")
async def api_books_upload(
    file: UploadFile = File(...),
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    """Upload local .epub or .txt using Python stdlib only; stores TOC + Chapter 1 lazily."""
    space = db.sanitize_space(x_user_space)
    raw_bytes = await file.read()
    book_id = f"book_{uuid.uuid4().hex[:10]}"
    try:
        imported = await book_svc.import_uploaded_book_index_and_ch1(
            filename=file.filename or "book.txt",
            file_bytes=raw_bytes,
            book_id=book_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"解析上传书籍失败：{exc}") from exc

    existing = db.find_book_by_source(imported["source_type"], imported["source_id"], user_space=space)
    if existing:
        book_svc.remove_local_book_file(imported.get("local_file", ""))
        ch_data = db.get_book_chapter(existing["id"], int(existing.get("current_chapter") or 0), user_space=space)
        return {"book": existing, "chapter": ch_data, "already_exists": True}

    saved_book = db.create_book_with_first_chapter(
        book_id=book_id,
        book_data=imported,
        first_chapter=imported["first_chapter"],
        user_space=space,
    )
    gist_persistence.schedule_backup(space)
    return {
        "book": saved_book,
        "chapter": imported["first_chapter"],
        "already_exists": False,
    }


@app.get("/api/books/{book_id}/chapters/{chapter_index}")
async def api_books_get_chapter(
    book_id: str,
    chapter_index: int,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    book, chapter, was_cached = await _ensure_book_chapter(space, book_id, chapter_index)
    total = int(book.get("total_chapters") or 1)
    cached_set = set(book.get("cached_chapters") or [])
    has_next = (chapter_index + 1) < total
    return {
        "book": book,
        "chapter": chapter,
        "cached": was_cached,
        "has_next": has_next,
        "next_cached": has_next and ((chapter_index + 1) in cached_set),
    }


@app.post("/api/books/{book_id}/chapters/{chapter_index}/prefetch")
async def api_books_prefetch_chapter(
    book_id: str,
    chapter_index: int,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    """Silent background prefetch endpoint triggered when user reaches >= 90% of chapter N."""
    space = db.sanitize_space(x_user_space)
    book, chapter, was_cached = await _ensure_book_chapter(space, book_id, chapter_index)
    return {
        "book_id": book_id,
        "chapter_index": chapter_index,
        "already_cached": was_cached,
        "chapter": chapter,
        "cached_chapters": book.get("cached_chapters") or [],
    }


@app.patch("/api/books/{book_id}/progress")
def api_books_update_progress(
    book_id: str,
    payload: BookProgressPayload,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    updated = db.update_book_progress(
        book_id=book_id,
        current_chapter=payload.current_chapter,
        current_progress=payload.current_progress,
        reading_mode=payload.reading_mode,
        user_space=space,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="书架中未找到该书籍")
    gist_persistence.schedule_backup(space)
    return {"book": updated}


@app.delete("/api/books/{book_id}")
def api_books_delete(
    book_id: str,
    x_user_space: str | None = Header(default="default"),
) -> dict[str, Any]:
    space = db.sanitize_space(x_user_space)
    deleted = db.delete_book(book_id, user_space=space)
    if not deleted:
        raise HTTPException(status_code=404, detail="书架中未找到该书籍")
    book_svc.remove_local_book_file(deleted.get("local_file", ""))
    gist_persistence.schedule_backup(space)
    return {"deleted": True, "id": book_id}


if FRONTEND_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")


@app.get("/")
def serve_index():
    index_path = FRONTEND_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="Frontend not built yet")
    return FileResponse(
        str(index_path),
        headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
    )


@app.get("/m")
def serve_mobile_cards():
    mobile_path = FRONTEND_DIR / "mobile-cards.html"
    if not mobile_path.exists():
        raise HTTPException(status_code=404, detail="Mobile flashcard page not built yet")
    return FileResponse(
        str(mobile_path),
        headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
    )


@app.get("/sw.js")
def serve_service_worker():
    sw_path = FRONTEND_DIR / "sw.js"
    if not sw_path.exists():
        raise HTTPException(status_code=404, detail="Service worker not found")
    return FileResponse(
        str(sw_path),
        media_type="application/javascript",
        headers={
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Service-Worker-Allowed": "/",
        },
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("backend.main:app", host=HOST, port=PORT, reload=True)
