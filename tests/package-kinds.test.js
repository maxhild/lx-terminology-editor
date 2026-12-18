import assert from "node:assert/strict";
import test from "node:test";

import "../src/vendor/jszip/jszip.min.js";
import { parse } from "../src/vendor/yaml/index.js";

import { buildSerializedFileMap, buildSourceTree, buildStudyDraft, studyOptions } from "../src/models/config-loader.js";
import {
  PACKAGE_KINDS,
  allowedModuleKeys,
  assertPackageKindReady,
  packageKindIssues,
} from "../src/models/package-kinds.js";
import { createDefaultState, createEmptyState } from "../src/models/state-factory.js";
import { normalizeState, validateBundle } from "../src/models/validator.js";
import { createStore } from "../src/store.js";
import { migrateLegacyPackageKind } from "../src/utils/package-api.js";
import { importBundleZip } from "../src/utils/zip-bundle.js";

const { JSZip } = globalThis;

const REPORT_MODULES = ["lx_report_templates", "lx_report_template_sections"];

async function zipArchive(files) {
  const zip = new JSZip();
  Object.entries(files).forEach(([path, content]) => zip.file(path, content));
  return zip.generateAsync({ type: "nodebuffer" });
}

const LEGACY_FILES = {
  "config.yaml": "name: legacy_pkg\nversion: 1.2.0\nmedical_field: gastroenterology\nmodules:\n  - lx_interventions\n",
  "lx_interventions/config.yaml": "name: lx_interventions\nversion: 1.2.0\ndata:\n  dirs:\n    - ./data\n",
  "lx_interventions/data/custom.yaml": "- model: intervention\n  name: biopsy\n",
};

test("new drafts are terminology packages without report template modules", () => {
  for (const state of [createDefaultState(), createEmptyState()]) {
    assert.equal(state.bundle.package_kind, "terminology");
    REPORT_MODULES.forEach((moduleKey) => assert.equal(state.bundle.modules.includes(moduleKey), false));
    assert.equal(validateBundle(state).bundleFieldErrors.package_kind, undefined);
  }
});

test("export writes package_kind into config.yaml and a matching lx-package.json", () => {
  const files = buildSerializedFileMap(createDefaultState());
  const rootConfig = parse(files["config.yaml"]);
  assert.equal(rootConfig.package_kind, "terminology");
  assert.equal(
    files["lx-package.json"],
    `${JSON.stringify(
      { schema: "lx-package/1", name: rootConfig.name, version: rootConfig.version, package_kind: "terminology" },
      null,
      2,
    )}\n`,
  );
});

test("drafts without a kind stay unclassified and never fall back to terminology", () => {
  const legacyDraft = createDefaultState();
  delete legacyDraft.bundle.package_kind;
  const state = normalizeState(legacyDraft);
  assert.equal(state.bundle.package_kind, null);
  assert.equal(normalizeState({ bundle: { package_kind: "reports" } }).bundle.package_kind, null);

  const files = buildSerializedFileMap(state);
  assert.equal(Object.hasOwn(parse(files["config.yaml"]), "package_kind"), false);
  assert.equal(Object.hasOwn(files, "lx-package.json"), false);
  assert.match(validateBundle(state).bundleFieldErrors.package_kind[0], /nicht klassifiziert/);
  assert.throws(() => assertPackageKindReady(state.bundle), /Paketart ist erforderlich/);
});

test("legacy ZIP without a kind opens unclassified until the user chooses one", async () => {
  const imported = normalizeState(await importBundleZip(await zipArchive(LEGACY_FILES)));
  assert.equal(imported.bundle.package_kind, null);

  const store = createStore(imported);
  store.setBundleField("package_kind", "terminology");
  const files = buildSerializedFileMap(store.getState());
  assert.equal(parse(files["config.yaml"]).package_kind, "terminology");
  assert.deepEqual(JSON.parse(files["lx-package.json"]), {
    schema: "lx-package/1",
    name: "legacy_pkg",
    version: "1.2.0",
    package_kind: "terminology",
  });
});

