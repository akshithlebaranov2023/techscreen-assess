"""Code execution service via OnlineCompiler.io with bundled single-call test harness."""

import asyncio
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Any

import httpx

from app.config import get_settings

LANGUAGE_MAP: dict[str, dict[str, Any]] = {
    "python": {"onlinecompiler_lang": "python-3", "judge0_id": 71, "ext": ".py"},
    "cpp": {"onlinecompiler_lang": "cpp-17", "judge0_id": 54, "ext": ".cpp"},
    "java": {"onlinecompiler_lang": "java-17", "judge0_id": 62, "ext": ".java"},
}


async def execute_code(
    language: str,
    source_code: str,
    stdin_data: str = "",
    timeout_seconds: int = 8,
) -> dict[str, Any]:
    """Execute source code via OnlineCompiler.io, local compilers, or zero-key Judge0 CE/Wandbox fallback."""
    lang = language.lower().strip()
    if lang not in LANGUAGE_MAP:
        return {
            "stdout": "",
            "stderr": f"Unsupported language: {language}",
            "exit_code": 1,
            "execution_time_ms": 0,
            "runner_mode": "unsupported",
        }

    settings = get_settings()
    if settings.ONLINECOMPILER_API_KEY.strip():
        remote = await _run_online_compiler(
            api_url=settings.ONLINECOMPILER_API_URL,
            api_key=settings.ONLINECOMPILER_API_KEY.strip(),
            language=lang,
            source_code=source_code,
            stdin_data=stdin_data,
            timeout_seconds=timeout_seconds,
        )
        if remote.get("runner_mode") != "onlinecompiler_error":
            return remote

    if lang == "python":
        return await _run_local_python(source_code, stdin_data, timeout_seconds)

    if lang == "java":
        local_java = await _run_local_java(source_code, stdin_data, timeout_seconds)
        if local_java is not None:
            return local_java

    if lang == "cpp":
        local_cpp = await _run_local_cpp(source_code, stdin_data, timeout_seconds)
        if local_cpp is not None:
            return local_cpp

    judge0_res = await _run_judge0_ce(lang, source_code, stdin_data, timeout_seconds)
    if judge0_res is not None:
        return judge0_res

    wandbox_res = await _run_wandbox(lang, source_code, stdin_data, timeout_seconds)
    if wandbox_res is not None:
        return wandbox_res

    return {
        "stdout": "",
        "stderr": (
            f"No compiler backend available for {lang.upper()}. "
            "Configure ONLINECOMPILER_API_KEY in .env or install a local compiler."
        ),
        "exit_code": 1,
        "execution_time_ms": 0,
        "runner_mode": "local_unavailable",
    }


async def _run_online_compiler(
    api_url: str,
    api_key: str,
    language: str,
    source_code: str,
    stdin_data: str,
    timeout_seconds: int,
) -> dict[str, Any]:
    """Call OnlineCompiler.io (Judge0-compatible REST API)."""
    lang_cfg = LANGUAGE_MAP[language]
    payload = {
        "compiler": lang_cfg["onlinecompiler_lang"],
        "language_id": lang_cfg["judge0_id"],
        "code": source_code,
        "source_code": source_code,
        "input": stdin_data,
        "stdin": stdin_data,
    }
    headers = {
        "Authorization": f"Bearer {api_key}",
        "X-API-Key": api_key,
        "Content-Type": "application/json",
    }

    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=timeout_seconds + 8) as client:
            resp = await client.post(api_url, json=payload, headers=headers)
            elapsed_ms = int((time.perf_counter() - started) * 1000)

            if resp.status_code >= 400:
                if language == "python":
                    return await _run_local_python(source_code, stdin_data, timeout_seconds)
                return {
                    "stdout": "",
                    "stderr": f"Compiler service error ({resp.status_code}): {resp.text[:300]}",
                    "exit_code": 1,
                    "execution_time_ms": elapsed_ms,
                    "runner_mode": "onlinecompiler_error",
                }

            data = resp.json()
            stdout = (data.get("output") or data.get("stdout") or "").rstrip("\r\n")
            stderr = (
                data.get("error")
                or data.get("stderr")
                or data.get("compile_output")
                or ""
            ).rstrip("\r\n")
            exit_code = int(data.get("exit_code", 0 if not stderr else 1))
            return {
                "stdout": stdout,
                "stderr": stderr,
                "exit_code": exit_code,
                "execution_time_ms": elapsed_ms,
                "runner_mode": "onlinecompiler",
            }
    except Exception as exc:
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        if language == "python":
            return await _run_local_python(source_code, stdin_data, timeout_seconds)
        return {
            "stdout": "",
            "stderr": f"Compiler request failed: {exc}",
            "exit_code": 1,
            "execution_time_ms": elapsed_ms,
            "runner_mode": "onlinecompiler_error",
        }


