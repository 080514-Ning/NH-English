from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from backend import database as db


class TestDatabaseAndSync(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self._orig_db = db.DB_PATH
        db.DB_PATH = Path(self._tmp.name) / "test_studio.db"
        db.init_db()

    def tearDown(self) -> None:
        db.DB_PATH = self._orig_db
        self._tmp.cleanup()

    def test_cards_sm2_review_and_sync(self) -> None:
        card = db.add_card(
            front="atrophy",
            back="v./n. 萎缩；衰退",
            context_sentence="Engagement gradually atrophies through disuse.",
            tag="CET-6",
            user_space="sp_a",
        )
        self.assertEqual(card["front"], "atrophy")
        reviewed = db.review_card_sm2(card["id"], quality=5, user_space="sp_a")
        self.assertIsNotNone(reviewed)
        self.assertGreaterEqual(reviewed["repetitions"], 1)

        cards = db.list_cards(user_space="sp_a", due_only=False)
        self.assertEqual(len(cards), 1)

    def test_completion_duration_and_tombstone_prevents_resurrection(self) -> None:
        rec, _ = db.save_completion_record(
            module="exam_drill",
            item_id="cet6_demo_1",
            title="Demo Reading",
            subtitle="CET-6 · Section C",
            score_badge="4 / 5 (80%)",
            mastery="done",
            snapshot={"drill_id": "cet6_demo_1", "duration_sec": 432, "wrong_indices": [0]},
            user_space="sp_b",
        )
        listed = db.list_completion_records(module="exam_drill", user_space="sp_b")["records"]
        self.assertEqual(len(listed), 1)
        self.assertEqual(listed[0]["snapshot"]["duration_sec"], 432)

        # Export snapshot BEFORE deletion (simulating a stale device)
        stale_snap = db.export_space_snapshot(user_space="sp_b")
        self.assertEqual(len(stale_snap["completions"]), 1)

        # Delete on device B -> writes tombstone
        deleted = db.delete_completion_record(rec["id"], user_space="sp_b")
        self.assertIsNotNone(deleted)
        self.assertEqual(len(db.list_completion_records(module="exam_drill", user_space="sp_b")["records"]), 0)

        # Merging stale snapshot MUST NOT resurrect tombstoned completion
        db.merge_space_snapshot(stale_snap, user_space="sp_b")
        after_merge = db.list_completion_records(module="exam_drill", user_space="sp_b")["records"]
        self.assertEqual(len(after_merge), 0)

    def test_exam_practice_duration_and_lossless_space_rename(self) -> None:
        saved = db.save_exam_practice_record(
            mode="ielts_writing",
            prompt_title="Urban Transport",
            prompt_text="Discuss public transport.",
            source_zh="",
            user_text="Public transport plays a central role in modern cities.",
            feedback={"score_badge": "Band 7.0", "overall_comment": "Coherent structure."},
            user_space="nh_old1",
            duration_sec=1850,
        )
        self.assertEqual(saved["duration_sec"], 1850)
        db.add_card(front="mitigate", back="缓和；减轻", user_space="nh_old1")

        res = db.rename_user_space("nh_old1", "nh_new2", update_local_default=False)
        self.assertEqual(res["new_space"], "nh_new2")

        hist = db.list_exam_practice_records(user_space="nh_new2", mode="ielts_writing")
        self.assertEqual(len(hist), 1)
        self.assertEqual(hist[0]["duration_sec"], 1850)
        self.assertEqual(len(db.list_cards(user_space="nh_new2")), 1)
        self.assertEqual(len(db.list_cards(user_space="nh_old1")), 0)

    def test_custom_exam_prompt_persists_chart_spec(self) -> None:
        spec = {
            "type": "bar",
            "title": "Energy Mix by Region",
            "unit": "%",
            "labels": ["North", "South"],
            "series": [{"name": "Solar", "values": [32, 48]}],
        }
        saved = db.save_custom_exam_prompt(
            prompt_id="custom_chart_1",
            mode="ielts_writing",
            badge="Task 1 · 柱状图",
            title="Test Task 1 Bar",
            prompt="Summarise the chart.",
            source_zh="",
            tip="Overview first.",
            chart_spec=spec,
            user_space="sp_chart",
        )
        self.assertEqual(saved["chart_spec"]["type"], "bar")
        listed = db.list_custom_exam_prompts(user_space="sp_chart", mode="ielts_writing")
        self.assertEqual(len(listed), 1)
        self.assertEqual(listed[0]["chart_spec"]["title"], "Energy Mix by Region")


if __name__ == "__main__":
    unittest.main()
