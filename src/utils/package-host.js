import { exportPackage } from "./package-api.js";

export async function publishPackage(entries, address, token) {
  const server = new URL(address);
  if (server.protocol !== "https:" || server.username || server.password || server.search || server.hash) {
    throw new Error("Bitte eine HTTPS-Serveradresse ohne Zugangsdaten angeben.");
  }
  const body = await exportPackage(entries);
  const response = await fetch(`${server.href.replace(/\/$/, "")}/api/packages`, {
    method: "POST", credentials: "omit", redirect: "error",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/zip" }, body,
  });
  if (!response.ok) throw new Error(`Veröffentlichung fehlgeschlagen (HTTP ${response.status}).`);
  const pkg = await response.json();
  const url = new URL(pkg.url);
  if (url.origin !== server.origin || url.protocol !== "https:" || url.username || url.password ||
      url.search || url.hash || !/\/packages\/[a-f0-9]{64}\.zip$/.test(url.pathname)) {
    throw new Error("Ungültiger Downloadlink.");
  }
  return url.href;
}
