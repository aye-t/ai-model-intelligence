"""Storage, network policy and common schema for the research workbench."""
import contextlib
import datetime as dt
import fcntl
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import threading
import time
from urllib.parse import urlencode, urlsplit

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
CONFIG = ROOT / "config" / "companies.json"
DATASETS = {
    "models": ("models", "OpenRouter", "https://openrouter.ai/api/v1/models"),
    "usage_api": ("usage", "OpenRouter", "https://openrouter.ai/api/v1/datasets/rankings-daily"),
    "usage_public": ("usage", "OpenRouter", "https://openrouter.ai/rankings?view=daily"),
    "huggingface": ("ecosystem", "Hugging Face", "https://huggingface.co/api/models"),
    "hackernews": ("community", "Hacker News / Algolia", "https://hn.algolia.com/api/v1/search"),
    "github": ("events", "GitHub", "https://api.github.com/repos"),
}
SCHEMA_VERSION = 1
UA = "AI-Model-Intelligence/1.0 (public research metadata)"
LIMITS = {"huggingface.co": 0.45, "api.github.com": 0.8, "hn.algolia.com": 0.35, "openrouter.ai": 0.35}
NEXT_CALL = {}
RATE_LOCK = threading.Lock()


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def today():
    return now()[:10]


def load(path, default=None):
    if not path.exists() and default is not None:
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as handle:
        temporary = Path(handle.name)
        try:
            json.dump(data, handle, ensure_ascii=False, indent=2, allow_nan=False)
            handle.write("\n")
            handle.close()
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


@contextlib.contextmanager
def locked():
    folder = ROOT / ".runtime"
    folder.mkdir(exist_ok=True)
    with (folder / "collect.lock").open("a") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        yield


def query(url, **params):
    return f"{url}?{urlencode(params, doseq=True)}"


class SourceError(Exception):
    pass


def request(url, *, token=None, as_json=True):
    host = urlsplit(url).netloc
    if host not in LIMITS or urlsplit(url).scheme != "https":
        raise SourceError("请求目标未授权")
    if token and not re.fullmatch(r"[A-Za-z0-9_.-]+", token):
        raise SourceError("环境变量中的 API 凭据格式无效")
    accept = "application/vnd.github+json" if host == "api.github.com" else "application/json"
    if not as_json:
        accept = "text/html"
    config = f'header = "Authorization: Bearer {token}"\n' if token else ""
    for attempt in range(2):
        with RATE_LOCK:
            current = time.monotonic()
            scheduled = max(current, NEXT_CALL.get(host, current))
            NEXT_CALL[host] = scheduled + LIMITS[host]
        time.sleep(max(0, scheduled - time.monotonic()))
        with tempfile.TemporaryDirectory() as temporary:
            headers = Path(temporary) / "headers"
            command = [
                "curl", "-q", "--config", "-", "--silent", "--show-error", "--compressed",
                "--proto", "=https", "--connect-timeout", "6", "--max-time", "16",
                "--max-filesize", "12582912", "--user-agent", UA, "--header", f"Accept: {accept}",
                "--dump-header", str(headers), "--write-out", "\n%{http_code}", url,
            ]
            try:
                result = subprocess.run(command, input=config, capture_output=True, text=True,
                                        encoding="utf-8", errors="replace", timeout=20)
            except subprocess.TimeoutExpired:
                result = None
            response_headers = headers.read_text(errors="replace") if headers.exists() else ""
        body, _, code = result.stdout.rpartition("\n") if result else ("", "", "")
        if result and result.returncode == 0 and code == "200":
            if not as_json:
                return body
            try:
                return json.loads(body)
            except ValueError as exc:
                raise SourceError("响应不是有效 JSON") from exc
        rate_limited = code == "429" or (code == "403" and "x-ratelimit-remaining: 0" in response_headers.lower())
        transient = code in {"000", "408", "429", "500", "502", "503", "504"} or not code
        delay_match = re.search(r"^retry-after:\s*(\d+)\s*$", response_headers, re.I | re.M)
        delay = int(delay_match[1]) if delay_match else 2
        if attempt == 0 and transient and delay <= 8 and not rate_limited:
            time.sleep(delay)
            continue
        if rate_limited:
            raise SourceError(f"HTTP {code} · 接口限流")
        if code and code != "000":
            reason = {"401": "认证失败或权限不足", "403": "访问受限", "404": "资源不存在", "402": "服务要求付款"}.get(code, "接口返回异常")
            raise SourceError(f"HTTP {code} · {reason}")
        if result is None or result.returncode == 28:
            raise SourceError("连接或请求超时")
        if result and result.returncode in {35, 51, 60}:
            raise SourceError("TLS 连接或证书验证失败")
        raise SourceError(f"网络请求失败（curl {result.returncode}）")


def provenance(platform, link, endpoint, collected_at, methodology):
    return dict(platform=platform, source_url=link, api_url=endpoint,
                collected_at=collected_at, methodology=methodology)


def empty_dataset():
    return {"schema_version": SCHEMA_VERSION, "records": [], "scopes": {}}


def empty_status():
    return {"schema_version": SCHEMA_VERSION, "sources": {}}
