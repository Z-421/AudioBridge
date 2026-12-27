"""Bundle the receiver and authorize only the bundled JS and CSS."""

import base64
import hashlib
from pathlib import Path

src = Path(__file__).resolve().parent
root = src.parent


def read(path):
    return path.read_text(encoding="utf-8")


def digest(text):
    return base64.b64encode(hashlib.sha256(text.encode("utf-8")).digest()).decode(
        "ascii"
    )


js = read(root / "Chrome/common.js") + "\n" + read(src / "phone.js")
css = read(root / "Chrome/style.css")
html = read(src / "phone.html").replace("/*JS*/", js).replace("/*STYLE*/", css)
source = (
    read(src / "server.py.in")
    .replace("__PAGE__", repr(html.encode("utf-8")))
    .replace("__SCRIPT__", digest(js))
    .replace("__STYLE__", digest(css))
)
(root / "listen.py").write_text(source, encoding="utf-8")

# Pages serves a single document at the repository path.
docs = root / "docs"
docs.mkdir(exist_ok=True)
policy = (
    "default-src 'none'; script-src 'sha256-" + digest(js) + "'; "
    "style-src 'sha256-" + digest(css) + "'; media-src blob:; "
    "base-uri 'none'; form-action 'none'; connect-src 'none'"
)
web = html.replace(
    "<title>",
    f'<meta http-equiv="Content-Security-Policy" content="{policy}"><title>',
    1,
)
web = web.replace(
    "close this tab and run python listen.py again",
    "scan a new QR code or reload this page",
)
(docs / "index.html").write_text(web, encoding="utf-8")
(docs / ".nojekyll").touch()
