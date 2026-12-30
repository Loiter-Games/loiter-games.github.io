"""Loiter Games panel. Runs only on this computer: http://127.0.0.1:5056"""
import io
import json
import mimetypes
import os
import re
import socket
import subprocess
import sys
import threading
import time
import unicodedata
import urllib.request
import webbrowser
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from flask import Flask, abort, jsonify, request, send_from_directory
from PIL import Image, ImageOps

import build as B

ROOT = B.ROOT
BACKUPS = ROOT / "admin" / "backups"
PORT = int(os.environ.get("PANEL_PORT", 5056))
IMG = (".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif")
VID = (".mp4", ".webm", ".m4v")
MAX_FILE = 95 * 1024 * 1024          # GitHub rejects files over 100 MB
MANAGED = ("index.html", ".nojekyll", ".gitignore", "Panel.bat", "assets", "content", "admin", "images", "videos", "files")

# Some Windows registries map these to text/plain.
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("text/javascript", ".js")

app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 400 * 1024 * 1024
lock = threading.RLock()
draft = B.load()


@app.before_request
def only_this_computer():
    if request.host not in (f"127.0.0.1:{PORT}", f"localhost:{PORT}"):
        abort(403)
    # Other websites cannot send this header, so they cannot drive the panel.
    if request.method != "GET" and request.headers.get("X-Panel") != "1":
        abort(403)


@app.after_request
def no_cache(r):
    r.headers["Cache-Control"] = "no-store"
    return r


@app.errorhandler(Exception)
def on_error(e):
    code = getattr(e, "code", 500)
    if code == 413:
        return jsonify(error="Dosyalar tek seferde yüklemek için çok büyük (sınır 400 MB)."), 413
    if code == 500:
        app.logger.exception(e)
    return jsonify(error=str(getattr(e, "description", e))), code


# ---------- pages ----------
@app.get("/")
def home():
    return send_from_directory(ROOT / "admin" / "ui", "index.html")


@app.get("/ui/<path:name>")
def ui(name):
    return send_from_directory(ROOT / "admin" / "ui", name)


@app.get("/site/")
def preview():
    with lock:
        return B.render(draft)


@app.get("/site/<path:name>")
def site_file(name):
    if any(p.startswith(".") for p in Path(name).parts) or Path(name).parts[0] in ("admin", "content"):
        abort(404)
    return send_from_directory(ROOT, name)


# ---------- content ----------
def body():
    data = request.get_json()
    need = {"meta", "theme", "hero", "sections", "games", "news", "studio", "contact", "footer", "labels"}
    if not isinstance(data, dict) or need - data.keys():
        abort(400, "İçerik eksik geldi, kaydedilmedi.")
    return data


@app.get("/api/content")
def get_content():
    return jsonify(B.load())


@app.post("/api/draft")
def set_draft():
    global draft
    data = body()
    B.render(data)
    with lock:
        draft = data
    return jsonify(ok=True)


@app.post("/api/save")
def save():
    global draft
    data = body()
    with lock:
        html = B.render(data)          # a render error leaves the files untouched
        new = json.dumps(data, ensure_ascii=False, indent=2)
        old = B.CONTENT.read_text(encoding="utf-8")
        if new != old:
            BACKUPS.mkdir(exist_ok=True)
            B.write_atomic(BACKUPS / (time.strftime("%Y-%m-%d_%H-%M-%S") + ".json"), old)
            for f in sorted(BACKUPS.glob("*.json"))[:-50]:
                f.unlink()
            B.write_atomic(B.CONTENT, new)
        B.write_atomic(ROOT / "index.html", html)
        (ROOT / ".nojekyll").touch()
        draft = data
    return jsonify(ok=True, missing=B.missing_files(data))


@app.get("/api/backups")
def backups():
    return jsonify([f.stem for f in sorted(BACKUPS.glob("*.json"), reverse=True)])


@app.get("/api/backups/<name>")
def backup(name):
    if not re.fullmatch(r"[\d_-]+", name) or not (BACKUPS / f"{name}.json").is_file():
        abort(404, "Yedek bulunamadı.")
    return jsonify(json.loads((BACKUPS / f"{name}.json").read_text(encoding="utf-8")))


