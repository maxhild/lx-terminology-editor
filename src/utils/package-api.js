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
