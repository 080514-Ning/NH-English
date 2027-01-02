from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from backend import database as db
from backend.main import app


class TestApiSmoke(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self._orig_db = db.DB_PATH
        self._orig_token = os.environ.pop("GITHUB_GIST_TOKEN", None)
        db.DB_PATH = Path(self._tmp.name) / "test_api.db"
        self.client = TestClient(app)
        self.client.__enter__()

    def tearDown(self) -> None:
        self.client.__exit__(None, None, None)
        db.DB_PATH = self._orig_db
        if self._orig_token is not None:
            os.environ["GITHUB_GIST_TOKEN"] = self._orig_token
        self._tmp.cleanup()

    def test_bootstrap_drills_prompts_and_space_sync(self) -> None:
        r_html = self.client.get("/")
        self.assertEqual(r_html.status_code, 200)

        r_boot = self.client.get("/api/bootstrap", headers={"X-User-Space": "nh_ci"})
        self.assertEqual(r_boot.status_code, 200)
        boot = r_boot.json()
        self.assertIn("gist_persistence_enabled", boot)
        self.assertGreaterEqual(boot["stats"]["total_passages"], 1)

        r_drills = self.client.get("/api/exam-studio/drills?exam=cet6&skill=reading")
        self.assertEqual(r_drills.status_code, 200)
        self.assertGreaterEqual(len(r_drills.json()["drills"]), 1)

        r_prompts = self.client.get("/api/exam-studio/prompts?mode=ielts_writing")
        self.assertEqual(r_prompts.status_code, 200)
        prompts = r_prompts.json()["prompts"]
        self.assertGreaterEqual(len(prompts), 9)
        by_id = {p["id"]: p for p in prompts}
        self.assertEqual(by_id["iw_06"]["chart_spec"]["type"], "line")
        self.assertEqual(by_id["iw_07"]["chart_spec"]["type"], "bar")
        self.assertEqual(by_id["iw_08"]["chart_spec"]["type"], "pie")
        self.assertEqual(by_id["iw_09"]["chart_spec"]["type"], "table")

        r_js = self.client.get("/static/js/drill_tools.js")
        self.assertEqual(r_js.status_code, 200)
        self.assertIn("no-cache", r_js.headers.get("cache-control", "").lower())

        r_sw = self.client.get("/sw.js")
        self.assertEqual(r_sw.status_code, 200)
        self.assertEqual(r_sw.headers.get("service-worker-allowed"), "/")
        self.assertIn("no-cache", r_sw.headers.get("cache-control", "").lower())

        conn = db.get_conn()
        idxs = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='index'").fetchall()}
        conn.close()
        self.assertIn("idx_cards_space_review", idxs)
        self.assertIn("idx_completions_space_mod_id", idxs)

        r_comp = self.client.post(
            "/api/completions",
            headers={"X-User-Space": "nh_ci"},
            json={
                "module": "exam_drill",
                "item_id": "cet6_test",
                "title": "CI Test Drill",
                "score_badge": "4 / 5 (80%)",
                "snapshot": {"drill_id": "cet6_test", "duration_sec": 215, "wrong_indices": [2]},
            },
        )
        self.assertEqual(r_comp.status_code, 200)

        r_exp = self.client.get("/api/space/export", headers={"X-User-Space": "nh_ci"})
        self.assertEqual(r_exp.status_code, 200)
        snap = r_exp.json()
        self.assertEqual(len(snap["completions"]), 1)
        self.assertEqual(snap["completions"][0]["snapshot"]["duration_sec"], 215)

        r_sync = self.client.post(
            "/api/space/sync",
            json={
                "sync_code": "nh_ci_mirror",
                "passages": snap["passages"],
                "study_progress": snap["study_progress"],
                "completions": snap["completions"],
                "deleted_completions": snap.get("deleted_completions") or [],
                "cards": snap["cards"],
                "books": snap.get("books") or [],
            },
        )
        self.assertEqual(r_sync.status_code, 200)
        self.assertEqual(r_sync.json()["summary"]["completions_total"], 1)


if __name__ == "__main__":
    unittest.main()
