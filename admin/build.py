"""content/site.json + admin/template.html -> index.html"""
import hashlib
import json
import os
import re
from pathlib import Path
from urllib.parse import quote

from jinja2 import Environment, FileSystemLoader, select_autoescape
from markupsafe import Markup, escape

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content" / "site.json"
VIDEO_EXT = (".mp4", ".webm", ".mov", ".m4v")


def load():
    return json.loads(CONTENT.read_text(encoding="utf-8"))


def write_atomic(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, encoding="utf-8", newline="\n")
    os.replace(tmp, path)


# ---------- links ----------
def drive_id(url):
    if "drive.google.com" not in (url or ""):
        return None
    m = re.search(r"/d/([\w-]+)|[?&]id=([\w-]+)", url)
    return (m[1] or m[2]) if m else None


def youtube_id(url):
    m = re.search(r"(?:youtube\.com/(?:watch\?(?:.*&)?v=|embed/|shorts/|live/)|youtu\.be/)([\w-]{11})", url or "")
    return m[1] if m else None


def is_remote(url):
    return bool(re.match(r"(?:https?:)?//", url or "", re.I))


def href(url):
    """A safe href: web, mail, phone, #anchor or a file in this site."""
    url = (url or "").strip()
    if re.match(r"(https?:|mailto:|tel:|#|//)", url, re.I):
        return url
    if re.match(r"[a-z][a-z0-9+.-]*:", url, re.I):
        return "#"
    return quote(url.replace("\\", "/"), safe="/#?=&%")


def asset(path):
    path = (path or "").strip()
    if is_remote(path):
        return path
    return quote(path.replace("\\", "/"), safe="/")


def cover_url(m):
    """Picture shown before the media is opened. '' when there is none."""
    if m.get("poster"):
        return asset(m["poster"])
    src = m.get("src", "")
    if drive_id(src):
        return f"https://drive.google.com/thumbnail?id={drive_id(src)}&sz=w1280"
    if youtube_id(src):
        return f"https://i.ytimg.com/vi/{youtube_id(src)}/hqdefault.jpg"
    return asset(src) if m.get("type") == "image" else ""


def media_view(m):
    src = m.get("src", "")
    if m.get("type") == "image":
        kind = "image"
        full = f"https://drive.google.com/thumbnail?id={drive_id(src)}&sz=w1920" if drive_id(src) else asset(src)
    elif drive_id(src):
        kind, full = "embed", f"https://drive.google.com/file/d/{drive_id(src)}/preview"
    elif youtube_id(src):
        kind, full = "embed", f"https://www.youtube-nocookie.com/embed/{youtube_id(src)}?autoplay=1&rel=0"
    elif src.lower().split("?")[0].endswith(VIDEO_EXT):
        kind, full = "video", asset(src)
    else:
        kind, full = "link", href(src)
    cap = m.get("caption") or {}
    return {"kind": kind, "full": full, "cover": cover_url(m), "tr": cap.get("tr", ""),
            "en": cap.get("en") or cap.get("tr", "")}


# ---------- text ----------
def inline(text):
    s = str(escape(text or ""))
    s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)

    def link(m):
        from html import unescape
        return f'<a href="{escape(href(unescape(m[2])))}">{m[1]}</a>'
    s = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", link, s)
    return s.replace("\n", "<br>")


def both(value, fmt):
    value = value or {}
    if isinstance(value, str):
        value = {"tr": value}
    tr, en = value.get("tr", ""), value.get("en", "")
    if not tr and not en:
        return Markup("")
    tr, en = tr or en, en or tr
    if tr == en:
        return Markup(fmt(tr))
    return Markup(f'<span data-l="tr" lang="tr">{fmt(tr)}</span><span data-l="en" lang="en">{fmt(en)}</span>')


def t(value):
    return both(value, inline)


def paras(value):
    def fmt(s):
        return "".join(f"<p>{inline(p.strip())}</p>" for p in re.split(r"\n\s*\n", s) if p.strip())
    value = value or {}
    tr, en = value.get("tr", ""), value.get("en", "")
    tr, en = tr or en, en or tr
    if tr == en:
        return Markup(fmt(tr))
    return Markup(f'<div data-l="tr" lang="tr">{fmt(tr)}</div><div data-l="en" lang="en">{fmt(en)}</div>')


def color(value, fallback):
    return value if re.fullmatch(r"#[0-9a-fA-F]{6}", value or "") else fallback


def version():
    h = hashlib.sha1()
    for name in ("site.css", "site.js"):
        h.update((ROOT / "assets" / name).read_bytes())
    return h.hexdigest()[:8]


def on(bg):
    """Text colour that reads on this background."""
    rgb = [int(bg[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    r, g, b = [c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in rgb]
    return "#ffffff" if .2126 * r + .7152 * g + .0722 * b < .2 else "#202020"


def render(data):
    env = Environment(loader=FileSystemLoader(ROOT / "admin"), autoescape=select_autoescape(["html"]),
                      trim_blocks=True, lstrip_blocks=True)
    env.globals.update(t=t, paras=paras, href=href, asset=asset, media_view=media_view, color=color, on=on)
    games = [g for g in data["games"] if g.get("visible")]
    news = [n for n in data["news"] if n.get("visible")]
    empty = {k for k, v in (("games", games), ("news", news)) if not v}      # empty sections stay off the page and menu
    return env.get_template("template.html").render(
        d=data, v=version(), games=games, news=news, team=[x for x in data["studio"]["team"] if x.get("name")],
        sections=[s for s in data["sections"] if s.get("visible") and s["id"] not in empty],
        logo=Markup((ROOT / "admin" / "logo.svg").read_text(encoding="utf-8")))


def referenced_files(data):
    """Every local file the site points to."""
    found = set()

    def walk(x, key=""):
        if isinstance(x, dict):
            for k, val in x.items():
                walk(val, k)
        elif isinstance(x, list):
            for val in x:
                walk(val, key)
        elif isinstance(x, str) and x and key in ("src", "poster", "photo", "file", "shareImage") and not is_remote(x):
            found.add(x.replace("\\", "/"))
    walk(data)
    return sorted(found)


def exact_exists(rel):
    """Exists with the same letter case (GitHub Pages is case-sensitive, Windows is not)."""
    cur = ROOT
    for part in Path(rel).parts:
        try:
            if part not in os.listdir(cur):
                return False
        except OSError:
            return False
        cur = cur / part
    return cur.is_file()


def missing_files(data):
    return [f for f in referenced_files(data) if not exact_exists(f)]


def build(data=None):
    data = data or load()
    write_atomic(ROOT / "index.html", render(data))
    nojekyll = ROOT / ".nojekyll"
    if not nojekyll.exists():
        nojekyll.write_text("")


if __name__ == "__main__":
    build()
    print("index.html hazir")
