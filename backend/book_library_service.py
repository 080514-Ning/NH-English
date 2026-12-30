from __future__ import annotations

import asyncio
import hashlib
import io
import posixpath
import re
import urllib.parse
import xml.etree.ElementTree as ET
import zipfile
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

import httpx

from .config import DATA_DIR

BOOKS_RAW_DIR = DATA_DIR / "books_raw"
BOOKS_RAW_DIR.mkdir(parents=True, exist_ok=True)

USER_AGENT = "NH-English/3.0 (Educational English Reading Studio)"

# Curated verified public-domain English classics with clean English genre tags.
CURATED_OPEN_BOOKS: list[dict[str, Any]] = [
    {
        "candidate_id": "ia:TheLittlePrince-English",
        "title": "The Little Prince",
        "author": "Antoine de Saint-Exupery",
        "genre": "Fable",
        "source_type": "remote_epub",
        "source_id": "ia:TheLittlePrince-English",
        "source_url": "https://archive.org/download/TheLittlePrince-English/littleprince.epub",
        "aliases": ["little prince", "the little prince", "小王子", "saint-exupery", "exupery"],
    },
    {
        "candidate_id": "ia:AnimalFarmByGeorgeOrwell",
        "title": "Animal Farm",
        "author": "George Orwell",
        "genre": "Satire",
        "source_type": "remote_epub",
        "source_id": "ia:AnimalFarmByGeorgeOrwell",
        "source_url": "https://archive.org/download/AnimalFarmByGeorgeOrwell/Animal%20Farm%20by%20George%20Orwell.epub",
        "aliases": ["animal farm", "动物农场", "george orwell", "orwell"],
    },
    {
        "candidate_id": "se:lewis-carroll_alices-adventures-in-wonderland",
        "title": "Alice's Adventures in Wonderland",
        "author": "Lewis Carroll",
        "genre": "Fantasy",
        "source_type": "standard_ebooks",
        "source_id": "se:lewis-carroll_alices-adventures-in-wonderland",
        "source_url": "https://raw.githubusercontent.com/standardebooks/lewis-carroll_alices-adventures-in-wonderland/master/src/epub/",
        "fallback_url": "https://www.gutenberg.org/ebooks/11.epub.noimages",
        "aliases": ["alice in wonderland", "alice's adventures in wonderland", "爱丽丝梦游仙境", "lewis carroll"],
    },
    {
        "candidate_id": "se:f-scott-fitzgerald_the-great-gatsby",
        "title": "The Great Gatsby",
        "author": "F. Scott Fitzgerald",
        "genre": "Fiction",
        "source_type": "standard_ebooks",
        "source_id": "se:f-scott-fitzgerald_the-great-gatsby",
        "source_url": "https://raw.githubusercontent.com/standardebooks/f-scott-fitzgerald_the-great-gatsby/master/src/epub/",
        "fallback_url": "https://www.gutenberg.org/ebooks/64317.epub.noimages",
        "aliases": ["great gatsby", "the great gatsby", "了不起的盖茨比", "fitzgerald"],
    },
    {
        "candidate_id": "se:arthur-conan-doyle_the-adventures-of-sherlock-holmes",
        "title": "The Adventures of Sherlock Holmes",
        "author": "Arthur Conan Doyle",
        "genre": "Mystery",
        "source_type": "standard_ebooks",
        "source_id": "se:arthur-conan-doyle_the-adventures-of-sherlock-holmes",
        "source_url": "https://raw.githubusercontent.com/standardebooks/arthur-conan-doyle_the-adventures-of-sherlock-holmes/master/src/epub/",
        "fallback_url": "https://www.gutenberg.org/ebooks/1661.epub.noimages",
        "aliases": ["sherlock holmes", "the adventures of sherlock holmes", "福尔摩斯", "conan doyle", "doyle"],
    },
    {
        "candidate_id": "se:jane-austen_pride-and-prejudice",
        "title": "Pride and Prejudice",
        "author": "Jane Austen",
        "genre": "Romance",
        "source_type": "standard_ebooks",
        "source_id": "se:jane-austen_pride-and-prejudice",
        "source_url": "https://raw.githubusercontent.com/standardebooks/jane-austen_pride-and-prejudice/master/src/epub/",
        "fallback_url": "https://www.gutenberg.org/ebooks/1342.epub.noimages",
        "aliases": ["pride and prejudice", "傲慢与偏见", "jane austen", "austen"],
    },
    {
        "candidate_id": "pg:1524",
        "title": "Hamlet",
        "author": "William Shakespeare",
        "genre": "Drama",
        "source_type": "remote_epub",
        "source_id": "pg:1524",
        "source_url": "https://www.gutenberg.org/ebooks/1524.epub.noimages",
        "aliases": ["hamlet", "哈姆雷特", "shakespeare", "william shakespeare"],
    },
    {
        "candidate_id": "se:oscar-wilde_the-picture-of-dorian-gray",
        "title": "The Picture of Dorian Gray",
        "author": "Oscar Wilde",
        "genre": "Gothic",
        "source_type": "standard_ebooks",
        "source_id": "se:oscar-wilde_the-picture-of-dorian-gray",
        "source_url": "https://raw.githubusercontent.com/standardebooks/oscar-wilde_the-picture-of-dorian-gray/master/src/epub/",
        "fallback_url": "https://www.gutenberg.org/ebooks/174.epub.noimages",
        "aliases": ["dorian gray", "the picture of dorian gray", "道林格雷", "oscar wilde"],
    },
    {
        "candidate_id": "se:mary-shelley_frankenstein",
        "title": "Frankenstein",
        "author": "Mary Shelley",
        "genre": "Sci-Fi",
        "source_type": "standard_ebooks",
        "source_id": "se:mary-shelley_frankenstein",
        "source_url": "https://raw.githubusercontent.com/standardebooks/mary-shelley_frankenstein/master/src/epub/",
        "fallback_url": "https://www.gutenberg.org/ebooks/84.epub.noimages",
        "aliases": ["frankenstein", "弗兰肯斯坦", "mary shelley"],
    },
    {
        "candidate_id": "se:agatha-christie_the-mysterious-affair-at-styles",
        "title": "The Mysterious Affair at Styles",
        "author": "Agatha Christie",
        "genre": "Mystery",
        "source_type": "standard_ebooks",
        "source_id": "se:agatha-christie_the-mysterious-affair-at-styles",
        "source_url": "https://raw.githubusercontent.com/standardebooks/agatha-christie_the-mysterious-affair-at-styles/master/src/epub/",
        "fallback_url": "https://www.gutenberg.org/ebooks/863.epub.noimages",
        "aliases": ["agatha christie", "mysterious affair at styles", "poirot", "阿加莎"],
    },
]

_SKIP_FRONTMATTER_RE = re.compile(
    r"(^|/)(titlepage|imprint|colophon|uncopyright|halftitlepage|copyright|cover|toc|nav|contents|loi|endnotes|notes|appendix|dedication|epigraph|frontispiece|illustrations|acknowledgments|bibliography)[^/]*\.(x?html?|htm)$",
    re.IGNORECASE,
)

_SKIP_TITLE_RE = re.compile(
    r"^(title\s*page|imprint|colophon|uncopyright|copyright|cover|table of contents|contents|list of illustrations|endnotes|half\s*title|transcriber.?s notes?)$",
    re.IGNORECASE,
)

