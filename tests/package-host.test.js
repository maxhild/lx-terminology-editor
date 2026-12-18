import assert from "node:assert/strict";
import test from "node:test";
import "../src/vendor/jszip/jszip.min.js";
import { publishPackage } from "../src/utils/package-host.js";

const { JSZip } = globalThis;
const server = "https://terminology.example.org";
const url = `${server}/packages/${"a".repeat(64)}.zip`;

test("publishing produces repeatable ZIP bytes and uses only explicit bearer authentication", async (context) => {
  const requests = [];
  context.mock.method(globalThis, "fetch", async (target, options) => {
    if (target === "/api/packages/export") return new Response(options.body);
    assert.equal(target, `${server}/api/packages`);
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, "Bearer test-only-token");
    requests.push(await options.body.arrayBuffer());
    return Response.json({ url });
  });
  const files = { "config.yaml": "name: sample\nversion: '1.0'\n", "data.yaml": "[]\n" };
  assert.equal(await publishPackage(files, server, "test-only-token"), url);
  await publishPackage(files, server, "test-only-token");
  assert.deepEqual(requests[0], requests[1]);
  const archive = await JSZip.loadAsync(requests[0]);
  assert.equal(await archive.file("config.yaml").async("string"), files["config.yaml"]);
});

test("publishing rejects plaintext servers before sending credentials", async (context) => {
  const fetcher = context.mock.method(globalThis, "fetch");
  await assert.rejects(publishPackage({}, "http://example.org", "test-only-token"), /HTTPS/);
  assert.equal(fetcher.mock.callCount(), 0);
});

test("publishing surfaces version conflicts and rejects foreign download links", async (context) => {
  const fetcher = context.mock.method(globalThis, "fetch", async (target, options) => target === "/api/packages/export"
    ? new Response(options.body) : new Response("", { status: 409 }));
  await assert.rejects(publishPackage({}, server, "test-only-token"), /409/);
  fetcher.mock.mockImplementation(async (target, options) => target === "/api/packages/export"
    ? new Response(options.body) : Response.json({ url: "https://other.example.org/file.zip" }));
  await assert.rejects(publishPackage({}, server, "test-only-token"), /Downloadlink/);
});


test("publishing stops before credentials are sent when core validation fails", async (context) => {
  const fetcher = context.mock.method(globalThis, "fetch", async (target) => {
    assert.equal(target, "/api/packages/export");
    return Response.json({ output: "unknown finding" }, { status: 422 });
  });
  await assert.rejects(publishPackage({}, server, "test-only-token"), /unknown finding/);
  assert.equal(fetcher.mock.callCount(), 1);
});
