"""Serve only the bundled HTML and explicitly registered Run artifacts on localhost."""
import os
import sys
from pathlib import Path

if __name__ == "__main__":
    here = Path(__file__).resolve().parent
    server = here / "serve_webgl_demo.py"
    if not server.is_file():
        server = here.parents[1] / "scripts" / "serve_webgl_demo.py"
    os.execv(sys.executable, [sys.executable, str(server), "--root", str(here / "static"),
                              "--runs-root", str(here / "runs"), *sys.argv[1:]])
