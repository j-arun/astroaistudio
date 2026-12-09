#!/usr/bin/env python3
"""
Standalone runner wrapper for public/assets/aistudio/compress_prompt_v2_2d1216bb.py.
Keeps the user's compressor script completely untouched and provides a zero-dependency
token estimator fallback when tiktoken/anthropic are not installed in the container.
"""
import importlib.util
import json
import os
import re
import sys
import types


def _ensure_tokenizer_shim() -> str:
    has_anthropic = importlib.util.find_spec("anthropic") is not None and importlib.util.find_spec("tokenizers") is not None
    if has_anthropic:
        return "anthropic"
    has_tiktoken = importlib.util.find_spec("tiktoken") is not None
    if has_tiktoken:
        return "tiktoken"

    # Provide lightweight deterministic proxy matching cl100k-style BPE granularity (leading-space merged word/number/punct runs)
    token_re = re.compile(r" ?[A-Za-z]{1,7}| ?\d{1,3}| ?[^\sA-Za-z\d]+|\s+")

    class _FallbackEncoding:
        def encode(self, text: str):
            return token_re.findall(text or "")

    tiktoken_mod = types.ModuleType("tiktoken")
    tiktoken_mod.get_encoding = lambda _name="cl100k_base": _FallbackEncoding()
    sys.modules["tiktoken"] = tiktoken_mod
    return "regex-proxy"


def _load_compressor_module():
    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    script_path = os.path.join(repo_root, "public", "assets", "aistudio", "compress_prompt_v2_2d1216bb.py")
    if not os.path.exists(script_path):
        raise FileNotFoundError(f"Compressor script not found at {script_path}")
    spec = importlib.util.spec_from_file_location("compress_prompt_v2", script_path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Failed to load spec from {script_path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8")

    tokenizer_backend = _ensure_tokenizer_shim()
    mod = _load_compressor_module()

    if len(sys.argv) > 1 and sys.argv[1] != "-":
        with open(sys.argv[1], "r", encoding="utf-8") as fh:
            src = fh.read()
    else:
        src = sys.stdin.read()

    t_orig = mod.tok(src)
    s0, log = mod.dedup(src)
    out, legend = mod.encode(s0)
    round_trip_verified = mod.decode(out, legend) == s0
    t_clean = mod.tok(out)
    saved_pct = round(100.0 * (t_orig - t_clean) / t_orig, 1) if t_orig > 0 else 0.0

    removed_categories = [
        {
            "category": cat,
            "lines": len(lines_list),
            "tokens": mod.tok("\n".join(lines_list)),
        }
        for cat, lines_list in sorted(log.items(), key=lambda kv: -mod.tok("\n".join(kv[1])))
    ]

    result = {
        "cleanedPrompt": out,
        "originalChars": len(src),
        "cleanedChars": len(out),
        "originalTokens": t_orig,
        "cleanedTokens": t_clean,
        "savedPercent": saved_pct,
        "roundTripVerified": round_trip_verified,
        "tokenizerBackend": tokenizer_backend,
        "removedCategories": removed_categories,
    }
    sys.stdout.write(json.dumps(result, ensure_ascii=True))


if __name__ == "__main__":
    main()
