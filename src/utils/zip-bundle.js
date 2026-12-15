import { exportPackage } from "./package-api.js";
import { parse } from "../vendor/yaml/index.js";
import { MODULE_MAP, normalizeSelectedModules } from "../models/module-definitions.js";
import { PACKAGE_MANIFEST_PATH, readImportedPackageKind } from "../models/package-kinds.js";
import { normalizeDocumentName } from "../models/validator.js";

const REPORT_TEMPLATE_VALIDATOR_FIELDS = [
  "examination_validators",
  "findings_validators",
  "classification_validators",
  "intervention_validators",
  "unit_validators",
];

function getZipRuntime() {
  const zipRuntime = globalThis.JSZip;
  if (!zipRuntime) {
    throw new Error("JSZip ist nicht geladen.");
  }
  return zipRuntime;
}

function createDocumentId(moduleKey, index) {
  return `${moduleKey}-import-${index + 1}`;
}

function normalizeIdentity(value, fallback) {
  return (
    String(value || "")
      .trim()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9._-]+/gi, "_")
      .replace(/^[_-]+|[_-]+$/g, "") || fallback
  );
}

function listValue(value) {
  if (!value) {
    return [];
  }
  return Array.isArray(value) ? value.filter(Boolean) : [value].filter(Boolean);
}

function getGeneratedReportSectionName(reportTemplate) {
  return `${normalizeIdentity(reportTemplate?.name, "bericht")}_befunde`;
}

function findingNameFromReportSectionEntry(entry) {
  if (typeof entry === "string") {
    return entry;
  }
  if (entry && typeof entry === "object" && typeof entry.finding === "string") {
    return entry.finding;
  }
  return "";
}

function hydrateReportTemplateFindings(state) {
  const reportTemplates = state.records.lx_report_templates || [];
  const reportSections = state.records.lx_report_template_sections || [];
  if (!reportTemplates.length || !reportSections.length) {
    return;
  }

  const sectionsByName = new Map(reportSections.map((section) => [section.name, section]));
  reportTemplates.forEach((template) => {
    const generatedSectionName = getGeneratedReportSectionName(template);
    const sectionNames = listValue(template.report_sections).filter((sectionName) => sectionName === generatedSectionName);
    const reportFindings = sectionNames.flatMap((sectionName) =>
      listValue(sectionsByName.get(sectionName)?.findings)
        .map(findingNameFromReportSectionEntry)
        .filter(Boolean),
    );
    if (reportFindings.length) {
      template.report_findings = [...new Set([...(template.report_findings || []), ...reportFindings])];
    }
  });
}

function expandReportTemplateEditorFields(moduleKey, record) {
  if (moduleKey !== "lx_report_templates") {
    return record;
  }

  const validators =
    record.validators && typeof record.validators === "object" && !Array.isArray(record.validators) ? record.validators : null;
  if (!validators) {
    return record;
  }

  const expandedRecord = { ...record };
  REPORT_TEMPLATE_VALIDATOR_FIELDS.forEach((fieldName) => {
    expandedRecord[fieldName] = listValue(validators[fieldName]);
  });
  delete expandedRecord.validators;
  return expandedRecord;
}

