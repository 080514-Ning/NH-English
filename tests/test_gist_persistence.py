from __future__ import annotations

import asyncio
import json
import os
import tempfile
import unittest
from pathlib import Path

import httpx

from backend import database as db
from backend import gist_persistence as gp


class TestGistPersistence(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self._orig_db = db.DB_PATH
        self._orig_token = os.environ.pop("GITHUB_GIST_TOKEN", None)
        self._orig_gid = os.environ.pop("GITHUB_GIST_ID", None)
        db.DB_PATH = Path(self._tmp.name) / "test_gist.db"
        db.init_db()

    def tearDown(self) -> None:
        db.DB_PATH = self._orig_db
        os.environ.pop("GITHUB_GIST_TOKEN", None)
        os.environ.pop("GITHUB_GIST_ID", None)
        if self._orig_token is not None:
            os.environ["GITHUB_GIST_TOKEN"] = self._orig_token
        if self._orig_gid is not None:
            os.environ["GITHUB_GIST_ID"] = self._orig_gid
        self._tmp.cleanup()

    def test_disabled_mode_skips_silently(self) -> None:
        async def _run() -> None:
            self.assertFalse(gp.is_enabled())
            mgr = gp.GistPersistenceManager(debounce_sec=0.05)
            res = await mgr.restore_all_spaces()
            self.assertFalse(res["enabled"])
            self.assertEqual(res["restored_spaces"], 0)
            self.assertFalse(await mgr.push_space_now("nh_off"))

        asyncio.run(_run())

    def test_debounced_backup_and_truncated_restore(self) -> None:
        async def _run() -> None:
            os.environ["GITHUB_GIST_TOKEN"] = "ghp_unit_test_token"
            gist_store: dict[str, dict] = {}
            calls = {"create": 0, "patch": 0, "raw": 0}

            def handler(request: httpx.Request) -> httpx.Response:
                url = str(request.url)
                method = request.method
                if method == "GET" and url.startswith("https://api.github.com/gists?"):
                    return httpx.Response(200, json=list(gist_store.values()))
                if method == "POST" and url == "https://api.github.com/gists":
                    calls["create"] += 1
                    body = json.loads(request.content.decode("utf-8"))
                    gid = "gist_mock_1"
                    gist_store[gid] = {
                        "id": gid,
                        "public": False,
                        "description": body["description"],
                        "files": {k: {"content": v["content"], "truncated": False} for k, v in body["files"].items()},
                    }
                    return httpx.Response(201, json=gist_store[gid])
                if method == "PATCH" and url == "https://api.github.com/gists/gist_mock_1":
                    calls["patch"] += 1
                    body = json.loads(request.content.decode("utf-8"))
                    for k, v in body["files"].items():
                        gist_store["gist_mock_1"]["files"][k] = {"content": v["content"], "truncated": False}
                    return httpx.Response(200, json=gist_store["gist_mock_1"])
                if method == "GET" and url == "https://api.github.com/gists/gist_mock_1":
                    out = json.loads(json.dumps(gist_store["gist_mock_1"]))
                    if "space_nh_sync.json" in out["files"]:
                        out["files"]["space_nh_sync.json"]["truncated"] = True
                        out["files"]["space_nh_sync.json"]["content"] = "{truncated"
                        out["files"]["space_nh_sync.json"]["raw_url"] = "https://gist.githubusercontent.com/raw/space_nh_sync.json"
                    return httpx.Response(200, json=out)
                if method == "GET" and url == "https://gist.githubusercontent.com/raw/space_nh_sync.json":
                    calls["raw"] += 1
                    return httpx.Response(200, text=gist_store["gist_mock_1"]["files"]["space_nh_sync.json"]["content"])
                return httpx.Response(404)

            transport = httpx.MockTransport(handler)
            mgr = gp.GistPersistenceManager(debounce_sec=0.06)
            mgr.bind_event_loop(asyncio.get_running_loop())
            orig_push = mgr.push_space_now

            async def push_mock(space: str, client=None) -> bool:
                async with httpx.AsyncClient(transport=transport) as c:
                    return await orig_push(space, client=c)

            mgr.push_space_now = push_mock  # type: ignore[method-assign]

            db.add_card(front="resilient", back="有韧性的", user_space="nh_sync")
            db.save_completion_record(
                module="exam_drill",
                item_id="d1",
                title="Mock Drill",
                score_badge="5 / 5 (100%)",
                snapshot={"drill_id": "d1", "duration_sec": 310},
                user_space="nh_sync",
            )
            for _ in range(4):
                mgr.schedule_backup("nh_sync")
            await asyncio.sleep(0.2)

            self.assertEqual(calls["create"], 1)
            self.assertEqual(calls["patch"], 1)

            # Wipe SQLite and verify restore via raw_url
            db.DB_PATH.unlink()
            db.init_db()
            mgr2 = gp.GistPersistenceManager()
            async with httpx.AsyncClient(transport=transport) as c:
                restored = await mgr2.restore_all_spaces(client=c)
            self.assertEqual(restored["restored_spaces"], 1)
            self.assertEqual(calls["raw"], 1)
            self.assertEqual(len(db.list_cards(user_space="nh_sync")), 1)
            comps = db.list_completion_records(user_space="nh_sync")["records"]
            self.assertEqual(comps[0]["snapshot"]["duration_sec"], 310)

        asyncio.run(_run())

    def test_snapshot_compaction_keeps_duration(self) -> None:
        big = {
            "user_space": "nh_big",
            "passages": [],
            "study_progress": [],
            "completions": [
                {"module": "exam_writing", "item_id": f"i{i}", "title": "t", "snapshot": {"duration_sec": 88, "user_text": "x" * 2000}}
                for i in range(20)
            ],
            "cards": [{"front": "a", "back": "b"}],
            "books": [{"id": "b1", "title": "Book", "chapters": [{"text": "y" * 50000}]}],
        }
        compact = gp._compact_snapshot_for_gist(big, max_bytes=20000)
        self.assertLessEqual(len(compact.encode("utf-8")), 20000)
        parsed = json.loads(compact)
        self.assertEqual(parsed["books"][0]["chapters"], [])
        self.assertEqual(parsed["completions"][0]["snapshot"]["duration_sec"], 88)


if __name__ == "__main__":
    unittest.main()
