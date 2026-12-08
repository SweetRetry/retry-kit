#!/usr/bin/env python3
"""Sample a design category from Pinterest, merge two grading rounds, compare elite and mid technique tags."""
import argparse, collections, gzip, glob, http.client, json, os, random, subprocess, time, urllib.parse, urllib.request

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
POINTS = {"A": 2, "B": 1, "C": 0}
ELITE = 3


def search(query, bookmark=None):
    options = {"query": query, "scope": "pins", "page_size": 50}
    if bookmark:
        options["bookmarks"] = [bookmark]
    url = "https://www.pinterest.com/resource/BaseSearchResource/get/?" + urllib.parse.urlencode({
        "source_url": "/search/pins/?q=" + query,
        "data": json.dumps({"options": options, "context": {}}),
    })
    req = urllib.request.Request(url, headers={
        "User-Agent": UA, "Accept": "application/json", "Accept-Encoding": "gzip",
        "X-Requested-With": "XMLHttpRequest", "X-Pinterest-PWS-Handler": "www/search/[scope].js",
    })
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    body = gzip.decompress(body)
            break
        except (http.client.IncompleteRead, OSError, EOFError):
            if attempt == 3:
                raise
            time.sleep(2 * (attempt + 1))
    res = json.loads(body)["resource_response"]
    return res.get("data", {}).get("results", []), res.get("bookmark")


def fetch(a):
    os.makedirs(os.path.join(a.out, "pins"), exist_ok=True)
    pins, seen = [], {}
    for qi, q in enumerate(a.queries):
        bookmark, n = None, 0
        while n < a.per_query:
            results, bookmark = search(q, bookmark)
            for r in results:
                img = (r.get("images") or {}).get("736x", {}).get("url")
                if r.get("type") != "pin" or not img:
                    continue
                if r["id"] in seen:
                    seen[r["id"]]["queries"].append(q)
                    continue
                pin = {"id": r["id"], "code": f"Q{qi}-{n}", "q": q, "queries": [q], "img": img,
                       "title": r.get("grid_title") or r.get("title") or "", "link": r.get("link")}
                seen[r["id"]] = pin
                pins.append(pin)
                n += 1
                if n >= a.per_query:
                    break
            if not results or not bookmark or bookmark == "-end-":
                break
        print(f"Q{qi} {q}: {n}")
    for p in pins:
        dest = thumb(a.out, p)
        if not complete(dest):
            download(p["img"], dest) or print("skip", p["code"])
    save(a.out, pins)
    print(len(pins), "pins")


def sheets(a):
    pins, font = load(a.out), a.font
    os.makedirs(os.path.join(a.out, "sheets"), exist_ok=True)
    by_q = collections.defaultdict(list)
    for p in pins:
        if os.path.exists(thumb(a.out, p)):
            by_q[p["code"].split("-")[0]].append(p)
    for q, ps in by_q.items():
        for s in range(0, len(ps), 24):
            args = []
            for p in ps[s:s + 24]:
                args += ["-label", p["code"], thumb(a.out, p)]
            out = os.path.join(a.out, "sheets", f"{q}_{s // 24}.jpg")
            subprocess.run(["montage", *args, "-font", font, "-tile", "6x", "-geometry", "260x340+6+6",
                            "-background", "white", "-pointsize", "16", "-quality", "82", out], check=True)
            print(out)


def score(a):
    pins = load(a.out)
    rounds = {}
    for r in ("r1", "r2"):
        merged = {}
        for f in sorted(glob.glob(os.path.join(a.out, "grades", r + "_*.json"))):
            merged.update(json.load(open(f)))
        rounds[r] = merged
    missing = [p["code"] for p in pins if p["code"] not in rounds["r1"] or p["code"] not in rounds["r2"]]
    for p in pins:
        p["g1"], p["g2"] = rounds["r1"].get(p["code"], "C"), rounds["r2"].get(p["code"], "C")
        p["score"] = POINTS[p["g1"]] + POINTS[p["g2"]]
    save(a.out, pins)
    elite = [p for p in pins if p["score"] >= ELITE]
    agree = sum(p["g1"] == p["g2"] for p in pins)
    print(f"elite {len(elite)}/{len(pins)} ({len(elite) / len(pins):.1%}), agreement {agree / len(pins):.0%}")
    print(f"missing grades: {len(missing)}", missing[:10] if missing else "")
    for q in sorted({p["code"].split("-")[0] for p in pins}, key=lambda c: int(c[1:])):
        qp = [p for p in pins if p["code"].startswith(q + "-")]
        print(f"{q} {qp[0]['q']}: elite {sum(p['score'] >= ELITE for p in qp)}/{len(qp)}")


