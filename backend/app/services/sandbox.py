from __future__ import annotations

import asyncio
import csv
import io
import json
import re
import subprocess
import sys
import time
from typing import Any

from ..db import utc_now_iso

_EXEC_TIMEOUT_SECONDS = 3.0
_MAX_OUTPUT_CHARS = 32_768

_PYTHON_SANDBOX_DRIVER = r"""
import ast
import inspect
import io
import json
import sys
import traceback

try:
    import resource
    resource.setrlimit(resource.RLIMIT_CPU, (3, 3))
    resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
    resource.setrlimit(resource.RLIMIT_AS, (384 * 1024 * 1024, 384 * 1024 * 1024))
except Exception:
    pass

_ALLOWED_MODULES = {
    "math", "statistics", "json", "re", "datetime", "time", "collections",
    "itertools", "functools", "decimal", "fractions", "csv", "io", "string",
    "random", "hashlib", "base64", "urllib", "urllib.parse", "typing",
    "dataclasses", "enum", "copy", "operator", "bisect", "heapq", "textwrap",
    "uuid", "unicodedata", "numbers",
}

def _safe_import(name, globals=None, locals=None, fromlist=(), level=0):
    if level != 0:
        raise ImportError("Relative imports are not permitted in sandbox.")
    root = name.split(".")[0]
    if name not in _ALLOWED_MODULES and root not in _ALLOWED_MODULES:
        raise ImportError(f"Import of '{name}' is not permitted in sandbox.")
    if root == "urllib" and name not in ("urllib", "urllib.parse"):
        raise ImportError(f"Import of '{name}' is not permitted in sandbox.")
    return __import__(name, globals, locals, fromlist, level)

_SAFE_BUILTINS = {
    "abs": abs, "all": all, "any": any, "ascii": ascii, "bin": bin, "bool": bool,
    "bytearray": bytearray, "bytes": bytes, "callable": callable, "chr": chr,
    "complex": complex, "dict": dict, "divmod": divmod, "enumerate": enumerate,
    "filter": filter, "float": float, "format": format, "frozenset": frozenset,
    "getattr": getattr, "hasattr": hasattr, "hash": hash, "hex": hex, "int": int,
    "isinstance": isinstance, "issubclass": issubclass, "iter": iter, "len": len,
    "list": list, "map": map, "max": max, "min": min, "next": next, "object": object,
    "oct": oct, "ord": ord, "pow": pow, "print": print, "range": range, "repr": repr,
    "reversed": reversed, "round": round, "set": set, "slice": slice, "sorted": sorted,
    "str": str, "sum": sum, "tuple": tuple, "type": type, "zip": zip,
    "Exception": Exception, "ValueError": ValueError, "TypeError": TypeError,
    "KeyError": KeyError, "IndexError": IndexError, "ZeroDivisionError": ZeroDivisionError,
    "RuntimeError": RuntimeError, "AssertionError": AssertionError,
    "__import__": _safe_import,
    "__build_class__": __build_class__,
    "staticmethod": staticmethod,
    "classmethod": classmethod,
    "property": property,
    "super": super,
}

def _json_safe(obj, depth=0):
    if depth > 12:
        return repr(obj)
    if obj is None or isinstance(obj, (bool, int, float, str)):
        return obj
    if isinstance(obj, dict):
        return {str(k): _json_safe(v, depth + 1) for k, v in list(obj.items())[:200]}
    if isinstance(obj, (list, tuple, set)):
        return [_json_safe(v, depth + 1) for v in list(obj)[:500]]
    return str(obj)

def _extract_error_location(exc):
    if isinstance(exc, SyntaxError):
        return exc.lineno or 1, exc.offset or 1
    tb = exc.__traceback__
    line = 1
    while tb is not None:
        if tb.tb_frame.f_code.co_filename == "<user_code>":
            line = tb.tb_lineno
        tb = tb.tb_next
    return line, 1

def _run():
    raw_req = sys.stdin.read()
    req = json.loads(raw_req)
    mode = req.get("mode", "script")
    code = str(req.get("code") or "")
    inputs = req.get("inputs") or {}

    stdout_buf = io.StringIO()
    stderr_buf = io.StringIO()
    real_stdout = sys.stdout
    real_stderr = sys.stderr
    sys.stdout = stdout_buf
    sys.stderr = stderr_buf

    ns = {"__builtins__": _SAFE_BUILTINS, "__name__": "__main__"}
    if mode == "eval":
        import datetime, math, re, statistics
        ns.update({"math": math, "statistics": statistics, "json": json, "datetime": datetime, "re": re})

    try:
        if mode == "eval":
            tree = ast.parse(code, filename="<user_code>", mode="exec")
            result = None
            if tree.body and isinstance(tree.body[-1], ast.Expr):
                last_expr = ast.Expression(tree.body.pop().value)
                if tree.body:
                    exec(compile(tree, "<user_code>", "exec"), ns, ns)
                result = eval(compile(last_expr, "<user_code>", "eval"), ns, ns)
            else:
                exec(compile(tree, "<user_code>", "exec"), ns, ns)
                result = ns.get("result")
            payload = {
                "ok": True,
                "result": _json_safe(result),
                "stdout": stdout_buf.getvalue()[:32768],
                "stderr": stderr_buf.getvalue()[:32768],
            }
        elif mode == "workflow_main":
            compiled = compile(code, "<user_code>", "exec")
            exec(compiled, ns, ns)
            fn = ns.get("main")
            if not callable(fn):
                raise RuntimeError("Python code node must define a callable main(...) function.")
            sig = inspect.signature(fn)
            params = list(sig.parameters.values())
            has_var_kw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params)
            if len(params) == 0:
                res = fn()
            elif has_var_kw:
                res = fn(**inputs)
            elif len(params) == 1 and params[0].name not in inputs and params[0].name in ("inputs", "args", "arg1", "params", "data", "payload"):
                res = fn(inputs)
            else:
                call_kwargs = {p.name: inputs.get(p.name) for p in params if p.name in inputs or p.default is inspect.Parameter.empty}
                res = fn(**call_kwargs)
            if not isinstance(res, dict):
                raise TypeError(f"main() must return a dict, got {type(res).__name__}.")
            payload = {
                "ok": True,
                "result": _json_safe(res),
                "stdout": stdout_buf.getvalue()[:32768],
                "stderr": stderr_buf.getvalue()[:32768],
            }
        else:
            compiled = compile(code, "<user_code>", "exec")
            exec(compiled, ns, ns)
            payload = {
                "ok": True,
                "result": None,
                "stdout": stdout_buf.getvalue()[:32768],
                "stderr": stderr_buf.getvalue()[:32768],
            }
    except Exception as exc:
        line, col = _extract_error_location(exc)
        payload = {
            "ok": False,
            "error": f"{type(exc).__name__}: {exc}",
            "line": line,
            "col": col,
            "stdout": stdout_buf.getvalue()[:32768],
            "stderr": (stderr_buf.getvalue() + "\n" + "".join(traceback.format_exception_only(type(exc), exc))).strip()[:32768],
        }
    finally:
        sys.stdout = real_stdout
        sys.stderr = real_stderr

    real_stdout.write(json.dumps(payload))

_run()
"""


