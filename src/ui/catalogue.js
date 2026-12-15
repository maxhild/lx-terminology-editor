import { PARTS, TYPES, buildCatalogue } from "../models/catalogue.js";
import { createPackageArchive } from "../utils/package-api.js";
import { downloadBundleZip } from "../utils/zip-bundle.js";
import { downloadTextFile } from "../utils/download.js";
import { loadPersistedState, savePersistedState } from "../utils/persistence.js";

export function mountCatalogue() {
  const panel = document.querySelector("#catalogue");
  const find = (selector) => panel.querySelector(selector);
  const part = find("#catalogue-part");
  const name = find("#catalogue-name");
  const version = find("#catalogue-version");
  const form = find("form");
  const fields = form.elements;
  const type = fields.namedItem("type");
  const submit = find("form button");
  const cancel = find('form button[type="button"]');
  const download = find("#catalogue-download");
  const verified = find("#catalogue-verified");
  const result = find("#catalogue-result");
  const status = find("[role=status]");
  const options = find("#catalogue-options");
  let rows = [];
  let editing = -1;
  // Set while stored rows were rejected, so typing never overwrites them.
  let damaged = false;
  const parents = [];
  const key = () => `lx-catalogue-v1-${part.value}`;
  const draft = () => ({ name: name.value.trim(), version: version.value.trim(), rows });

  function message(text, error = false) {
    status.classList.toggle("field-error", error);
    status.textContent = text;
  }

  function showOrigin() {
    const external = fields.external.checked;
    options.hidden = external;
    find("#catalogue-external").hidden = !external;
    fields.owner.required = fields.externalNames.required = external;
  }

  function showType(row = {}) {
    const spec = TYPES[type.value];
    find("#catalogue-hint").textContent = spec.hint;
    fields.identifier.placeholder = spec.example;
    fields.identifier.value = row.name || "";
    for (const field of ["centerKey", "displayName", "description", "setVersion"]) {
      const visible = field === "description" ? spec.description : field === "setVersion" ? spec.many : type.value === "center";
      fields[field].parentElement.hidden = !visible;
      fields[field].required = Boolean(visible && field !== "description");
      fields[field].value = row[field] || (field === "setVersion" ? "1" : "");
    }
    fields.external.checked = Boolean(row.owner);
    fields.owner.value = row.owner || "";
    fields.externalNames.value = row.owner ? row.targets.join(", ") : "";
    showOrigin();
    find("fieldset").hidden = !spec.target;
    options.replaceChildren();
    if (!spec.target) return;
    const target = TYPES[spec.target];
    find("legend").textContent = `Verweis auf ${target.title} (${spec.optional ? "optional" : "erforderlich"})`;
    fields.externalNames.placeholder = spec.many ? "Mehrere Kennungen mit Komma trennen" : target.example;
    const local = rows.filter((item) => item.type === spec.target);
    if (!local.length) options.textContent = "Noch kein passender Eintrag vorhanden. ";
    const create = document.createElement("button");
    create.type = "button";
    create.className = "ghost-button";
    create.textContent = `+ ${target.title} anlegen`;
    create.addEventListener("click", () => {
      parents.push({ row: readRow(), editing });
      type.value = spec.target;
      begin();
      refresh();
      fields.identifier.focus();
    });
    options.append(create);
    for (const value of [...(spec.optional ? [""] : []), ...local.map((item) => item.name)]) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = spec.many ? "checkbox" : "radio";
      input.name = "target";
      input.value = value;
      input.checked = value ? !row.owner && Boolean(row.targets?.includes(value)) : !row.targets?.length;
      label.append(input, " ", value || "Ohne Verweis");
      options.append(label);
    }
  }

  function begin(index = -1, row = rows[index]) {
    editing = index;
    if (row) type.value = row.type;
    type.disabled = part.disabled = editing >= 0 || parents.length > 0;
    cancel.hidden = !type.disabled;
    submit.textContent = parents.length ? `Hinzufügen und zurück zu „${TYPES[parents.at(-1).row.type].title}“`
      : editing >= 0 ? "Änderungen speichern" : "Eintrag hinzufügen";
    showType(row);
    message("");
  }

  function resume(created) {
    const parent = parents.pop();
    if (parent) {
      if (created) {
        const { row } = parent;
        row.targets = TYPES[row.type].many ? [...row.targets, created] : [created];
      }
      begin(parent.editing, parent.row);
      fields.identifier.focus();
    } else begin();
    refresh();
  }

  function refresh() {
    result.textContent = "";
    verified.disabled = true;
    const list = find("#catalogue-rows");
    list.textContent = rows.length ? "" : "Noch keine Einträge. Beginnen Sie links mit einer Kennung.";
    rows.forEach((row, i) => {
      const line = document.createElement("div");
      const text = document.createElement("span");
      text.textContent = `${TYPES[row.type].title} · ${row.name}` +
        (row.setVersion ? ` (v${row.setVersion})` : "") +
        (row.targets?.length ? ` → ${row.targets.join(", ")}` : "");
      line.append(text);
      for (const [label, action] of [["Bearbeiten", () => { begin(i); refresh(); fields.identifier.focus(); }],
        ["Entfernen", () => commit(rows.filter((_, n) => n !== i))]]) {
        const button = document.createElement("button");
        button.className = "ghost-button";
        button.textContent = label;
        button.disabled = type.disabled;
        button.addEventListener("click", action);
        line.append(button);
      }
      list.append(line);
    });
    const owners = [...new Set(rows.map((row) => row.owner).filter(Boolean))];
    find("#catalogue-dependencies").textContent = owners.length
      ? `Zusätzlich benötigt: ${owners.join(", ")}. Diese Einträge werden beim Laden aufgelöst.`
      : "Alle Definitionen liegen im eigenen Paket. Weitere Pakete sind nicht nötig.";
    const preview = find("pre");
    download.disabled = true;
    preview.textContent = "";
    find("#catalogue-command").textContent = "";
    if (!rows.length) return;
    try {
      const files = buildCatalogue(part.value, draft());
      preview.textContent = Object.entries(files).map(([path, text]) => `# ${path}\n${text}`).join("\n");
      find("#catalogue-command").textContent = `lx-dtypes-package check reference_data/${draft().name}` +
        owners.map((owner) => ` --input-dir /pfad/zu/${owner}`).join("");
      download.disabled = type.disabled;
      verified.disabled = type.disabled || owners.length > 0;
      if (owners.length) result.textContent = "Diese Quellen mit den angegebenen Abhängigkeiten lokal prüfen.";
    } catch (error) {
      message(error.message, true);
    }
  }

  function commit(next) {
    try {
      if (next.length) buildCatalogue(part.value, { ...draft(), rows: next });
      rows = next;
      damaged = false;
      savePersistedState(key(), draft());
      resume(next.at(-1)?.name);
      message("Entwurf aktualisiert.");
    } catch (error) {
      message(error.message, true);
    }
  }

  function load() {
    const saved = loadPersistedState(key());
    name.value = saved?.name ?? `mein_${part.value}`;
    version.value = saved?.version ?? "1.0.0";
    rows = Array.isArray(saved?.rows) ? saved.rows : [];
    damaged = !rows.every((row) => PARTS[part.value].types.includes(row?.type));
    if (damaged) rows = [];
    type.replaceChildren(...PARTS[part.value].types.map((id) => new Option(TYPES[id].title, id)));
    begin();
    refresh();
    if (damaged) message("Lokaler Entwurf ist beschädigt. Bitte die gespeicherten Daten prüfen.", true);
  }

  function readRow() {
    const row = { type: type.value, name: fields.identifier.value.trim() };
    for (const field of ["centerKey", "displayName", "description", "setVersion"]) {
      if (!fields[field].parentElement.hidden) row[field] = fields[field].value;
    }
    if (TYPES[row.type].target) {
      if (fields.external.checked) {
        row.owner = fields.owner.value.trim();
        row.targets = fields.externalNames.value.split(",").map((value) => value.trim());
      } else {
        row.targets = new FormData(form).getAll("target").filter(Boolean);
      }
    }
    return row;
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const row = readRow();
    if (fields.external.checked && !row.owner) return message("Ursprungspaket angeben.", true);
    const next = [...rows];
    next[editing < 0 ? rows.length : editing] = row;
    commit(next);
  });
  part.addEventListener("change", load);
  type.addEventListener("change", () => begin());
  fields.external.addEventListener("change", showOrigin);
  cancel.addEventListener("click", () => resume());
  for (const input of [name, version]) input.addEventListener("input", () => {
    if (damaged) return refresh();
    savePersistedState(key(), draft());
    message("");
    refresh();
  });
  for (const button of [download, verified]) button.addEventListener("click", async () => {
    const data = draft();
    const filename = `${data.name}-${data.version}`;
    const source = button === download;
    try {
      const files = buildCatalogue(part.value, data, source);
      if (source) {
        downloadTextFile(`${filename}-quellen.zip`, await createPackageArchive(files), "application/zip");
        result.textContent = "Quellordner heruntergeladen. Die Prüfung mit lx-dtypes steht noch aus.";
      } else {
        result.textContent = "Paket wird geprüft …";
        await downloadBundleZip(files, `${filename}.zip`);
        result.textContent = `${filename} wurde geprüft und heruntergeladen.`;
      }
    } catch (error) {
      result.textContent = `Download fehlgeschlagen. ${error.message} Sie können den Quellordner lokal prüfen.`;
    }
  });
  for (const [id, spec] of Object.entries(PARTS)) part.add(new Option(spec.title, id));
  load();
}
