"""Print staple-deck.html to staple-deck.pdf with WeasyPrint.

WeasyPrint ignores `word-break: keep-all`, so Korean lines would break inside
words. Before printing, every whitespace-delimited token that contains Hangul
is wrapped in <span class="nw"> (white-space: nowrap). The source HTML stays
plain; only the printed copy is changed.

Usage: python3 build.py   (needs `pip install weasyprint`, network for Google Fonts)
"""
import re
from pathlib import Path

from weasyprint import HTML

HERE = Path(__file__).resolve().parent
SRC = HERE / "staple-deck.html"
OUT = HERE / "staple-deck.pdf"

HANGUL_WORD = re.compile(r"(\S*[가-힣]\S*)")
TAG = re.compile(r"(<[^>]+>)")


def keep_korean_words(html: str) -> str:
    head, sep, body = html.partition("<body>")
    parts = TAG.split(body)
    for i, part in enumerate(parts):
        if part and not part.startswith("<"):
            parts[i] = HANGUL_WORD.sub(r'<span class="nw">\1</span>', part)
    return head + sep + "".join(parts)


def main() -> None:
    html = keep_korean_words(SRC.read_text(encoding="utf-8"))
    HTML(string=html, base_url=str(HERE)).write_pdf(OUT)
    print(OUT)


if __name__ == "__main__":
    main()
