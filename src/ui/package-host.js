import { buildSerializedFileMap } from "../models/config-loader.js";
import { assertPackageKindReady } from "../models/package-kinds.js";
import { publishPackage } from "../utils/package-host.js";

export function mountPackageHost({ store }) {
  const panel = document.createElement("section");
  panel.className = "panel";
  panel.innerHTML = `<h2>Paket veröffentlichen</h2>
    <p>Veröffentlichte Pakete sind öffentlich zugänglich. Für Änderungen eine neue Version verwenden.</p>
    <form><label>Paketserver <input name="server" type="url" value="https://terminology.endo-reg.net" required></label>
    <label>Upload-Token <input name="token" type="password" autocomplete="off" required></label>
    <button class="secondary-button">Aktuelles Paket veröffentlichen</button></form>
    <p role="status"></p>
    <p class="muted">Der gs-02-Paketkanal hat keine Upload-Schnittstelle: Die Veröffentlichung dort ist ein Betreiberschritt.
    Die mit <strong>ZIP zur Veröffentlichung herunterladen</strong> erzeugte ZIP-Datei wird auf gs-02 mit
    <code>lx-package-channel-publish &lt;zip&gt;</code> veröffentlicht.</p>`;
  document.querySelector(".tools").append(panel);
  const form = panel.querySelector("form");
  const status = panel.querySelector('[role="status"]');
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("button");
    button.disabled = true;
    status.textContent = "Paket wird hochgeladen…";
    try {
      assertPackageKindReady(store.getState().bundle);
      const url = await publishPackage(buildSerializedFileMap(store.getState()), form.elements.server.value, form.elements.token.value);
      const link = document.createElement("a");
      link.href = url; link.textContent = url;
      status.replaceChildren("Veröffentlicht: ", link);
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; form.elements.token.value = ""; }
  });
}
