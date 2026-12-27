"""Tiny standalone HTTP launcher for ImgLens.exe (serves bundled dist/ locally and opens browser)."""

from __future__ import annotations

import functools
import http.server
import os
import socketserver
import sys
import threading
import time
import webbrowser
from pathlib import Path


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:
        pass


def main() -> None:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        dist_dir = Path(sys._MEIPASS) / "dist"
    else:
        dist_dir = Path(__file__).resolve().parent / "dist"

    port = int(os.environ.get("IMGLENS_PORT", "8780"))
    no_browser = os.environ.get("IMGLENS_NO_BROWSER", "").lower() in ("1", "true", "yes")
    handler = functools.partial(_QuietHandler, directory=str(dist_dir))

    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("127.0.0.1", port), handler) as httpd:
        url = f"http://127.0.0.1:{port}"
        print(f"ImgLens running at {url}  (press Ctrl+C to quit)")
        if not no_browser:
            threading.Thread(target=lambda: (time.sleep(0.8), webbrowser.open(url)), daemon=True).start()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