_NON_ENGLISH_TITLE_RE = re.compile(
    r"\((?:french|german|spanish|italian|dutch|finnish|portuguese|russian|chinese|japanese|greek|latin|swedish|polish|esperanto)\)",
    re.IGNORECASE,
)

_STOPWORDS = {"the", "of", "and", "in", "to", "a", "an", "by", "on", "for", "at", "from", "with"}

_GENRE_RULES: list[tuple[str, tuple[str, ...]]] = [
    ("Mystery", ("mystery", "detective", "crime", "murder", "sherlock", "holmes", "poirot", "thriller", "suspense", "whodunit")),
    ("Drama", ("drama", "tragedy", "comedy", "plays", "play", "theater", "theatre", "shakespeare", "macbeth", "othello", "hamlet", "romeo", "tempest")),
    ("Sci-Fi", ("science fiction", "sci-fi", "space", "mars", "time machine", "frankenstein", "utopia", "dystopia", "robots", "alien")),
    ("Fantasy", ("fantasy", "magic", "wizard", "fairy", "wonderland", "dragon", "myth", "enchanted")),
    ("Gothic", ("gothic", "horror", "vampire", "ghost", "dracula", "haunted", "macabre", "jekyll", "dorian gray")),
    ("Romance", ("romance", "love stories", "courtship", "marriage", "austen", "bronte", "pride and prejudice", "jane eyre", "wuthering")),
    ("Adventure", ("adventure", "pirate", "sea stories", "voyage", "expedition", "treasure", "wild", "odyssey", "frontier")),
    ("Satire", ("satire", "satirical", "allegory", "political fiction", "animal farm", "gulliver")),
    ("Fable", ("fable", "fables", "parable", "little prince")),
    ("Poetry", ("poetry", "poems", "sonnets", "verse")),
    ("Philosophy", ("philosophy", "ethics", "stoic", "meditations", "essays", "political science")),
    ("History", ("history", "historical", "war", "empire", "ancient", "civilization")),
    ("Biography", ("biography", "autobiography", "memoir", "letters", "diary")),
    ("Fiction", ("fiction", "novel", "short stories", "novels")),
]


def infer_english_genre(title: str = "", author: str = "", subjects: list[str] | None = None) -> str:
    hay = " ".join([title or "", author or "", *(subjects or [])]).lower()
    for genre, keywords in _GENRE_RULES:
        if any(kw in hay for kw in keywords):
            return genre
    return "Classic"


def _tokenize_query(q: str) -> list[str]:
    raw_tokens = re.findall(r"[a-z0-9]+|[\u4e00-\u9fff]+", q.lower())
    core = [t for t in raw_tokens if t not in _STOPWORDS and (len(t) >= 2 or "\u4e00" <= t[0] <= "\u9fff")]
    return core or raw_tokens


