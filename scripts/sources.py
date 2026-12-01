"""Read-only adapters with explicit field allowlists."""
import datetime as dt
from decimal import Decimal, InvalidOperation
import html
import os
import re
from urllib.parse import quote

from common import DATASETS, SourceError, provenance, query, request

OR = "OpenRouter"
HF = "Hugging Face"
HN = "Hacker News / Algolia"
GH = "GitHub"
RANKING_PAGE = "https://openrouter.ai/rankings"
API = {key: item[2] for key, item in DATASETS.items()}

TOPIC_RULES = {
    "pricing": r"\b(pric(?:e|ing)|costs?|expensive|cheap|billing|credits?)\b",
    "integration": r"\b(api|sdk|integration|openai.compatible|mcp|tool.calling)\b",
    "performance": r"\b(latency|performance|speed|benchmark|slow|throughput|quality)\b",
    "deployment": r"\b(self.host|deploy\w*|local|ollama|vllm|open.weights?)\b",
    "availability": r"\b(outage|downtime|limit\w*|availability|quota|error\w*)\b",
    "access": r"\b(access|license|licensing|privacy|censor\w*|open.source)\b",
}


def topics(title):
    return [name for name, pattern in TOPIC_RULES.items() if re.search(pattern, title, re.I)]


def required_list(payload, key=None):
    values = payload[key] if key else payload
    if not isinstance(values, list) or any(not isinstance(row, dict) for row in values):
        raise SourceError("响应列表结构发生变化")
    return values


def strings(values):
    return [x for x in values if isinstance(x, str)] if isinstance(values, list) else None


def metric(value):
    return value if type(value) is int and value >= 0 else None


def price(value):
    if value is None or value == "":
        return None
    try:
        result = Decimal(str(value)) * 1_000_000
        return format(result, "f") if result.is_finite() and result >= 0 else None
    except (InvalidOperation, ValueError):
        return None


def openrouter_company(model_id, companies, author=None):
    prefix = model_id.split("/")[0] if "/" in model_id else None
    author = author or (prefix if prefix and not prefix.startswith("~") else None)
    explicit = next((x["id"] for x in companies if model_id in x["openrouter_model_ids"]), None)
    return explicit or next((x["id"] for x in companies if author and x["openrouter_author"] == author), None)


def models(companies, at):
    endpoint = API["models"]
    payload = request(endpoint)
    items = required_list(payload, "data")
    if not items:
        raise SourceError("目录为空，保留上次成功目录")
    rows = []
    for item in items:
        model_id = item["id"]
        arch = item.get("architecture") or {}
        prices = item.get("pricing") or {}
        top = item.get("top_provider") or {}
        link = f"https://openrouter.ai/{quote(model_id, safe='/~:')}"
        hf_id = item.get("hugging_face_id")
        rows.append(dict(
            id=model_id, kind="model", company_id=openrouter_company(model_id, companies),
            name=item["name"], author=model_id.split("/")[0] if "/" in model_id else None,
            permaslug=item.get("canonical_slug") or None, hf_model_id=hf_id or None,
            context_tokens=metric(item.get("context_length")), max_output_tokens=metric(top.get("max_completion_tokens")),
            input_usd_per_million=price(prices.get("prompt")), output_usd_per_million=price(prices.get("completion")),
            input_modalities=strings(arch.get("input_modalities")), output_modalities=strings(arch.get("output_modalities")),
            supported_parameters=strings(item.get("supported_parameters")),
            **provenance(OR, link, endpoint, at, "OpenRouter 目录的每 Token USD 报价换算为每百万 Token。上下文、模态和支持参数来自目录，价格可能随路由变化。"),
        ))
    return rows


def usage_api(companies, at, start_date=None, end_date=None):
    endpoint = API["usage_api"]
    token = os.getenv("OPENROUTER_API_KEY")
    if not token:
        raise SourceError("缺少 OPENROUTER_API_KEY（匿名实测 HTTP 401）")
    params = {k: v for k, v in {"start_date": start_date, "end_date": end_date}.items() if v}
    endpoint = query(endpoint, **params) if params else endpoint
    payload = request(endpoint, token=token)
    records = required_list(payload, "data")
    if not records:
        raise SourceError("日用量响应为空")
    as_of = payload["meta"]["as_of"]
    dt.datetime.fromisoformat(as_of)
    rows = []
    for row in records:
        date = dt.date.fromisoformat(row["date"]).isoformat()
        slug, tokens = row["model_permaslug"], row["total_tokens"]
        if not isinstance(tokens, str) or not re.fullmatch(r"[0-9]+", tokens):
            raise SourceError("Token 字段格式发生变化")
        rows.append(dict(id=f"api:{date}:{slug}", kind="usage_api", date=date, model_id=slug,
                         company_id=openrouter_company(slug, companies), total_tokens=tokens,
                         as_of=as_of, is_other=slug == "other",
                         attribution=f"Source: OpenRouter (openrouter.ai/rankings), as of {as_of}.",
                         **provenance(OR, RANKING_PAGE, endpoint, at,
                                      "官方 API 回溯。UTC 日内前 50 个公开模型的输入加输出 Token。未入榜模型并入 other。各提供方 tokenizer 口径可能不同。")))
    return rows


def clean_html(value):
    return html.unescape(re.sub(r"<[^>]+>", "", value)).strip()