export async function downloadBundleZip(entries, filename = "terminologiepaket.zip") {
  const blob = await exportPackage(entries);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function importBundleZip(file) {
  if (!file) {
    throw new Error("Keine ZIP-Datei ausgewählt.");
  }

  const JSZip = getZipRuntime();
  const zip = await JSZip.loadAsync(file);
  const fileMap = {};

  await Promise.all(
    Object.values(zip.files).map(async (entry) => {
      if (entry.dir) {
        return;
      }
      fileMap[entry.name] = await entry.async("uint8array");
    }),
  );

  const normalizedFileMap = normalizeZipRoot(fileMap);

  if (!normalizedFileMap["config.yaml"]) {
    throw new Error("Die ZIP-Datei enthält keine Basis-config.yaml.");
  }

  const rootConfig = parseYamlFile(decodeYamlFile(normalizedFileMap["config.yaml"], "config.yaml"), "config.yaml");
  if (!rootConfig || typeof rootConfig !== "object" || Array.isArray(rootConfig)) {
    throw new Error("Die Basis-config.yaml muss ein YAML-Objekt sein.");
  }
  assertNoEditableRootData(rootConfig);
  const manifestBytes = normalizedFileMap[PACKAGE_MANIFEST_PATH];
  const packageKind = readImportedPackageKind(
    rootConfig,
    manifestBytes === undefined ? undefined : decodeYamlFile(manifestBytes, PACKAGE_MANIFEST_PATH),
  );

  const declaredModules = Array.isArray(rootConfig.modules) ? rootConfig.modules : [];
  const moduleKeys = declaredModules.filter((moduleKey) => MODULE_MAP[moduleKey]);
  const normalizedModuleKeys = normalizeSelectedModules(moduleKeys);
  const missingDependencies = normalizedModuleKeys.filter((moduleKey) => !moduleKeys.includes(moduleKey));
  if (missingDependencies.length) {
    throw new Error(
      `Das Paket enthält nicht alle vom Editor benötigten Modulabhängigkeiten: ${missingDependencies.join(", ")}.`,
    );
  }

  const state = {
    bundle: {
      name: typeof rootConfig?.name === "string" ? rootConfig.name : "",
      description: typeof rootConfig?.description === "string" ? rootConfig.description : "",
      version: typeof rootConfig?.version === "string" ? rootConfig.version : "",
      author:
        typeof rootConfig?.author === "string"
          ? rootConfig.author
          : "",
      medical_field: typeof rootConfig?.medical_field === "string" ? rootConfig.medical_field : "",
      // Legacy ZIPs without a declared kind stay unclassified until the user chooses one.
      package_kind: packageKind,
      modules: moduleKeys,
    },
    sourceRootConfig: rootConfig,
    sourceModuleConfigs: {},
    opaqueFiles: {},
    documents: {},
    records: {},
  };
  // lx-package.json is regenerated from config.yaml on export.
  const managedPaths = new Set(["config.yaml", PACKAGE_MANIFEST_PATH]);

  Object.keys(MODULE_MAP).forEach((moduleKey) => {
    state.documents[moduleKey] = [];
    state.records[moduleKey] = [];
  });

  moduleKeys.forEach((moduleKey) => {
    const moduleDefinition = MODULE_MAP[moduleKey];
    const dataPrefix = `${moduleKey}/data/`;
    const configPath = `${moduleKey}/config.yaml`;
    const configBytes = normalizedFileMap[configPath];
    if (!configBytes) {
      throw new Error(`Das ausgewählte Modul '${moduleKey}' enthält keine config.yaml.`);
    }
    const moduleConfig = parseYamlFile(decodeYamlFile(configBytes, configPath), configPath);
    if (!moduleConfig || typeof moduleConfig !== "object" || Array.isArray(moduleConfig)) {
      throw new Error(`${configPath} muss ein YAML-Objekt sein.`);
    }
    if (moduleConfig.name !== moduleKey) {
      throw new Error(`${configPath} deklariert '${moduleConfig.name || ""}' statt '${moduleKey}'.`);
    }
    state.sourceModuleConfigs[moduleKey] = moduleConfig;
    managedPaths.add(configPath);

    const dataPaths = discoverEditableDataPaths(moduleKey, moduleConfig, normalizedFileMap);

    if (!dataPaths.length) {
      const fallbackId = createDocumentId(moduleKey, 0);
      state.documents[moduleKey].push({ id: fallbackId, name: "custom.yaml" });
      return;
    }

    dataPaths.forEach((path, index) => {
      managedPaths.add(path);
      const fileName = path.slice(dataPrefix.length);
      const normalizedName = normalizeDocumentName(fileName) || `document-${index + 1}.yaml`;
      const documentId = createDocumentId(moduleKey, index);
      state.documents[moduleKey].push({ id: documentId, name: normalizedName });

      const parsedEntries = parseYamlFile(decodeYamlFile(normalizedFileMap[path], path), path);
      if (!Array.isArray(parsedEntries)) {
        throw new Error(`${path} muss eine YAML-Liste sein.`);
      }

      parsedEntries.forEach((entry, recordIndex) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
          throw new Error(`${path} enthält einen ungültigen Eintrag an Position ${recordIndex + 1}.`);
        }

        const { model, _documentId, ...record } = entry;
        if (typeof model === "string" && model !== moduleDefinition.model) {
          throw new Error(`${path} enthält Modell '${model}', erwartet '${moduleDefinition.model}'.`);
        }

        state.records[moduleKey].push({
          ...expandReportTemplateEditorFields(moduleKey, record),
          _documentId: documentId,
        });
      });
    });
  });

  hydrateReportTemplateFindings(state);

  Object.entries(normalizedFileMap).forEach(([path, bytes]) => {
    if (managedPaths.has(path)) {
      return;
    }
    state.opaqueFiles[path] = isYamlPath(path) ? decodeYamlFile(bytes, path) : Array.from(bytes);
  });

  return state;
}