def _run_python_subprocess_sync(mode: str, code: str, inputs: dict[str, Any] | None = None) -> dict[str, Any]:
    t0 = time.perf_counter()
    req_bytes = json.dumps({"mode": mode, "code": code, "inputs": inputs or {}}).encode("utf-8")
    try:
        proc = subprocess.run(
            [sys.executable, "-I", "-c", _PYTHON_SANDBOX_DRIVER],
            input=req_bytes,
            capture_output=True,
            timeout=_EXEC_TIMEOUT_SECONDS,
            env={"PYTHONUTF8": "1"},
            check=False,
        )
    except subprocess.TimeoutExpired:
        duration_ms = max(1, int((time.perf_counter() - t0) * 1000))
        return {
            "ok": False,
            "exitCode": 124,
            "durationMs": duration_ms,
            "error": f"Execution timed out after {_EXEC_TIMEOUT_SECONDS:.1f}s.",
            "line": 1,
            "col": 1,
            "stdout": "",
            "stderr": f"TimeoutError: Execution exceeded {_EXEC_TIMEOUT_SECONDS:.1f}s limit.",
        }

    duration_ms = max(1, int((time.perf_counter() - t0) * 1000))
    raw_out = proc.stdout.decode("utf-8", errors="replace").strip()
    raw_err = proc.stderr.decode("utf-8", errors="replace").strip()
    if raw_out:
        try:
            parsed = json.loads(raw_out)
            parsed["durationMs"] = duration_ms
            parsed["exitCode"] = 0 if parsed.get("ok") else 1
            return parsed
        except json.JSONDecodeError:
            pass
    return {
        "ok": False,
        "exitCode": proc.returncode or 1,
        "durationMs": duration_ms,
        "error": raw_err or "Sandbox process terminated unexpectedly.",
        "line": 1,
        "col": 1,
        "stdout": raw_out[:_MAX_OUTPUT_CHARS],
        "stderr": raw_err[:_MAX_OUTPUT_CHARS],
    }


