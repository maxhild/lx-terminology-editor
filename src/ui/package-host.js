import { buildSerializedFileMap } from "../models/config-loader.js";
import { publishPackage } from "../utils/package-host.js";

export function mountPackageHost({ store }) {
  const panel = document.createElement("section");
  panel.className = "panel";
  panel.innerHTML = `<h2>Paket veröffentlichen</h2>
    <p>Veröffentlichte Pakete sind öffentlich zugänglich. Für Änderungen eine neue Version verwenden.</p>
    <form><label>Paketserver <input name="server" type="url" value="https://terminology.endo-reg.net" required></label>
    <label>Upload-Token <input name="token" type="password" autocomplete="off" required></label>
    <button class="secondary-button">Aktuelles Paket veröffentlichen</button></form>
    <p role="status"></p>`;
  document.querySelector(".hero").after(panel);
  const form = panel.querySelector("form");
  const status = panel.querySelector('[role="status"]');
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("button");
    button.disabled = true;
    status.textContent = "Paket wird hochgeladen…";
    try {
      const url = await publishPackage(buildSerializedFileMap(store.getState()), form.elements.server.value, form.elements.token.value);
      const link = document.createElement("a");
      link.href = url; link.textContent = url;
      status.replaceChildren("Veröffentlicht: ", link);
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; form.elements.token.value = ""; }
  });
}
