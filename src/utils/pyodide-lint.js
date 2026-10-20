// Compatibility entry point; all package validation now uses the core host API.
export { validatePackage as runPyodideLint } from "./package-api.js";
