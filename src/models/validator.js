import { MODULE_DEFINITIONS, MODULE_MAP, normalizeSelectedModules } from "./module-definitions.js";
import { normalizePackageKind, packageKindIssues } from "./package-kinds.js";
import { createDefaultDocument, createDefaultState, createEmptyRecord } from "./state-factory.js";

export const RECORD_PASSTHROUGH_KEY = "_passthrough";
const SELECT_OPTION_LABELS = {
  boolean: "Ja/Nein",
  condition: "Bedingung",
  exists: "muss vorhanden sein",
  exponential: "Exponentialverteilung",
  findings: "Befunde",
  history: "Anamnese",
  log_normal: "Log-Normalverteilung",
  missing: "muss fehlen",
  normal: "Normalverteilung",
  numeric: "Zahl",
  optional: "optional",
  patient_data: "Patientendaten",
  required: "erforderlich",
  selection: "Auswahl",
  text: "Text",
  uniform: "Gleichverteilung",
  unknown: "nicht festgelegt",
};
const OBJECT_FIELD_TYPES = new Set(["json", "validator-rule", "numeric-distribution-params", "selection-default-options"]);

function clonePlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return JSON.parse(JSON.stringify(value));
}

function normalizeOpaqueFiles(candidateFiles) {
  if (!candidateFiles || typeof candidateFiles !== "object" || Array.isArray(candidateFiles)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(candidateFiles).flatMap(([path, content]) => {
      if (typeof content === "string") {
        return [[path, content]];
      }
      if (
        Array.isArray(content) &&
        content.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)
      ) {
        return [[path, [...content]]];
      }
      return [];
    }),
  );
}

function formatSelectOptions(options) {
  return options.map((option) => SELECT_OPTION_LABELS[option] || option).join(", ");
}

export function pruneEmpty(value) {
  if (Array.isArray(value)) {
    return value
      .map((item) => pruneEmpty(item))
      .filter((item) => item !== undefined && item !== null && !(Array.isArray(item) && item.length === 0));
  }

  if (value && typeof value === "object") {
    const result = {};
    Object.entries(value).forEach(([key, entry]) => {
      const cleaned = pruneEmpty(entry);
      if (cleaned === undefined || cleaned === null || cleaned === "") {
        return;
      }
      if (Array.isArray(cleaned) && !cleaned.length) {
        return;
      }
      if (typeof cleaned === "object" && !Array.isArray(cleaned) && !Object.keys(cleaned).length) {
        return;
      }
      result[key] = cleaned;
    });
    return result;
  }

  return value;
}

