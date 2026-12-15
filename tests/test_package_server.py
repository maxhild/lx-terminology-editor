"""Exercise the deployed HTTP boundary with real core validation, not mocks."""

import io
import json
import shutil
import subprocess
import threading
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import mock
from zipfile import ZipFile

import lx_dtypes.packages as lx_packages

from lx_dtypes.models.interface.KnowledgeBaseConfig import KnowledgeBaseConfig

from server import AppHandler

# Integration point: lx_dtypes builds with the lx-package/1 contract declare
# KnowledgeBaseConfig.package_kind and validate lx-package.json on import.
LX_DTYPES_HAS_PACKAGE_KINDS = "package_kind" in KnowledgeBaseConfig.model_fields
LX_DTYPES_HAS_KIND_INFERENCE = callable(getattr(lx_packages, "infer_legacy_package_kind", None))

LEGACY_TERMINOLOGY = {
    "config.yaml": "name: legacy\nversion: '1.0'\nmodules: [terms]\n",
    "terms/config.yaml": "name: terms\nversion: '1.0'\ndata:\n  files: [records.yml]\n",
    "terms/records.yml": "- model: finding\n  name: example\n  name_de: Beispiel\n  name_en: Example\n",
}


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

    @unittest.skipUnless(shutil.which("node") and LX_DTYPES_HAS_PACKAGE_KINDS, "requires Node and package kinds")
    def test_partial_catalogues_resolve_through_their_declared_dependencies(self) -> None:
        from lx_dtypes.models.contracts.knowledge_base import KnowledgeBaseIdentity
        from lx_dtypes.models.contracts.reference_catalog import ReferenceCatalogPayload
        from lx_dtypes.models.contracts.reference_catalog_snapshot import ReferenceCatalogSnapshot
        from lx_dtypes.models.interface.DataLoader import DataLoader

        result = subprocess.run([
            "node", "--input-type=module", "-e", """
            import {buildCatalogue} from "./src/models/catalogue.js";
            const part = (kind, name, rows) => buildCatalogue(kind, {name, version:"1.0.0", rows});
            console.log(JSON.stringify({
              ...part("host", "demo_host", [
                {type:"center", name:"north", centerKey:"demo_north", displayName:"Nord"},
                {type:"tag", name:"demo_check"},
              ]),
              ...part("annotation", "demo_labels", [
                {type:"label_type", name:"phase"},
                {type:"label", name:"yes", targets:["phase"]},
              ]),
              ...part("annotation", "demo_set", [
                {type:"label_set", name:"steps", setVersion:1, targets:["yes"], owner:"demo_labels"},
              ]),
              ...part("clinical", "demo_clinical", [
                {type:"organ", name:"demo_organ"},
                {type:"disease", name:"demo_disease"},
                {type:"disease_classification", name:"demo_stage", targets:["demo_disease"]},
                {type:"disease_classification_choice", name:"demo_low", targets:["demo_stage"]},
              ]),
            }));
            """,
        ], check=True, capture_output=True, text=True)
        with TemporaryDirectory() as directory:
            root = Path(directory)
            for path, content in json.loads(result.stdout).items():
                target = root / path
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(content)
            for module, count in [("demo_host", 2), ("demo_set", 3), ("demo_clinical", 4)]:
                kb = DataLoader(input_dirs=[root]).load_knowledge_base(module)
                records = [row for catalog in kb.reference_catalog.values() for row in catalog.payload.records]
                self.assertEqual(len(records), count)
                payload = ReferenceCatalogPayload(records=records)
                identity = KnowledgeBaseIdentity(knowledge_base_module=module, knowledge_base_version="1.0.0")
                ReferenceCatalogSnapshot(
                    identity=identity, payload=payload,
                    snapshot_id=ReferenceCatalogSnapshot.content_digest(identity, payload),
                )

    @staticmethod
    def browser_files(*, reporting_tree=False):
        result = subprocess.run([
            "node", "--input-type=module", "-e",
            'import {createDefaultState} from "./src/models/state-factory.js";'
            'import {buildSerializedFileMap, buildSourceTree} from "./src/models/config-loader.js";'
            'const state = createDefaultState();'
            'if (process.argv[1] === "tree") {'
            '  state.bundle.package_kind = "report_templates";'
            '  state.bundle.modules.push("lx_report_templates", "lx_report_template_sections");'
            '  console.log(JSON.stringify(buildSourceTree(state)));'
            '} else console.log(JSON.stringify(buildSerializedFileMap(state)));',
            "tree" if reporting_tree else "package",
        ], check=True, capture_output=True, text=True)
        return json.loads(result.stdout)

    @unittest.skipUnless(shutil.which("node"), "Node.js is required for the browser default-state integration")
    @unittest.skipUnless(LX_DTYPES_HAS_PACKAGE_KINDS, "installed lx_dtypes rejects config.yaml package_kind")
    def test_report_source_tree_resolves_shared_terminology(self) -> None:
        from lx_dtypes.models.interface.DataLoader import DataLoader

        with TemporaryDirectory() as directory:
            root = Path(directory)
            for path, content in self.browser_files(reporting_tree=True).items():
                target = root / path
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(content)
            loader = DataLoader(input_dirs=[root])
            kb = loader.load_knowledge_base("beispiel_terminologie")
            self.assertIn("lx_report_templates", kb.config.modules)
            self.assertIn("lx_findings", kb.config.modules)
            self.assertTrue(kb.finding)

    @unittest.skipUnless(shutil.which("node"), "Node.js is required for the browser default-state integration")
    @unittest.skipUnless(LX_DTYPES_HAS_PACKAGE_KINDS, "installed lx_dtypes rejects config.yaml package_kind")
    def test_browser_default_package_passes_core_validation(self) -> None:
        status, body = self.post("validate", archive(self.browser_files()))
        self.assertEqual(status, 200, body)

    @unittest.skipUnless(shutil.which("node"), "Node.js is required for the browser default-state integration")
    @unittest.skipUnless(LX_DTYPES_HAS_PACKAGE_KINDS, "installed lx_dtypes rejects config.yaml package_kind")
    def test_export_carries_package_kind_and_matching_manifest(self) -> None:
        status, body = self.post("export", archive(self.browser_files()))
        self.assertEqual(status, 200, body)
        with ZipFile(io.BytesIO(body)) as bundle:
            manifest = json.loads(bundle.read("lx-package.json"))
            config = bundle.read("config.yaml").decode()
        self.assertEqual(manifest, {
            "schema": "lx-package/1",
            "name": "beispiel_terminologie",
            "version": "0.1.0",
            "package_kind": "terminology",
        })
        self.assertIn("package_kind: terminology", config)

    @unittest.skipUnless(LX_DTYPES_HAS_PACKAGE_KINDS, "installed lx_dtypes predates the lx-package/1 contract")
    def test_manifest_mismatch_is_rejected_by_lx_dtypes(self) -> None:
        payload = archive({
            "config.yaml": "name: custom\nversion: '1.0'\npackage_kind: terminology\nmodules: [terms]\n",
            "lx-package.json": json.dumps({
                "schema": "lx-package/1", "name": "custom", "version": "1.0", "package_kind": "report_templates",
            }),
            "terms/config.yaml": "name: terms\nversion: '1.0'\ndata:\n  files: [records.yml]\n",
            "terms/records.yml": "- model: finding\n  name: example\n  name_de: Beispiel\n  name_en: Example\n",
        })
        for operation in ("validate", "export"):
            status, body = self.post(operation, payload)
            self.assertEqual(status, 422, body)

    @unittest.skipIf(LX_DTYPES_HAS_KIND_INFERENCE, "installed lx_dtypes provides infer_legacy_package_kind")
    def test_kind_inference_reports_unavailable_without_lx_dtypes_support(self) -> None:
        status, body = self.post("infer-kind", archive(LEGACY_TERMINOLOGY))
        self.assertEqual(status, 200, body)
        result = json.loads(body)
        self.assertEqual(result["available"], False)
        self.assertIsNone(result["package_kind"])
        self.assertIn("infer_legacy_package_kind", result["reason"])

    def test_kind_inference_delegates_to_lx_dtypes_result(self) -> None:
        # Exercises the server's delegation contract for both documented result
        # shapes; the package itself still goes through real lx_dtypes import.
        cases = [
            (("terminology", "only terminology records"), "terminology"),
            (SimpleNamespace(package_kind=None, reason="mixed records"), None),
        ]
        for returned, expected in cases:
            calls = []

            def fake(config, returned=returned, calls=calls):
                calls.append(config)
                return returned

            with mock.patch.object(lx_packages, "infer_legacy_package_kind", fake, create=True):
                status, body = self.post("infer-kind", archive(LEGACY_TERMINOLOGY))
            self.assertEqual(status, 200, body)
            result = json.loads(body)
            self.assertEqual(result["available"], True)
            self.assertEqual(result["package_kind"], expected)
            self.assertTrue(result["reason"])
            self.assertEqual(calls[0].name, "config.yaml")

    @unittest.skipUnless(LX_DTYPES_HAS_KIND_INFERENCE, "installed lx_dtypes lacks infer_legacy_package_kind")
    def test_legacy_terminology_package_is_inferred_by_lx_dtypes(self) -> None:
        status, body = self.post("infer-kind", archive(LEGACY_TERMINOLOGY))
        self.assertEqual(status, 200, body)
        result = json.loads(body)
        self.assertEqual(result["package_kind"], "terminology")
        self.assertTrue(result["reason"])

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
