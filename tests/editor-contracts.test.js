import assert from "node:assert/strict";
import test from "node:test";

import "../src/vendor/jszip/jszip.min.js";
import { parse } from "../src/vendor/yaml/index.js";

import { buildFileObjects, buildSerializedFileMap } from "../src/models/config-loader.js";
import { createDefaultState } from "../src/models/state-factory.js";
import { normalizeState } from "../src/models/validator.js";
import { importBundleZip } from "../src/utils/zip-bundle.js";

const { JSZip } = globalThis;

test("default export does not emit unsupported intervention classifications", () => {
  const state = createDefaultState();
  const files = buildFileObjects(state);
  const interventionConfig = files["lx_interventions/config.yaml"];
  const interventionRecords = files["lx_interventions/data/custom.yaml"];

  assert.deepEqual(interventionConfig.depends_on, undefined);
  assert.equal(interventionRecords.length, 1);
  assert.equal(interventionRecords[0].model, "intervention");
  assert.equal(Object.hasOwn(interventionRecords[0], "classifications"), false);
  Object.entries(buildSerializedFileMap(state)).forEach(([path, content]) => {
    if (path.endsWith(".yaml")) {
      assert.doesNotThrow(() => parse(content), `${path} must contain valid YAML`);
    }
  });
});

test("editor-native bundle roundtrip preserves configs, identity, dependencies, and opaque files", async () => {
  const zip = new JSZip();
  zip.file(
    "roundtrip/config.yaml",
    [
      "name: roundtrip_bundle",
      "version: 1.0.0+build.5",
      "medical_field: gastroenterology",
      "depends_on:",
      "  - external_terminology",
      "modules:",
      "  - lx_interventions",
      "  - third_party_vocab",
      "provenance:",
      "  publisher: example",
      "",
    ].join("\n"),
  );
  zip.file(
    "roundtrip/lx_interventions/config.yaml",
    [
      "name: lx_interventions",
      "version: 9.8.7",
      "modules:",
      "  - third_party_vocab",
      "depends_on: []",
      "data:",
      "  dirs:",
      "    - ./data",
      "schema_note: preserved",
      "",
    ].join("\n"),
  );
  zip.file(
    "roundtrip/lx_interventions/data/interventions.yaml",
    [
      "- model: intervention",
      "  name: biopsy",
      "  intervention_types:",
      "    - diagnostic",
      "  provenance:",
      "    guideline: demo",
      "",
    ].join("\n"),
  );
  zip.file("roundtrip/third_party_vocab/config.yaml", "name: third_party_vocab\nversion: 2.0.0\n");
  zip.file("roundtrip/notes.txt", "opaque text\n");
  zip.file("roundtrip/artifact.bin", Uint8Array.from([0, 255, 16, 32]));

  const archive = await zip.generateAsync({ type: "nodebuffer" });
  const imported = normalizeState(await importBundleZip(archive));
  const serialized = buildSerializedFileMap(imported);

  const rootConfig = parse(serialized["config.yaml"]);
  assert.equal(rootConfig.version, "1.0.0+build.5");
  assert.deepEqual(rootConfig.depends_on, ["external_terminology"]);
  assert.deepEqual(rootConfig.modules, ["lx_interventions", "third_party_vocab"]);
  assert.deepEqual(rootConfig.provenance, { publisher: "example" });

  const moduleConfig = parse(serialized["lx_interventions/config.yaml"]);
  assert.equal(moduleConfig.version, "9.8.7");
  assert.deepEqual(moduleConfig.modules, ["third_party_vocab"]);
  assert.equal(moduleConfig.schema_note, "preserved");

  const records = parse(serialized["lx_interventions/data/interventions.yaml"]);
  assert.deepEqual(records[0].provenance, { guideline: "demo" });
  assert.equal(serialized["third_party_vocab/config.yaml"], "name: third_party_vocab\nversion: 2.0.0\n");
  assert.equal(new TextDecoder().decode(serialized["notes.txt"]), "opaque text\n");
  assert.deepEqual([...serialized["artifact.bin"]], [0, 255, 16, 32]);
});

test("root-data bundle is rejected instead of opening as an empty editable bundle", async () => {
  const zip = new JSZip();
  zip.file(
    "aggregator/config.yaml",
    [
      "name: aggregator",
      "version: 1.0.0",
      "modules: []",
      "depends_on:",
      "  - external_terminology",
      "data:",
      "  files:",
      "    - ./data/reporting.yaml",
      "",
    ].join("\n"),
  );
  zip.file("aggregator/data/reporting.yaml", "- model: finding\n  name: finding\n");
  const archive = await zip.generateAsync({ type: "nodebuffer" });

  await assert.rejects(
    importBundleZip(archive),
    /Datensätze direkt im Root-Modul.*nicht verlustfrei bearbeiten/,
  );
});