async def run_python_sandbox(mode: str, code: str, inputs: dict[str, Any] | None = None) -> dict[str, Any]:
    return await asyncio.to_thread(_run_python_subprocess_sync, mode, code, inputs)


_JS_FORBIDDEN_RE = re.compile(
    r"\b(process|require|child_process|fs|eval|Function|globalThis|window|document|fetch|XMLHttpRequest|__proto__|constructor)\b"
)

_JS_SHIM = r"""
import json, math, re

class _JSVal:
    pass

class _JSMath:
    PI = math.pi
    E = math.e
    abs = staticmethod(abs)
    ceil = staticmethod(math.ceil)
    floor = staticmethod(math.floor)
    round = staticmethod(round)
    max = staticmethod(max)
    min = staticmethod(min)
    sqrt = staticmethod(math.sqrt)
    pow = staticmethod(math.pow)
    log = staticmethod(math.log)
    trunc = staticmethod(math.trunc)

class _JSJSON:
    @staticmethod
    def parse(s):
        return json.loads(s)
    @staticmethod
    def stringify(v, *_args):
        return json.dumps(v)

class _JSObject:
    @staticmethod
    def keys(o):
        return list(o.keys()) if isinstance(o, dict) else []
    @staticmethod
    def values(o):
        return list(o.values()) if isinstance(o, dict) else []
    @staticmethod
    def entries(o):
        return [list(item) for item in o.items()] if isinstance(o, dict) else []

class _JSArray:
    @staticmethod
    def isArray(v):
        return isinstance(v, list)

class _JSStr(str):
    @property
    def length(self):
        return len(self)
    def trim(self):
        return _JSStr(self.strip())
    def toLowerCase(self):
        return _JSStr(self.lower())
    def toUpperCase(self):
        return _JSStr(self.upper())
    def slice(self, start=0, end=None):
        return _JSStr(self[start:end])
    def includes(self, sub):
        return str(sub) in self
    def startsWith(self, prefix):
        return self.startswith(str(prefix))
    def endsWith(self, suffix):
        return self.endswith(str(suffix))
    def split(self, sep=None):
        if sep == "":
            return _JSList(list(self))
        return _JSList([_JSStr(part) for part in str.split(self, sep)])
    def replace(self, old, new):
        return _JSStr(str.replace(self, str(old), str(new), 1))
    def replaceAll(self, old, new):
        return _JSStr(str.replace(self, str(old), str(new)))

class _JSList(list):
    @property
    def length(self):
        return len(self)
    def join(self, sep=","):
        return _JSStr(str(sep).join(str(x) for x in self))
    def includes(self, val):
        return val in self
    def slice(self, start=0, end=None):
        return _JSList(self[start:end])
    def push(self, val):
        self.append(val)
        return len(self)
    def map(self, fn):
        return _JSList([fn(x) for x in self])
    def filter(self, fn):
        return _JSList([x for x in self if fn(x)])

def _wrap_js(v):
    if isinstance(v, str):
        return _JSStr(v)
    if isinstance(v, list):
        return _JSList([_wrap_js(x) for x in v])
    if isinstance(v, dict):
        return {k: _wrap_js(val) for k, val in v.items()}
    return v

def _unwrap_js(v):
    if isinstance(v, _JSStr):
        return str(v)
    if isinstance(v, _JSList):
        return [_unwrap_js(x) for x in v]
    if isinstance(v, dict):
        return {str(k): _unwrap_js(val) for k, val in v.items()}
    return v

def Number(v=0):
    if v is None or v == "":
        return 0
    f = float(v)
    return int(f) if f.is_integer() else f

def String(v=""):
    return _JSStr("" if v is None else str(v))

def Boolean(v=False):
    return bool(v)

Math = _JSMath
JSON = _JSJSON
Object = _JSObject
Array = _JSArray
true = True
false = False
null = None
undefined = None
"""


