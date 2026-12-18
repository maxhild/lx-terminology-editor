# LX Terminology Editor

A static frontend for creating, merging, and sharing LX-compatible terminology
packages in YAML format.

## Where to start

| You want to | Start here |
| --- | --- |
| Draft terminology in the browser | [Published editor](https://wg-lux.github.io/lx-terminology-editor/) |
| Check, open, merge or export package ZIPs | [Run the editor locally](#run-the-editor-locally) |
| Learn how to design a package | [Guide for terminology authors](https://github.com/wg-lux/lx-data-models/blob/main/docs/authors.md) in `lx-data-models` |
| Change or deploy the editor | [AGENTS.md](AGENTS.md), the working guide for developers and coding agents |

The published editor needs no account or installation. It has no package server,
so use it to edit entries, download YAML files and copy share links. Checking
a package and opening, merging or exporting a publication ZIP need the local
server. The published page can be older than this checkout, so some forms
described below may be missing there. Keep patient data out of the editor.

## Navigate the editor

Use **Paket** for settings, **Module** to select a module and edit its records,
**Vorschau** for the file tree and YAML, and **Referenzdaten** for partial
catalogues. The module selector shows record counts in parentheses and flags
errors. Use **Module aktivieren** above the selector to change which modules
belong to the package.

**Paketaktionen** contains the example reset controls. On the local server it
also contains **ZIP öffnen**, **ZIP zusammenführen** and **Paket veröffentlichen**.
Use **Vorschau** for **Paket prüfen** and **ZIP zur Veröffentlichung herunterladen**.
On GitHub Pages these server actions are hidden. **Freigabelink kopieren** and
**YAML-Quellordner als ZIP herunterladen** remain available at the top.

## Run the editor locally

You need Git, Python 3.12 and [uv](https://docs.astral.sh/uv/).

```bash
git clone https://github.com/wg-lux/lx-terminology-editor.git
cd lx-terminology-editor
uv sync
uv run python server.py
```

Then open `http://localhost:4173`.

Editing needs no credentials. Publishing to the package host requires an upload
token. The server checks packages with the installed `lx-dtypes`. You can import
exported ZIP files through the terminology settings in LX-Annotate.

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

Read [AGENTS.md](AGENTS.md) for the code layout, server API, checks and
deployment. Changes are integrated on `prototype` and released from `main`. See
the [branching strategy](BRANCHING.md) before opening a pull request.
