import {
  describeLegacyKindInference,
  describeLegacyKindInferenceFailure,
  isPackageKind,
} from "../models/package-kinds.js";

// The Python host delegates package validation and archive handling to lx-dtypes.
export async function requestPackage(action, archive) {
  const response = await fetch(`/api/packages/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/zip" },
    body: archive,
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => ({}));
    throw new Error(failure.output || `Paketprüfung fehlgeschlagen (HTTP ${response.status}).`);
  }
  return action === "export" ? response.blob() : response.json();
}

export async function createPackageArchive(entries) {
  const zip = new globalThis.JSZip();
  Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)).forEach(([path, content]) => {
    zip.file(path, content, { date: new Date("1980-01-01T00:00:00Z") });
  });
  return zip.generateAsync({ type: "blob" });
}

export async function exportPackage(entries) {
  return requestPackage("export", await createPackageArchive(entries));
}

export async function validatePackage(entries) {
  return requestPackage("validate", await createPackageArchive(entries));
}

// Asks the Python server (lx_dtypes.infer_legacy_package_kind) for the kind of
// a package without one. `source` is either the opened ZIP or the draft's
// serialized file map.
export async function requestLegacyPackageKind(source) {
  const archive = source instanceof Blob || source instanceof ArrayBuffer || ArrayBuffer.isView(source)
    ? source
    : await createPackageArchive(source);
  return requestPackage("infer-kind", archive);
}

// Applies the server's answer only while the draft is still unclassified, so
// a kind chosen by the user in the meantime is never overwritten. Returns the
// notice to show; failures keep the package unclassified. Only the latest
// migration of a store may apply: an older one ran on a package that has
// since been replaced, possibly by one with the same name and version.
const latestMigration = new WeakMap();

// The analyzed draft's contents, ignoring the kind the migration may set.
function draftContents(state) {
  const { package_kind: _kind, ...bundle } = state.bundle;
  return JSON.stringify({ ...state, bundle });
}

export async function migrateLegacyPackageKind(store, source, request = requestLegacyPackageKind) {
  const { bundle } = store.getState();
  if (isPackageKind(bundle.package_kind)) {
    return null;
  }
  const token = {};
  latestMigration.set(store, token);
  const analyzed = draftContents(store.getState());
  let outcome;
  try {
    outcome = describeLegacyKindInference(await request(source));
  } catch (error) {
    outcome = describeLegacyKindInferenceFailure(error);
  }
  const current = store.getState();
  // The draft changed or the user chose a kind meanwhile: show nothing.
  if (latestMigration.get(store) !== token
    || draftContents(current) !== analyzed
    || isPackageKind(current.bundle.package_kind)) {
    return null;
  }
  if (outcome.packageKind) {
    store.setBundleField("package_kind", outcome.packageKind);
  }
  return outcome.notice;
}
