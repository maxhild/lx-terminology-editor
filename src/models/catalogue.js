import { draftFiles } from "./config-loader.js";

// Each part is a separate application_data draft. These are authoring choices,
// not declarations that any of these packages are installed.
export const PARTS = {
  host: { title: "Standort", types: ["center", "tag"] },
  annotation: { title: "Annotation", types: ["label_type", "label", "label_set"] },
  clinical: { title: "Klinische Referenzen", types: ["organ", "disease", "disease_classification", "disease_classification_choice"] },
};

export const TYPES = {
  center: { title: "Zentrum", example: "demo_nord", hint: "Schlüssel und Anzeigename gehören direkt zum Zentrum. Den stabilen Standortschlüssel mit dem Zielsystem abstimmen." },
  tag: { title: "Schlagwort", example: "demo_review", hint: "Die Kennung genügt. Später lässt sich dasselbe Schlagwort an mehreren Stellen verwenden." },
  label_type: { title: "Labeltyp", example: "demo_phase", description: true, hint: "Ein Typ fasst ähnliche Labels zusammen. Diesen Schritt nur bei Bedarf ausfüllen." },
  label: { title: "Label", example: "demo_start", description: true, target: "label_type", link: "label_type", optional: true, hint: "Ein Label funktioniert für sich. Einen Typ nur auswählen, wenn mehrere Labels dieselbe Einteilung nutzen." },
  label_set: { title: "Label-Set", example: "demo_ablauf", description: true, target: "label", link: "labels", many: true, hint: "Ein Set gruppiert vorhandene Labels. Mindestens eines auswählen. Bei einer neuen Zusammenstellung die Set-Version erhöhen." },
  organ: { title: "Organ", example: "demo_organ", description: true, hint: "Die Beschreibung gehört direkt zum Organ. Eine weitere Definition ist dafür nicht nötig." },
  disease: { title: "Erkrankung", example: "demo_erkrankung", hint: "Die Kennung reicht für eine einfache Erkrankung ohne Untergruppen und Messwerte. Eine Klassifikation kann später folgen." },
  disease_classification: { title: "Krankheitsklassifikation", example: "demo_stadium", target: "disease", link: "disease", hint: "Die gewählte Erkrankung bestimmt, wofür diese Einteilung gilt. Mehrere Einteilungen können dieselbe Erkrankung nutzen." },
  disease_classification_choice: { title: "Auswahlwert", example: "demo_stadium_a", target: "disease_classification", link: "disease_classification", hint: "Die Klassifikation legt fest, in welcher Auswahlliste dieser Wert erscheint." },
};

function identifier(value) {
  if (typeof value !== "string" || !/^[a-z][a-z0-9_]{0,99}$/.test(value)) {
    throw new Error("Kennungen mit einem Kleinbuchstaben beginnen und nur a–z, Ziffern und _ verwenden (maximal 100 Zeichen).");
  }
  return value;
}

export function buildCatalogue(part, { name, version, rows }, sourceTree = true) {
  identifier(name);
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Paketversion im Format 1.0.0 angeben.");
  if (!rows.length) throw new Error("Zuerst einen Eintrag hinzufügen.");
  const groups = new Map();
  const dependencies = new Set();
  const identities = new Set();
  const owners = new Map();
  const centerKeys = new Set();
  for (const row of rows) {
    if (!PARTS[part].types.includes(row.type)) throw new Error("Eintrag passt nicht zum Teilpaket.");
    const spec = TYPES[row.type];
    const record = { record_type: row.type, name: identifier(row.name) };
    if (spec.description) record.description = row.description?.trim() || null;
    if (row.type === "center") {
      record.center_key = row.centerKey?.trim();
      record.display_name = row.displayName?.trim();
      if (!record.center_key || !record.display_name) throw new Error("Standortschlüssel und Anzeigename angeben.");
      // Same format as lx_dtypes DeploymentSite.center_key.
      if (!/^[a-z0-9][a-z0-9_-]{0,254}$/.test(record.center_key)) {
        throw new Error("Standortschlüssel mit einem Kleinbuchstaben oder einer Ziffer beginnen und nur a–z, Ziffern, _ und - verwenden (maximal 255 Zeichen).");
      }
      if (centerKeys.has(record.center_key)) throw new Error("Dieser Standortschlüssel ist bereits vergeben.");
      centerKeys.add(record.center_key);
    }
    if (row.type === "disease") Object.assign(record, { subcategories: {}, numerical_descriptors: {} });
    if (row.type === "label_set") {
      record.version = Number(row.setVersion);
      if (!Number.isSafeInteger(record.version) || record.version < 1) throw new Error("Die Set-Version muss eine positive ganze Zahl sein.");
    }
    const identity = [row.type, row.name, record.version].join("/");
    if (identities.has(identity)) throw new Error(`„${row.name}“ ist bereits angelegt. Den Eintrag bearbeiten oder darauf verweisen.`);
    identities.add(identity);
    if (spec.target) {
      const targets = row.targets || [];
      if (!spec.optional && !targets.length) throw new Error(`Zuerst „${TYPES[spec.target].title}“ anlegen oder aus einem anderen Paket angeben.`);
      if ((!spec.many && targets.length > 1) || new Set(targets).size !== targets.length) throw new Error("Verweise dürfen nicht mehrfach vorkommen.");
      const links = targets.map((target) => {
        identifier(target);
        const local = rows.some((item) => item.type === spec.target && item.name === target);
        const key = `${spec.target}/${target}`;
        if (row.owner) {
          const owner = identifier(row.owner);
          if (owner === name || local || (owners.has(key) && owners.get(key) !== owner)) {
            throw new Error(`„${target}“ braucht genau ein Ursprungspaket. Lokale Einträge direkt auswählen.`);
          }
          owners.set(key, owner);
          dependencies.add(owner);
        } else if (!local) {
          throw new Error(`„${row.name}“ verweist auf „${target}“. Erst diesen Verweis ändern oder entfernen.`);
        }
        return { name: target };
      });
      record[spec.link] = spec.many ? links : links[0] ?? null;
    }
    if (!groups.has(row.type)) groups.set(row.type, []);
    groups.get(row.type).push(record);
  }
  const documents = {};
  for (const [type, records] of groups) {
    documents[`${type}.yml`] = [{
      model: "reference_catalog", name: `${name}_${type}`, name_de: TYPES[type].title,
      payload: { schema_version: "1.0", records },
    }];
  }
  return draftFiles({
    name, version, package_kind: "application_data", depends_on: [...dependencies],
    data: { files: Object.keys(documents) },
  }, documents, sourceTree);
}
