#!/usr/bin/env python3
"""Assemble the website into an output folder: docs/ + store screenshots + a privacy page.

    python3 tools/build_site.py _site
"""
import html, json, pathlib, re, shutil, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
out = ROOT / (sys.argv[1] if len(sys.argv) > 1 else "_site")
if out.exists():
    shutil.rmtree(out)
shutil.copytree(ROOT / "docs", out, ignore=shutil.ignore_patterns("*.md"))

REPO = "https://github.com/ajitpal/focusguard"
version = json.loads((ROOT / "extension" / "manifest.json").read_text(encoding="utf-8"))["version"]

# Screenshots and icons come straight from store/, so the site always shows the current store images.
shots = out / "screenshots"
shots.mkdir(exist_ok=True)
for png in (ROOT / "store").glob("*.png"):
    shutil.copy2(png, shots / png.name)

index_path = out / "index.html"
index = index_path.read_text(encoding="utf-8").replace("{{VERSION}}", version)
index_path.write_text(index, encoding="utf-8")
style = re.search(r"<style>.*?</style>", index, re.S).group(0)


def md(path):
    text = (ROOT / path).read_text(encoding="utf-8")
    try:
        import markdown
        return markdown.markdown(text, extensions=["tables", "fenced_code"])
    except ImportError:  # local runs without the package: plain text is fine
        return "<pre>" + html.escape(text) + "</pre>"


def to_github(body):
    """Relative links point at the repository on GitHub."""
    return re.sub(r'href="(?!https?:|#|mailto:)([^"]+)"',
                  lambda m: f'href="{REPO}/blob/main/{re.sub(r"^(\.\./)+", "", m.group(1))}"', body)


def page(name, title, body):
    (out / name).write_text(
        f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
        f'<title>{html.escape(title)} · StudySentry</title><link rel="icon" href="screenshots/store-icon-128.png">'
        f'<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;700;800&display=swap" rel="stylesheet">{style}'
        f'<style>.log{{max-width:820px;margin:40px auto 80px;padding:0 20px}}'
        f'.log h1{{font-size:clamp(30px,5vw,44px);margin-bottom:14px}}.log h2{{font-size:22px;margin:32px 0 8px}}'
        f'.log p,.log li{{color:var(--mut)}}.log p{{margin:10px 0}}.log li{{margin:6px 0 6px 18px}}.log b,.log strong{{color:var(--fg)}}'
        f'.log table{{margin:12px 0}}.log a{{color:var(--acc)}}</style></head>'
        f'<body><nav><div class="wrap"><a class="brand" href="index.html"><img src="screenshots/store-icon-128.png" alt="">StudySentry</a>'
        f'<a class="btn sm" href="{REPO}">★ GitHub</a></div></nav><main class="log">{body}</main></body></html>',
        encoding="utf-8")


# A public privacy policy address for the browser stores: https://ajitpal.github.io/focusguard/privacy.html
page("privacy.html", "Privacy policy", to_github(md("PRIVACY.md")))

# Link check: every local href/src on the site must exist.
missing = []
for f in out.glob("*.html"):
    for ref in re.findall(r'(?:href|src)="(?!https?:|#|mailto:)([^"#?]+)', f.read_text(encoding="utf-8")):
        if not (f.parent / ref).exists():
            missing.append(f"{f.name}: {ref}")
if missing:
    sys.exit("Broken local links:\n" + "\n".join(missing))
print(f"Site built in {out} (StudySentry {version})")