def _strip_js_comments(code: str) -> str:
    code = re.sub(r"/\*[\s\S]*?\*/", "", code)
    return re.sub(r"(?<!:)//[^\n]*", "", code)


def _convert_template_literals(expr: str) -> str:
    def _repl(match: re.Match[str]) -> str:
        inner = match.group(1)
        escaped = inner.replace("\\", "\\\\").replace('"', '\\"').replace("{", "{{").replace("}", "}}")
        restored = re.sub(r"\$\{\{([^}]+)\}\}", r"{\1}", escaped)
        return f'_JSStr(f"{restored}")'

    return re.sub(r"`([^`]*)`", _repl, expr)


def _convert_js_expr(expr: str) -> str:
    s = _convert_template_literals(expr.strip())
    s = re.sub(r"===", "==", s)
    s = re.sub(r"!==", "!=", s)
    s = re.sub(r"&&", " and ", s)
    s = re.sub(r"\|\|", " or ", s)
    s = re.sub(r"(?<![=!<>])!(?!=)", " not ", s)
    s = re.sub(r"\bparseInt\s*\(", "int(", s)
    s = re.sub(r"\bparseFloat\s*\(", "float(", s)
    s = re.sub(r"(\b[a-zA-Z_][a-zA-Z0-9_]*)\s*=>\s*([^,)\]]+)", r"lambda \1: \2", s)
    # Handle simple `cond ? a : b` ternary expressions when unambiguous
    ternary = re.match(r"^([^?:]+)\?([^:]+):(.+)$", s)
    if ternary and "{" not in s and "}" not in s:
        cond, yes_v, no_v = ternary.group(1).strip(), ternary.group(2).strip(), ternary.group(3).strip()
        s = f"({yes_v} if ({cond}) else {no_v})"
    return s


def _convert_js_object_literal(obj_body: str) -> str:
    # Quote bare JS object keys like `{ summary, count: 1 }` -> `{"summary": summary, "count": 1}`
    parts: list[str] = []
    depth = 0
    buf: list[str] = []
    in_str: str | None = None
    escape = False
    for ch in obj_body:
        if in_str:
            buf.append(ch)
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == in_str:
                in_str = None
            continue
        if ch in ('"', "'", "`"):
            in_str = ch
            buf.append(ch)
        elif ch in "([{":
            depth += 1
            buf.append(ch)
        elif ch in ")]}":
            depth = max(0, depth - 1)
            buf.append(ch)
        elif ch == "," and depth == 0:
            item = "".join(buf).strip()
            if item:
                parts.append(item)
            buf = []
        else:
            buf.append(ch)
    tail = "".join(buf).strip()
    if tail:
        parts.append(tail)

    py_entries: list[str] = []
    for part in parts:
        colon_idx = -1
        d = 0
        q: str | None = None
        for idx, ch in enumerate(part):
            if q:
                if ch == q:
                    q = None
            elif ch in ('"', "'", "`"):
                q = ch
            elif ch in "([{":
                d += 1
            elif ch in ")]}":
                d -= 1
            elif ch == ":" and d == 0:
                colon_idx = idx
                break
        if colon_idx == -1:
            if re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", part):
                py_entries.append(f'"{part}": {part}')
            else:
                raise ValueError(f"Unsupported object entry: {part}")
        else:
            key = part[:colon_idx].strip().strip('"').strip("'")
            val = _convert_js_expr(part[colon_idx + 1 :].strip())
            if val.startswith("{") and val.endswith("}"):
                val = _convert_js_object_literal(val[1:-1])
            py_entries.append(f'"{key}": {val}')
    return "{" + ", ".join(py_entries) + "}"


