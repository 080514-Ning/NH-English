from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from typing import Any
import httpx


def _strip_tags(text: str) -> str:
    clean = re.sub(r"<[^>]+>", " ", text or "")
    return re.sub(r"\s+", " ", clean).strip()


def _reconstruct_openalex_abstract(inv_index: dict[str, list[int]] | None) -> str:
    if not inv_index or not isinstance(inv_index, dict):
        return ""
    pos_map: dict[int, str] = {}
    for word, positions in inv_index.items():
        for p in positions:
            pos_map[p] = word
    if not pos_map:
        return ""
    max_pos = max(pos_map.keys())
    return " ".join(pos_map.get(i, "") for i in range(max_pos + 1) if pos_map.get(i))[:900]


async def _search_crossref(client: httpx.AsyncClient, query: str, limit: int) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    try:
        resp = await client.get(
            "https://api.crossref.org/works",
            params={"query": query, "rows": 8, "filter": "has-abstract:true"},
        )
        if resp.status_code != 200:
            return []
        for item in resp.json().get("message", {}).get("items", []):
            abstract = _strip_tags(item.get("abstract", ""))
            if len(abstract.split()) < 25:
                continue
            titles = item.get("title") or []
            title = titles[0] if titles else "Untitled Study"
            venues = item.get("container-title") or []
            venue = venues[0] if venues else "Peer-Reviewed Journal"
            year = ""
            for date_key in ("published-print", "published-online", "issued"):
                parts = (item.get(date_key) or {}).get("date-parts")
                if parts and parts[0]:
                    year = str(parts[0][0])
                    break
            results.append(
                {
                    "source_engine": "Crossref",
                    "title": title,
                    "year": year,
                    "venue": venue,
                    "cited_by": item.get("is-referenced-by-count", 0),
                    "url": item.get("URL", ""),
                    "abstract": abstract[:900],
                }
            )
            if len(results) >= limit:
                break
    except Exception:
        return []
    return results


async def _search_arxiv(client: httpx.AsyncClient, query: str, limit: int) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    try:
        resp = await client.get(
            "https://export.arxiv.org/api/query",
            params={"search_query": f"all:{query}", "start": 0, "max_results": limit + 2},
        )
        if resp.status_code != 200:
            return []
        ns = {"atom": "http://www.w3.org/2005/Atom"}
        root = ET.fromstring(resp.text)
        for entry in root.findall("atom:entry", ns):
            title = _strip_tags(entry.findtext("atom:title", default="", namespaces=ns))
            abstract = _strip_tags(entry.findtext("atom:summary", default="", namespaces=ns))
            published = (entry.findtext("atom:published", default="", namespaces=ns) or "")[:4]
            link = entry.findtext("atom:id", default="", namespaces=ns)
            if len(abstract.split()) < 25:
                continue
            results.append(
                {
                    "source_engine": "arXiv",
                    "title": title or "arXiv Preprint",
                    "year": published,
                    "venue": "arXiv Preprint",
                    "cited_by": 0,
                    "url": link,
                    "abstract": abstract[:900],
                }
            )
            if len(results) >= limit:
                break
    except Exception:
        return []
    return results


async def _search_openalex(client: httpx.AsyncClient, query: str, limit: int) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    try:
        resp = await client.get(
            "https://api.openalex.org/works",
            params={"search": query, "per-page": 5, "filter": "has_abstract:true,language:en"},
        )
        if resp.status_code != 200:
            return []
        for work in resp.json().get("results", []):
            abstract = _reconstruct_openalex_abstract(work.get("abstract_inverted_index"))
            if len(abstract.split()) < 25:
                continue
            venue = ((work.get("primary_location") or {}).get("source") or {}).get("display_name") or "Academic Journal"
            results.append(
                {
                    "source_engine": "OpenAlex",
                    "title": work.get("display_name") or "Untitled Paper",
                    "year": str(work.get("publication_year") or ""),
                    "venue": venue,
                    "cited_by": work.get("cited_by_count") or 0,
                    "url": work.get("doi") or work.get("id") or "",
                    "abstract": abstract[:900],
                }
            )
            if len(results) >= limit:
                break
    except Exception:
        return []
    return results


async def search_academic_sources(english_query: str, max_papers: int = 3) -> list[dict[str, Any]]:
    """
    Multi-source free academic retrieval (Crossref -> arXiv -> OpenAlex fallback).
    Works across all disciplines with zero extra API keys.
    """
    query = english_query.strip()
    if not query:
        return []

    headers = {"User-Agent": "NingEnglishStudio/1.1 (https://github.com/ning-english-studio)"}
    collected: list[dict[str, Any]] = []

    async with httpx.AsyncClient(timeout=10.0, headers=headers, follow_redirects=True) as client:
        collected.extend(await _search_crossref(client, query, max_papers))
        if len(collected) < max_papers:
            collected.extend(await _search_arxiv(client, query, max_papers - len(collected)))
        if len(collected) < max_papers:
            collected.extend(await _search_openalex(client, query, max_papers - len(collected)))

    return collected[:max_papers]
