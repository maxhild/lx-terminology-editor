"""Package host operations backed exclusively by the lx-dtypes package API."""

from __future__ import annotations

import argparse
from pathlib import Path

from lx_dtypes.packages import export_package, import_package


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    subcommands = parser.add_subparsers(dest="operation", required=True)
    install = subcommands.add_parser("import", help="Validate a ZIP and build a new terminology folder")
    install.add_argument("archive", type=Path)
    install.add_argument("destination", type=Path, help="New package folder under the terminology root")
    export = subcommands.add_parser("export", help="Validate a package and create a portable ZIP")
    export.add_argument("config", type=Path)
    export.add_argument("destination", type=Path)
    args = parser.parse_args()
    result = (
        import_package(args.archive, args.destination)
        if args.operation == "import"
        else export_package(args.config, args.destination)
    )
    print(result)


if __name__ == "__main__":
    main()