def _transpile_js_main_to_python(js_code: str) -> str:
    clean = _strip_js_comments(js_code)
    if _JS_FORBIDDEN_RE.search(clean):
        bad = _JS_FORBIDDEN_RE.search(clean)
        raise ValueError(f"Forbidden identifier '{bad.group(1) if bad else ''}' in sandboxed JS/TS code.")

    # Remove TS interface/type declarations
    clean = re.sub(r"\b(?:export\s+)?interface\s+\w+\s*\{[^}]*\}", "", clean)
    clean = re.sub(r"\b(?:export\s+)?type\s+\w+\s*=\s*[^;\n]+;?", "", clean)

    fn_match = re.search(
        r"(?:export\s+)?(?:async\s+)?function\s+main\s*\(([^)]*)\)(?:\s*:\s*[^\{]+)?\s*\{([\s\S]*)\}\s*$",
        clean.strip(),
    )
    if not fn_match:
        fn_match = re.search(
            r"(?:export\s+)?(?:const|let|var)\s+main\s*=\s*(?:async\s+)?\(([^)]*)\)(?:\s*:\s*[^=]+)?\s*=>\s*\{([\s\S]*)\}\s*;?\s*$",
            clean.strip(),
        )
    if not fn_match:
        raise ValueError("JS/TS code node must define `function main(...) { ... }` or `const main = (...) => { ... }`.")

    raw_params = fn_match.group(1).strip()
    raw_body = fn_match.group(2).strip()

    # Extract parameter names (supports destructuring `{ a, b }: { ... }` or single param `inputs`)
    param_bindings: list[str] = []
    destruct = re.match(r"^\{\s*([^}]+)\s*\}", raw_params)
    if destruct:
        for chunk in destruct.group(1).split(","):
            name = chunk.split("=")[0].split(":")[0].strip()
            if name and re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", name):
                param_bindings.append(f'    {name} = _wrap_js(inputs.get("{name}"))')
    elif raw_params:
        for chunk in raw_params.split(","):
            name = chunk.split("=")[0].split(":")[0].strip()
            if name and re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", name):
                if name in ("inputs", "args", "params", "arg1", "data"):
                    param_bindings.append(f"    {name} = _wrap_js(inputs)")
                else:
                    param_bindings.append(f'    {name} = _wrap_js(inputs.get("{name}"))')

    # Collapse multi-line `return { ... }` into single return expression
    body_norm = re.sub(
        r"return\s*\{([\s\S]*?)\}\s*;?",
        lambda m: "return " + _convert_js_object_literal(m.group(1)),
        raw_body,
    )

    py_lines = [_JS_SHIM, "def main(**inputs):"]
    py_lines.extend(param_bindings or ["    pass"])

    indent = 1
    for raw_line in body_norm.splitlines():
        line = raw_line.strip().rstrip(";")
        if not line:
            continue
        if line == "}":
            indent = max(1, indent - 1)
            continue
        if line.startswith("} else if"):
            indent = max(1, indent - 1)
            m = re.match(r"^\}\s*else\s+if\s*\((.+)\)\s*\{?$", line)
            if not m:
                raise ValueError(f"Unsupported JS syntax: {line}")
            py_lines.append("    " * indent + f"elif {_convert_js_expr(m.group(1))}:")
            indent += 1
            continue
        if line.startswith("} else"):
            indent = max(1, indent - 1)
            py_lines.append("    " * indent + "else:")
            indent += 1
            continue
        if_match = re.match(r"^if\s*\((.+)\)\s*\{?$", line)
        if if_match:
            py_lines.append("    " * indent + f"if {_convert_js_expr(if_match.group(1))}:")
            indent += 1
            continue
        decl_match = re.match(r"^(?:const|let|var)\s+([a-zA-Z_][a-zA-Z0-9_]*)(?:\s*:\s*[^=]+)?\s*=\s*(.+)$", line)
        if decl_match:
            lhs = decl_match.group(1)
            rhs = _convert_js_expr(decl_match.group(2))
            if rhs.startswith("{") and rhs.endswith("}"):
                rhs = _convert_js_object_literal(rhs[1:-1])
            py_lines.append("    " * indent + f"{lhs} = _wrap_js({rhs})")
            continue
        if line.startswith("return "):
            expr = line[len("return ") :].strip()
            if expr.startswith("{") and expr.endswith("}") and '"' not in expr[:4]:
                expr = _convert_js_object_literal(expr[1:-1])
            else:
                expr = _convert_js_expr(expr)
            py_lines.append("    " * indent + f"return _unwrap_js({expr})")
            continue
        assign_match = re.match(r"^([a-zA-Z_][a-zA-Z0-9_]*)\s*([+\-*/]?=)\s*(.+)$", line)
        if assign_match:
            py_lines.append(
                "    " * indent
                + f"{assign_match.group(1)} {assign_match.group(2)} _wrap_js({_convert_js_expr(assign_match.group(3))})"
            )
            continue
        if line.startswith("console.log(") and line.endswith(")"):
            inner = _convert_js_expr(line[len("console.log(") : -1])
            py_lines.append("    " * indent + f"print({inner})")
            continue
        raise ValueError(f"Unsupported JS/TS statement in sandbox: {line[:100]}")

    return "\n".join(py_lines)