function assertNoEditableRootData(rootConfig) {
  const data = rootConfig.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return;
  }
  const configuredFiles = Array.isArray(data.files) ? data.files.filter(Boolean) : [];
  const configuredDirs = Array.isArray(data.dirs) ? data.dirs.filter(Boolean) : [];
  if (configuredFiles.length || configuredDirs.length) {
    throw new Error(
      "Dieses Paket speichert Datensätze direkt im Root-Modul. Dieses Layout kann der Editor nicht verlustfrei bearbeiten.",
    );
  }
}

function normalizeRelativePath(value, label) {
  const normalized = String(value || "").replaceAll("\\", "/");
  const parts = normalized.split("/").filter((part) => part && part !== ".");
  if (!parts.length || normalized.startsWith("/") || parts.includes("..")) {
    throw new Error(`${label} enthält einen unsicheren relativen Pfad: ${value}`);
  }
  return parts.join("/");
}

function isYamlPath(path) {
  return path.endsWith(".yaml") || path.endsWith(".yml");
}

function discoverEditableDataPaths(moduleKey, moduleConfig, fileMap) {
  const data = moduleConfig.data;
  if (typeof data !== "object" || Array.isArray(data)) {
    throw new Error(`${moduleKey}/config.yaml muss unter 'data' das editierbare Verzeichnis ./data konfigurieren.`);
  }

  const paths = new Set();
  const configuredFiles = Array.isArray(data.files) ? data.files : [];
  if (configuredFiles.length) {
    throw new Error(
      `${moduleKey}/config.yaml verwendet einzelne data.files. Der Editor unterstützt für editierbare Module nur data.dirs: [./data].`,
    );
  }

  const configuredDirs = Array.isArray(data.dirs) ? data.dirs : [];
  const normalizedDirs = configuredDirs.map((relativeDir) =>
    normalizeRelativePath(relativeDir, `${moduleKey}/config.yaml`),
  );
  if (normalizedDirs.length !== 1 || normalizedDirs[0] !== "data") {
    throw new Error(
      `${moduleKey}/config.yaml verwendet nicht editierbare Datenverzeichnisse. Unterstützt wird nur data.dirs: [./data].`,
    );
  }
  const prefix = `${moduleKey}/data/`;
  Object.keys(fileMap)
    .filter((path) => path.startsWith(prefix) && isYamlPath(path))
    .forEach((path) => paths.add(path));
  return [...paths].sort();
}

function decodeYamlFile(bytes, path) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (_error) {
    throw new Error(`${path} muss UTF-8-kodiert sein.`);
  }
}

function parseYamlFile(source, path) {
  try {
    return parse(source);
  } catch (error) {
    throw new Error(`Konnte ${path} nicht lesen. Bitte die YAML-Syntax prüfen.`);
  }
}

function normalizeZipRoot(fileMap) {
  if (fileMap["config.yaml"]) {
    return fileMap;
  }

  const paths = Object.keys(fileMap);
  if (!paths.length) {
    return fileMap;
  }

  const rootSegment = paths[0].split("/")[0];
  if (!rootSegment || !paths.every((path) => path.startsWith(`${rootSegment}/`))) {
    return fileMap;
  }

  const normalizedEntries = Object.fromEntries(
    Object.entries(fileMap).map(([path, content]) => [path.slice(rootSegment.length + 1), content]),
  );

  return normalizedEntries["config.yaml"] ? normalizedEntries : fileMap;
}