async def _run_local_python(
    source_code: str,
    stdin_data: str,
    timeout_seconds: int,
) -> dict[str, Any]:
    """Run Python snippet in an isolated subprocess for local development without API keys."""

    def _exec_sync() -> dict[str, Any]:
        started = time.perf_counter()
        with tempfile.NamedTemporaryFile(
            mode="w",
            suffix=".py",
            encoding="utf-8",
            delete=False,
        ) as tmp:
            tmp.write(source_code)
            tmp_path = tmp.name

        try:
            safe_env = {
                "PATH": os.environ.get("PATH", ""),
                "PYTHONIOENCODING": "utf-8",
            }
            if os.name == "nt":
                safe_env["SYSTEMROOT"] = os.environ.get("SYSTEMROOT", r"C:\Windows")
                safe_env["SYSTEMDRIVE"] = os.environ.get("SYSTEMDRIVE", "C:")
                safe_env["TEMP"] = os.environ.get("TEMP", tempfile.gettempdir())
                safe_env["TMP"] = os.environ.get("TMP", tempfile.gettempdir())

            proc = subprocess.run(
                [sys.executable, "-I", tmp_path],
                input=stdin_data,
                capture_output=True,
                text=True,
                timeout=timeout_seconds,
                env=safe_env,
            )
            elapsed_ms = int((time.perf_counter() - started) * 1000)
            return {
                "stdout": (proc.stdout or "").rstrip("\r\n"),
                "stderr": (proc.stderr or "").rstrip("\r\n"),
                "exit_code": proc.returncode,
                "execution_time_ms": elapsed_ms,
                "runner_mode": "local_python_sandbox",
            }
        except subprocess.TimeoutExpired:
            elapsed_ms = int((time.perf_counter() - started) * 1000)
            return {
                "stdout": "",
                "stderr": f"Time Limit Exceeded ({timeout_seconds}s)",
                "exit_code": 124,
                "execution_time_ms": elapsed_ms,
                "runner_mode": "local_python_sandbox",
            }
        finally:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass

    return await asyncio.to_thread(_exec_sync)


def _safe_subprocess_env() -> dict[str, str]:
    safe_env = {"PATH": os.environ.get("PATH", "")}
    for key in ("SYSTEMROOT", "SYSTEMDRIVE", "TEMP", "TMP", "JAVA_HOME"):
        if os.environ.get(key):
            safe_env[key] = os.environ[key]
    return safe_env