def sample(a):
    pins = load(a.out)
    elite = [p["code"] for p in pins if p["score"] >= ELITE]
    mid = [p["code"] for p in pins if 1 <= p["score"] < ELITE]
    random.seed(a.seed)
    picked = random.sample(mid, min(len(mid), round(len(elite) * a.ratio)))
    json.dump({"elite": elite, "mid": picked}, open(os.path.join(a.out, "sample.json"), "w"), indent=1)
    print(f"elite {len(elite)}, mid {len(picked)} of {len(mid)}")


def stats(a):
    s = json.load(open(os.path.join(a.out, "sample.json")))
    tags = json.load(open(os.path.join(a.out, "tags.json")))
    groups = {g: [tags[c]["tags"] for c in s[g] if c in tags] for g in ("elite", "mid")}
    freq = {g: collections.Counter(t for ts in v for t in set(ts)) for g, v in groups.items()}
    n = {g: len(v) for g, v in groups.items()}
    rate = lambda g, t: freq[g][t] / n[g]
    print(f"elite n={n['elite']}  mid n={n['mid']}")
    print(f"tags per image  elite {sum(map(len, groups['elite'])) / n['elite']:.2f}  mid {sum(map(len, groups['mid'])) / n['mid']:.2f}")
    print("\ntag  elite  mid  diff")
    for t in sorted(set(freq["elite"]) | set(freq["mid"]), key=lambda t: rate("mid", t) - rate("elite", t)):
        print(f"{t}  {rate('elite', t):.0%}  {rate('mid', t):.0%}  {rate('elite', t) - rate('mid', t):+.0%}")
    print("\nco-occurrence for tags with |diff| < 10 points: share of the tag's images that also carry each partner")
    for t in sorted(freq["elite"]):
        if abs(rate("elite", t) - rate("mid", t)) >= 0.10 or freq["elite"][t] < 5:
            continue
        line = []
        for g in ("elite", "mid"):
            with_t = [ts for ts in groups[g] if t in ts]
            co = collections.Counter(x for ts in with_t for x in set(ts) if x != t)
            line.append(g + " " + ", ".join(f"{x} {c / len(with_t):.0%}" for x, c in co.most_common(4)))
        print(f"{t}:  " + "  |  ".join(line))


def complete(path):
    return os.path.exists(path) and subprocess.run(["magick", "identify", "-regard-warnings", path],
                                                   capture_output=True).returncode == 0


def download(url, dest):
    for attempt in range(3):
        try:
            urllib.request.urlretrieve(url, dest)
            if complete(dest):
                return True
        except OSError:
            pass
        time.sleep(2 * (attempt + 1))
    if os.path.exists(dest):
        os.remove(dest)
    return False


def thumb(out, p):
    return os.path.join(out, "pins", p["id"] + ".jpg")


def load(out):
    return json.load(open(os.path.join(out, "pins.json")))


def save(out, pins):
    tmp = os.path.join(out, "pins.json.tmp")
    json.dump(pins, open(tmp, "w"), indent=1)
    os.replace(tmp, os.path.join(out, "pins.json"))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True, help="work directory")
    sub = ap.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("fetch"); f.add_argument("queries", nargs="+"); f.add_argument("--per-query", type=int, default=70)
    sh = sub.add_parser("sheets"); sh.add_argument("--font", default="/System/Library/Fonts/Supplemental/Arial.ttf")
    sub.add_parser("score")
    sa = sub.add_parser("sample"); sa.add_argument("--ratio", type=float, default=2.4); sa.add_argument("--seed", type=int, default=7)
    sub.add_parser("stats")
    a = ap.parse_args()
    {"fetch": fetch, "sheets": sheets, "score": score, "sample": sample, "stats": stats}[a.cmd](a)
