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

## Build a reference catalogue one part at a time

Open **Referenzdaten in Teilen erstellen** above the main editor. Pick a
section, give the package your own identifier and start with one entry.
Each section keeps its own draft in this browser. Add or save the entry
before switching sections. These drafts stay separate from the terminology
workspace and its share link.

| Section | What you can add | When a link is needed |
| --- | --- | --- |
| Standort | Centre or tag | Enter the centre key and display name directly. A tag needs only its identifier. |
| Annotation | Label type, label, label set | A label may stand alone. A label set selects existing labels so several sets can share them. |
| Klinische Referenzen | Organ, simple disease, disease classification, choice | A classification selects its disease. A choice selects the classification that presents it. |

**Try a label set.** Select **Annotation**, then **Label-Set**. Enter
`demo_steps` and keep set version `1`. Choose **+ Label anlegen**, enter
`demo_start` and leave **Ohne Verweis** selected. Save to return to the
set with that label checked. Add the set. In **YAML-Vorschau** the label
appears once in `label.yml` and the set refers to its name in `label_set.yml`.
Both files belong to this package, so `depends_on` stays empty.

If the labels already belong to another package, choose **Aus einem anderen
Paket übernehmen** instead. Enter the owning module and the exact label
identifiers. The form accepts one source per field. It records that dependency
without copying the definitions. Check that the selected release contains
those names before using the package.

For a self-contained draft, **Paket prüfen und als ZIP herunterladen**
uses the package server to validate and export an importable archive.
For a local source copy or an external dependency, download the section’s
**Teilpaket** ZIP, extract it into an empty directory
and run the displayed check there. Replace any example dependency paths with
the actual release directories. The ZIP is source material for review. The
local draft remains editable in this browser. The main **ZIP öffnen** action
supports terminology workspaces only.

## Export YAML by function

**YAML-Quellordner als ZIP herunterladen** creates an authoring tree. Extract
it into an empty directory and use that directory as the loader input. Each
editable module has its own folder under `terminology/` or `report_templates/`.
Reports reference shared concepts and validators through `depends_on`.
Application packages go under `reference_data/`. Opaque resources stay with
their original owner. Review names and versions before merging with an existing
tree to avoid replacing shared modules.

The study form can optionally place its preset under `studies/<name>/` in a
local workspace. Keep this KB package separate from the standalone dataset and
cohort documents shipped in `lx_dtypes/data/studies/`. Source downloads run
locally. Use the validated publication ZIP for reopening, hosting and import.

## Create a study draft on GitHub Pages

Open a terminology or report template package. Under **Studienpaket aus dieser
Terminologie erstellen**, give the study a separate package name and version.
Choose an examination and optionally a linked finding. The browser builds a
draft ZIP locally with a study preset, an exact terminology requirement and
separate inclusion criteria. Both criteria must hold on the same examination.
The ZIP contains no copy of the source terminology. Keep that release available.

Extract the draft and run `lx-dtypes-package check path/to/study --input-dir path/to/terminology`
before registration. Browser export alone cannot verify the installed dependency.
In LX-Annotate, choose the same terminology version in the cohort protocol,
review the criteria and preview the cohort before saving. Keep patient data
out of the editor. Dataset and cohort setup files are separate from study presets.

## Package kinds

Every exported package declares one `package_kind` from the shared contract
`lx-package/1`, owned by `lx_dtypes`:

| Kind | Label in the editor | Editor modules offered |
| --- | --- | --- |
| `terminology` | Terminologie | all editor modules except report templates (`lx_report_templates`, `lx_report_template_sections`) |
| `report_templates` | Berichtsvorlagen | all editor modules; report templates reference terminology modules in the same package |
| `study` | Studie | generated separately from the source package using the study draft form |
| `application_data` | Anwendungsdaten | separate reference catalogue form for host, annotation and clinical reference drafts |

- **Beispielpaket** and **Leeres Paket** create `terminology` drafts; the kind
  is shown in the package settings and can be changed there.
- Validator modules are offered for both `terminology` (central validators that
  report templates call by name) and `report_templates` (custom validators).
- Opened ZIP files keep the kind declared in their root `config.yaml`. ZIP files
  without one, and drafts saved before package kinds existed, are migrated on
  load: the browser sends the package to `POST /api/packages/infer-kind`, which
  calls `lx_dtypes.packages.infer_legacy_package_kind` with the validated root
  `config.yaml`. A returned kind is applied with a visible notice and the reason
  ("Paketart automatisch als … erkannt: …"), and can still be changed. If
  `lx_dtypes` returns no kind, the installed `lx_dtypes` lacks the function, or
  the request fails, the package stays *nicht klassifiziert* and the notice
  states why. The browser never infers a kind itself.
- ZIP download and publication require a kind and no selected module outside
  that kind. Changing the kind never deletes data: modules that no longer fit
  are marked and must be deselected.
- The generated root `config.yaml` contains `package_kind`, and the ZIP root
  contains `lx-package.json`:

  ```json
  {
    "schema": "lx-package/1",
    "name": "<config.yaml name>",
    "version": "<config.yaml version>",
    "package_kind": "<kind>"
  }
  ```

  The manifest is always regenerated from the root `config.yaml`; a manifest
  from an opened ZIP is checked for agreement and then discarded.
- Canonical validation of `package_kind` and `lx-package.json` happens in
  `lx_dtypes` on the Python server. This requires an `lx-dtypes` build with the
  package-kind contract; older builds reject `package_kind` in `config.yaml`,
  so exports fail closed until the matching `lx-dtypes` is installed.

## Publish

The **Paket veröffentlichen** panel sends the current bundle to the LuxNix
terminology host over HTTPS using an upload token. It returns a public,
content-addressed ZIP link. The token is cleared after the request and is never
saved in editor state. Published name/version identities are immutable; increase
the version before publishing changed content. The host's canonical operations
contract is `luxnix/docs/guides/lx-terminology.yml`.

The ZIP produced by **ZIP zur Veröffentlichung herunterladen** can also be
uploaded using the host's web page or imported directly into LX-Annotate.

The gs-02 package channel (`lx-package-channel/1`) has no upload API, and the
editor does not publish to it. Channel publication is an operator step on gs-02:
run `lx-package-channel-publish <zip>` with the ZIP produced by **ZIP zur
Veröffentlichung herunterladen**. Only ZIP files with a valid `lx-package.json`
can be published to the channel.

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

- Edits package metadata, including package kind, medical field and author, plus eight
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

Changes are integrated on `prototype` and released from `main`. See the
[branching strategy](BRANCHING.md) before opening a pull request.

## Notes

The browser keeps drafts locally; `POST /api/packages/validate` and
`POST /api/packages/export` send ZIP data to the same-origin Python server.
`POST /api/packages/infer-kind` returns
`{"available": bool, "package_kind": kind | null, "reason": str}`.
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
the `lx-dtypes` build exposing `import_package` and `export_package`; `uv`
installs resolve the published `lx-dtypes>=0.9.0` dependency.
For local integration work, explicitly install the sibling `../lx-data-models`
checkout. Deployment builds must install the matching core release; the older
editor submodule is not used for package validation.