# ---------- files ----------
def slug(name):
    for a, b in zip("ıİğĞşŞçÇöÖüÜ", "iIgGsScCoOuU"):
        name = name.replace(a, b)
    name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Za-z0-9]+", "-", name).strip("-").lower()[:60] or "dosya"


def free_path(folder, stem, ext):
    (ROOT / folder).mkdir(exist_ok=True)
    n, path = 1, ROOT / folder / f"{stem}{ext}"
    while path.exists():
        n += 1
        path = ROOT / folder / f"{stem}-{n}{ext}"
    return path


@app.post("/api/upload")
def upload():
    done, errors = [], []
    for f in request.files.getlist("files"):
        stem, ext = os.path.splitext(f.filename or "")
        ext = ext.lower()
        raw = f.read()
        try:
            if ext in IMG:
                im = Image.open(io.BytesIO(raw))
                if getattr(im, "is_animated", False):
                    path = free_path("images", slug(stem), ext)
                    path.write_bytes(raw)
                else:
                    im = ImageOps.exif_transpose(im)
                    im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "PA") or "transparency" in im.info else "RGB")
                    im.thumbnail((1920, 1920))
                    path = free_path("images", slug(stem), ".webp")
                    im.save(path, "WEBP", quality=86, method=4)
                kind = "image"
            elif ext in VID:
                if len(raw) > MAX_FILE:
                    raise ValueError("95 MB'tan büyük. GitHub kabul etmez; YouTube'a yükleyip linkini ekle.")
                path = free_path("videos", slug(stem), ext)
                path.write_bytes(raw)
                kind = "video"
            elif ext == ".pdf":
                path = free_path("files", slug(stem), ext)
                path.write_bytes(raw)
                kind = "file"
            else:
                raise ValueError("bu dosya türü desteklenmiyor (fotoğraf, MP4/WebM veya PDF olmalı).")
            done.append({"kind": kind, "path": path.relative_to(ROOT).as_posix(), "size": path.stat().st_size})
        except (ValueError, OSError) as e:
            msg = str(e) if type(e) is ValueError else "dosya açılamadı, bozuk olabilir."
            errors.append(f"{f.filename}: {msg}")
    return jsonify(files=done, errors=errors)


@app.get("/api/files")
def files():
    out = []
    for folder in (ROOT, ROOT / "images", ROOT / "videos", ROOT / "files"):
        if folder.is_dir():
            for f in sorted(folder.iterdir()):
                ext = f.suffix.lower()
                kind = "image" if ext in IMG else "video" if ext in VID else "file" if ext == ".pdf" else ""
                if kind and f.is_file():
                    out.append({"kind": kind, "path": f.relative_to(ROOT).as_posix()})
    return jsonify(out)


@app.post("/api/covers")
def covers():
    """Keep a local copy of video covers so the page does not depend on Drive/YouTube for them."""
    def one(url):
        did, yid = B.drive_id(url), B.youtube_id(url)
        if not (did or yid):
            return url, ""
        folder = ROOT / "images" / "covers"
        path = folder / f"{did or yid}.webp"
        if not path.exists():
            links = ([f"https://drive.google.com/thumbnail?id={did}&sz=w1280"] if did else
                     [f"https://i.ytimg.com/vi/{yid}/maxresdefault.jpg", f"https://i.ytimg.com/vi/{yid}/hqdefault.jpg"])
            for link in links:
                try:
                    with urllib.request.urlopen(urllib.request.Request(link, headers={"User-Agent": "Mozilla/5.0"}), timeout=10) as r:
                        im = Image.open(io.BytesIO(r.read(15_000_000))).convert("RGB")
                    folder.mkdir(parents=True, exist_ok=True)
                    im.thumbnail((1280, 1280))
                    im.save(path, "WEBP", quality=82)
                    break
                except (OSError, ValueError):
                    continue
            else:
                return url, ""
        return url, path.relative_to(ROOT).as_posix()
    urls = [u for u in request.get_json().get("urls", []) if isinstance(u, str)][:100]
    with ThreadPoolExecutor(6) as pool:
        return jsonify(dict(pool.map(one, urls)))


