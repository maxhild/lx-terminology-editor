#!/usr/bin/env python3
from __future__ import annotations

import json
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from lx_dtypes.packages import export_package, import_package


ROOT = Path(os.environ.get("LX_TERMINOLOGY_EDITOR_STATIC_ROOT", Path(__file__).resolve().parent)).resolve()
HOST = os.environ.get("LX_TERMINOLOGY_EDITOR_HOST", "127.0.0.1")
PORT = int(os.environ.get("LX_TERMINOLOGY_EDITOR_PORT", "4173"))


class AppHandler(SimpleHTTPRequestHandler):
    def do_POST(self) -> None:
        if self.path not in {"/api/packages/validate", "/api/packages/export"}:
            self.send_error(404)
            return
        # Browser callers must be same-origin; the host does not expose CORS.
        origin = self.headers.get("Origin")
        if origin and urlsplit(origin).netloc != self.headers.get("Host"):
            self.send_error(403)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_error(400, "Invalid Content-Length")
            return
        if not 0 < length <= 32 * 1024 * 1024:
            self.send_error(413, "ZIP must be between 1 byte and 32 MiB")
            return
        try:
            with TemporaryDirectory(prefix="lx-editor-package-") as staging:
                root = Path(staging)
                archive = root / "upload.zip"
                archive.write_bytes(self.rfile.read(length))
                config = import_package(archive, root / "package")
                if self.path.endswith("/export"):
                    body = export_package(config, root / "package.zip").read_bytes()
                    content_type = "application/zip"
                else:
                    body = json.dumps({
                        "ok": True, "returncode": 0,
                        "summary_text": "Prüfung erfolgreich.",
                        "output": "lx-dtypes: Paket und Wissensbasis erfolgreich geprüft.",
                    }).encode()
                    content_type = "application/json"
        except (ValueError, OSError) as exc:
            self._send_body(422, "application/json", json.dumps({"ok": False, "output": str(exc)}).encode())
            return
        self._send_body(200, content_type, body)

    def _send_body(self, status: int, content_type: str, body: bytes) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *args: object) -> None:
        return


def main() -> None:
    handler = partial(AppHandler, directory=str(ROOT))
    server = ThreadingHTTPServer((HOST, PORT), handler)
    print(f"Server läuft auf http://{HOST}:{PORT}")
    server.serve_forever()


if __name__ == "__main__":
    main()
