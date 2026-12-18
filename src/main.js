import { mountCatalogue } from "./ui/catalogue.js";
import { createDefaultState } from "./models/state-factory.js";
import { normalizeState } from "./models/validator.js";
import { createStore } from "./store.js";
import { mountApp } from "./ui/app-ui.js";
import { mountPackageHost } from "./ui/package-host.js";
import { loadPersistedState, savePersistedState } from "./utils/persistence.js";
import { readSharedState } from "./utils/url-hash.js";

const STORAGE_KEY = "lx-terminology-editor-state";

const initialState = normalizeState(readSharedState() || loadPersistedState(STORAGE_KEY) || createDefaultState());
const store = createStore(initialState);
window.__lxTerminologyStore = store;

store.subscribe((state) => {
  savePersistedState(STORAGE_KEY, state);
});

mountApp({ store });
if (location.hostname.endsWith(".github.io")) {
  document.querySelector("#pages-note").hidden = false;
  document.querySelectorAll(".server-only").forEach(element => element.hidden = true);
} else {
  mountPackageHost({ store });
}

mountCatalogue();