test("declared kind and manifest are read from an opened ZIP and regenerated on export", async () => {
  const archive = await zipArchive({
    ...LEGACY_FILES,
    "config.yaml": `${LEGACY_FILES["config.yaml"]}package_kind: report_templates\n`,
    "lx-package.json": JSON.stringify({
      schema: "lx-package/1",
      name: "legacy_pkg",
      version: "1.2.0",
      package_kind: "report_templates",
    }),
  });
  const imported = normalizeState(await importBundleZip(archive));
  assert.equal(imported.bundle.package_kind, "report_templates");
  assert.equal(Object.hasOwn(imported.opaqueFiles, "lx-package.json"), false);

  const store = createStore(imported);
  store.setBundleField("version", "1.3.0");
  const files = buildSerializedFileMap(store.getState());
  assert.equal(JSON.parse(files["lx-package.json"]).version, "1.3.0");
});

test("invalid kinds and manifest mismatches are rejected on open", async () => {
  await assert.rejects(
    importBundleZip(
      await zipArchive({ ...LEGACY_FILES, "config.yaml": `${LEGACY_FILES["config.yaml"]}package_kind: reports\n` }),
    ),
    /ungültige Paketart/,
  );
  await assert.rejects(
    importBundleZip(
      await zipArchive({
        ...LEGACY_FILES,
        "lx-package.json": JSON.stringify({
          schema: "lx-package/1",
          name: "legacy_pkg",
          version: "1.2.0",
          package_kind: "terminology",
        }),
      }),
    ),
    /stimmt nicht mit der Basis-config.yaml überein \(package_kind\)/,
  );
});

test("module types offered per kind", () => {
  assert.deepEqual([...PACKAGE_KINDS], ["terminology", "report_templates", "study", "application_data"]);
  REPORT_MODULES.forEach((moduleKey) => {
    assert.equal(allowedModuleKeys("terminology").includes(moduleKey), false);
    assert.equal(allowedModuleKeys("report_templates").includes(moduleKey), true);
  });
  assert.equal(allowedModuleKeys("terminology").includes("lx_findings_validators"), true);
  assert.deepEqual(allowedModuleKeys("study"), []);
  assert.deepEqual(allowedModuleKeys("application_data"), []);

  const reportDraft = createDefaultState();
  reportDraft.bundle.package_kind = "terminology";
  reportDraft.bundle.modules = [...reportDraft.bundle.modules, "lx_report_templates"];
  const state = normalizeState(reportDraft);
  assert.match(packageKindIssues(state.bundle)[0], /Berichte/);
  assert.throws(() => assertPackageKindReady(state.bundle), /enthält diese Editor-Module nicht/);
  state.bundle.package_kind = "report_templates";
  assert.doesNotThrow(() => assertPackageKindReady(state.bundle));
});

function legacyStore() {
  const draft = createDefaultState();
  delete draft.bundle.package_kind;
  return createStore(draft);
}

test("legacy migration applies the kind returned by lx_dtypes with a visible notice", async () => {
  const store = legacyStore();
  const notice = await migrateLegacyPackageKind(store, {}, async () => ({
    available: true,
    package_kind: "terminology",
    reason: "nur Terminologie-Datensätze",
  }));
  assert.equal(store.getState().bundle.package_kind, "terminology");
  assert.equal(
    notice,
    "Paketart automatisch als Terminologie erkannt: nur Terminologie-Datensätze. Die Paketart kann hier geändert werden.",
  );
});

test("legacy migration keeps the package unclassified when lx_dtypes returns no kind", async () => {
  const store = legacyStore();
  const notice = await migrateLegacyPackageKind(store, {}, async () => ({
    available: true,
    package_kind: null,
    reason: "Terminologie gemischt mit Anwendungsdaten",
  }));
  assert.equal(store.getState().bundle.package_kind, null);
  assert.match(notice, /nicht eindeutig erkennbar: Terminologie gemischt mit Anwendungsdaten\. .*nicht klassifiziert – bitte wählen/);
});