def usage_public(companies, at):
    endpoint = API["usage_public"]
    page = request(endpoint, as_json=False)
    caption = re.search(r"<caption[^>]*>([^<]*over the last 24 complete hours[^<]*)</caption>", page, re.I)
    if not caption:
        raise SourceError("未找到公开排行榜的 24 小时摘要")
    through = re.search(r'Usage data through.*?<time[^>]*datetime="([^"]+)"', page, re.I | re.S)
    data_through = through.group(1)[:10] if through else None
    if data_through:
        dt.date.fromisoformat(data_through)
    table = page[caption.end():page.index("</table>", caption.end())]
    rows = []
    for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", table, re.S):
        cells = [clean_html(cell) for cell in re.findall(r"<t[dh]\b[^>]*>(.*?)</t[dh]>", row, re.S)]
        if len(cells) != 5 or not cells[0].isdigit():
            continue
        rank, name, author, tokens, change = cells
        if not re.fullmatch(r"[\d,.]+(?:[KMBTQ])?(?: tokens)?", tokens, re.I):
            raise SourceError("榜单展示用量格式发生变化")
        rows.append(dict(id=f"public:{rank}", kind="usage_public", rank=int(rank), name=name,
                         author=author, company_id=openrouter_company("", companies, author),
                         display_tokens=tokens, display_change=change, page_data_through=data_through,
                         attribution=f"Source: OpenRouter (openrouter.ai/rankings), as of {at}.",
                         **provenance(OR, RANKING_PAGE, endpoint, at,
                                      "公开 Today 榜单最近 24 个完整小时，保留页面四舍五入后的数值。本地采集时间用于署名，日趋势另取官方 API。")))
    if len(rows) < 3 or [r["rank"] for r in rows] != list(range(1, len(rows) + 1)):
        raise SourceError("公开排行榜条目不完整")
    return rows


def huggingface(company, account, at):
    endpoint = query(API["huggingface"], author=account, limit=40, sort="downloads", direction=-1)
    token = os.getenv("HF_TOKEN") or None
    rows = []
    for item in required_list(request(endpoint, token=token)):
        model_id = item["id"]
        if item.get("private") is not False or model_id.split("/")[0].casefold() != account.casefold():
            continue
        link = "https://huggingface.co/" + quote(model_id, safe="/")
        rows.append(dict(id=model_id, kind="hf_model", company_id=company["id"], account=account,
                         downloads_30d=metric(item.get("downloads")), likes=metric(item.get("likes")),
                         tags=strings(item.get("tags")), pipeline_tag=item.get("pipeline_tag"),
                         **provenance(HF, link, endpoint, at,
                                      "账号下按 downloads 排序最多 40 个公开模型仓库。下载为近 30 天统计，点赞为当前累计数。")))
    return rows


def hackernews(company, keyword, at):
    upper = int(dt.datetime.fromisoformat(at).timestamp())
    lower = upper - 365 * 86400
    endpoint = query(API["hackernews"], query=keyword, tags="story", hitsPerPage=30,
                     numericFilters=f"created_at_i>={lower},created_at_i<={upper}")
    payload = request(endpoint)
    rows = []
    for item in required_list(payload, "hits"):
        story_id = str(item["objectID"])
        if not story_id.isdigit():
            raise SourceError("HN story ID 格式发生变化")
        title = item.get("title")
        # Relevant search hits may match only story text or fuzzy terms. Require the configured phrase in the title.
        if not title or not re.search(r"(?<!\w)" + re.escape(keyword) + r"(?!\w)", title, re.I):
            continue
        link = f"https://news.ycombinator.com/item?id={story_id}"
        rows.append(dict(id=story_id, kind="hn_story", published_at=item.get("created_at"),
                         points=metric(item.get("points")), comments=metric(item.get("num_comments")),
                         topics=topics(title), **provenance(HN, link, endpoint, at,
                         "最近 365 天，每关键词最多 30 条相关度排序的 story，要求标题出现完整关键词。分类源自标题匹配，积分及评论数为采集时点。")))
    return rows


def github(company, repo, kind, at):
    root = API["github"] + "/" + quote(repo, safe="/")
    token = os.getenv("GITHUB_API_TOKEN") or None
    base = f"https://github.com/{repo}"
    if kind == "repo":
        item = request(root, token=token)
        if item.get("private") is not False or str(item.get("full_name")).casefold() != repo.casefold():
            raise SourceError("仓库不是已核实的公开仓库")
        return [dict(id=f"repo:{repo}", kind="repo", company_id=company["id"], repo=repo,
                     stars=metric(item.get("stargazers_count")), forks=metric(item.get("forks_count")),
                     published_at=item.get("created_at"), pushed_at=item.get("pushed_at"),
                     **provenance(GH, base, root, at, "公开配置仓库的 Star、Fork 与最近推送时间。"))]
    endpoint = query(f"{root}/{kind}", per_page=20, **({"state": "all", "sort": "updated"} if kind == "issues" else {}))
    rows = []
    for item in required_list(request(endpoint, token=token)):
        if "pull_request" in item or item.get("draft"):
            continue
        if kind == "issues":
            number = item["number"]
            row = dict(id=f"issue:{repo}:{number}", kind="issue", number=number,
                       published_at=item.get("created_at"), state=item.get("state"), comments=metric(item.get("comments")))
            link, method = f"{base}/issues/{number}", "按更新时间抓取首 20 条记录，排除 PR。编号、状态、时间及评论数来自公开 Issue。"
        else:
            row = dict(id=f"release:{repo}:{item['id']}", kind="release", tag=item["tag_name"],
                       published_at=item.get("published_at"), prerelease=item.get("prerelease"))
            link, method = item["html_url"], "抓取首 20 条公开 Release，记录版本标签、发布时间及预发布状态。"
        rows.append(dict(**row, company_id=company["id"], repo=repo,
                         **provenance(GH, link, endpoint, at, method)))
    return rows
