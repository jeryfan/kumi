from __future__ import annotations

import sys
import sysconfig
from pathlib import Path

_vendor = Path(__file__).resolve().parent.parent / "vendor"
if _vendor.is_dir():
    _vendor_str = str(_vendor)
    _ext_suffix = sysconfig.get_config_var("EXT_SUFFIX") or ""
    _abi_matches = (_vendor / "pydantic_core" / f"_pydantic_core{_ext_suffix}").is_file()
    _vendor_resolved = str(_vendor.resolve())
    sys.path = [p for p in sys.path if p not in (_vendor_str, _vendor_resolved) and str(Path(p).resolve()) != _vendor_resolved]
    if _abi_matches:
        sys.path.insert(0, _vendor_str)
    else:
        sys.path.append(_vendor_str)
