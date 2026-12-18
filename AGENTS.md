# LX Terminology Editor Developer and Agent Guide

This file is the entry point for everyone who changes or deploys the editor,
whether you are a person or a coding agent. Terminology authors should read
[README.md](README.md).

## Structure

- `src/models/`: module definitions, configuration generation, normalization,
  and validation
- `src/utils/`: YAML output, ZIP import/export, merging, share links, and local
  persistence
- `src/store.js`: central working state and change notifications
- `src/ui/`: user interface and interactions
- `lx_terminology_editor/`: package CLI using the canonical `lx-dtypes` API
- `src/main.js`: browser entry point

Package formats and validation rules belong to
[`lx-dtypes`](https://github.com/wg-lux/lx-data-models/blob/main/docs/developers.md).
Call its API from the Python server. Don't reimplement its rules in the browser.

## Set up and check

```bash
uv sync
uv run python server.py
npm test
uv run python -m unittest discover -s tests
```

Follow the [branching strategy](BRANCHING.md). Update the README when a form,
button or export changes, because authors rely on its German button names.

`npm test` needs Node.js, which the devenv shell provides.

## Published page

The [published editor](https://wg-lux.github.io/lx-terminology-editor/) is a
static GitHub Pages site. It has no `/api/packages/` server, so package checks
and ZIP opening, merging and export fail there. Test new features both with and
without the server, and keep the README's description of the page accurate.

## Server and deployment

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
