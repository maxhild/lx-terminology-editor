import assert from "node:assert/strict";
import test from "node:test";
import { parse } from "../src/vendor/yaml/index.js";
import { buildCatalogue } from "../src/models/catalogue.js";

const draft = (rows, part = "annotation", name = "demo") =>
  buildCatalogue(part, { name, version: "1.0.0", rows }, false);
const label = { type: "label", name: "yes" };
const set = { type: "label_set", name: "demo_set", setVersion: 1, targets: ["yes"] };

test("direct records can be exported individually with no package dependency", () => {
  const files = draft([label]);
  assert.deepEqual(parse(files["config.yaml"]).depends_on, []);
  assert.deepEqual(parse(files["label.yml"])[0].payload.records,
    [{ record_type: "label", name: "yes", description: null, label_type: null }]);
  assert.equal(JSON.parse(files["lx-package.json"]).package_kind, "application_data");
  const center = { type: "center", name: "north", centerKey: "nord-1", displayName: "Nord" };
  assert.equal(parse(draft([center], "host")["center.yml"])[0].payload.records[0].center_key, "nord-1");
  assert.throws(() => draft([center, { ...center, name: "south" }], "host"), /Standortschlüssel/);
  for (const centerKey of ["Berlin Nord", "Demo", "-nord", "nord.1"]) {
    assert.throws(() => draft([{ ...center, centerKey }], "host"), /Standortschlüssel mit/);
  }
});

test("local links keep one definition per identity, independent of authoring order", () => {
  const files = draft([set, label, { ...set, setVersion: 2 }]);
  assert.deepEqual(parse(files["config.yaml"]).data.files, ["label_set.yml", "label.yml"]);
  assert.deepEqual(parse(files["config.yaml"]).depends_on, []);
  const records = parse(files["label_set.yml"])[0].payload.records;
  assert.deepEqual(records.map((row) => row.version), [1, 2]);
  assert.deepEqual(records[0].labels, [{ name: "yes" }]);
  assert.throws(() => draft([set]), /verweist/);
  assert.throws(() => draft([label, label]), /bereits/);
  assert.throws(() => draft([label, set, set]), /bereits/);
  assert.throws(() => draft([{ ...set, targets: [] }]), /Zuerst/);
  assert.throws(() => draft([label, { ...set, targets: ["yes", "yes"] }]), /mehrfach/);
  assert.throws(() => draft([label, { ...set, setVersion: 0 }]), /Set-Version/);
});

test("external links deduplicate module names and reject ambiguous or unsafe ownership", () => {
  const external = { ...set, owner: "shared_labels" };
  const files = draft([external, { ...external, setVersion: 2 }]);
  assert.deepEqual(parse(files["config.yaml"]).depends_on, ["shared_labels"]);
  assert.equal(files["label.yml"], undefined);
  assert.throws(() => draft([external, label]), /Ursprungspaket/);
  assert.throws(() => draft([{ ...set, owner: "demo" }]), /Ursprungspaket/);
  assert.throws(() => draft([{ ...set, owner: "shared@1.0.0" }]), /Kennungen/);
  assert.throws(() => draft([label], "annotation", "../escape"), /Kennungen/);
  assert.throws(() => draft([label], "host"), /Teilpaket/);
});

test("clinical references distinguish classification and choice targets", () => {
  const rows = [
    { type: "disease", name: "demo_condition" },
    { type: "disease_classification", name: "demo_grade", targets: ["demo_condition"] },
    { type: "disease_classification_choice", name: "demo_a", targets: ["demo_grade"] },
  ];
  const files = draft(rows, "clinical");
  assert.deepEqual(parse(files["disease_classification_choice.yml"])[0].payload.records[0].disease_classification,
    { name: "demo_grade" });
  assert.throws(() => draft([...rows.slice(0, 2), { ...rows[2], targets: ["demo_condition"] }], "clinical"), /verweist/);
});