def _validate_and_coerce_outputs(
    result: dict[str, Any],
    output_defs: list[dict[str, Any]],
) -> tuple[dict[str, Any], str | None]:
    if not output_defs:
        return result, None
    validated: dict[str, Any] = {}
    for field in output_defs:
        if not isinstance(field, dict) or not field.get("name"):
            continue
        fname = str(field["name"])
        ftype = str(field.get("type") or "string").lower()
        if fname not in result:
            return {}, f"Code output missing declared field '{fname}'."
        val = result[fname]
        if ftype == "number":
            if isinstance(val, bool) or not isinstance(val, (int, float)):
                try:
                    val = float(val)
                except (TypeError, ValueError):
                    return {}, f"Output '{fname}' expected type 'number', got {type(val).__name__}."
        elif ftype == "boolean":
            if not isinstance(val, bool):
                return {}, f"Output '{fname}' expected type 'boolean', got {type(val).__name__}."
        elif ftype == "array":
            if not isinstance(val, list):
                return {}, f"Output '{fname}' expected type 'array', got {type(val).__name__}."
        elif ftype == "object":
            if not isinstance(val, dict):
                return {}, f"Output '{fname}' expected type 'object', got {type(val).__name__}."
        elif ftype == "string":
            if not isinstance(val, str):
                val = json.dumps(val) if isinstance(val, (dict, list)) else str(val)
        validated[fname] = val
    for k, v in result.items():
        validated.setdefault(k, v)
    return validated, None


async def run_workflow_code(
    *,
    language: str,
    code: str,
    inputs: dict[str, Any],
    output_defs: list[dict[str, Any]],
) -> tuple[dict[str, Any], dict[str, Any], str | None]:
    lang = language.strip().lower()
    if not code.strip():
        return {}, {"language": lang}, "Code node body is empty."

    if lang in ("python", "py"):
        run_res = await run_python_sandbox("workflow_main", code, inputs)
    elif lang in ("typescript", "ts", "javascript", "js"):
        try:
            transpiled = _transpile_js_main_to_python(code)
        except ValueError as exc:
            return {}, {"language": lang}, f"JS/TS syntax error: {exc}"
        run_res = await run_python_sandbox("workflow_main", transpiled, inputs)
    else:
        return {}, {"language": lang}, f"Unsupported code language '{language}'."

    process_data = {
        "language": lang,
        "exitCode": run_res.get("exitCode", 1),
        "stdout": run_res.get("stdout", ""),
        "stderr": run_res.get("stderr", ""),
        "sandboxDurationMs": run_res.get("durationMs", 0),
    }
    if not run_res.get("ok"):
        return {}, process_data, str(run_res.get("error") or "Code execution failed.")

    raw_result = run_res.get("result")
    if not isinstance(raw_result, dict):
        return {}, process_data, "Code node must return an object mapping output names to values."

    validated, schema_err = _validate_and_coerce_outputs(raw_result, output_defs)
    if schema_err:
        return {}, process_data, schema_err
    return validated, process_data, None


async def eval_python_expression(code: str) -> dict[str, Any]:
    return await run_python_sandbox("eval", code, {})