async def _run_local_java(
    source_code: str,
    stdin_data: str,
    timeout_seconds: int,
) -> dict[str, Any] | None:
    """Compile and run Java locally using system JDK if javac and java are available."""
    javac_bin = shutil.which("javac")
    java_bin = shutil.which("java")
    if not javac_bin or not java_bin:
        return None

    def _exec_sync() -> dict[str, Any]:
        started = time.perf_counter()
        match = re.search(r"public\s+class\s+([A-Za-z_][A-Za-z0-9_]*)", source_code)
        class_name = match.group(1) if match else "Main"
        safe_env = _safe_subprocess_env()

        with tempfile.TemporaryDirectory() as tmpdir:
            java_file = os.path.join(tmpdir, f"{class_name}.java")
            with open(java_file, "w", encoding="utf-8") as fh:
                fh.write(source_code)

            try:
                comp = subprocess.run(
                    [javac_bin, "-encoding", "UTF-8", java_file],
                    cwd=tmpdir,
                    capture_output=True,
                    text=True,
                    timeout=max(12, timeout_seconds + 6),
                    env=safe_env,
                )
            except subprocess.TimeoutExpired:
                return {
                    "stdout": "",
                    "stderr": "Compilation timed out",
                    "exit_code": 124,
                    "execution_time_ms": int((time.perf_counter() - started) * 1000),
                    "runner_mode": "local_java_sandbox",
                }

            if comp.returncode != 0:
                return {
                    "stdout": "",
                    "stderr": (comp.stderr or comp.stdout or "Java compilation failed").rstrip("\r\n"),
                    "exit_code": comp.returncode,
                    "execution_time_ms": int((time.perf_counter() - started) * 1000),
                    "runner_mode": "local_java_sandbox",
                }

            try:
                run = subprocess.run(
                    [java_bin, "-cp", tmpdir, class_name],
                    cwd=tmpdir,
                    input=stdin_data,
                    capture_output=True,
                    text=True,
                    timeout=timeout_seconds,
                    env=safe_env,
                )
                return {
                    "stdout": (run.stdout or "").rstrip("\r\n"),
                    "stderr": (run.stderr or "").rstrip("\r\n"),
                    "exit_code": run.returncode,
                    "execution_time_ms": int((time.perf_counter() - started) * 1000),
                    "runner_mode": "local_java_sandbox",
                }
            except subprocess.TimeoutExpired:
                return {
                    "stdout": "",
                    "stderr": f"Time Limit Exceeded ({timeout_seconds}s)",
                    "exit_code": 124,
                    "execution_time_ms": int((time.perf_counter() - started) * 1000),
                    "runner_mode": "local_java_sandbox",
                }

    return await asyncio.to_thread(_exec_sync)


async def _run_local_cpp(
    source_code: str,
    stdin_data: str,
    timeout_seconds: int,
) -> dict[str, Any] | None:
    """Compile and run C++17 locally if g++ or clang++ is installed."""
    compiler_bin = shutil.which("g++") or shutil.which("clang++")
    if not compiler_bin:
        return None

    def _exec_sync() -> dict[str, Any]:
        started = time.perf_counter()
        safe_env = _safe_subprocess_env()

        with tempfile.TemporaryDirectory() as tmpdir:
            cpp_file = os.path.join(tmpdir, "main.cpp")
            out_bin = os.path.join(tmpdir, "main.exe" if os.name == "nt" else "main")
            with open(cpp_file, "w", encoding="utf-8") as fh:
                fh.write(source_code)

            try:
                comp = subprocess.run(
                    [compiler_bin, "-std=c++17", "-O2", cpp_file, "-o", out_bin],
                    cwd=tmpdir,
                    capture_output=True,
                    text=True,
                    timeout=max(12, timeout_seconds + 6),
                    env=safe_env,
                )
            except subprocess.TimeoutExpired:
                return {
                    "stdout": "",
                    "stderr": "Compilation timed out",
                    "exit_code": 124,
                    "execution_time_ms": int((time.perf_counter() - started) * 1000),
                    "runner_mode": "local_cpp_sandbox",
                }

            if comp.returncode != 0:
                return {
                    "stdout": "",
                    "stderr": (comp.stderr or comp.stdout or "C++ compilation failed").rstrip("\r\n"),
                    "exit_code": comp.returncode,
                    "execution_time_ms": int((time.perf_counter() - started) * 1000),
                    "runner_mode": "local_cpp_sandbox",
                }

            try:
                run = subprocess.run(
                    [out_bin],
                    cwd=tmpdir,
                    input=stdin_data,
                    capture_output=True,
                    text=True,
                    timeout=timeout_seconds,
                    env=safe_env,
                )
                return {
                    "stdout": (run.stdout or "").rstrip("\r\n"),
                    "stderr": (run.stderr or "").rstrip("\r\n"),
                    "exit_code": run.returncode,
                    "execution_time_ms": int((time.perf_counter() - started) * 1000),
                    "runner_mode": "local_cpp_sandbox",
                }
            except subprocess.TimeoutExpired:
                return {
                    "stdout": "",
                    "stderr": f"Time Limit Exceeded ({timeout_seconds}s)",
                    "exit_code": 124,
                    "execution_time_ms": int((time.perf_counter() - started) * 1000),
                    "runner_mode": "local_cpp_sandbox",
                }

    return await asyncio.to_thread(_exec_sync)


