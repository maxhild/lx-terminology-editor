import { MODULE_DEFINITIONS, MODULE_MAP } from "./module-definitions.js";

// Package kinds of the shared contract "lx-package/1". lx_dtypes owns the
// canonical contract (KnowledgeBaseConfig.package_kind and the lx-package.json
// model); the editor only offers the closed value set and never validates the
// knowledge-base content itself.
export const PACKAGE_KINDS = ["terminology", "report_templates", "study", "application_data"];
export const PACKAGE_MANIFEST_PATH = "lx-package.json";
export const PACKAGE_MANIFEST_SCHEMA = "lx-package/1";

export const PACKAGE_KIND_LABELS = {
  terminology: "Terminologie",
  report_templates: "Berichtsvorlagen",
  study: "Studie",
  application_data: "Anwendungsdaten",
};
export const UNCLASSIFIED_PACKAGE_KIND_LABEL = "nicht klassifiziert";

// Editor modules that only belong to report template packages. Validator
// modules are not listed: shipped terminology packages (coloreg_terminology)
// also carry validators, so the editor does not restrict them by kind.
const REPORT_TEMPLATE_MODULE_KEYS = new Set(["lx_report_templates", "lx_report_template_sections"]);

const ALLOWED_MODULE_KEYS = {
  terminology: MODULE_DEFINITIONS.map((definition) => definition.key).filter(
    (moduleKey) => !REPORT_TEMPLATE_MODULE_KEYS.has(moduleKey),
  ),
  // The editor models report templates inside one package together with the
  // terminology modules they reference.
  report_templates: MODULE_DEFINITIONS.map((definition) => definition.key),
  // The editor has no module types for study or application data packages.
  study: [],
  application_data: [],
};

export function isPackageKind(value) {
  return PACKAGE_KINDS.includes(value);
}

export function normalizePackageKind(value) {
  return isPackageKind(value) ? value : null;
}

export function packageKindLabel(kind) {
  return PACKAGE_KIND_LABELS[kind] || UNCLASSIFIED_PACKAGE_KIND_LABEL;
}

export function allowedModuleKeys(kind) {
  return isPackageKind(kind) ? [...ALLOWED_MODULE_KEYS[kind]] : MODULE_DEFINITIONS.map((definition) => definition.key);
}

export function isModuleAllowedForKind(kind, moduleKey) {
  return allowedModuleKeys(kind).includes(moduleKey);
}

export function disallowedSelectedModules(bundle) {
  if (!isPackageKind(bundle?.package_kind)) {
    return [];
  }
  return (bundle.modules || []).filter((moduleKey) => !isModuleAllowedForKind(bundle.package_kind, moduleKey));
}

export function packageKindIssues(bundle) {
  if (!isPackageKind(bundle?.package_kind)) {
    return [
      `Paketart ist erforderlich (aktuell: ${UNCLASSIFIED_PACKAGE_KIND_LABEL}). Bitte Terminologie, Berichtsvorlagen, Studie oder Anwendungsdaten wählen.`,
    ];
  }
  const disallowed = disallowedSelectedModules(bundle);
  if (!disallowed.length) {
    return [];
  }
  const labels = disallowed.map((moduleKey) => MODULE_MAP[moduleKey]?.label || moduleKey);
  return [
    `Die Paketart „${packageKindLabel(bundle.package_kind)}“ enthält diese Editor-Module nicht: ${labels.join(", ")}. Module abwählen oder eine passende Paketart wählen.`,
  ];
}

// ZIP export and publication require a declared kind so that config.yaml and
// lx-package.json can be written consistently.
export function assertPackageKindReady(bundle) {
  const issues = packageKindIssues(bundle);
  if (issues.length) {
    throw new Error(issues.join(" "));
  }
}

export function buildPackageManifest(rootConfig) {
  if (!isPackageKind(rootConfig?.package_kind)) {
    return null;
  }
  return {
    schema: PACKAGE_MANIFEST_SCHEMA,
    name: String(rootConfig.name),
    version: String(rootConfig.version),
    package_kind: rootConfig.package_kind,
  };
}

export function serializePackageManifest(manifest) {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

// Reads the root package kind of an opened ZIP. A ZIP without a declared kind
// stays unclassified; the editor never assigns one on import. When the ZIP
// carries lx-package.json it must agree with config.yaml. The Python server
// performs the canonical check through lx_dtypes before this runs.
export function readImportedPackageKind(rootConfig, manifestText) {
  const declared = rootConfig?.package_kind;
  if (declared !== undefined && declared !== null && !isPackageKind(declared)) {
    throw new Error(`Die Basis-config.yaml deklariert eine ungültige Paketart: ${String(declared)}.`);
  }
  const kind = declared ?? null;
  if (manifestText === undefined) {
    return kind;
  }

  let manifest;
  try {
    manifest = JSON.parse(manifestText);
  } catch (_error) {
    throw new Error(`${PACKAGE_MANIFEST_PATH} ist kein gültiges JSON.`);
  }
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest) || manifest.schema !== PACKAGE_MANIFEST_SCHEMA) {
    throw new Error(`${PACKAGE_MANIFEST_PATH} entspricht nicht dem Schema ${PACKAGE_MANIFEST_SCHEMA}.`);
  }
  const mismatches = [
    ["name", rootConfig?.name],
    ["version", rootConfig?.version],
    ["package_kind", kind],
  ].filter(([key, configValue]) => String(manifest[key] ?? "") !== String(configValue ?? ""));
  if (mismatches.length) {
    throw new Error(
      `${PACKAGE_MANIFEST_PATH} stimmt nicht mit der Basis-config.yaml überein (${mismatches.map(([key]) => key).join(", ")}).`,
    );
  }
  return kind;
}

// Turns the Python server's legacy-kind answer into the kind to apply and a
// visible German notice. The rule itself lives in lx_dtypes
// (infer_legacy_package_kind); the browser never infers a kind.
function asSentence(value, fallback) {
  const text = String(value || "").trim() || fallback;
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

export function describeLegacyKindInference(result) {
  const reason = asSentence(result?.reason, "keine Begründung angegeben");
  if (!result || result.available === false) {
    return {
      packageKind: null,
      notice: `Automatische Erkennung der Paketart nicht verfügbar: ${reason} Paket bleibt ${UNCLASSIFIED_PACKAGE_KIND_LABEL} – bitte wählen.`,
    };
  }
  if (result.package_kind === null || result.package_kind === undefined) {
    return {
      packageKind: null,
      notice: `Paketart nicht eindeutig erkennbar: ${reason} Paket bleibt ${UNCLASSIFIED_PACKAGE_KIND_LABEL} – bitte wählen.`,
    };
  }
  if (!isPackageKind(result.package_kind)) {
    return {
      packageKind: null,
      notice: `Der Server meldet eine unbekannte Paketart (${String(result.package_kind)}). Paket bleibt ${UNCLASSIFIED_PACKAGE_KIND_LABEL} – bitte wählen.`,
    };
  }
  return {
    packageKind: result.package_kind,
    notice: `Paketart automatisch als ${packageKindLabel(result.package_kind)} erkannt: ${reason} Die Paketart kann hier geändert werden.`,
  };
}

export function describeLegacyKindInferenceFailure(error) {
  return {
    packageKind: null,
    notice: `Automatische Erkennung der Paketart fehlgeschlagen: ${asSentence(error?.message || error, "unbekannter Fehler")} Paket bleibt ${UNCLASSIFIED_PACKAGE_KIND_LABEL} – bitte wählen.`,
  };
}