test("legacy migration keeps the package unclassified when inference is unavailable or fails", async () => {
  const unavailableStore = legacyStore();
  const unavailable = await migrateLegacyPackageKind(unavailableStore, {}, async () => ({
    available: false,
    package_kind: null,
    reason: "Das installierte lx-dtypes bietet keine Erkennung der Paketart.",
  }));
  assert.equal(unavailableStore.getState().bundle.package_kind, null);
  assert.match(unavailable, /nicht verfügbar: Das installierte lx-dtypes/);

  const failingStore = legacyStore();
  const failed = await migrateLegacyPackageKind(failingStore, {}, async () => {
    throw new Error("Paketprüfung fehlgeschlagen (HTTP 404).");
  });
  assert.equal(failingStore.getState().bundle.package_kind, null);
  assert.match(failed, /fehlgeschlagen: Paketprüfung fehlgeschlagen \(HTTP 404\)\./);

  const unknownStore = legacyStore();
  await migrateLegacyPackageKind(unknownStore, {}, async () => ({ available: true, package_kind: "reports", reason: "x" }));
  assert.equal(unknownStore.getState().bundle.package_kind, null);
});

test("legacy migration never overrides a kind chosen meanwhile or touches classified drafts", async () => {
  const store = legacyStore();
  const notice = await migrateLegacyPackageKind(store, {}, async () => {
    store.setBundleField("package_kind", "study");
    return { available: true, package_kind: "terminology", reason: "nur Terminologie" };
  });
  assert.equal(store.getState().bundle.package_kind, "study");
  assert.equal(notice, null);

  let called = false;
  const classified = createStore(createDefaultState());
  assert.equal(
    await migrateLegacyPackageKind(classified, {}, async () => {
      called = true;
    }),
    null,
  );
  assert.equal(called, false);
});

test("a pending migration never classifies a newer package with the same name and version", async () => {
  const store = legacyStore();
  const unclassified = store.getState();
  let releaseFirst;
  const first = migrateLegacyPackageKind(store, "first.zip", () => new Promise((resolve) => {
    releaseFirst = () => resolve({ available: true, package_kind: "terminology", reason: "erstes ZIP" });
  }));
  // A different ZIP with the same identity is opened before the first answer arrives.
  store.replaceState(structuredClone(unclassified));
  let releaseSecond;
  const second = migrateLegacyPackageKind(store, "second.zip", () => new Promise((resolve) => {
    releaseSecond = () => resolve({ available: true, package_kind: null, reason: "zweites ZIP gemischt" });
  }));
  releaseFirst();
  assert.equal(await first, null);
  assert.equal(store.getState().bundle.package_kind, null);
  releaseSecond();
  assert.match(await second, /zweites ZIP gemischt/);
  assert.equal(store.getState().bundle.package_kind, null);
});

test("a pending migration never classifies replaced contents with the same name and version", async () => {
  const store = legacyStore();
  const replaced = structuredClone(store.getState());
  replaced.records.lx_examinations = [];
  const notice = await migrateLegacyPackageKind(store, {}, async () => {
    // Another draft with the same identity replaces the analyzed one, without a new migration.
    store.replaceState(replaced);
    return { available: true, package_kind: "terminology", reason: "nur Terminologie" };
  });
  assert.equal(notice, null);
  assert.equal(store.getState().bundle.package_kind, null);
});