async def _run_judge0_ce(
    language: str,
    source_code: str,
    stdin_data: str,
    timeout_seconds: int,
) -> dict[str, Any] | None:
    """Zero-key public Judge0 CE fallback for remote C++/Java execution."""
    lang_cfg = LANGUAGE_MAP.get(language)
    if not lang_cfg:
        return None
    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=timeout_seconds + 12) as client:
            resp = await client.post(
                "https://ce.judge0.com/submissions/?base64_encoded=false&wait=true",
                json={
                    "language_id": lang_cfg["judge0_id"],
                    "source_code": source_code,
                    "stdin": stdin_data,
                },
            )
            if resp.status_code >= 400:
                return None
            data = resp.json()
            elapsed_ms = int((time.perf_counter() - started) * 1000)
            status_obj = data.get("status") or {}
            status_id = int(status_obj.get("id", 0))
            stdout = (data.get("stdout") or "").rstrip("\r\n")
            compile_err = (data.get("compile_output") or "").rstrip("\r\n")
            runtime_err = (data.get("stderr") or data.get("message") or "").rstrip("\r\n")
            stderr = compile_err or runtime_err
            if status_id == 3:
                exit_code = 0
            else:
                exit_code = 1
                if not stderr:
                    stderr = str(status_obj.get("description") or "Execution failed")
            return {
                "stdout": stdout,
                "stderr": stderr,
                "exit_code": exit_code,
                "execution_time_ms": elapsed_ms,
                "runner_mode": "judge0_ce_public",
            }
    except Exception:
        return None


async def _run_wandbox(
    language: str,
    source_code: str,
    stdin_data: str,
    timeout_seconds: int,
) -> dict[str, Any] | None:
    """Secondary zero-key public Wandbox fallback for C++/Java."""
    compiler_map = {
        "cpp": "gcc-head",
        "java": "openjdk-jdk-21+35",
        "python": "cpython-3.12.7",
    }
    compiler = compiler_map.get(language)
    if not compiler:
        return None
    code_to_send = (
        re.sub(r"\bpublic\s+class\s+", "class ", source_code, count=1)
        if language == "java"
        else source_code
    )
    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=timeout_seconds + 12) as client:
            resp = await client.post(
                "https://wandbox.org/api/compile.json",
                json={"compiler": compiler, "code": code_to_send, "stdin": stdin_data},
            )
            if resp.status_code >= 400:
                return None
            data = resp.json()
            elapsed_ms = int((time.perf_counter() - started) * 1000)
            exit_code = int(data.get("status", 1))
            stdout = (data.get("program_output") or "").rstrip("\r\n")
            stderr = (
                data.get("compiler_error")
                or data.get("program_error")
                or data.get("compiler_message")
                or ""
            ).rstrip("\r\n")
            return {
                "stdout": stdout,
                "stderr": stderr,
                "exit_code": exit_code,
                "execution_time_ms": elapsed_ms,
                "runner_mode": "wandbox_public",
            }
    except Exception:
        return None


