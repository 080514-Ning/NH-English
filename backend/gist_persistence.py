from __future__ import annotations

import asyncio
import copy
import json
import logging
import os
from datetime import datetime, timezone
from typing import Any

import httpx

from . import database as db

logger = logging.getLogger("nh_english.gist_persistence")

GIST_DESCRIPTION = "NH English Cloud Space Backup (Private)"
GITHUB_API_BASE = "https://api.github.com"
MAX_GIST_FILE_BYTES = 900_000
DEFAULT_DEBOUNCE_SEC = 4.0


def get_gist_token() -> str:
    return os.getenv("GITHUB_GIST_TOKEN", "").strip()


def get_configured_gist_id() -> str:
    return os.getenv("GITHUB_GIST_ID", "").strip()


def is_enabled() -> bool:
    return bool(get_gist_token())


def space_filename(space: str) -> str:
    safe = db.sanitize_space(space)
    return f"space_{safe}.json"


def _serialize_compact(payload: dict[str, Any]) -> str:
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def _compact_snapshot_for_gist(
    snapshot: dict[str, Any],
    max_bytes: int = MAX_GIST_FILE_BYTES,
) -> str:
    """Serialize a study-space snapshot under GitHub Gist's safe single-file size budget."""
    raw = _serialize_compact(snapshot)
    if len(raw.encode("utf-8")) <= max_bytes:
        return raw

    # Tier 1: strip cached book chapter bodies (keep metadata, TOC & reading progress; chapters lazy-reload)
    trimmed = copy.deepcopy(snapshot)
    for b in trimmed.get("books") or []:
        if isinstance(b, dict):
            b["chapters"] = []
            b["cached_chapters"] = []
    raw = _serialize_compact(trimmed)
    if len(raw.encode("utf-8")) <= max_bytes:
        return raw

    # Tier 2: truncate long free-text fields inside completion snapshots while keeping duration_sec & IDs
    for c in trimmed.get("completions") or []:
        if isinstance(c, dict) and isinstance(c.get("snapshot"), dict):
            snap = c["snapshot"]
            for key in ("user_text", "prompt_text", "source_zh"):
                val = snap.get(key)
                if isinstance(val, str) and len(val) > 600:
                    snap[key] = val[:600] + "..."
    raw = _serialize_compact(trimmed)
    if len(raw.encode("utf-8")) <= max_bytes:
        return raw

    # Tier 3: keep all SM-2 cards & progress, cap oldest completions & custom passages
    if isinstance(trimmed.get("completions"), list) and len(trimmed["completions"]) > 120:
        trimmed["completions"] = trimmed["completions"][-120:]
    if isinstance(trimmed.get("passages"), list) and len(trimmed["passages"]) > 60:
        trimmed["passages"] = trimmed["passages"][-60:]
    return _serialize_compact(trimmed)


