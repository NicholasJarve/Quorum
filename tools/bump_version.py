"""
bump_version.py — stamp a version on every local file reference so browsers never mix cached old
files with new ones after a deploy (GitHub Pages caches each file for up to 10 minutes).

Run before committing a change to the site:
    python tools/bump_version.py            # version = current date-time
    python tools/bump_version.py 2026-12-14 # or pick one

It rewrites "./x.js" / "./x.js?v=OLD" imports in js/*.js, and the css/app.js references in index.html.
The JSON data files pick up the same version automatically (data.js reads it from its own URL).
"""
import re
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
version = sys.argv[1] if len(sys.argv) > 1 else datetime.now().strftime("%Y%m%d%H%M")
ref = re.compile(r"""(["'])(\./[\w-]+\.js|js/app\.js|css/styles\.css)(\?v=[\w.-]*)?\1""")

for path in [ROOT / "index.html", *sorted((ROOT / "js").glob("*.js"))]:
    text = path.read_text(encoding="utf-8")
    new, n = ref.subn(lambda m: f"{m[1]}{m[2]}?v={version}{m[1]}", text)
    if n:
        path.write_bytes(new.encode("utf-8"))
        print(f"{path.relative_to(ROOT)}: {n} reference(s)")
print(f"version = {version}")
