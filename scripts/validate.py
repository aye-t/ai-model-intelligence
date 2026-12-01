"""Validate config, provenance, references, schema and publication allowlists."""
import datetime as dt
import re
from urllib.parse import urlsplit

from common import CONFIG, DATA, DATASETS, load

BASE = {"id", "kind", "platform", "source_url", "api_url", "collected_at", "methodology", "scopes"}
FIELDS = {
    "model": {"company_id", "name", "author", "permaslug", "hf_model_id", "context_tokens", "max_output_tokens",
              "input_usd_per_million", "output_usd_per_million", "input_modalities", "output_modalities", "supported_parameters"},
    "usage_api": {"date", "model_id", "company_id", "total_tokens", "as_of", "is_other", "attribution"},
    "usage_public": {"rank", "name", "author", "company_id", "display_tokens", "display_change", "page_data_through", "attribution"},
    "hf_model": {"company_id", "account", "downloads_30d", "likes", "tags", "pipeline_tag"},
    "hn_story": {"published_at", "points", "comments", "topics"},
    "repo": {"company_id", "repo", "stars", "forks", "published_at", "pushed_at"},
    "issue": {"company_id", "repo", "number", "published_at", "state", "comments"},
    "release": {"company_id", "repo", "tag", "published_at", "prerelease"},
}
KINDS = {"models": {"model"}, "usage": {"usage_api", "usage_public"}, "ecosystem": {"hf_model"},
         "community": {"hn_story"}, "events": {"repo", "issue", "release"}}
HOSTS = {"OpenRouter": {"openrouter.ai"}, "Hugging Face": {"huggingface.co"},
         "Hacker News / Algolia": {"hn.algolia.com", "news.ycombinator.com"},
         "GitHub": {"api.github.com", "github.com"}}
CONFIG_FIELDS = {"id", "name_zh", "name_en", "aliases", "openrouter_author", "openrouter_model_ids",
                 "huggingface_accounts", "github_repos", "keywords", "competitors", "mapping_sources"}
STATUS_FIELDS = {"source", "platform", "dataset", "scope", "company_id", "source_url", "attempted_at",
                 "last_success_at", "status", "count", "error"}
NUMBERS = {"context_tokens", "max_output_tokens", "downloads_30d", "likes", "comments", "points",
           "stars", "forks", "rank", "number"}
PRICES = {"input_usd_per_million", "output_usd_per_million"}
PRICE_HISTORY_FIELDS = {"id", "kind", "platform", "source_url", "collected_at", "methodology"} | PRICES


def require(condition, message):
    if not condition:
        raise ValueError(message)


def url(value, hosts=None):
    parsed = urlsplit(value)
    require(parsed.scheme == "https" and parsed.hostname and not parsed.username and not parsed.password
            and (hosts is None or parsed.hostname in hosts), f"invalid public URL host: {parsed.hostname}")


def timestamp(value):
    require(isinstance(value, str) and dt.datetime.fromisoformat(value).tzinfo is not None, "invalid timestamp")


def validate_record(row, kinds, company_ids=None):
    kind = row["kind"]
    fields = PRICE_HISTORY_FIELDS if kind == "local_price_observation" else BASE | FIELDS[kind]
    require(kind in kinds and set(row) == fields, f"unexpected fields for {kind}")
    require(isinstance(row["id"], str) and row["id"] and row["methodology"], "missing provenance")
    if company_ids is not None:
        require(row.get("company_id") in company_ids | {None}, "unknown record company")
    timestamp(row["collected_at"])
    for field in {"source_url", "api_url"} & row.keys():
        url(row[field], HOSTS[row["platform"]])
    for field in NUMBERS & row.keys():
        require(row[field] is None or (type(row[field]) is int and row[field] >= 0), f"invalid {field}")
    for field in PRICES & row.keys():
        require(row[field] is None or re.fullmatch(r"\d+(?:\.\d+)?", row[field]), f"invalid {field}")
    if kind == "usage_api":
        dt.date.fromisoformat(row["date"])
        timestamp(row["as_of"])
        require(re.fullmatch(r"\d+", row["total_tokens"])
                and row["attribution"] == f"Source: OpenRouter (openrouter.ai/rankings), as of {row['as_of']}.",
                "invalid official token count or attribution")
    if kind == "hn_story":
        row_id = row["id"]
        require(row_id.isdigit() and row["source_url"] == f"https://news.ycombinator.com/item?id={row_id}",
                "invalid HN identifier")