class GistPersistenceManager:
    """Optional zero-cost GitHub Secret Gist cloud persistence for study spaces."""

    def __init__(self, debounce_sec: float = DEFAULT_DEBOUNCE_SEC) -> None:
        self.debounce_sec = debounce_sec
        self._loop: asyncio.AbstractEventLoop | None = None
        self._resolved_gist_id: str | None = None
        self._pending_tasks: dict[str, asyncio.Task[Any]] = {}
        self._dirty_spaces: set[str] = set()
        self._io_lock: asyncio.Lock | None = None

    def bind_event_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop
        self._io_lock = asyncio.Lock()

    def reset_runtime_state(self) -> None:
        for task in list(self._pending_tasks.values()):
            if not task.done():
                task.cancel()
        self._pending_tasks.clear()
        self._dirty_spaces.clear()
        self._resolved_gist_id = None
        self._io_lock = None

    @staticmethod
    def _headers(token: str) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "NH-English-Cloud-Sync/1.0",
        }

    async def resolve_or_create_gist_id(
        self,
        client: httpx.AsyncClient,
        token: str,
        create_if_missing: bool = True,
    ) -> str | None:
        configured = get_configured_gist_id()
        if configured:
            self._resolved_gist_id = configured
            return configured
        if self._resolved_gist_id:
            return self._resolved_gist_id

        headers = self._headers(token)
        resp = await client.get(f"{GITHUB_API_BASE}/gists", params={"per_page": 100}, headers=headers)
        if resp.status_code == 200:
            items = resp.json()
            if isinstance(items, list):
                matched_public: str | None = None
                for item in items:
                    if not isinstance(item, dict):
                        continue
                    if (item.get("description") or "").strip() == GIST_DESCRIPTION and item.get("id"):
                        if item.get("public") is False:
                            self._resolved_gist_id = str(item["id"])
                            return self._resolved_gist_id
                        if not matched_public:
                            matched_public = str(item["id"])
                if matched_public:
                    self._resolved_gist_id = matched_public
                    return matched_public
        else:
            logger.warning("GitHub Gist list returned HTTP %s", resp.status_code)

        if not create_if_missing:
            return None

        meta_content = _serialize_compact(
            {
                "app": "NH English",
                "description": GIST_DESCRIPTION,
                "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            }
        )
        create_resp = await client.post(
            f"{GITHUB_API_BASE}/gists",
            headers=headers,
            json={
                "description": GIST_DESCRIPTION,
                "public": False,
                "files": {
                    "_nh_english_meta.json": {"content": meta_content},
                },
            },
        )
        if create_resp.status_code in (200, 201):
            created = create_resp.json()
            gid = str(created.get("id") or "").strip()
            if gid:
                self._resolved_gist_id = gid
                return gid
        logger.warning("GitHub Gist create returned HTTP %s", create_resp.status_code)
        return None

    async def restore_all_spaces(
        self,
        client: httpx.AsyncClient | None = None,
    ) -> dict[str, Any]:
        """Restore all space_<name>.json snapshots from the private Gist into SQLite on startup."""
        token = get_gist_token()
        if not token:
            return {"enabled": False, "restored_spaces": 0, "spaces": []}

        own_client = client is None
        http = client or httpx.AsyncClient(timeout=20.0, follow_redirects=True)
        restored: list[str] = []
        try:
            gist_id = await self.resolve_or_create_gist_id(http, token, create_if_missing=False)
            if not gist_id:
                return {"enabled": True, "restored_spaces": 0, "spaces": [], "gist_id": ""}

            headers = self._headers(token)
            resp = await http.get(f"{GITHUB_API_BASE}/gists/{gist_id}", headers=headers)
            if resp.status_code != 200:
                logger.warning("GitHub Gist fetch (%s) returned HTTP %s", gist_id, resp.status_code)
                return {"enabled": True, "restored_spaces": 0, "spaces": [], "gist_id": gist_id}

            gist_obj = resp.json()
            files = gist_obj.get("files") if isinstance(gist_obj, dict) else {}
            if not isinstance(files, dict):
                return {"enabled": True, "restored_spaces": 0, "spaces": [], "gist_id": gist_id}

            for fname, finfo in files.items():
                if not (isinstance(fname, str) and fname.startswith("space_") and fname.endswith(".json")):
                    continue
                if not isinstance(finfo, dict):
                    continue
                content = finfo.get("content")
                if finfo.get("truncated") and finfo.get("raw_url"):
                    try:
                        raw_resp = await http.get(str(finfo["raw_url"]), headers=headers)
                        if raw_resp.status_code == 200:
                            content = raw_resp.text
                    except Exception as raw_exc:
                        logger.warning("Failed fetching truncated Gist raw_url for %s: %s", fname, raw_exc)
                if not isinstance(content, str) or not content.strip():
                    continue
                try:
                    payload = json.loads(content)
                except Exception as parse_exc:
                    logger.warning("Invalid JSON in Gist file %s: %s", fname, parse_exc)
                    continue
                if not isinstance(payload, dict):
                    continue
                fallback_space = fname[len("space_") : -len(".json")]
                target_space = db.sanitize_space(payload.get("user_space") or fallback_space)
                try:
                    db.merge_space_snapshot(payload, user_space=target_space)
                    restored.append(target_space)
                except Exception as merge_exc:
                    logger.warning("Failed merging Gist snapshot for space %s: %s", target_space, merge_exc)

            if restored:
                logger.info("Restored %d study space(s) from private GitHub Gist.", len(restored))
            return {
                "enabled": True,
                "restored_spaces": len(restored),
                "spaces": restored,
                "gist_id": gist_id,
            }
        except Exception as exc:
            logger.warning("Gist startup restore skipped due to error: %s", exc)
            return {"enabled": True, "restored_spaces": len(restored), "spaces": restored, "error": str(exc)}
        finally:
            if own_client:
                await http.aclose()

    async def push_space_now(
        self,
        user_space: str,
        client: httpx.AsyncClient | None = None,
    ) -> bool:
        """Export one study space snapshot from SQLite and PATCH it to the private Gist."""
        token = get_gist_token()
        if not token:
            return False

        space = db.sanitize_space(user_space)
        own_client = client is None
        http = client or httpx.AsyncClient(timeout=20.0, follow_redirects=True)
        lock = self._io_lock
        try:
            snapshot = db.export_space_snapshot(user_space=space)
            snapshot["exported_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
            content = _compact_snapshot_for_gist(snapshot)
            fname = space_filename(space)

            async def _do_patch() -> bool:
                gist_id = await self.resolve_or_create_gist_id(http, token, create_if_missing=True)
                if not gist_id:
                    return False
                resp = await http.patch(
                    f"{GITHUB_API_BASE}/gists/{gist_id}",
                    headers=self._headers(token),
                    json={
                        "description": GIST_DESCRIPTION,
                        "files": {fname: {"content": content}},
                    },
                )
                if resp.status_code not in (200, 201):
                    logger.warning("Gist PATCH for %s returned HTTP %s", fname, resp.status_code)
                    return False
                return True

            if lock is not None:
                async with lock:
                    return await _do_patch()
            return await _do_patch()
        except Exception as exc:
            logger.warning("Gist backup failed silently for space %s: %s", space, exc)
            return False
        finally:
            if own_client:
                await http.aclose()

    def _arm_debounce_on_loop(self, space: str) -> None:
        self._dirty_spaces.add(space)
        prev = self._pending_tasks.get(space)
        if prev and not prev.done():
            prev.cancel()

        async def _worker() -> None:
            try:
                await asyncio.sleep(self.debounce_sec)
                self._dirty_spaces.discard(space)
                await self.push_space_now(space)
            except asyncio.CancelledError:
                return
            except Exception as exc:
                logger.warning("Debounced Gist worker error for %s: %s", space, exc)
            finally:
                if self._pending_tasks.get(space) is asyncio.current_task():
                    self._pending_tasks.pop(space, None)

        self._pending_tasks[space] = asyncio.create_task(_worker())

    def schedule_backup(self, user_space: str) -> None:
        """Schedule a non-blocking debounced Gist backup for the given study space."""
        if not is_enabled():
            return
        space = db.sanitize_space(user_space)
        try:
            running_loop = asyncio.get_running_loop()
            self._arm_debounce_on_loop(space)
            if self._loop is None:
                self._loop = running_loop
            return
        except RuntimeError:
            pass

        if self._loop is not None and not self._loop.is_closed():
            try:
                self._loop.call_soon_threadsafe(self._arm_debounce_on_loop, space)
            except Exception as exc:
                logger.warning("Could not schedule Gist backup on loop for %s: %s", space, exc)

    async def shutdown_flush(self, timeout_sec: float = 3.0) -> None:
        """Cancel pending debounce timers and briefly flush dirty spaces before shutdown."""
        pending = list(self._pending_tasks.values())
        for task in pending:
            if not task.done():
                task.cancel()
        self._pending_tasks.clear()
        dirty = list(self._dirty_spaces)
        self._dirty_spaces.clear()
        if not dirty or not is_enabled():
            return
        try:
            await asyncio.wait_for(
                asyncio.gather(*(self.push_space_now(sp) for sp in dirty), return_exceptions=True),
                timeout=timeout_sec,
            )
        except Exception:
            pass


_manager = GistPersistenceManager()


def get_manager() -> GistPersistenceManager:
    return _manager


def bind_event_loop(loop: asyncio.AbstractEventLoop) -> None:
    _manager.bind_event_loop(loop)


async def restore_all_spaces_from_gist() -> dict[str, Any]:
    return await _manager.restore_all_spaces()


def schedule_backup(user_space: str) -> None:
    _manager.schedule_backup(user_space)


async def shutdown_flush(timeout_sec: float = 3.0) -> None:
    await _manager.shutdown_flush(timeout_sec=timeout_sec)
