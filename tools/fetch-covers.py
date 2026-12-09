"""Descarga la imagen principal (portada) de cada juego desde Wikipedia.
Uso: python3 -I tools/fetch-covers.py OUT_DIR
Escribe OUT_DIR/<id>.jpg y OUT_DIR/manifest.json (id -> {file, source_page, image_name})."""
import json, sys, time, urllib.error, urllib.parse, urllib.request, pathlib
UA = {"User-Agent": "CLICK-fan-site-builder/1.0 (static site generator)"}
here = pathlib.Path(__file__).parent
titles = json.loads((here / "wiki-titles.json").read_text())
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)

def get(url, tries=6):
    for n in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429 or n == tries - 1:
                raise
            wait = int(e.headers.get("Retry-After") or 0) or 2 ** (n + 1)
            print("429, waiting", wait, "s", flush=True)
            time.sleep(min(wait, 60))

ids = list(titles)
found = {}
for i in range(0, len(ids), 40):
    chunk = ids[i:i + 40]
    q = urllib.parse.urlencode({"action": "query", "format": "json", "prop": "pageimages", "piprop": "thumbnail|name",
                                "pithumbsize": 480, "pilicense": "any", "redirects": 1, "titles": "|".join(titles[k] for k in chunk)})
    data = json.loads(get("https://en.wikipedia.org/w/api.php?" + q))["query"]
    norm = {n["from"]: n["to"] for n in data.get("normalized", [])}
    redir = {r["from"]: r["to"] for r in data.get("redirects", [])}
    pages = {p["title"]: p for p in data["pages"].values()}
    for k in chunk:
        t = titles[k]; t = norm.get(t, t); t = redir.get(t, t)
        p = pages.get(t, {})
        if "thumbnail" in p:
            found[k] = {"url": p["thumbnail"]["source"], "source_page": p["title"], "image_name": p.get("pageimage")}
manifest = {}
for k, v in found.items():
    ext = pathlib.Path(urllib.parse.urlparse(v["url"]).path).suffix.lower() or ".jpg"
    try:
        blob = get(v["url"])
    except Exception as e:
        print("FAIL", k, e); continue
    (out / f"{k}{ext}").write_bytes(blob)
    manifest[k] = {"file": f"{k}{ext}", "source_page": v["source_page"], "image_name": v["image_name"]}
    time.sleep(1.0)
(out / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False))
missing = [k for k in ids if k not in manifest]
print("got", len(manifest), "missing", missing)