def _log_entry(idx: int, level: str, source: str, message: str) -> dict[str, str]:
    ts = utc_now_iso()
    return {
        "id": f"log-{idx}-{int(time.time() * 1000)}",
        "timestamp": ts,
        "level": level,
        "source": source,
        "message": message,
    }


def _detect_language(language: str | None, file_path: str | None) -> str:
    if language:
        low = language.strip().lower()
        if low in ("py", "python"):
            return "python"
        if low in ("json",):
            return "json"
        if low in ("md", "markdown"):
            return "markdown"
        if low in ("csv",):
            return "csv"
        if low in ("ts", "tsx", "typescript"):
            return "typescript"
        if low in ("js", "jsx", "javascript"):
            return "javascript"
    if file_path:
        ext = file_path.rsplit(".", 1)[-1].lower() if "." in file_path else ""
        return {
            "py": "python",
            "json": "json",
            "md": "markdown",
            "csv": "csv",
            "ts": "typescript",
            "tsx": "typescript",
            "js": "javascript",
            "jsx": "javascript",
        }.get(ext, "python")
    return "python"


def _check_balanced_delimiters(content: str) -> list[dict[str, Any]]:
    pairs = {"(": ")", "[": "]", "{": "}"}
    closing = {")", "]", "}"}
    stack: list[tuple[str, int, int]] = []
    diagnostics: list[dict[str, Any]] = []
    in_str: str | None = None
    for line_no, line in enumerate(content.splitlines(), start=1):
        esc = False
        for col_no, ch in enumerate(line, start=1):
            if in_str:
                if esc:
                    esc = False
                elif ch == "\\":
                    esc = True
                elif ch == in_str:
                    in_str = None
                continue
            if ch in ('"', "'", "`"):
                in_str = ch
            elif ch in pairs:
                stack.append((ch, line_no, col_no))
            elif ch in closing:
                if not stack or pairs[stack[-1][0]] != ch:
                    diagnostics.append(
                        {"line": line_no, "col": col_no, "severity": "error", "message": f"Unexpected closing '{ch}'."}
                    )
                else:
                    stack.pop()
    for opener, line_no, col_no in stack:
        diagnostics.append(
            {"line": line_no, "col": col_no, "severity": "error", "message": f"Unclosed '{opener}'."}
        )
    return diagnostics


