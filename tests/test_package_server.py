"""Exercise the deployed HTTP boundary with real core validation, not mocks."""

import io
import json
import shutil
import subprocess
import threading
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from zipfile import ZipFile

from server import AppHandler


def archive(files: dict[str, str]) -> bytes:
    stream = io.BytesIO()
    with ZipFile(stream, "w") as bundle:
        for name, content in files.items():
            bundle.writestr(name, content)
    return stream.getvalue()


class PackageServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), AppHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def post(self, operation: str, payload: bytes, origin: str | None = None) -> tuple[int, bytes]:
        connection = HTTPConnection("127.0.0.1", self.server.server_port)
        headers = {"Content-Type": "application/zip"}
        if origin:
            headers["Origin"] = origin
        try:
            connection.request("POST", f"/api/packages/{operation}", body=payload, headers=headers)
            response = connection.getresponse()
            return response.status, response.read()
        finally:
            connection.close()

    def test_validate_and_export_preserve_editor_layout_and_opaque_bytes(self) -> None:
        files = {
            "config.yaml": "name: custom\nversion: '1.0'\nmodules: [terms]\n",
            "terms/config.yaml": "name: terms\nversion: '1.0'\ndata:\n  files: [records.yml]\n",
            "terms/records.yml": "- model: finding\n  name: example\n  name_de: Beispiel\n  name_en: Example\n",
            "notes.txt": "editor attachment",
        }
        payload = archive(files)
        status, result = self.post("validate", payload)
        self.assertEqual(status, 200, result)
        self.assertTrue(json.loads(result)["ok"])
        status, result = self.post("export", payload)
        self.assertEqual(status, 200, result)
        with ZipFile(io.BytesIO(result)) as bundle:
            for name, text in files.items():
                self.assertEqual(bundle.read(name).decode(), text)

    @unittest.skipUnless(shutil.which("node"), "Node.js is required for the browser default-state integration")
    def test_browser_default_package_passes_core_validation(self) -> None:
        result = subprocess.run([
            "node", "--input-type=module", "-e",
            'import {createDefaultState} from "./src/models/state-factory.js";'
            'import {buildSerializedFileMap} from "./src/models/config-loader.js";'
            'console.log(JSON.stringify(buildSerializedFileMap(createDefaultState())));',
        ], check=True, capture_output=True, text=True)
        status, body = self.post("validate", archive(json.loads(result.stdout)))
        self.assertEqual(status, 200, body)

    def test_malformed_zip_is_rejected(self) -> None:
        status, body = self.post("validate", b"not a zip")
        self.assertEqual(status, 422, body)

    def test_invalid_model_never_exports(self) -> None:
        payload = archive({
            "config.yaml": "name: broken\nversion: '1.0'\ndata:\n  files: [records.yml]\n",
            "records.yml": "- model: nonexistent\n  name: example\n  name_de: Beispiel\n  name_en: Example\n",
        })
        for operation in ("validate", "export"):
            status, body = self.post(operation, payload)
            self.assertEqual(status, 422, body)
            self.assertFalse(json.loads(body)["ok"])

    def test_archive_traversal_is_rejected(self) -> None:
        status, body = self.post("validate", archive({"../escape.yml": "[]"}))
        self.assertEqual(status, 422, body)

    def test_cross_origin_and_oversized_requests_are_rejected(self) -> None:
        self.assertEqual(self.post("validate", b"zip", "https://other.example")[0], 403)
        connection = HTTPConnection("127.0.0.1", self.server.server_port)
        try:
            connection.request("POST", "/api/packages/validate", headers={"Content-Length": str(33 * 1024 * 1024)})
            self.assertEqual(connection.getresponse().status, 413)
        finally:
            connection.close()


if __name__ == "__main__":
    unittest.main()
