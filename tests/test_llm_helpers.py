from __future__ import annotations

import asyncio
import re
import unittest
from unittest.mock import patch

from backend import llm_service as ls


class TestLlmHelpers(unittest.TestCase):
    def test_infer_lemma_candidates(self) -> None:
        self.assertEqual(ls._infer_lemma_candidates("atrophies"), ["atrophy"])
        self.assertIn("treat", ls._infer_lemma_candidates("treated"))
        self.assertIn("navigate", ls._infer_lemma_candidates("navigating"))
        self.assertIn("observe", ls._infer_lemma_candidates("observed"))
        self.assertEqual(ls._infer_lemma_candidates("phenomena"), ["phenomenon"])
        self.assertEqual(ls._infer_lemma_candidates("criteria"), ["criterion"])
        self.assertEqual(ls._infer_lemma_candidates("went"), ["go"])
        self.assertEqual(ls._infer_lemma_candidates("algorithms"), ["algorithm"])
        # Keep standalone lexicalized headwords untouched
        for keep in ("evening", "species", "building", "interesting", "economics"):
            self.assertEqual(ls._infer_lemma_candidates(keep), [])

    def test_extract_json_strips_think_and_repairs_quotes(self) -> None:
        raw = '<think>internal reasoning</think>\n```json\n{"front": "atrophy", "back": "意为"萎缩"或衰退"}\n```'
        parsed = ls._extract_json(raw)
        self.assertEqual(parsed["front"], "atrophy")
        self.assertIn("萎缩", parsed["back"])

    def test_explain_drill_questions_batch_and_single(self) -> None:
        async def _run() -> None:
            calls: list[str] = []

            async def fake_chat_json(client, model, messages, temperature=0.25, max_tokens=None):
                prompt = messages[-1]["content"]
                calls.append(prompt)
                idxs = [int(x) for x in re.findall(r"index=(\d+)", prompt)]
                if len(idxs) == 1:
                    return {
                        "index": idxs[0],
                        "evidence_quote": "Evidence sentence.",
                        "correct_reason": "Matches text.",
                        "distractor_diagnosis": "Wrong option contradicts passage.",
                        "key_vocab_paraphrase": "a ≈ b",
                    }
                return {
                    "overall_summary": "整体表现不错。",
                    "items": [
                        {
                            "index": i,
                            "evidence_quote": f"Quote {i}",
                            "correct_reason": f"Reason {i}",
                            "distractor_diagnosis": f"Diag {i}",
                            "key_vocab_paraphrase": f"k{i} ≈ v{i}",
                        }
                        for i in idxs
                    ],
                }

            qs_10 = [{"q": f"Q{i+1}", "options": ["A) x", "B) y"], "answer": 1} for i in range(10)]
            with patch.object(ls, "_get_client_and_model", return_value=(None, "mock-llm", False)), \
                 patch.object(ls, "_chat_json", side_effect=fake_chat_json):
                res_all = await ls.explain_drill_questions(
                    title="Test 10Q",
                    exam="cet6",
                    skill="reading",
                    drill_type="para_matching",
                    passage_text="[A] Sample paragraph text.",
                    questions=qs_10,
                    user_answers={"0": 0, "1": 1},
                    target_indices=None,
                )
                self.assertEqual(len(calls), 2)
                self.assertEqual(len(res_all["items"]), 10)
                self.assertTrue(res_all["overall_summary"])

                calls.clear()
                res_one = await ls.explain_drill_questions(
                    title="Test 1Q",
                    exam="ielts",
                    skill="reading",
                    drill_type="mcq",
                    passage_text="Sample passage.",
                    questions=qs_10[:3],
                    user_answers={"2": 0},
                    target_indices=[2],
                )
                self.assertEqual(len(calls), 1)
                self.assertEqual(len(res_one["items"]), 1)
                self.assertEqual(res_one["items"][0]["index"], 2)

        asyncio.run(_run())

    def test_split_sentences_preserves_quotes_and_brackets(self) -> None:
        text = 'He said "hello." She smiled (quietly.) Then Dr. Lee arrived.'
        sents = ls.split_english_sentences(text)
        self.assertEqual(len(sents), 3)
        self.assertEqual(sents[0], 'He said "hello."')
        self.assertEqual(sents[1], "She smiled (quietly.)")
        self.assertEqual(sents[2], "Then Dr. Lee arrived.")

    def test_parse_custom_text_no_24_cap_and_recovers_missing_sentences(self) -> None:
        async def _run() -> None:
            dropped_once = {"done": False}

            async def fake_chat_json(client, model, messages, temperature=0.25, max_tokens=None):
                prompt = messages[-1]["content"]
                # Verify we never impose tight max_tokens on sentence chunks
                self.assertIsNone(max_tokens)
                if '"subtitle"' in prompt:
                    return {
                        "subtitle": "长篇导入测试",
                        "vocab": [],
                        "writing_prompt": "Summarize the main idea.",
                        "writing_hint": "Use concise verbs.",
                        "sample_rewrite": "This passage illustrates resilience.",
                    }
                nums = [int(m) for m in re.findall(r"^(\d+)\.\s+", prompt, flags=re.M)]
                # Simulate Pass 1 dropping the last 2 sentences of the first 5-sentence chunk
                if not dropped_once["done"] and len(nums) == 5 and nums[0] == 1:
                    dropped_once["done"] = True
                    nums = nums[:3]
                return {
                    "sentences": [
                        {
                            "idx": n,
                            "zh": f"第{n}句中文译文",
                            "core": f"Core {n}",
                            "grammar": f"Grammar {n}",
                            "linking": f"Link {n}",
                            "cloze_words": ["sentence"],
                        }
                        for n in nums
                    ]
                }

            raw_32 = " ".join(f"This is sample sentence number {i} for testing." for i in range(1, 33))
            with patch.object(ls, "_get_client_and_model", return_value=(None, "mock-llm", "http://mock")), \
                 patch.object(ls, "_chat_json", side_effect=fake_chat_json):
                res = await ls.parse_custom_text(
                    title="Long Essay",
                    raw_text=raw_32,
                    discipline_label="通用学术与社科",
                    use_ai=True,
                )
                self.assertTrue(res["ai_parsed"])
                self.assertEqual(res["ai_warning"], "")
                self.assertEqual(len(res["sentences"]), 32)
                for i, s in enumerate(res["sentences"], 1):
                    self.assertEqual(s["zh"], f"第{i}句中文译文")
                    self.assertEqual(s["core"], f"Core {i}")

        asyncio.run(_run())


if __name__ == "__main__":
    unittest.main()