def _strict_relevance_score(query: str, title: str, author: str) -> int:
    """Return > 0 ONLY when candidate title/author genuinely matches the query (rejects noisy OR hits)."""
    q_clean = re.sub(r"\s+", " ", query.strip().lower())
    t_low = (title or "").lower()
    a_low = (author or "").lower()
    combined = f"{t_low} {a_low}"

    if not q_clean:
        return 1
    if q_clean in t_low:
        return 100
    if q_clean in a_low:
        return 90

    tokens = _tokenize_query(q_clean)
    if not tokens:
        return 0

    matched_title = sum(1 for tok in tokens if re.search(rf"\b{re.escape(tok)}", t_low))
    matched_all = sum(1 for tok in tokens if re.search(rf"\b{re.escape(tok)}", combined))

    if len(tokens) == 1:
        return 60 if matched_all == 1 else 0
    if len(tokens) == 2:
        # Both core tokens must appear in title+author (prevents "Harry Potter" -> "Harry A. Lewis")
        if matched_all < 2:
            return 0
        return 80 if matched_title == 2 else 65
    # 3+ tokens: require >= 75% core tokens matched
    needed = max(2, (len(tokens) * 3 + 3) // 4)
    if matched_all < needed:
        return 0
    return 75 if matched_title >= needed else 60


class _ChapterHTMLParser(HTMLParser):
    """Extract clean readable paragraphs and heading from an EPUB/HTML chapter without heavy dependencies."""

    BLOCK_TAGS = {"p", "h1", "h2", "h3", "h4", "blockquote", "li", "div", "dt", "dd"}
    SKIP_TAGS = {"script", "style", "head", "nav", "svg", "math", "noscript", "figure", "figcaption"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.skip_depth = 0
        self.in_heading = False
        self.heading_parts: list[str] = []
        self.first_heading: str = ""
        self.paragraphs: list[str] = []
        self._buf: list[str] = []
        self._in_body = False
        self._saw_body = False

    def _flush(self) -> None:
        if not self._buf:
            return
        raw = "".join(self._buf)
        self._buf.clear()
        text = re.sub(r"\s+", " ", raw).strip()
        if not text:
            return
        if re.fullmatch(r"[\*\-\_\~\=\.\s\divxlcdmIVXLCDM]{1,8}", text) and len(text) <= 5:
            return
        self.paragraphs.append(text)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        if t == "body":
            self._in_body = True
            self._saw_body = True
            return
        if t in self.SKIP_TAGS:
            self.skip_depth += 1
            return
        if self.skip_depth > 0:
            return
        if t in ("h1", "h2", "h3"):
            self._flush()
            self.in_heading = True
            self.heading_parts = []
            return
        if t == "br":
            self._buf.append(" ")
            return
        if t in self.BLOCK_TAGS:
            self._flush()

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t == "body":
            self._flush()
            self._in_body = False
            return
        if t in self.SKIP_TAGS:
            self.skip_depth = max(0, self.skip_depth - 1)
            return
        if self.skip_depth > 0:
            return
        if t in ("h1", "h2", "h3") and self.in_heading:
            self.in_heading = False
            h_text = re.sub(r"\s+", " ", "".join(self.heading_parts)).strip()
            self.heading_parts = []
            if h_text and not self.first_heading:
                self.first_heading = h_text
            return
        if t in self.BLOCK_TAGS:
            self._flush()

    def handle_data(self, data: str) -> None:
        if self.skip_depth > 0:
            return
        if self._saw_body and not self._in_body:
            return
        if self.in_heading:
            self.heading_parts.append(data)
        else:
            self._buf.append(data)


def parse_xhtml_chapter(raw_html: str) -> tuple[str, list[str]]:
    parser = _ChapterHTMLParser()
    parser.feed(raw_html)
    parser.close()
    parser._flush()
    paras = [p for p in parser.paragraphs if len(p) >= 2]
    heading = parser.first_heading.strip()
    if heading and paras and paras[0].strip().lower() == heading.lower():
        paras = paras[1:]
    return heading, paras


class HttpRangeFile(io.RawIOBase):
    """Seekable HTTP Range file-like stream so Python stdlib zipfile reads ONLY ZIP directory + requested chapter."""

    def __init__(self, url: str, timeout: float = 20.0, chunk_size: int = 65536) -> None:
        self.url = url
        self.timeout = timeout
        self.chunk_size = chunk_size
        self._pos = 0
        self._cache: dict[int, bytes] = {}
        self._client = httpx.Client(
            timeout=timeout,
            follow_redirects=True,
            headers={"User-Agent": USER_AGENT},
        )
        head = self._client.head(url)
        if head.status_code >= 400:
            probe = self._client.get(url, headers={"Range": "bytes=0-0"})
            if probe.status_code not in (200, 206):
                raise RuntimeError(f"无法访问远端书籍文件 (HTTP {probe.status_code})")
            cr = probe.headers.get("content-range", "")
            m = re.search(r"/(\d+)$", cr)
            if m:
                self._size = int(m.group(1))
                self.supports_range = True
            else:
                self._full_bytes = probe.content
                self._size = len(self._full_bytes)
                self.supports_range = False
        else:
            cl = head.headers.get("content-length")
            ar = (head.headers.get("accept-ranges") or "").lower()
            self._size = int(cl) if (cl and cl.isdigit()) else 0
            self.supports_range = ("bytes" in ar) and self._size > 0
            self._full_bytes: bytes | None = None

    def readable(self) -> bool:
        return True

    def seekable(self) -> bool:
        return True

    def tell(self) -> int:
        return self._pos

    def seek(self, offset: int, whence: int = io.SEEK_SET) -> int:
        if whence == io.SEEK_SET:
            new_pos = offset
        elif whence == io.SEEK_CUR:
            new_pos = self._pos + offset
        elif whence == io.SEEK_END:
            new_pos = self._size + offset
        else:
            raise ValueError("Unsupported whence")
        self._pos = max(0, min(self._size, new_pos))
        return self._pos

    def _fetch_block(self, block_idx: int) -> bytes:
        if block_idx in self._cache:
            return self._cache[block_idx]
        start = block_idx * self.chunk_size
        end = min(self._size - 1, start + self.chunk_size - 1)
        if start > end:
            return b""
        resp = self._client.get(self.url, headers={"Range": f"bytes={start}-{end}"})
        if resp.status_code == 206:
            data = resp.content
            self._cache[block_idx] = data
            return data
        if resp.status_code == 200:
            self._full_bytes = resp.content
            self._size = len(self._full_bytes)
            self.supports_range = False
            return self._full_bytes[start : end + 1]
        raise RuntimeError(f"远端按章分块拉取失败 (HTTP {resp.status_code})")

    def read(self, size: int = -1) -> bytes:
        if self._pos >= self._size:
            return b""
        if not self.supports_range:
            if self._full_bytes is None:
                resp = self._client.get(self.url)
                resp.raise_for_status()
                self._full_bytes = resp.content
                self._size = len(self._full_bytes)
            end = self._size if size < 0 else min(self._size, self._pos + size)
            out = self._full_bytes[self._pos : end]
            self._pos = end
            return out

        to_read = (self._size - self._pos) if size < 0 else min(size, self._size - self._pos)
        if to_read <= 0:
            return b""
        if to_read > self.chunk_size:
            start = self._pos
            end = self._pos + to_read - 1
            resp = self._client.get(self.url, headers={"Range": f"bytes={start}-{end}"})
            if resp.status_code == 206:
                self._pos += len(resp.content)
                return resp.content
            if resp.status_code == 200:
                self._full_bytes = resp.content
                self._size = len(self._full_bytes)
                self.supports_range = False
                out = self._full_bytes[start : start + to_read]
                self._pos = start + len(out)
                return out
            raise RuntimeError(f"远端章节拉取失败 (HTTP {resp.status_code})")

        out_parts: list[bytes] = []
        remaining = to_read
        while remaining > 0 and self._pos < self._size:
            b_idx = self._pos // self.chunk_size
            b_off = self._pos % self.chunk_size
            block = self._fetch_block(b_idx)
            if not block:
                break
            chunk = block[b_off : b_off + remaining]
            if not chunk:
                break
            out_parts.append(chunk)
            self._pos += len(chunk)
            remaining -= len(chunk)
        return b"".join(out_parts)

    def close(self) -> None:
        try:
            self._client.close()
        finally:
            super().close()


def _strip_ns(tag: str) -> str:
    return tag.split("}", 1)[-1] if "}" in tag else tag


def _parse_opf_metadata_and_toc(
    opf_bytes: bytes,
    opf_dir: str,
    read_member_fn: Any,
) -> tuple[str, str, list[dict[str, Any]]]:
    """Parse OPF XML to extract (title, author, chapter_toc_list) without reading chapter bodies."""
    root = ET.fromstring(opf_bytes)
    title = ""
    author = ""
    manifest: dict[str, tuple[str, str]] = {}
    spine_ids: list[str] = []
    ncx_href = ""
    nav_href = ""

    for elem in root.iter():
        tag = _strip_ns(elem.tag).lower()
        if tag == "title" and not title and elem.text and elem.text.strip():
            title = elem.text.strip()
        elif tag == "creator" and not author and elem.text and elem.text.strip():
            author = elem.text.strip()
        elif tag == "item":
            iid = elem.attrib.get("id", "")
            href = urllib.parse.unquote(elem.attrib.get("href", ""))
            mtype = elem.attrib.get("media-type", "")
            props = elem.attrib.get("properties", "")
            if iid and href:
                manifest[iid] = (href, mtype)
            if "nav" in props.split() and href:
                nav_href = href
            if mtype == "application/x-dtbncx+xml" and href:
                ncx_href = href
        elif tag == "itemref":
            idref = elem.attrib.get("idref", "")
            linear = elem.attrib.get("linear", "yes").lower()
            if idref and linear != "no":
                spine_ids.append(idref)

    def _resolve(href: str) -> str:
        clean = href.split("#", 1)[0]
        if not opf_dir:
            return posixpath.normpath(clean).lstrip("/")
        return posixpath.normpath(posixpath.join(opf_dir, clean)).lstrip("/")

    href_titles: dict[str, str] = {}
    if nav_href:
        try:
            nav_path = _resolve(nav_href)
            nav_dir = posixpath.dirname(nav_path)
            nav_bytes = read_member_fn(nav_path)
            if nav_bytes:
                nav_root = ET.fromstring(nav_bytes)
                for a in nav_root.iter():
                    if _strip_ns(a.tag).lower() == "a":
                        a_href = urllib.parse.unquote(a.attrib.get("href", ""))
                        a_text = re.sub(r"\s+", " ", "".join(a.itertext())).strip()
                        if a_href and a_text:
                            base_href = a_href.split("#", 1)[0]
                            full = (
                                posixpath.normpath(posixpath.join(nav_dir, base_href)).lstrip("/")
                                if nav_dir
                                else base_href.lstrip("/")
                            )
                            href_titles.setdefault(full, a_text)
        except Exception:
            pass

    if not href_titles and ncx_href:
        try:
            ncx_path = _resolve(ncx_href)
            ncx_dir = posixpath.dirname(ncx_path)
            ncx_bytes = read_member_fn(ncx_path)
            if ncx_bytes:
                ncx_root = ET.fromstring(ncx_bytes)
                for np in ncx_root.iter():
                    if _strip_ns(np.tag).lower() == "navpoint":
                        label = ""
                        src = ""
                        for child in np.iter():
                            ct = _strip_ns(child.tag).lower()
                            if ct == "text" and not label and child.text:
                                label = re.sub(r"\s+", " ", child.text).strip()
                            elif ct == "content" and not src:
                                src = urllib.parse.unquote(child.attrib.get("src", ""))
                        if label and src:
                            base_src = src.split("#", 1)[0]
                            full = (
                                posixpath.normpath(posixpath.join(ncx_dir, base_src)).lstrip("/")
                                if ncx_dir
                                else base_src.lstrip("/")
                            )
                            href_titles.setdefault(full, label)
        except Exception:
            pass

    toc: list[dict[str, Any]] = []
    seen_refs: set[str] = set()
    for idref in spine_ids:
        entry = manifest.get(idref)
        if not entry:
            continue
        href, mtype = entry
        if mtype and not any(x in mtype.lower() for x in ("html", "xml")):
            continue
        full_path = _resolve(href)
        if full_path in seen_refs:
            continue
        if _SKIP_FRONTMATTER_RE.search(full_path):
            continue
        ch_title = href_titles.get(full_path, "")
        if ch_title and _SKIP_TITLE_RE.match(ch_title):
            continue
        seen_refs.add(full_path)
        toc.append(
            {
                "index": len(toc),
                "title": ch_title or f"Chapter {len(toc) + 1}",
                "ref": full_path,
            }
        )

    if not toc:
        for idref in spine_ids:
            entry = manifest.get(idref)
            if not entry:
                continue
            href, mtype = entry
            if mtype and not any(x in mtype.lower() for x in ("html", "xml")):
                continue
            full_path = _resolve(href)
            if full_path in seen_refs:
                continue
            seen_refs.add(full_path)
            toc.append(
                {
                    "index": len(toc),
                    "title": href_titles.get(full_path) or f"Section {len(toc) + 1}",
                    "ref": full_path,
                }
            )

    return title, author, toc


def _read_epub_index_and_first_chapter(zf: zipfile.ZipFile) -> dict[str, Any]:
    names = set(zf.namelist())

    def _safe_read(path: str) -> bytes | None:
        if path in names:
            return zf.read(path)
        low = path.lower()
        for n in names:
            if n.lower() == low:
                return zf.read(n)
        return None

    opf_path = ""
    container_bytes = _safe_read("META-INF/container.xml")
    if container_bytes:
        try:
            c_root = ET.fromstring(container_bytes)
            for el in c_root.iter():
                if _strip_ns(el.tag).lower() == "rootfile":
                    opf_path = el.attrib.get("full-path", "").lstrip("/")
                    if opf_path:
                        break
        except Exception:
            pass
    if not opf_path:
        for n in sorted(names):
            if n.lower().endswith(".opf"):
                opf_path = n
                break
    if not opf_path:
        raise ValueError("该 EPUB 文件缺少 content.opf 目录索引，无法解析。")

    opf_bytes = _safe_read(opf_path)
    if not opf_bytes:
        raise ValueError("无法读取 EPUB 的 OPF 清单文件。")
    opf_dir = posixpath.dirname(opf_path)

    title, author, toc = _parse_opf_metadata_and_toc(opf_bytes, opf_dir, _safe_read)
    if not toc:
        raise ValueError("未在 EPUB 中识别到可阅读的正文章节。")

    first_chapter: dict[str, Any] | None = None
    skip_head = 0
    for idx in range(min(4, len(toc))):
        ref = toc[idx]["ref"]
        raw = _safe_read(ref)
        if not raw:
            continue
        heading, paras = parse_xhtml_chapter(raw.decode("utf-8", errors="replace"))
        total_words = sum(len(p.split()) for p in paras)
        if total_words >= 25 or idx == len(toc) - 1:
            if heading and toc[idx]["title"].startswith(("Chapter ", "Section ")):
                toc[idx]["title"] = heading
            first_chapter = {
                "chapter_index": 0,
                "title": toc[idx]["title"],
                "paragraphs": paras or ["(Empty chapter)"],
                "word_count": total_words,
            }
            skip_head = idx
            break

    if skip_head > 0:
        toc = toc[skip_head:]
        for i, item in enumerate(toc):
            item["index"] = i

    if not first_chapter:
        ref = toc[0]["ref"]
        raw = _safe_read(ref) or b""
        heading, paras = parse_xhtml_chapter(raw.decode("utf-8", errors="replace"))
        first_chapter = {
            "chapter_index": 0,
            "title": heading or toc[0]["title"],
            "paragraphs": paras or ["(No readable text extracted in this chapter.)"],
            "word_count": sum(len(p.split()) for p in paras),
        }

    return {
        "title": title,
        "author": author,
        "toc": toc,
        "first_chapter": first_chapter,
    }


def _read_single_epub_chapter(zf: zipfile.ZipFile, ref: str, fallback_title: str, chapter_index: int) -> dict[str, Any]:
    names = set(zf.namelist())
    raw: bytes | None = None
    if ref in names:
        raw = zf.read(ref)
    else:
        low = ref.lower()
        for n in names:
            if n.lower() == low:
                raw = zf.read(n)
                break
    if raw is None:
        raise FileNotFoundError(f"章节文件不存在：{ref}")
    heading, paras = parse_xhtml_chapter(raw.decode("utf-8", errors="replace"))
    title = fallback_title
    if heading and (not title or title.startswith(("Chapter ", "Section "))):
        title = heading
    return {
        "chapter_index": chapter_index,
        "title": title or f"Chapter {chapter_index + 1}",
        "paragraphs": paras or ["(No readable text in this section.)"],
        "word_count": sum(len(p.split()) for p in paras),
    }


# ==================== Per-Chapter Online Fetchers ====================


def _fetch_standard_ebooks_index_and_ch1_sync(base_url: str, fallback_epub_url: str = "") -> dict[str, Any]:
    base = base_url.rstrip("/") + "/"
    with httpx.Client(timeout=18.0, follow_redirects=True, headers={"User-Agent": USER_AGENT}) as client:
        opf_resp = client.get(base + "content.opf")
        if opf_resp.status_code != 200:
            if fallback_epub_url:
                return _fetch_remote_epub_index_and_ch1_sync(fallback_epub_url)
            raise RuntimeError(f"无法读取目录清单 (HTTP {opf_resp.status_code})")

        def _fetch_member(rel_path: str) -> bytes | None:
            r = client.get(base + rel_path.lstrip("/"))
            return r.content if r.status_code == 200 else None

        title, author, toc = _parse_opf_metadata_and_toc(opf_resp.content, "", _fetch_member)
        if not toc:
            if fallback_epub_url:
                return _fetch_remote_epub_index_and_ch1_sync(fallback_epub_url)
            raise RuntimeError("未解析到有效章节目录")

        first_chapter = None
        skip_head = 0
        for idx in range(min(3, len(toc))):
            raw = _fetch_member(toc[idx]["ref"])
            if not raw:
                continue
            heading, paras = parse_xhtml_chapter(raw.decode("utf-8", errors="replace"))
            wc = sum(len(p.split()) for p in paras)
            if wc >= 25 or idx == len(toc) - 1:
                if heading and toc[idx]["title"].startswith(("Chapter ", "Section ")):
                    toc[idx]["title"] = heading
                first_chapter = {
                    "chapter_index": 0,
                    "title": toc[idx]["title"],
                    "paragraphs": paras or ["(Empty chapter)"],
                    "word_count": wc,
                }
                skip_head = idx
                break

        if skip_head > 0:
            toc = toc[skip_head:]
            for i, item in enumerate(toc):
                item["index"] = i

        if not first_chapter:
            raise RuntimeError("第 1 章正文拉取失败")

        return {
            "source_type": "standard_ebooks",
            "source_url": base,
            "title": title,
            "author": author,
            "toc": toc,
            "first_chapter": first_chapter,
        }


def _fetch_standard_ebooks_chapter_sync(base_url: str, ref: str, fallback_title: str, chapter_index: int) -> dict[str, Any]:
    url = base_url.rstrip("/") + "/" + ref.lstrip("/")
    with httpx.Client(timeout=18.0, follow_redirects=True, headers={"User-Agent": USER_AGENT}) as client:
        resp = client.get(url)
        if resp.status_code != 200:
            raise RuntimeError(f"拉取第 {chapter_index + 1} 章失败 (HTTP {resp.status_code})")
        heading, paras = parse_xhtml_chapter(resp.text)
        title = fallback_title
        if heading and (not title or title.startswith(("Chapter ", "Section "))):
            title = heading
        return {
            "chapter_index": chapter_index,
            "title": title or f"Chapter {chapter_index + 1}",
            "paragraphs": paras or ["(No readable text in this chapter.)"],
            "word_count": sum(len(p.split()) for p in paras),
        }


def _fetch_remote_epub_index_and_ch1_sync(epub_url: str) -> dict[str, Any]:
    rf = HttpRangeFile(epub_url)
    try:
        with zipfile.ZipFile(rf, "r") as zf:
            res = _read_epub_index_and_first_chapter(zf)
        res["source_type"] = "remote_epub"
        res["source_url"] = epub_url
        return res
    finally:
        rf.close()


def _fetch_remote_epub_chapter_sync(epub_url: str, ref: str, fallback_title: str, chapter_index: int) -> dict[str, Any]:
    rf = HttpRangeFile(epub_url)
    try:
        with zipfile.ZipFile(rf, "r") as zf:
            return _read_single_epub_chapter(zf, ref, fallback_title, chapter_index)
    finally:
        rf.close()


# ==================== TXT Chapter Indexer & Lazy Reader ====================

_TXT_HEADING_RE = re.compile(
    r"^(?:CHAPTER|Chapter|BOOK|Book|PART|Part|LETTER|Letter|PROLOGUE|Prologue|EPILOGUE|Epilogue|SECTION|Section|ADVENTURE|Adventure|STAVE|Stave|ACT|Act)\b[^\n]{0,80}$"
    r"|^(?:[IVXLCDM]{1,6})\.\s+[^\n]{2,80}$"
    r"|^(?:第[一二三四五六七八九十百千\d]+[章节回部])\s*[^\n]{0,60}$",
    re.MULTILINE,
)


def _decode_txt_bytes(raw: bytes) -> str:
    for enc in ("utf-8-sig", "utf-8", "gb18030", "latin-1"):
        try:
            return raw.decode(enc)
        except Exception:
            continue
    return raw.decode("utf-8", errors="replace")


def _strip_gutenberg_boilerplate(text: str) -> tuple[str, int]:
    start_m = re.search(r"\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*", text, re.IGNORECASE)
    end_m = re.search(r"\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*", text, re.IGNORECASE)
    s = start_m.end() if start_m else 0
    e = end_m.start() if end_m and end_m.start() > s else len(text)
    return text[s:e], s


def _text_to_paragraphs(chunk: str) -> list[str]:
    normalized = chunk.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not normalized:
        return []
    blocks = re.split(r"\n\s*\n+", normalized)
    paras: list[str] = []
    for b in blocks:
        cleaned = re.sub(r"\s*\n\s*", " ", b).strip()
        cleaned = re.sub(r"\s{2,}", " ", cleaned)
        if len(cleaned) >= 2:
            paras.append(cleaned)
    return paras


def _index_txt_content(full_text: str) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    body, base_off = _strip_gutenberg_boilerplate(full_text)
    body_len = len(body)
    if body_len < 20:
        raise ValueError("TXT 文件正文内容为空或过短。")

    matches = list(_TXT_HEADING_RE.finditer(body))
    chapter_starts: list[tuple[int, str]] = []
    for idx, m in enumerate(matches):
        next_pos = matches[idx + 1].start() if idx + 1 < len(matches) else body_len
        if next_pos - m.end() < 220:
            continue
        title = re.sub(r"\s+", " ", m.group(0)).strip()
        chapter_starts.append((m.start(), title))

    toc: list[dict[str, Any]] = []
    if len(chapter_starts) >= 2:
        if chapter_starts[0][0] > 500:
            pre_chunk = body[: chapter_starts[0][0]].strip()
            if len(pre_chunk.split()) >= 80:
                toc.append(
                    {
                        "index": 0,
                        "title": "Opening / Prologue",
                        "ref": f"{base_off}:{base_off + chapter_starts[0][0]}",
                    }
                )
        for i, (pos, title) in enumerate(chapter_starts):
            end_pos = chapter_starts[i + 1][0] if i + 1 < len(chapter_starts) else body_len
            toc.append(
                {
                    "index": len(toc),
                    "title": title[:90],
                    "ref": f"{base_off + pos}:{base_off + end_pos}",
                }
            )
    else:
        target_chars = 10000
        cursor = 0
        part_num = 1
        while cursor < body_len:
            if body_len - cursor <= int(target_chars * 1.25):
                end_pos = body_len
            else:
                split_at = body.find("\n\n", cursor + target_chars)
                if split_at == -1 or split_at - cursor > int(target_chars * 1.6):
                    split_at = body.find("\n", cursor + target_chars)
                end_pos = (split_at + 2) if split_at != -1 else min(body_len, cursor + target_chars)
            toc.append(
                {
                    "index": len(toc),
                    "title": f"Part {part_num}",
                    "ref": f"{base_off + cursor}:{base_off + end_pos}",
                }
            )
            cursor = end_pos
            part_num += 1

    first_ch = _extract_txt_chapter_from_str(full_text, toc[0]["ref"], toc[0]["title"], 0)
    return toc, first_ch


def _extract_txt_chapter_from_str(full_text: str, ref: str, title: str, chapter_index: int) -> dict[str, Any]:
    s_str, e_str = ref.split(":", 1)
    start, end = int(s_str), int(e_str)
    slice_text = full_text[start:end]
    paras = _text_to_paragraphs(slice_text)
    if paras and paras[0].strip().lower() == title.strip().lower():
        paras = paras[1:]
    wc = sum(len(p.split()) for p in paras)
    return {
        "chapter_index": chapter_index,
        "title": title or f"Part {chapter_index + 1}",
        "paragraphs": paras or ["(Empty section)"],
        "word_count": wc,
    }


# ==================== Official Authoritative Search (Open Library + Filtered Public Catalog) ====================


def _search_curated(query: str) -> list[dict[str, Any]]:
    q = query.strip().lower()
    if not q:
        out = []
        for b in CURATED_OPEN_BOOKS[:6]:
            item = {k: v for k, v in b.items() if k != "aliases"}
            item["level_badge"] = item["genre"]
            out.append(item)
        return out
    hits: list[dict[str, Any]] = []
    for b in CURATED_OPEN_BOOKS:
        alias_hit = any(q == al or q in al or al in q for al in b.get("aliases", []))
        rel = _strict_relevance_score(q, b["title"], b["author"])
        if not alias_hit and rel <= 0:
            continue
        item = {k: v for k, v in b.items() if k != "aliases"}
        item["level_badge"] = item["genre"]
        item["_score"] = max(rel, 95 if alias_hit else 0)
        hits.append(item)
    hits.sort(key=lambda x: -x["_score"])
    for h in hits:
        h.pop("_score", None)
    return hits


async def _query_open_library_official(query: str, limit: int = 10) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
    """
    Query Open Library's official catalog:
    - Returns strictly matched public-domain readable books (with clean English genres)
    - Detects copyrighted modern works (e.g. Harry Potter by J. K. Rowling) so we report honestly instead of returning unrelated filler
    """
    url = "https://openlibrary.org/search.json"
    try:
        async with httpx.AsyncClient(timeout=9.0, follow_redirects=True, headers={"User-Agent": USER_AGENT}) as client:
            resp = await client.get(
                url,
                params={
                    "q": query,
                    "limit": str(limit),
                    "fields": "title,author_name,ia,ebook_access,subject,language,first_publish_year",
                },
            )
            if resp.status_code != 200:
                return [], None
            docs = resp.json().get("docs") or []
    except Exception:
        return [], None

    public_hits: list[dict[str, Any]] = []
    copyright_notice: dict[str, Any] | None = None
    canonical_authors: set[str] = set()

    for idx, d in enumerate(docs):
        title = str(d.get("title") or "").strip()
        authors = [str(a).strip() for a in (d.get("author_name") or []) if str(a).strip()]
        author = authors[0] if authors else ""
        if not title or _NON_ENGLISH_TITLE_RE.search(title):
            continue
        langs = d.get("language") or []
        if langs and "eng" not in langs:
            continue

        rel = _strict_relevance_score(query, title, author)
        if rel <= 0:
            continue

        subjects = [str(s) for s in (d.get("subject") or [])[:12]]
        genre = infer_english_genre(title, author, subjects)
        access = str(d.get("ebook_access") or "").lower()
        year = d.get("first_publish_year")
        ia_list = d.get("ia") or []

        if idx < 3 and author:
            canonical_authors.add(author.lower())

        if access == "public" and ia_list:
            # Skip obvious fanfiction when the top canonical match is a copyrighted work by a different author
            if copyright_notice and author and author.lower() not in canonical_authors:
                continue
            ident = str(ia_list[0]).strip()
            public_hits.append(
                {
                    "candidate_id": f"ia_meta:{ident}",
                    "title": title,
                    "author": author or "Classic Author",
                    "genre": genre,
                    "level_badge": genre,
                    "source_type": "ia_metadata",
                    "source_id": f"ia:{ident}",
                    "source_url": f"https://archive.org/metadata/{ident}",
                    "_score": rel,
                }
            )
        elif not copyright_notice and idx < 3 and access in ("borrowable", "printdisabled", "no_ebook", ""):
            # Record top canonical copyrighted work (typically post-1929 modern books)
            if (isinstance(year, int) and year >= 1930) or access in ("borrowable", "printdisabled"):
                copyright_notice = {
                    "title": title,
                    "author": author or "",
                    "year": year or "",
                    "genre": genre,
                    "message": (
                        f"《{title}》"
                        + (f"（{author}" + (f", {year}" if year else "") + "）" if author else "")
                        + " 属现代版权保护作品，公开免费书库不提供正版全文；可上传你的个人 .epub / .txt 阅读。"
                    ),
                }

    return public_hits, copyright_notice


async def _search_public_epub_catalog(query: str, limit: int = 8) -> list[dict[str, Any]]:
    """Query public-domain EPUB catalog with strict title/author relevance & English-only filtering."""
    url = "https://www.gutenberg.org/ebooks/search.opds/"
    try:
        async with httpx.AsyncClient(timeout=8.5, follow_redirects=True, headers={"User-Agent": USER_AGENT}) as client:
            resp = await client.get(url, params={"query": query})
            if resp.status_code != 200:
                return []
            root = ET.fromstring(resp.content)
    except Exception:
        return []

    ns = {"a": "http://www.w3.org/2005/Atom"}
    results: list[dict[str, Any]] = []
    for entry in root.findall("a:entry", ns):
        eid = (entry.findtext("a:id", "", ns) or "").strip()
        m = re.search(r"/ebooks/(\d+)\.opds", eid)
        if not m:
            continue
        pg_id = m.group(1)
        title = re.sub(r"\s+", " ", (entry.findtext("a:title", "", ns) or "")).strip()
        if not title or title.lower() == "no records found.":
            continue
        if _NON_ENGLISH_TITLE_RE.search(title):
            continue

        author = re.sub(r"\s+", " ", (entry.findtext("a:author/a:name", "", ns) or "")).strip()
        if not author:
            content = re.sub(r"\s+", " ", (entry.findtext("a:content", "", ns) or "")).strip()
            # Never treat "339 downloads" or long blurbs as an author name
            if (
                content
                and len(content) <= 72
                and not re.search(r"\bdownloads?\b|\bsubject headings\b|\bresults?\b", content, re.IGNORECASE)
            ):
                author = content

        rel = _strict_relevance_score(query, title, author)
        if rel <= 0:
            continue

        genre = infer_english_genre(title, author)
        results.append(
            {
                "candidate_id": f"pg:{pg_id}",
                "title": title,
                "author": author or "Classic Author",
                "genre": genre,
                "level_badge": genre,
                "source_type": "remote_epub",
                "source_id": f"pg:{pg_id}",
                "source_url": f"https://www.gutenberg.org/ebooks/{pg_id}.epub.noimages",
                "_score": rel,
            }
        )
        if len(results) >= limit * 2:
            break
    results.sort(key=lambda x: -x["_score"])
    return results[:limit]


_GENRE_QUERY_WORDS = {
    "mystery", "detective", "crime", "thriller", "drama", "tragedy", "comedy", "plays",
    "sci-fi", "science fiction", "fantasy", "gothic", "horror", "romance", "adventure",
    "satire", "fable", "poetry", "philosophy", "history", "biography", "psychology",
    "economics", "fiction", "classic", "short fiction", "essays",
}


def _is_genre_browse_query(q: str) -> bool:
    return q.strip().lower() in _GENRE_QUERY_WORDS


async def _search_standard_ebooks_catalog(query: str, limit: int = 8) -> list[dict[str, Any]]:
    """Priority Source 1: Official Standard Ebooks full catalog (1,100+ human-edited English books, per-chapter fetch)."""
    url = "https://standardebooks.org/ebooks"
    try:
        async with httpx.AsyncClient(timeout=9.0, follow_redirects=True, headers={"User-Agent": USER_AGENT}) as client:
            resp = await client.get(url, params={"query": query, "per-page": str(max(12, limit))})
            if resp.status_code != 200:
                return []
            root = ET.fromstring(resp.content)
    except Exception:
        return []

    is_genre_q = _is_genre_browse_query(query)
    books_li = [el for el in root.iter() if el.tag.endswith("li") and el.attrib.get("typeof") == "schema:Book"]
    results: list[dict[str, Any]] = []

    for li in books_li:
        li_cls = set((li.attrib.get("class") or "").lower().split())
        if "not-pd" in li_cls or "in-progress" in li_cls:
            continue
        about = (li.attrib.get("about") or "").strip()
        if not about.startswith("/ebooks/"):
            continue
        slug = about[len("/ebooks/") :].strip("/")
        if not slug:
            continue
        title = ""
        authors: list[str] = []
        for el in li.iter():
            prop = el.attrib.get("property", "")
            if prop == "schema:name" and not title:
                title = re.sub(r"\s+", " ", "".join(el.itertext())).strip()
            elif prop == "schema:author":
                au = re.sub(r"\s+", " ", "".join(el.itertext())).strip()
                if au and au not in authors:
                    authors.append(au)
        if not title:
            continue
        author = ", ".join(authors) if authors else "Classic Author"
        rel = 75 if is_genre_q else _strict_relevance_score(query, title, author)
        if rel <= 0:
            continue

        repo = slug.replace("/", "_")
        genre = infer_english_genre(title, author, [query] if is_genre_q else None)
        results.append(
            {
                "candidate_id": f"se:{repo}",
                "title": title,
                "author": author,
                "genre": genre,
                "level_badge": genre,
                "source_type": "standard_ebooks",
                "source_id": f"se:{repo}",
                "source_url": f"https://raw.githubusercontent.com/standardebooks/{repo}/master/src/epub/",
                "_score": rel + 15,  # Prefer human-proofread Standard Ebooks editions
            }
        )
        if len(results) >= limit:
            break

    results.sort(key=lambda x: -x["_score"])
    return results


async def _search_open_access_modern_books(query: str, limit: int = 6) -> list[dict[str, Any]]:
    """Priority Source 2: Keyless Open Access modern academic & nonfiction EPUB collections (OAPEN/DOAB/MIT Press/Open Access)."""
    url = "https://archive.org/advancedsearch.php"
    q_clean = re.sub(r'["\\()]+', " ", query).strip()
    if not q_clean:
        return []
    is_genre_q = _is_genre_browse_query(query)
    ia_query = (
        f'({q_clean}) AND collection:(oapen OR doab OR open_access OR mitpress OR standardebooks) '
        f'AND format:"EPUB" AND language:(eng OR English) AND NOT access-restricted-item:true'
    )
    try:
        async with httpx.AsyncClient(timeout=9.0, follow_redirects=True, headers={"User-Agent": USER_AGENT}) as client:
            resp = await client.get(
                url,
                params={
                    "q": ia_query,
                    "fl[]": ["identifier", "title", "creator", "year", "subject"],
                    "sort[]": "downloads desc",
                    "rows": str(max(8, limit * 2)),
                    "output": "json",
                },
            )
            if resp.status_code != 200:
                return []
            docs = (resp.json().get("response") or {}).get("docs") or []
    except Exception:
        return []

    results: list[dict[str, Any]] = []
    for d in docs:
        ident = str(d.get("identifier") or "").strip()
        raw_title = d.get("title")
        title = str(raw_title[0] if isinstance(raw_title, list) else raw_title or "").strip()
        if not ident or not title or _NON_ENGLISH_TITLE_RE.search(title):
            continue
        raw_creator = d.get("creator")
        if isinstance(raw_creator, list):
            author = str(raw_creator[0]).strip() if raw_creator else ""
        else:
            author = str(raw_creator or "").strip()
        # Clean overly verbose metadata strings from creator
        author = re.sub(r",?\s*\d{4}-(?:\d{4})?,?\s*(?:author|ed\.?|editor)?$", "", author, flags=re.IGNORECASE).strip()
        if len(author) > 64:
            author = author[:64].rsplit(" ", 1)[0].strip()

        raw_subj = d.get("subject")
        subjects = [str(s) for s in (raw_subj if isinstance(raw_subj, list) else ([raw_subj] if raw_subj else []))][:10]

        rel = _strict_relevance_score(query, title, author)
        if rel <= 0:
            # Allow topic match against subjects for academic/nonfiction queries (e.g. "artificial intelligence", "psychology")
            subj_hay = " ".join(subjects).lower()
            tokens = _tokenize_query(query)
            if (is_genre_q or len(tokens) >= 2) and tokens and all(t in subj_hay or t in title.lower() for t in tokens):
                rel = 58
            else:
                continue

        genre = infer_english_genre(title, author, subjects + ([query] if is_genre_q else []))
        results.append(
            {
                "candidate_id": f"ia_meta:{ident}",
                "title": title,
                "author": author or "Open Access",
                "genre": genre,
                "level_badge": genre,
                "source_type": "ia_metadata",
                "source_id": f"ia:{ident}",
                "source_url": f"https://archive.org/metadata/{ident}",
                "_score": rel,
            }
        )
        if len(results) >= limit:
            break

    results.sort(key=lambda x: -x["_score"])
    return results


async def search_open_books(query: str, limit: int = 8) -> dict[str, Any]:
    """
    Priority search pipeline (zero AI quota, keyless):
      1. Curated verified classics + Standard Ebooks full catalog (1,100+ human-edited books, per-chapter fetch)
      2. Open Access modern academic/nonfiction EPUB collections (OAPEN/DOAB/MIT Press/Open Access)
      3. Official Open Library verification (detects copyrighted modern titles cleanly) + strict English public catalog fallback
    """
    q = (query or "").strip()
    if not q:
        return {"results": _search_curated("")[:limit], "copyright_notice": None}

    curated = _search_curated(q)
    se_task = asyncio.create_task(_search_standard_ebooks_catalog(q, limit=limit))
    oa_task = asyncio.create_task(_search_open_access_modern_books(q, limit=6))
    ol_task = asyncio.create_task(_query_open_library_official(q, limit=8))
    pg_task = asyncio.create_task(_search_public_epub_catalog(q, limit=6))

    se_hits, oa_hits, (ol_hits, copyright_notice), pg_hits = await asyncio.gather(
        se_task, oa_task, ol_task, pg_task
    )

    merged: list[dict[str, Any]] = []
    seen_titles: set[str] = set()

    def _norm(t: str) -> str:
        return re.sub(r"[^a-z0-9]+", "", t.lower())

    is_genre_q = _is_genre_browse_query(q)
    for bucket in (curated, se_hits, oa_hits, pg_hits, ol_hits):
        for item in bucket:
            key = _norm(item.get("title", ""))
            if not key or key in seen_titles:
                continue
            if copyright_notice and not curated and not is_genre_q:
                c_author = (copyright_notice.get("author") or "").lower()
                i_author = (item.get("author") or "").lower()
                if c_author and i_author and c_author.split()[-1] not in i_author:
                    continue
            seen_titles.add(key)
            clean_item = {k: v for k, v in item.items() if not k.startswith("_")}
            merged.append(clean_item)
            if len(merged) >= limit:
                break
        if len(merged) >= limit:
            break

    final_notice = copyright_notice if (copyright_notice and not merged and not is_genre_q) else None
    return {"results": merged, "copyright_notice": final_notice}


# ==================== Online Import & Lazy Chapter Resolution ====================


def _resolve_ia_epub_url_sync(metadata_url: str) -> str:
    with httpx.Client(timeout=12.0, follow_redirects=True, headers={"User-Agent": USER_AGENT}) as client:
        r = client.get(metadata_url)
        r.raise_for_status()
        data = r.json()
        ident = (data.get("metadata") or {}).get("identifier") or metadata_url.rstrip("/").split("/")[-1]
        files = data.get("files") or []
        epubs = [f["name"] for f in files if str(f.get("name", "")).lower().endswith(".epub")]
        if epubs:
            encoded = urllib.parse.quote(epubs[0])
            return f"https://archive.org/download/{ident}/{encoded}"
        raise ValueError("该版本暂未提供可按章解析的 EPUB 文件，请尝试其他版本或本地上传 .epub / .txt。")


async def import_online_book_index_and_ch1(payload: dict[str, Any]) -> dict[str, Any]:
    """Import ONLY metadata + TOC + Chapter 1 from an online open-domain book source."""
    source_type = str(payload.get("source_type") or "remote_epub").strip()
    source_url = str(payload.get("source_url") or "").strip()
    fallback_url = str(payload.get("fallback_url") or "").strip()
    source_id = str(payload.get("source_id") or "").strip()

    cand_id = str(payload.get("candidate_id") or source_id or "").strip()
    for cb in CURATED_OPEN_BOOKS:
        if cb["candidate_id"] == cand_id:
            source_type = cb["source_type"]
            source_url = cb["source_url"]
            fallback_url = cb.get("fallback_url", "")
            source_id = cb["source_id"]
            if not payload.get("title"):
                payload["title"] = cb["title"]
            if not payload.get("author"):
                payload["author"] = cb["author"]
            if not payload.get("level_badge") and not payload.get("genre"):
                payload["level_badge"] = cb["genre"]
            break

    if not source_url:
        raise ValueError("缺少有效的书籍在线源地址。")

    if source_type == "ia_metadata":
        source_url = await asyncio.to_thread(_resolve_ia_epub_url_sync, source_url)
        source_type = "remote_epub"

    if source_type == "standard_ebooks":
        parsed = await asyncio.to_thread(
            _fetch_standard_ebooks_index_and_ch1_sync, source_url, fallback_url
        )
    elif source_type == "remote_epub":
        parsed = await asyncio.to_thread(_fetch_remote_epub_index_and_ch1_sync, source_url)
    else:
        raise ValueError(f"不支持的在线书源类型：{source_type}")

    title = str(payload.get("title") or parsed.get("title") or "Untitled Book").strip()
    author = str(payload.get("author") or parsed.get("author") or "Unknown Author").strip()
    genre = str(payload.get("genre") or payload.get("level_badge") or infer_english_genre(title, author)).strip()

    return {
        "title": title,
        "author": author,
        "level_badge": genre,
        "source_type": parsed.get("source_type", source_type),
        "source_id": source_id or hashlib.md5(source_url.encode("utf-8")).hexdigest()[:12],
        "source_url": parsed.get("source_url", source_url),
        "local_file": "",
        "toc": parsed["toc"],
        "first_chapter": parsed["first_chapter"],
    }


async def import_uploaded_book_index_and_ch1(
    filename: str,
    file_bytes: bytes,
    book_id: str,
) -> dict[str, Any]:
    clean_name = Path(filename or "uploaded_book.txt").name
    ext = Path(clean_name).suffix.lower()
    if ext not in (".epub", ".txt"):
        raise ValueError("仅支持上传 .epub 或 .txt 文件。")
    if len(file_bytes) < 32:
        raise ValueError("上传文件为空或内容过短。")
    if len(file_bytes) > 40 * 1024 * 1024:
        raise ValueError("上传文件超过 40MB 上限。")

    stored_name = f"{book_id}{ext}"
    stored_path = BOOKS_RAW_DIR / stored_name
    stored_path.write_bytes(file_bytes)

    file_hash = hashlib.md5(file_bytes[:65536] + str(len(file_bytes)).encode("utf-8")).hexdigest()[:12]
    stem_title = re.sub(r"[_\-]+", " ", Path(clean_name).stem).strip() or "Uploaded Book"

    if ext == ".epub":
        try:
            def _parse_local_epub() -> dict[str, Any]:
                with zipfile.ZipFile(stored_path, "r") as zf:
                    return _read_epub_index_and_first_chapter(zf)

            parsed = await asyncio.to_thread(_parse_local_epub)
        except Exception as exc:
            stored_path.unlink(missing_ok=True)
            raise ValueError(f"EPUB 解析失败：{exc}") from exc

        t = parsed.get("title") or stem_title
        a = parsed.get("author") or "Local EPUB"
        return {
            "title": t,
            "author": a,
            "level_badge": infer_english_genre(t, a),
            "source_type": "upload_epub",
            "source_id": f"upload_epub:{file_hash}",
            "source_url": "",
            "local_file": stored_name,
            "toc": parsed["toc"],
            "first_chapter": parsed["first_chapter"],
        }

    try:
        full_text = await asyncio.to_thread(_decode_txt_bytes, file_bytes)
        toc, first_ch = await asyncio.to_thread(_index_txt_content, full_text)
    except Exception as exc:
        stored_path.unlink(missing_ok=True)
        raise ValueError(f"TXT 章节解析失败：{exc}") from exc

    return {
        "title": stem_title,
        "author": "Local TXT",
        "level_badge": infer_english_genre(stem_title, ""),
        "source_type": "upload_txt",
        "source_id": f"upload_txt:{file_hash}",
        "source_url": "",
        "local_file": stored_name,
        "toc": toc,
        "first_chapter": first_ch,
    }


async def load_chapter_on_demand(book: dict[str, Any], chapter_index: int) -> dict[str, Any]:
    toc = book.get("toc") or []
    if chapter_index < 0 or chapter_index >= len(toc):
        raise IndexError(f"章节索引越界：{chapter_index} (共 {len(toc)} 章)")

    entry = toc[chapter_index]
    ref = str(entry.get("ref") or "")
    fallback_title = str(entry.get("title") or f"Chapter {chapter_index + 1}")
    source_type = str(book.get("source_type") or "")
    source_url = str(book.get("source_url") or "")
    local_file = str(book.get("local_file") or "")

    if source_type == "standard_ebooks":
        return await asyncio.to_thread(
            _fetch_standard_ebooks_chapter_sync, source_url, ref, fallback_title, chapter_index
        )

    if source_type == "remote_epub":
        return await asyncio.to_thread(
            _fetch_remote_epub_chapter_sync, source_url, ref, fallback_title, chapter_index
        )

    if source_type == "upload_epub":
        fpath = BOOKS_RAW_DIR / local_file
        if not local_file or not fpath.exists():
            raise FileNotFoundError("该本地上传的 EPUB 原文件不在当前设备。")

        def _read_local() -> dict[str, Any]:
            with zipfile.ZipFile(fpath, "r") as zf:
                return _read_single_epub_chapter(zf, ref, fallback_title, chapter_index)

        return await asyncio.to_thread(_read_local)

    if source_type == "upload_txt":
        fpath = BOOKS_RAW_DIR / local_file
        if not local_file or not fpath.exists():
            raise FileNotFoundError("该本地上传的 TXT 原文件不在当前设备。")

        def _read_txt_slice() -> dict[str, Any]:
            full_text = _decode_txt_bytes(fpath.read_bytes())
            return _extract_txt_chapter_from_str(full_text, ref, fallback_title, chapter_index)

        return await asyncio.to_thread(_read_txt_slice)

    raise ValueError(f"无法按需加载章节：未知来源类型 {source_type}")


def remove_local_book_file(local_file: str) -> None:
    if not local_file:
        return
    try:
        target = BOOKS_RAW_DIR / Path(local_file).name
        if target.exists():
            target.unlink(missing_ok=True)
    except Exception:
        pass
