from __future__ import annotations

from .seed_passages_exam import EXAM_PASSAGES
from .seed_passages_cet6_recent import CET6_RECENT_PASSAGES
from .seed_passages_cet6_classic import CET6_CLASSIC_PASSAGES

_BASE_CET6 = [p for p in EXAM_PASSAGES if p["category"] == "cet6"]

# Total: 24 CET-6 passages covering 2016–2025 (10 years) high-frequency exam themes
CET6_PASSAGES = CET6_RECENT_PASSAGES + _BASE_CET6 + CET6_CLASSIC_PASSAGES