def _bundle_python_harness(source_code: str, test_cases: list[dict[str, Any]]) -> str:
    """Wrap all test cases into one Python execution script to save compiler credits."""
    inputs = [str(tc.get("input", "")) for tc in test_cases]
    return (
        "import base64, io, json, sys, traceback\n"
        f"_USER_CODE = {json.dumps(source_code)}\n"
        f"_CASE_INPUTS = {json.dumps(inputs)}\n"
        "_compiled = compile(_USER_CODE, 'solution.py', 'exec')\n"
        "_real_stdout = sys.stdout\n"
        "for _idx, _inp in enumerate(_CASE_INPUTS, start=1):\n"
        "    _buf = io.StringIO()\n"
        "    sys.stdin = io.StringIO(_inp)\n"
        "    sys.stdout = _buf\n"
        "    _err = ''\n"
        "    try:\n"
        "        exec(_compiled, {'__name__': '__main__'})\n"
        "    except SystemExit:\n"
        "        pass\n"
        "    except Exception as _exc:\n"
        "        _err = f'{type(_exc).__name__}: {_exc}'\n"
        "    _out_b64 = base64.b64encode(_buf.getvalue().encode('utf-8')).decode('ascii')\n"
        "    _err_b64 = base64.b64encode(_err.encode('utf-8')).decode('ascii')\n"
        "    _real_stdout.write(f'__TS_CASE_{_idx}__:{_out_b64}|{_err_b64}\\n')\n"
    )


def _bundle_java_harness(source_code: str, test_cases: list[dict[str, Any]]) -> str | None:
    """Wrap all test cases into a single Java Main execution loop."""
    if not re.search(r"public\s+static\s+void\s+main\s*\(", source_code):
        return None
    patched = re.sub(
        r"public\s+static\s+void\s+main\s*\(",
        "public static void _tsUserMain(",
        source_code,
        count=1,
    )
    b64_inputs = [
        base64.b64encode(str(tc.get("input", "")).encode("utf-8")).decode("ascii")
        for tc in test_cases
    ]
    java_array = ", ".join(f'"{item}"' for item in b64_inputs)
    wrapper_method = f"""
    public static void main(String[] args) {{
        String[] _inputs = new String[]{{{java_array}}};
        java.io.PrintStream _realOut = System.out;
        for (int _i = 0; _i < _inputs.length; _i++) {{
            java.io.ByteArrayOutputStream _baos = new java.io.ByteArrayOutputStream();
            String _err = "";
            try {{
                byte[] _raw = java.util.Base64.getDecoder().decode(_inputs[_i]);
                System.setIn(new java.io.ByteArrayInputStream(_raw));
                System.setOut(new java.io.PrintStream(_baos, true, "UTF-8"));
                _tsUserMain(new String[0]);
            }} catch (Throwable _t) {{
                _err = _t.toString();
            }}
            String _outB64 = java.util.Base64.getEncoder().encodeToString(_baos.toByteArray());
            String _errB64 = java.util.Base64.getEncoder().encodeToString(_err.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            _realOut.println("__TS_CASE_" + (_i + 1) + "__:" + _outB64 + "|" + _errB64);
        }}
    }}
"""
    last_brace = patched.rfind("}")
    if last_brace == -1:
        return None
    return patched[:last_brace] + "\n" + wrapper_method + "\n}"


