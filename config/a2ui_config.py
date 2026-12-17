"""Shared A2UI model configuration loader.

Reads ``config/a2ui.example.properties`` first, then overlays the local
``config/a2ui.properties`` (or the file named by ``A2UI_CONFIG_FILE``).
Environment variables take precedence over file values.
"""
from __future__ import annotations

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
CONFIG_DIR = REPO_ROOT / "config"
EXAMPLE_FILE = CONFIG_DIR / "a2ui.example.properties"
LOCAL_FILE = CONFIG_DIR / "a2ui.properties"


def parse_properties(text: str) -> dict[str, str]:
    values: dict[str, str] = {}
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or line.startswith("!"):
            continue
        if "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        if key:
            values[key] = value
    return values


def _read_properties(path: Path) -> dict[str, str]:
    try:
        return parse_properties(path.read_text(encoding="utf-8"))
    except OSError:
        return {}


def config_files() -> list[Path]:
    files = [EXAMPLE_FILE]
    explicit = (os.environ.get("A2UI_CONFIG_FILE") or "").strip()
    files.append(Path(explicit).expanduser() if explicit else LOCAL_FILE)
    return files


def load_config() -> dict[str, str]:
    merged: dict[str, str] = {}
    for path in config_files():
        merged.update(_read_properties(path))
    return merged


def config_value(
    config: dict[str, str],
    key: str,
    env_names: tuple[str, ...] = (),
    default: str = "",
) -> str:
    for name in env_names:
        value = os.environ.get(name)
        if value is not None and value.strip():
            return value.strip()
    value = config.get(key)
    if value is not None and value.strip():
        return value.strip()
    return default


def load_llm_settings(config: dict[str, str] | None = None) -> dict[str, str]:
    cfg = load_config() if config is None else config
    return {
        "base_url": config_value(cfg, "llm.baseUrl", ("A2UI_LLM_BASE",)),
        "model": config_value(cfg, "llm.model", ("A2UI_LLM_MODEL",)),
        "api_key": config_value(cfg, "llm.apiKey", ("A2UI_LLM_API_KEY",)),
        "timeout_ms": config_value(cfg, "llm.timeoutMs", ("A2UI_LLM_TIMEOUT_MS",)),
        "max_tokens": config_value(cfg, "llm.maxTokens", ("A2UI_LLM_MAX_TOKENS",)),
        "thinking": config_value(cfg, "llm.thinking", ("A2UI_LLM_THINKING",)),
    }