test("study draft pins the source and keeps examination and finding as separate requirements", () => {
  const state = createDefaultState();
  const original = structuredClone(state);
  const fields = { study: "demo", name_de: "Beispiel", version: "1.0.0", examination: "colonoscopy" };
  const draft = buildStudyDraft(state, { ...fields, finding: "colon_polyp" });
  const sources = buildStudyDraft(state, { ...fields, finding: "colon_polyp", sourceTree: true });
  assert.deepEqual(sources, Object.fromEntries(Object.entries(draft).map(([path, value]) => [`studies/demo/${path}`, value])));
  assert.deepEqual(state, original);
  assert.deepEqual(Object.keys(draft).sort(), ["config.yaml", "data/preset.yml", "lx-package.json"]);
  assert.deepEqual(parse(draft["config.yaml"]).depends_on, [state.bundle.name]);
  assert.equal(JSON.parse(draft["lx-package.json"]).package_kind, "study");
  const [preset] = parse(draft["data/preset.yml"]);
  assert.equal(preset.name_de, fields.name_de);
  assert.deepEqual(preset.study_metadata.terminology_requirements, [
    { module: state.bundle.name, version: state.bundle.version },
  ]);
  assert.deepEqual(preset.study_metadata.inclusion_criteria.map((row) => row.concepts), [
    [{ kind: "examination", name: "colonoscopy" }], [{ kind: "finding", name: "colon_polyp" }],
  ]);
  const examOnly = parse(buildStudyDraft(state, fields)["data/preset.yml"]);
  assert.equal(examOnly[0].study_metadata.inclusion_criteria.length, 1);
});

test("study draft rejects stale or unrelated terms and invalid identities", () => {
  const state = createDefaultState();
  const fields = { study: "demo", name_de: "Beispiel", version: "1.0.0", examination: "colonoscopy", finding: "colon_polyp" };
  for (const change of [{ study: state.bundle.name }, { name_de: " " }, { version: "*" }, { examination: "missing" }]) {
    assert.throws(() => buildStudyDraft(state, { ...fields, ...change }));
  }
  state.records.lx_examinations[0].findings = [];
  assert.deepEqual(studyOptions(state, fields.examination).findings, []);
  assert.throws(() => buildStudyDraft(state, fields), /Untersuchung und Befund/);
  state.bundle.package_kind = "study";
  assert.deepEqual(studyOptions(state, fields.examination).examinations, []);
});

test("source ZIP separates reporting modules from reusable dependencies without changing transport", async () => {
  const state = createDefaultState();
  state.bundle.package_kind = "report_templates";
  state.bundle.modules.push(...REPORT_MODULES);
  const transport = buildSerializedFileMap(state);
  const tree = buildSourceTree(state);
  const zip = await JSZip.loadAsync(await zipArchive(tree));
  const root = `report_templates/${state.bundle.name}`;
  const config = parse(await zip.file(`${root}/config.yaml`).async("text"));
  assert.deepEqual(config.modules, REPORT_MODULES);
  assert.deepEqual(config.depends_on, allowedModuleKeys("terminology"));
  for (const [path, data] of Object.entries(transport)) {
    if (path === "config.yaml") continue;
    const module = path.split("/")[0];
    const folder = REPORT_MODULES.includes(module) ? "report_templates" : "terminology";
    assert.equal(tree[`${path.includes("/") ? folder : root}/${path}`], data);
  }
  assert.equal(Object.keys(tree).length, Object.keys(transport).length);
  assert.deepEqual(buildSerializedFileMap(state), transport);
});

test("source folders follow package kind and preserve imported resources", () => {
  const state = createEmptyState();
  state.bundle.modules = [];
  state.opaqueFiles = { "images/logo.png": [128, 0] };
  for (const [kind, folder] of Object.entries({
    terminology: "terminology", report_templates: "report_templates", application_data: "reference_data", study: "studies",
  })) {
    state.bundle.package_kind = kind;
    const tree = buildSourceTree(state);
    const prefix = `${folder}/${state.bundle.name}/`;
    assert.equal(parse(tree[prefix + "config.yaml"]).package_kind, kind);
    assert.deepEqual(tree[prefix + "images/logo.png"], Uint8Array.of(128, 0));
  }
  state.opaqueFiles["../escape.yml"] = [];
  assert.throws(() => buildSourceTree(state), /Dateipfad/);
  state.bundle.name = "..";
  assert.throws(() => buildSourceTree(state), /Paketnamen/);
});
