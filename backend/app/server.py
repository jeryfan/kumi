from __future__ import annotations

import os
import sys
import sysconfig
from pathlib import Path

_VENDOR_DIR = Path(__file__).resolve().parent.parent / "vendor"
if _VENDOR_DIR.is_dir():
    _ext_suffix = sysconfig.get_config_var("EXT_SUFFIX") or ""
    _abi_matches = (_VENDOR_DIR / "pydantic_core" / f"_pydantic_core{_ext_suffix}").is_file()
    _vendor_str = str(_VENDOR_DIR)
    if _abi_matches and _vendor_str not in sys.path:
        sys.path.insert(0, _vendor_str)
    elif _vendor_str not in sys.path:
        sys.path.append(_vendor_str)

import uvicorn


def main() -> None:
    port = int(os.environ.get("PORT", "8080"))
    uvicorn.run("app.main:app", host="0.0.0.0", port=port)


if __name__ == "__main__":
    main()
