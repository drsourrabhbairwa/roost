"""Renders the SVG icons to PNG with headless Chrome (dev tool, not shipped to users)."""
import sys, pathlib
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent / "assets" / "icons"
jobs = [("favicon.svg", "icon-192.png", 192), ("favicon.svg", "icon-512.png", 512), ("news.svg", "news.png", 192)]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    for src, out, size in jobs:
        pg = b.new_page(viewport={"width": size, "height": size})
        svg = (root / src).read_text()
        pg.set_content(f"<style>html,body{{margin:0;background:transparent}}svg{{width:{size}px;height:{size}px;display:block}}</style>{svg}")
        pg.screenshot(path=str(root / out), omit_background=True)
        pg.close()
    b.close()
print("ok")
