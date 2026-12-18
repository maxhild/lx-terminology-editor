# Terminology editor dependencies

The editor needs no npm install. Run `npm test` with Node.js. The browser and tests use the same local ZIP and YAML implementations. [Browser license notices](browser-licenses.md) ship in the wheel.

| Component | Purpose and evidence | Open source | Python wheel | Model weights |
|---|---|---|---|---|
| lx-terminology-editor 0.1.2 | Local server and frontend, `pyproject.toml` | MIT declared | Local build, py3-none-any | None |
| lx-dtypes 0.9.0 | Package validation and exchange, `lx_terminology_editor/packages.py` | MIT, wheel LICENSE | CPython 3.12 manylinux x86-64 in `uv.lock` | None identified |
| setuptools ≥69 | Python build backend | MIT | Universal wheel observed for 84.2.1 | None |
| PyYAML 6.0.3 | Development shell, also in Python lock | MIT | CPython 3.12 manylinux x86-64 | None |
| Pydantic 2.14.1 | Development shell, also in Python lock | MIT | py3-none-any | None |
| JSZip 3.10.1 | `index.html` loads `src/vendor/jszip/jszip.min.js` | MIT or GPLv3 | Bundled JavaScript | None |
| yaml 2.8.2 | `src/models/config-loader.js` imports the vendored browser build | ISC | Bundled JavaScript | None |

Python versions and wheel targets come from [uv.lock](../uv.lock), except the editor and build backend. License evidence comes from local distribution metadata and notices. Only the listed wheel targets were checked. No model checkpoints or model downloads were identified. The optional Vite commands in `devenv.nix` use pnpm on demand, outside the application lock.

## Storage

| Selected dependencies pulled through lx-dtypes | Open-source project license | Linux x86-64 CPython 3.12 wheel size |
|---|---|---:|
| SciPy 1.18.1 | BSD-3-Clause | 35.3 MB |
| NumPy 2.5.4 | BSD-3-Clause plus bundled licenses | 16.7 MB |
| mypy 2.4.0 via typing dependencies | MIT | 15.6 MB |
| pandas 3.0.6 | BSD-3-Clause | 10.8 MB |
| scikit-learn 1.9.1 | BSD-3-Clause | 9.2 MB |
| Django 6.1.2 | BSD-3-Clause | 8.4 MB |

These are compressed downloads from the lock, not installed sizes. Native wheels carry additional notices. Removing these packages independently would violate the locked dependency graph.

The previous npm lock resolved 14 packages including JSZip and yaml. The corresponding browser files matched the vendored copies byte for byte. The repository still tracks 398 files under `node_modules` (about 3.4 MiB locally). Avoid `npm ci` in a working checkout because it can remove those tracked files. Check the dependency-free test path in a clean directory containing `package.json`, `src` and `tests` without `node_modules`.