def _bundle_cpp_harness(source_code: str, test_cases: list[dict[str, Any]]) -> str | None:
    """Wrap all test cases into a single C++ main() execution loop using hex-encoded stdout."""
    if not re.search(r"\bint\s+main\s*\(", source_code):
        return None
    patched = re.sub(r"\bint\s+main\s*\(", "int _tsUserMain(", source_code, count=1)
    escaped_inputs = [json.dumps(str(tc.get("input", ""))) for tc in test_cases]
    cpp_array = ", ".join(escaped_inputs)
    wrapper = f"""
#include <sstream>
#include <iomanip>
int main() {{
    const char* _inputs[] = {{{cpp_array}}};
    int _total = {len(test_cases)};
    auto* _origCin = std::cin.rdbuf();
    auto* _origCout = std::cout.rdbuf();
    for (int _i = 0; _i < _total; ++_i) {{
        std::istringstream _iss(_inputs[_i]);
        std::ostringstream _oss;
        std::cin.clear();
        std::cin.rdbuf(_iss.rdbuf());
        std::cout.rdbuf(_oss.rdbuf());
        _tsUserMain();
        std::cin.rdbuf(_origCin);
        std::cout.rdbuf(_origCout);
        std::string _out = _oss.str();
        std::cout << "__TS_CASE_" << (_i + 1) << "__HEX:";
        for (unsigned char _c : _out) {{
            std::cout << std::hex << std::setw(2) << std::setfill('0') << (int)_c;
        }}
        std::cout << std::dec << "\\n";
    }}
    return 0;
}}
"""
    return patched + "\n" + wrapper