def validate_snapshot(path, date):
    item = load(path)
    require(set(item) == {"schema_version", "utc_date", "source", "scope", "collected_at", "status", "records"} and
            item["schema_version"] == 1 and item["utc_date"] == date, "invalid snapshot schema")
    timestamp(item["collected_at"])
    status = item["status"]
    key = item["source"]
    require(set(status) == STATUS_FIELDS and status["status"] == "ok" and status["source"] == key
            and item["scope"] == f"{key}:{status['scope']}" and status["error"] is None
            and status["last_success_at"] == item["collected_at"] == status["attempted_at"], "invalid snapshot status")
    dataset, platform, _ = DATASETS[key]
    require(status["platform"] == platform and status["dataset"] == dataset, "invalid snapshot source")
    url(status["source_url"], HOSTS[platform])
    kinds = {"local_price_observation"} if key == "models" else {key} if key.startswith("usage_") else KINDS[dataset]
    for row in item["records"]:
        validate_record(row, kinds)
        require(row["platform"] == platform, "invalid snapshot record platform")


def validate_focus(path, config_path=CONFIG):
    focus = load(path)
    groups = {
        "models": {"name", "position", "spec", "access"},
        "comparisons": {"name", "angle", "question"},
        "signals": {"title", "type", "observation"},
        "experiment": {"title", "hypothesis", "method", "measure"},
    }
    hosts = {
        "maas.xfyun.cn", "iflytekresearch.iflytek.com", "huggingface.co", "ollama.com",
        "github.com", "www.reddit.com", "api-docs.deepseek.com", "openrouter.ai",
        "mistral.ai", "docs.mistral.ai",
    }
    require(set(focus) == set(groups) | {"company_id", "title", "verified_on", "primary_question", "tracked_model_ids"},
            "invalid focus fields")
    require(all(isinstance(focus[key], str) and focus[key].strip() for key in ("title", "primary_question")),
            "missing research heading")
    dt.date.fromisoformat(focus["verified_on"])
    company = next((item for item in load(config_path)["companies"] if item["id"] == focus["company_id"]), None)
    require(company is not None, "unknown research company")
    for model in focus["tracked_model_ids"]:
        require(model.split("/")[0] in company["huggingface_accounts"] and re.fullmatch(
            r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", model), "unverified research model ID")
    for group, fields in groups.items():
        entries = [focus[group]] if group == "experiment" else focus[group]
        require(isinstance(entries, list) and entries, f"missing research group: {group}")
        for entry in entries:
            require(set(entry) == fields | {"links"}, f"invalid research field: {group}")
            require(all(isinstance(entry[key], str) and entry[key].strip() for key in fields), f"missing research text: {group}")
            require(isinstance(entry["links"], list) and entry["links"], f"missing source: {group}")
            for label, target in entry["links"]:
                require(isinstance(label, str) and label.strip(), "missing research source label")
                url(target, hosts)


def validate(root=DATA, config_path=CONFIG):
    config = load(config_path)
    require(set(config) == {"default_company_id", "companies"}, "unexpected config fields")
    ids = {item["id"] for item in config["companies"]}
    require(len(ids) == len(config["companies"]) and config["default_company_id"] in ids, "invalid company IDs")
    mappings = set()
    for item in config["companies"]:
        require(set(item) == CONFIG_FIELDS and re.fullmatch(r"[a-z0-9-]+", item["id"]), "invalid company config")
        require(all(x in ids and x != item["id"] for x in item["competitors"]), "unknown competitor")
        require(all(isinstance(term, str) and 1 <= len(term.strip()) <= 80 for term in item["keywords"]), "invalid keywords")
        evidence = item["mapping_sources"]
        require(set(evidence) == {"official", "openrouter", "huggingface", "github"}, "invalid mapping evidence")
        url(evidence["official"])
        for field, proof, pattern, multiple, host in (
            ("openrouter_author", "openrouter", r"[a-z0-9-]+", False, "openrouter.ai"),
            ("huggingface_accounts", "huggingface", r"[A-Za-z0-9_.-]+", True, "huggingface.co"),
            ("github_repos", "github", r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", True, "github.com"),
        ):
            values = item[field] if multiple else ([item[field]] if item[field] else [])
            proofs = evidence[proof] if multiple else ([evidence[proof]] if evidence[proof] else [])
            require(len(values) == len(proofs), "mapping evidence missing")
            for value, link in zip(values, proofs, strict=True):
                require(re.fullmatch(pattern, value), "invalid mapping identifier")
                require(urlsplit(link).path.rstrip("/").casefold() == f"/{value}".casefold(), "mapping evidence mismatch")
                url(link, {host})
                mapping = (field, value.casefold())
                require(mapping not in mappings, "duplicate company mapping")
                mappings.add(mapping)
        for value in item["openrouter_model_ids"]:
            require(re.fullmatch(r"[~A-Za-z0-9_.-]+/[A-Za-z0-9_.:-]+", value), "invalid OpenRouter model ID")
            require(("model_id", value.casefold()) not in mappings, "duplicate OpenRouter model ID")
            mappings.add(("model_id", value.casefold()))
    status = load(root / "sync_status.json")
    require(set(status) == {"schema_version", "sources", "updated_at"} and status["schema_version"] == 1, "invalid status schema")
    timestamp(status["updated_at"])
    for scope, item in status["sources"].items():
        require(set(item) == STATUS_FIELDS, "unexpected status field")
        dataset, platform, _ = DATASETS[item["source"]]
        require(item["dataset"] == dataset and item["platform"] == platform and scope == f"{item['source']}:{item['scope']}",
                "invalid source status reference")
        url(item["source_url"], HOSTS[platform])
        timestamp(item["attempted_at"])
        if item["last_success_at"]:
            timestamp(item["last_success_at"])
        require(item["status"] in {"ok", "stale", "unavailable"} and item["company_id"] in ids | {None}, "invalid source status")
        require((item["error"] is None) == (item["status"] == "ok"), "inconsistent error and status")
        require(bool(item["last_success_at"]) == (item["status"] != "unavailable"), "inconsistent last success")
        require(type(item["count"]) is int and item["count"] >= 0, "invalid status count")
    for dataset, kinds in KINDS.items():
        payload = load(root / f"{dataset}.json")
        require(set(payload) == {"schema_version", "records", "scopes"} and payload["schema_version"] == 1, "invalid dataset schema")
        records = {row["id"]: row for row in payload["records"]}
        require(len(records) == len(payload["records"]), f"duplicate IDs in {dataset}")
        for row_id, row in records.items():
            validate_record(row, kinds, ids)
            require(row["scopes"] and all(row_id in payload["scopes"][s] for s in row["scopes"]), "orphaned scope")
        for scope, row_ids in payload["scopes"].items():
            require(scope in status["sources"] and status["sources"][scope]["count"] == len(row_ids)
                    and status["sources"][scope]["dataset"] == dataset, "scope count mismatch")
            require(len(set(row_ids)) == len(row_ids) and all(scope in records[i]["scopes"] for i in row_ids),
                    "invalid record membership")
        for scope, item in status["sources"].items():
            if item["dataset"] == dataset and item["status"] != "unavailable":
                require(scope in payload["scopes"], "missing successful scope")
        print(f"{dataset}: {len(records)} valid records")


if __name__ == "__main__":
    validate()