export function splitList(value) {
  return String(value || "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function parseNumber(value) {
  if (value === "" || value === null || value === undefined) {
    return "";
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : "";
}

export function parseJsonObject(value) {
  if (value === "" || value === null || value === undefined) {
    return {};
  }

  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value;
  }

  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (_error) {
    return {};
  }
}

export function parseJsonList(value) {
  if (value === "" || value === null || value === undefined) {
    return [];
  }

  if (Array.isArray(value)) {
    return value;
  }

  try {
    const parsed = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed : [];
  } catch (_error) {
    return [];
  }
}

export function normalizeBundle(candidateBundle = {}) {
  const fallbackBundle = createDefaultState().bundle;
  return {
    name: typeof candidateBundle.name === "string" ? candidateBundle.name : fallbackBundle.name,
    description:
      typeof candidateBundle.description === "string" ? candidateBundle.description : fallbackBundle.description,
    version: typeof candidateBundle.version === "string" ? candidateBundle.version : fallbackBundle.version,
    author: typeof candidateBundle.author === "string" ? candidateBundle.author : fallbackBundle.author,
    medical_field:
      typeof candidateBundle.medical_field === "string"
        ? candidateBundle.medical_field
        : typeof candidateBundle.medicalField === "string"
          ? candidateBundle.medicalField
          : fallbackBundle.medical_field,
    // Never fall back to the default kind: drafts without a kind stay unclassified.
    package_kind: normalizePackageKind(candidateBundle.package_kind),
    modules: normalizeSelectedModules(
      Array.isArray(candidateBundle.modules) ? candidateBundle.modules : fallbackBundle.modules,
    ),
  };
}

export function normalizeRecord(moduleDefinition, candidateRecord = {}) {
  const record = createEmptyRecord(moduleDefinition);
  const knownFieldKeys = new Set(moduleDefinition.fields.map((fieldDefinition) => fieldDefinition.key));

  moduleDefinition.fields.forEach((fieldDefinition) => {
    const value = candidateRecord[fieldDefinition.key];
    if (fieldDefinition.type === "tags" || fieldDefinition.type === "reference-tags") {
      record[fieldDefinition.key] = Array.isArray(value) ? value.filter(Boolean) : splitList(value);
      return;
    }

    if (fieldDefinition.type === "number") {
      record[fieldDefinition.key] = parseNumber(value);
      return;
    }

    if (fieldDefinition.type === "boolean") {
      record[fieldDefinition.key] = value === true || value === "true";
      return;
    }

    if (OBJECT_FIELD_TYPES.has(fieldDefinition.type)) {
      record[fieldDefinition.key] = parseJsonObject(value);
      return;
    }

    if (fieldDefinition.type === "json-list") {
      record[fieldDefinition.key] = parseJsonList(value);
      return;
    }

    if (fieldDefinition.type === "select") {
      record[fieldDefinition.key] = fieldDefinition.options.includes(value) ? value : fieldDefinition.options[0];
      return;
    }

    record[fieldDefinition.key] = typeof value === "string" ? value : "";
  });

  const passthrough = {};
  Object.entries(candidateRecord).forEach(([key, value]) => {
    if (knownFieldKeys.has(key) || key === "model" || key === "_documentId" || key === RECORD_PASSTHROUGH_KEY) {
      return;
    }
    passthrough[key] = value;
  });

  if (candidateRecord[RECORD_PASSTHROUGH_KEY] && typeof candidateRecord[RECORD_PASSTHROUGH_KEY] === "object") {
    Object.assign(passthrough, candidateRecord[RECORD_PASSTHROUGH_KEY]);
  }

  if (Object.keys(passthrough).length) {
    record[RECORD_PASSTHROUGH_KEY] = passthrough;
  }

  return record;
}

export function normalizeDocumentName(value) {
  const baseName = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (!baseName) {
    return "";
  }

  return baseName.endsWith(".yaml") ? baseName : `${baseName}.yaml`;
}

export function normalizeDocument(moduleKey, candidateDocument = {}, fallbackIndex = 0) {
  const defaultDocument = createDefaultDocument(moduleKey);
  const normalizedName = normalizeDocumentName(candidateDocument.name || defaultDocument.name) || `document-${fallbackIndex + 1}.yaml`;
  return {
    id: typeof candidateDocument.id === "string" ? candidateDocument.id : defaultDocument.id,
    name: normalizedName,
  };
}

export function normalizeState(candidateState = {}) {
  const fallbackState = createDefaultState();
  const normalizedState = {
    bundle: normalizeBundle(candidateState.bundle),
    sourceRootConfig: clonePlainObject(candidateState.sourceRootConfig),
    sourceModuleConfigs: {},
    opaqueFiles: normalizeOpaqueFiles(candidateState.opaqueFiles),
    documents: {},
    records: {},
  };

  if (
    candidateState.sourceModuleConfigs &&
    typeof candidateState.sourceModuleConfigs === "object" &&
    !Array.isArray(candidateState.sourceModuleConfigs)
  ) {
    Object.entries(candidateState.sourceModuleConfigs).forEach(([moduleKey, config]) => {
      const clonedConfig = clonePlainObject(config);
      if (MODULE_MAP[moduleKey] && clonedConfig) {
        normalizedState.sourceModuleConfigs[moduleKey] = clonedConfig;
      }
    });
  }

  MODULE_DEFINITIONS.forEach((moduleDefinition) => {
    const candidateDocuments = candidateState.documents?.[moduleDefinition.key];
    normalizedState.documents[moduleDefinition.key] = Array.isArray(candidateDocuments) && candidateDocuments.length
      ? candidateDocuments.map((document, index) => normalizeDocument(moduleDefinition.key, document, index))
      : fallbackState.documents[moduleDefinition.key];

    const validDocumentIds = new Set(normalizedState.documents[moduleDefinition.key].map((document) => document.id));
    const defaultDocumentId = normalizedState.documents[moduleDefinition.key][0].id;
    const candidateRecords = candidateState.records?.[moduleDefinition.key];
    normalizedState.records[moduleDefinition.key] = Array.isArray(candidateRecords)
      ? candidateRecords.map((record) => {
          const normalizedRecord = normalizeRecord(moduleDefinition, record);
          normalizedRecord._documentId =
            typeof record?._documentId === "string" && validDocumentIds.has(record._documentId)
              ? record._documentId
              : defaultDocumentId;
          return normalizedRecord;
        })
      : fallbackState.records[moduleDefinition.key];
  });

  return normalizedState;
}

export function validateRecord(moduleDefinition, record) {
  const errors = [];

  moduleDefinition.fields.forEach((fieldDefinition) => {
    const value = record[fieldDefinition.key];

    if (fieldDefinition.required) {
      const isListField = fieldDefinition.type === "tags" || fieldDefinition.type === "reference-tags";
      const isEmptyArray = isListField && (!Array.isArray(value) || !value.length);
      const isEmptyString = !isListField && !String(value || "").trim();
      if (isEmptyArray || isEmptyString) {
        errors.push(`${fieldDefinition.label} ist erforderlich.`);
      }
    }

    if (fieldDefinition.type === "select" && value && !fieldDefinition.options.includes(value)) {
      errors.push(`${fieldDefinition.label} muss einer der folgenden Werte sein: ${formatSelectOptions(fieldDefinition.options)}.`);
    }

    if (
      OBJECT_FIELD_TYPES.has(fieldDefinition.type) &&
      value &&
      (typeof value !== "object" || Array.isArray(value))
    ) {
      const objectLabel = fieldDefinition.type === "json" ? "JSON-Objekt" : "eine strukturierte Eingabe";
      errors.push(`${fieldDefinition.label} muss ${objectLabel} sein.`);
    }

    if (fieldDefinition.type === "json-list" && value && !Array.isArray(value)) {
      errors.push(`${fieldDefinition.label} muss eine JSON-Liste sein.`);
    }
  });

  return errors;
}

export function validateBundle(state) {
  const normalizedState = normalizeState(state);
  const bundleErrors = [];
  const bundleFieldErrors = {};
  const moduleErrors = {};
  let totalErrors = 0;

  if (!normalizedState.bundle.name.trim()) {
    const message = "Paketname ist erforderlich.";
    bundleErrors.push(message);
    bundleFieldErrors.name = [message];
  }

  if (!normalizedState.bundle.version.trim()) {
    const message = "Version ist erforderlich.";
    bundleErrors.push(message);
    bundleFieldErrors.version = [message];
  }

  if (!normalizedState.bundle.medical_field.trim()) {
    const message = "Fachbereich ist erforderlich.";
    bundleErrors.push(message);
    bundleFieldErrors.medical_field = [message];
  }

  const kindIssues = packageKindIssues(normalizedState.bundle);
  if (kindIssues.length) {
    bundleErrors.push(...kindIssues);
    bundleFieldErrors.package_kind = kindIssues;
  }

  normalizedState.bundle.modules.forEach((moduleKey) => {
    const moduleDefinition = MODULE_MAP[moduleKey];
    moduleErrors[moduleKey] = normalizedState.records[moduleKey].map((record) => validateRecord(moduleDefinition, record));
    totalErrors += moduleErrors[moduleKey].reduce((sum, recordErrors) => sum + recordErrors.length, 0);
  });

  totalErrors += bundleErrors.length;

  return {
    bundleErrors,
    bundleFieldErrors,
    moduleErrors,
    totalErrors,
  };
}

/**
 * Flatten a validateBundle() result into navigable issues in editor order:
 * package settings first, then records by selected module and record index.
 * Record issues carry moduleKey/recordIndex so the UI can jump to the record;
 * `editable` is false for generated (hidden) modules that have no record card.
 */
export function listValidationIssues(state, validation) {
  const issues = validation.bundleErrors.map((message) => ({
    scope: "bundle",
    moduleKey: null,
    recordIndex: null,
    editable: true,
    title: "Paket-Einstellungen",
    message,
  }));

  Object.entries(validation.moduleErrors).forEach(([moduleKey, recordErrorLists]) => {
    const moduleDefinition = MODULE_MAP[moduleKey];
    recordErrorLists.forEach((recordErrors, recordIndex) => {
      const record = state.records?.[moduleKey]?.[recordIndex] || {};
      const recordName = String(record.name || "").trim() || `Eintrag ${recordIndex + 1}`;
      recordErrors.forEach((message) => {
        issues.push({
          scope: "record",
          moduleKey,
          recordIndex,
          editable: !moduleDefinition?.hidden,
          title: `${moduleDefinition?.label || moduleKey} / ${recordName}`,
          message,
        });
      });
    });
  });

  return issues;
}