# ---------- git ----------
def git(*args, timeout=60):
    try:
        r = subprocess.run(["git", "-c", "core.quotepath=off", *args], cwd=ROOT, capture_output=True, text=True,
                           encoding="utf-8", errors="replace", timeout=timeout, stdin=subprocess.DEVNULL)
        return r.returncode, r.stdout, r.stderr.strip()
    except FileNotFoundError:
        return 127, "", "Git bulunamadı. git-scm.com adresinden kurup paneli yeniden aç."
    except subprocess.TimeoutExpired:
        return 124, "", "Git zamanında yanıt vermedi. GitHub giriş penceresi arkada açık kalmış olabilir."


def changes():
    """Changed files that belong to the site; anything else in the folder is left alone."""
    code, out, err = git("status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--", ".")
    if code:
        return None, err
    _, prefix, _ = git("rev-parse", "--show-prefix")
    prefix = prefix.strip()
    used, result = set(B.referenced_files(B.load())), []
    for item in filter(None, out.split("\0")):
        mark, path = item[:2], item[3:]
        rel = path[len(prefix):] if path.startswith(prefix) else path
        if rel.split("/")[0] in MANAGED or rel in used:
            word = "yeni" if "?" in mark or "A" in mark else "silindi" if "D" in mark else "değişti"
            result.append({"path": rel, "state": word})
    return result, ""


@app.get("/api/git")
def git_status():
    code, _, err = git("rev-parse", "--is-inside-work-tree")
    if code:
        return jsonify(ok=False, error=err if code == 127 else "Bu klasör bir git reposu değil. Paneli, GitHub'a bağladığın site klasörünün içine koy.")
    ch, err = changes()
    if ch is None:
        return jsonify(ok=False, error=err)
    _, branch, _ = git("branch", "--show-current")
    _, remote, _ = git("remote", "get-url", "origin")
    code, ahead, _ = git("rev-list", "--count", "@{u}..HEAD")
    return jsonify(ok=True, changes=ch, branch=branch.strip(), remote=re.sub(r"//[^/@]*@", "//", remote.strip()),
                   ahead=int(ahead) if code == 0 else 0, missing=B.missing_files(B.load()))


@app.post("/api/publish")
def publish():
    msg = (request.get_json().get("message") or "").strip() or "Site içeriği güncellendi"
    with lock:
        ch, err = changes()
        if ch is None:
            abort(400, err)
        paths = [c["path"] for c in ch]
        for i in range(0, len(paths), 50):
            code, _, err = git("--literal-pathspecs", "add", "-A", "--", *paths[i:i + 50])
            if code:
                abort(400, err)
        if paths:
            spec = "\0".join(paths)
            r = subprocess.run(["git", "--literal-pathspecs", "commit", "-m", msg, "--pathspec-from-file=-", "--pathspec-file-nul"],
                               cwd=ROOT, input=spec.encode(), capture_output=True, timeout=60)
            if r.returncode:
                abort(400, "Commit atılamadı: " + (r.stderr or r.stdout).decode("utf-8", "replace").strip())
        code, _, err = git("push", timeout=300)
        if code:
            if "rejected" in err or "fetch first" in err:
                err = "GitHub'da bu bilgisayarda olmayan değişiklikler var. Önce terminalde 'git pull' yap, sonra tekrar yayınla."
            elif "no upstream" in err:
                err = "Bu dal GitHub'a bağlı değil. Terminalde bir kez 'git push -u origin HEAD' çalıştır, sonra buradan yayınla."
            abort(400, "Değişiklikler bilgisayarında commit edildi ama GitHub'a gönderilemedi. " + err)
    return jsonify(ok=True, count=len(paths))


if __name__ == "__main__":
    url = f"http://127.0.0.1:{PORT}/"
    with socket.socket() as s:
        if s.connect_ex(("127.0.0.1", PORT)) == 0:
            print("Panel zaten acik:", url)
            webbrowser.open(url)
            sys.exit(0)
    print("\n  Panel acik:", url, "\n  Kapatmak icin bu pencereyi kapat.\n")
    if "--no-browser" not in sys.argv:
        threading.Timer(1, webbrowser.open, [url]).start()
    app.run("127.0.0.1", PORT, threaded=True)
