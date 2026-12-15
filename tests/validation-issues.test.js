import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultState } from "../src/models/state-factory.js";
import { listValidationIssues, validateBundle } from "../src/models/validator.js";

test("valid default state lists no issues", () => {
  const state = createDefaultState();
  const validation = validateBundle(state);
  assert.deepEqual(listValidationIssues(state, validation), []);
});

test("issues are navigable: bundle first, then records with module and index", () => {
  const state = createDefaultState();
  state.bundle.name = "";
  const moduleKey = state.bundle.modules.find((key) => state.records[key]?.length);
  state.records[moduleKey][0].name = "";

  const validation = validateBundle(state);
  const issues = listValidationIssues(state, validation);

  assert.equal(issues.length, validation.totalErrors);
  assert.equal(issues[0].scope, "bundle");
  assert.equal(issues[0].message, "Paketname ist erforderlich.");

  const recordIssue = issues.find((issue) => issue.scope === "record");
  assert.ok(recordIssue, "expected a record issue for the cleared name");
  assert.equal(recordIssue.moduleKey, moduleKey);
  assert.equal(recordIssue.recordIndex, 0);
  assert.equal(recordIssue.editable, true);
  assert.match(recordIssue.title, /Eintrag 1$/);
});