def _parse_bundled_results(
    stdout: str,
    test_cases: list[dict[str, Any]],
    elapsed_ms: int,
) -> list[dict[str, Any]] | None:
    """Parse __TS_CASE_<i>__ lines emitted by the single-call bundled harness."""
    case_map: dict[int, tuple[str, str]] = {}

    for line in stdout.splitlines():
        m_b64 = re.match(r"^__TS_CASE_(\d+)__:([^|]*)\|(.*)$", line.strip())
        if m_b64:
            idx = int(m_b64.group(1))
            out_txt = base64.b64decode(m_b64.group(2)).decode("utf-8", errors="replace").strip()
            err_txt = base64.b64decode(m_b64.group(3)).decode("utf-8", errors="replace").strip()
            case_map[idx] = (out_txt, err_txt)
            continue

        m_hex = re.match(r"^__TS_CASE_(\d+)__HEX:([0-9a-fA-F]*)$", line.strip())
        if m_hex:
            idx = int(m_hex.group(1))
            out_txt = bytes.fromhex(m_hex.group(2)).decode("utf-8", errors="replace").strip()
            case_map[idx] = (out_txt, "")

    if len(case_map) != len(test_cases):
        return None

    per_case_ms = max(1, elapsed_ms // max(1, len(test_cases)))
    results: list[dict[str, Any]] = []
    for idx, tc in enumerate(test_cases, start=1):
        tc_input = str(tc.get("input", ""))
        expected = str(tc.get("expected_output", "")).strip()
        is_hidden = bool(tc.get("is_hidden", False))
        actual, err = case_map[idx]
        ok = (not err) and _normalize_output(actual) == _normalize_output(expected)
        results.append(
            {
                "case_number": idx,
                "is_hidden": is_hidden,
                "passed": ok,
                "input": "[Hidden Test Case]" if is_hidden else tc_input,
                "expected": "[Hidden]" if is_hidden else expected,
                "actual": "[Hidden]" if is_hidden and ok else (actual if not err else f"Error: {err[:180]}"),
                "execution_time_ms": per_case_ms,
            }
        )
    return results


async def grade_test_cases(
    language: str,
    source_code: str,
    test_cases: list[dict[str, Any]],
) -> tuple[int, int, list[dict[str, Any]], str]:
    """Bundle all test cases into ONE execution call to cut compiler credits by ~80%."""
    if not test_cases:
        run_res = await execute_code(language=language, source_code=source_code, stdin_data="")
        passed = 1 if run_res["exit_code"] == 0 else 0
        results = [
            {
                "case_number": 1,
                "is_hidden": False,
                "passed": bool(passed),
                "expected": "(exit code 0)",
                "actual": run_res["stdout"] or run_res["stderr"],
                "execution_time_ms": run_res["execution_time_ms"],
            }
        ]
        summary = f"Executed code ({run_res['runner_mode']}). Exit code: {run_res['exit_code']}."
        return passed, 1, results, summary

    lang = language.lower().strip()
    harness_code: str | None = None
    if lang == "python":
        harness_code = _bundle_python_harness(source_code, test_cases)
    elif lang == "java":
        harness_code = _bundle_java_harness(source_code, test_cases)
    elif lang == "cpp":
        harness_code = _bundle_cpp_harness(source_code, test_cases)

    if harness_code is not None:
        bundled_res = await execute_code(language=lang, source_code=harness_code, stdin_data="")
        if bundled_res["exit_code"] == 0:
            parsed_results = _parse_bundled_results(
                bundled_res["stdout"],
                test_cases,
                bundled_res["execution_time_ms"],
            )
            if parsed_results is not None:
                passed_count = sum(1 for r in parsed_results if r["passed"])
                total_count = len(parsed_results)
                output_lines = [
                    f"Case {r['case_number']} ({'Hidden' if r['is_hidden'] else 'Sample'}): {'PASS' if r['passed'] else 'FAIL'}"
                    for r in parsed_results
                ]
                summary = (
                    f"Passed {passed_count}/{total_count} test cases (1 bundled execution).\n"
                    + "\n".join(output_lines)
                )
                return passed_count, total_count, parsed_results, summary

        # If bundled compile failed cleanly (e.g. syntax error or missing API key), report immediately without N extra calls
        if bundled_res["runner_mode"] == "local_unavailable" or bundled_res["stderr"]:
            err_msg = bundled_res["stderr"][:240]
            results = [
                {
                    "case_number": idx,
                    "is_hidden": bool(tc.get("is_hidden", False)),
                    "passed": False,
                    "input": "[Hidden Test Case]" if tc.get("is_hidden") else str(tc.get("input", "")),
                    "expected": "[Hidden]" if tc.get("is_hidden") else str(tc.get("expected_output", "")),
                    "actual": f"Error: {err_msg}",
                    "execution_time_ms": bundled_res["execution_time_ms"],
                }
                for idx, tc in enumerate(test_cases, start=1)
            ]
            return 0, len(test_cases), results, f"Execution failed: {err_msg}"

    # Fallback only if harness wasn't applicable
    results = []
    passed_count = 0
    total_count = len(test_cases)
    for idx, tc in enumerate(test_cases, start=1):
        tc_input = str(tc.get("input", ""))
        expected = str(tc.get("expected_output", "")).strip()
        is_hidden = bool(tc.get("is_hidden", False))
        res = await execute_code(language=lang, source_code=source_code, stdin_data=tc_input)
        actual = (res["stdout"] or "").strip()
        ok = res["exit_code"] == 0 and _normalize_output(actual) == _normalize_output(expected)
        if ok:
            passed_count += 1
        results.append(
            {
                "case_number": idx,
                "is_hidden": is_hidden,
                "passed": ok,
                "input": "[Hidden Test Case]" if is_hidden else tc_input,
                "expected": "[Hidden]" if is_hidden else expected,
                "actual": "[Hidden]" if is_hidden and ok else (actual if not res["stderr"] else f"Error: {res['stderr'][:200]}"),
                "execution_time_ms": res["execution_time_ms"],
            }
        )

    output_lines = [
        f"Case {r['case_number']} ({'Hidden' if r['is_hidden'] else 'Sample'}): {'PASS' if r['passed'] else 'FAIL'}"
        for r in results
    ]
    summary = f"Passed {passed_count}/{total_count} test cases.\n" + "\n".join(output_lines)
    return passed_count, total_count, results, summary


def _normalize_output(val: str) -> str:
    return "\n".join(line.strip() for line in val.strip().splitlines())