async def run_code_workspace_file(
    *,
    language: str | None,
    command: str,
    file_path: str | None,
    content: str,
) -> dict[str, Any]:
    t0 = time.perf_counter()
    lang = _detect_language(language, file_path)
    target = file_path or f"untitled.{lang}"
    logs: list[dict[str, str]] = [_log_entry(1, "info", "runner", f"$ {command or 'run'} {target} ({lang})")]
    diagnostics: list[dict[str, Any]] = []

    if lang == "python":
        res = await run_python_sandbox("script", content, {})
        stdout = str(res.get("stdout") or "").rstrip()
        stderr = str(res.get("stderr") or "").rstrip()
        if stdout:
            for idx, line in enumerate(stdout.splitlines(), start=len(logs) + 1):
                logs.append(_log_entry(idx, "info", "stdout", line))
        if stderr:
            for idx, line in enumerate(stderr.splitlines(), start=len(logs) + 1):
                logs.append(_log_entry(idx, "error", "stderr", line))
        ok = bool(res.get("ok"))
        if not ok:
            diagnostics.append(
                {
                    "line": int(res.get("line") or 1),
                    "col": int(res.get("col") or 1),
                    "severity": "error",
                    "message": str(res.get("error") or "Python execution failed."),
                }
            )
        else:
            logs.append(
                _log_entry(len(logs) + 1, "info", "runner", f"Process exited with code 0 in {res.get('durationMs', 1)}ms.")
            )
        return {
            "command": command,
            "language": lang,
            "filePath": target,
            "status": "passed" if ok else "failed",
            "exitCode": int(res.get("exitCode", 0 if ok else 1)),
            "durationMs": int(res.get("durationMs") or max(1, int((time.perf_counter() - t0) * 1000))),
            "logs": logs,
            "diagnostics": diagnostics,
        }

    if lang == "json":
        try:
            parsed = json.loads(content)
            summary = (
                f"Valid JSON object with {len(parsed)} top-level keys."
                if isinstance(parsed, dict)
                else f"Valid JSON array with {len(parsed)} items."
                if isinstance(parsed, list)
                else f"Valid JSON primitive ({type(parsed).__name__})."
            )
            logs.append(_log_entry(2, "info", "json", summary))
            status_val, exit_code = "passed", 0
        except json.JSONDecodeError as exc:
            diagnostics.append({"line": exc.lineno, "col": exc.colno, "severity": "error", "message": exc.msg})
            logs.append(_log_entry(2, "error", "json", f"Line {exc.lineno}, col {exc.colno}: {exc.msg}"))
            status_val, exit_code = "failed", 1
        return {
            "command": command,
            "language": lang,
            "filePath": target,
            "status": status_val,
            "exitCode": exit_code,
            "durationMs": max(1, int((time.perf_counter() - t0) * 1000)),
            "logs": logs,
            "diagnostics": diagnostics,
        }

    if lang == "markdown":
        in_fence = False
        fence_line = 0
        headings = 0
        words = len(content.split())
        for idx, line in enumerate(content.splitlines(), start=1):
            stripped = line.strip()
            if stripped.startswith("```"):
                in_fence = not in_fence
                fence_line = idx if in_fence else 0
            elif not in_fence:
                if re.match(r"^#{1,6}\s+\S", stripped):
                    headings += 1
                empty_link = re.search(r"\[[^\]]+\]\(\s*\)", line)
                if empty_link:
                    diagnostics.append(
                        {
                            "line": idx,
                            "col": empty_link.start() + 1,
                            "severity": "warning",
                            "message": "Markdown link has an empty URL target.",
                        }
                    )
        if in_fence:
            diagnostics.append(
                {"line": fence_line, "col": 1, "severity": "error", "message": "Unclosed fenced code block."}
            )
        has_error = any(d["severity"] == "error" for d in diagnostics)
        logs.append(
            _log_entry(
                2,
                "error" if has_error else "info",
                "markdown",
                f"Checked {headings} headings, {words} words ({len(diagnostics)} diagnostics).",
            )
        )
        return {
            "command": command,
            "language": lang,
            "filePath": target,
            "status": "failed" if has_error else "passed",
            "exitCode": 1 if has_error else 0,
            "durationMs": max(1, int((time.perf_counter() - t0) * 1000)),
            "logs": logs,
            "diagnostics": diagnostics,
        }

    if lang == "csv":
        rows = list(csv.reader(io.StringIO(content)))
        if not rows:
            diagnostics.append({"line": 1, "col": 1, "severity": "warning", "message": "CSV file is empty."})
        else:
            expected_cols = len(rows[0])
            for idx, row in enumerate(rows[1:], start=2):
                if row and len(row) != expected_cols:
                    diagnostics.append(
                        {
                            "line": idx,
                            "col": 1,
                            "severity": "error",
                            "message": f"Expected {expected_cols} columns, found {len(row)}.",
                        }
                    )
        has_error = any(d["severity"] == "error" for d in diagnostics)
        logs.append(
            _log_entry(
                2,
                "error" if has_error else "info",
                "csv",
                f"Parsed {len(rows)} CSV rows ({len(diagnostics)} diagnostics).",
            )
        )
        return {
            "command": command,
            "language": lang,
            "filePath": target,
            "status": "failed" if has_error else "passed",
            "exitCode": 1 if has_error else 0,
            "durationMs": max(1, int((time.perf_counter() - t0) * 1000)),
            "logs": logs,
            "diagnostics": diagnostics,
        }

    diagnostics = _check_balanced_delimiters(content)
    has_error = any(d["severity"] == "error" for d in diagnostics)
    logs.append(
        _log_entry(
            2,
            "error" if has_error else "info",
            lang,
            f"Validated {len(content.splitlines())} lines of {lang} ({len(diagnostics)} syntax diagnostics).",
        )
    )
    return {
        "command": command,
        "language": lang,
        "filePath": target,
        "status": "failed" if has_error else "passed",
        "exitCode": 1 if has_error else 0,
        "durationMs": max(1, int((time.perf_counter() - t0) * 1000)),
        "logs": logs,
        "diagnostics": diagnostics,
    }
