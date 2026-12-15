#!/usr/bin/env python3
from __future__ import annotations

import json
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

import lx_dtypes.packages as lx_packages
from lx_dtypes.packages import export_package, import_package


ROOT = Path(os.environ.get("LX_TERMINOLOGY_EDITOR_STATIC_ROOT", Path(__file__).resolve().parent)).resolve()
HOST = os.environ.get("LX_TERMINOLOGY_EDITOR_HOST", "127.0.0.1")
PORT = int(os.environ.get("LX_TERMINOLOGY_EDITOR_PORT", "4173"))
PACKAGE_ENDPOINTS = {"/api/packages/validate", "/api/packages/export", "/api/packages/infer-kind"}
INFERENCE_UNAVAILABLE_REASON = (
    "Das installierte lx-dtypes bietet keine Erkennung der Paketart (infer_legacy_package_kind)."
)


def legacy_kind_inference() -> dict[str, object]:
    """Report whether the installed lx_dtypes provides the shared legacy rule."""
    if callable(getattr(lx_packages, "infer_legacy_package_kind", None)):
        return {"available": True}
    return {"available": False, "package_kind": None, "reason": INFERENCE_UNAVAILABLE_REASON}


def infer_legacy_kind(config: Path) -> dict[str, object]:
    """Delegate legacy package-kind migration to lx_dtypes; never infer here.

    Integration point: ``lx_dtypes.packages.infer_legacy_package_kind`` is
    called with the validated root ``config.yaml`` path and returns the kind
    (or ``None``) together with a reason, either as a ``(kind, reason)`` tuple
    or as an object with ``package_kind`` and ``reason`` attributes.
    """
    result = lx_packages.infer_legacy_package_kind(config)
    if isinstance(result, tuple) and len(result) == 2:
        kind, reason = result
    elif hasattr(result, "package_kind") and hasattr(result, "reason"):
        kind, reason = result.package_kind, result.reason
    else:
        raise TypeError("infer_legacy_package_kind returned an unsupported result shape")
    return {
        "available": True,
        "package_kind": None if kind is None else str(getattr(kind, "value", kind)),
        "reason": str(reason),
    }


class AppHandler(SimpleHTTPRequestHandler):
    def do_POST(self) -> None:
        if self.path not in PACKAGE_ENDPOINTS:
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
        if self.path.endswith("/infer-kind") and not (inference := legacy_kind_inference())["available"]:
            self.rfile.read(length)
            self._send_body(200, "application/json", json.dumps(inference).encode())
            return
        try:
            with TemporaryDirectory(prefix="lx-editor-package-") as staging:
                root = Path(staging)
                archive = root / "upload.zip"
                archive.write_bytes(self.rfile.read(length))
                # Integration point (lx-package/1): lx_dtypes owns package_kind and
                # the root lx-package.json contract. import_package validates the
                # manifest against config.yaml (fail closed on mismatch) and
                # export_package emits it for packages with a declared kind once
                # the lx_dtypes release with package kinds is installed. Older
                # lx_dtypes builds carry the editor-generated manifest through
                # unchanged without checking it. Do not validate it here.
                config = import_package(archive, root / "package")
                if self.path.endswith("/export"):
                    body = export_package(config, root / "package.zip").read_bytes()
                    content_type = "application/zip"
                elif self.path.endswith("/infer-kind"):
                    body = json.dumps(infer_legacy_kind(config)).encode()
                    content_type = "application/json"
                else:
                    body = json.dumps({
                        "ok": True, "returncode": 0,
                        "summary_text": "Prüfung erfolgreich.",
                        "output": "lx-dtypes: Paket und Wissensbasis erfolgreich geprüft.",
                    }).encode()
                    content_type = "application/json"
        except (ValueError, OSError, TypeError) as exc:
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
