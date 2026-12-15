# LX Terminology Editor

A static frontend for creating, merging, and sharing LX-compatible terminology
packages in YAML format.

## Structure

- `src/models/`: module definitions, configuration generation, normalization,
  and validation
- `src/utils/`: YAML output, ZIP import/export, merging, share links, and local
  persistence
- `src/store.js`: central working state and change notifications
- `src/ui/`: user interface and interactions
- `lx_terminology_editor/`: package CLI using the canonical `lx-dtypes` API
- `src/main.js`: browser entry point

## Start

Run the Python package server for canonical package validation and ZIP operations:

```bash
uv sync
uv run python server.py
```

Then open `http://localhost:4173`.

Local editing needs no credentials; publishing to the package host requires an
upload token. The editor opens, merges, and creates ZIP files in the
browser, with ZIP validation and export delegated to `lx_dtypes.packages` on the
Python server. Exported ZIP files use the editor-supported `lx-data-models` knowledge
base layout and can be registered through the terminology import in
`lx-annotate`. Package validation uses the installed `lx-dtypes` knowledge-base graph validator;
there is no separate browser rule registry.

## Publish

The **Paket veröffentlichen** panel sends the current bundle to the LuxNix
terminology host over HTTPS using an upload token. It returns a public,
content-addressed ZIP link. The token is cleared after the request and is never
saved in editor state. Published name/version identities are immutable; increase
the version before publishing changed content. The host's canonical operations
contract is `luxnix/docs/guides/lx-terminology.yml`.

The ZIP produced by **ZIP zur Veröffentlichung herunterladen** can also be
uploaded using the host's web page or imported directly into LX-Annotate.

The supported flow is:

1. Edit the package name, version, and modules.
2. Run **Paket prüfen** and resolve its findings.
3. Select **ZIP zur Veröffentlichung herunterladen**.
4. Publish the ZIP to the terminology host and paste its download link into
   ReportingShell's public package link control, or import the local ZIP in
   `lx-annotate` under *More settings and import* or *Settings -> Terminology*.

`lx-annotate` sends the file to
`POST /dtypes-api/terminology/bundles/import`. The server validates the complete
package, registers the exact package-name/version identity, and activates a
successful import. Hosting makes the ZIP publicly downloadable; application
import performs full domain validation and makes it available for reporting.

A URL created by **Freigabelink kopieren** only shares the current editor state. It
does not publish or register a knowledge base.

## Editable layout boundary

The editor is a structured authoring tool for its eight native terminology
modules; it is not a lossless editor for arbitrary `lx-dtypes` bundles. ZIP
import accepts an editable package only when:

- the root `config.yaml` has no non-empty `data.files` or `data.dirs`;
- each editable child module has its own `<module>/config.yaml`;
- the child config `name` matches the module directory;
- each child uses exactly `data.dirs: [./data]` and no `data.files`;
- its data YAML contains arrays of records compatible with that module model;
- every referenced editable dependency is present in the ZIP.

Root-data bundles and layouts that cannot be represented without semantic loss
are rejected explicitly. Files outside the editor's structured models may be
retained as opaque ZIP content, but the editor does not claim that it can
inspect or safely rewrite them. The editor server validates the full package before ZIP import, export, or
publication; `lx-annotate` validates again at its registration boundary.

## Current scope

- Edits package metadata, including medical field and author, plus eight
  terminology modules:
  - `lx_examinations`
  - `lx_findings`
  - `lx_indications`
  - `lx_interventions`
  - `lx_classifications`
  - `lx_classification_choices`
  - `lx_units`
  - `lx_descriptors`
- Generates:
  - a root `config.yaml`
  - one `config.yaml` per module
  - `data/*.yaml` per module
- Persists working state in `localStorage`
- Creates share links through the URL hash
- Downloads generated YAML files individually
- Exports and imports complete editor-native terminology packages as `.zip`
- Merges another compatible `.zip` package into the current draft and presents
  record-level decisions
- Runs canonical knowledge-base validation through the Python package server
- Tracks current UX improvements in
  [`docs/ux-improvements-plan.md`](docs/ux-improvements-plan.md)

## Contributing

Changes are integrated on `develop` and released from `main`. See the
[branching strategy](BRANCHING.md) before opening a pull request.

## Notes

The browser keeps drafts locally; `POST /api/packages/validate` and
`POST /api/packages/export` send ZIP data to the same-origin Python server.
Requests are limited to 32 MiB, validated in temporary directories, and never
write to a deployed terminology root. A deployment must proxy `/api/packages/`
to this server along with the static assets. The server defaults to loopback;
configure `LX_TERMINOLOGY_EDITOR_HOST`, `LX_TERMINOLOGY_EDITOR_PORT`, and
`LX_TERMINOLOGY_EDITOR_STATIC_ROOT` where required.

To build a validated folder under a deployed terminology root, run the CLI in
the deployment environment (the destination must not exist):

```bash
uv run lx-terminology-editor-package import package.zip /srv/terminology/custom-package
uv run lx-terminology-editor-package export /srv/terminology/custom-package/config.yaml package.zip
```

Both operations delegate archive safety, dependency closure, validation, and
no-overwrite handling to `lx_dtypes.packages`. The Python environment must contain
the `lx-dtypes` build exposing `import_package` and `export_package`; local `uv`
installs use the sibling `../lx-data-models` checkout. Deployment builds must
install the matching core release; the older editor submodule is not used for
package validation.
