"""Record the first successful observation per source and UTC day in immutable files."""
import hashlib

from common import DATA, DATASETS, load, locked, today, write

HISTORY = DATA / "history"


def project(dataset, key, scope, at):
    rows = [row for row in dataset["records"] if scope in row["scopes"]]
    if key == "models":
        fields = ("id", "input_usd_per_million", "output_usd_per_million", "source_url", "collected_at")
        return [dict({k: row[k] for k in fields}, kind="local_price_observation", platform=row["platform"],
                     methodology="本地采集的 OpenRouter 目录报价，单位 USD / 百万 Token。") for row in rows]
    if key == "usage_api":
        latest = max((row["date"] for row in rows if row["collected_at"] == at), default=None)
        return [row for row in rows if row["date"] == latest and row["collected_at"] == at]
    if key == "hackernews":
        return [dict(row, scopes=[scope]) for row in rows]
    return rows


def index():
    ordered = sorted(HISTORY.glob("*/*.json"))
    days = {}
    for path in ordered:
        day = path.parent.name
        entry = days.setdefault(day, {"date": day, "files": [], "price_path": None})
        relative = path.relative_to(DATA).as_posix()
        entry["files"].append(relative)
        if path.name == "models.json":
            entry["price_path"] = relative
    return {"schema_version": 1, "days": list(days.values())}


def main():
    with locked():
        status = load(DATA / "sync_status.json")["sources"]
        day = today()
        datasets = {}
        for scope, item in status.items():
            at = item["last_success_at"]
            if item["status"] != "ok" or not at or at[:10] != day:
                continue
            key = item["source"]
            suffix = "" if item["scope"] == "all" else "-" + hashlib.sha256(scope.encode()).hexdigest()[:16]
            path = HISTORY / day / f"{key}{suffix}.json"
            if path.exists():
                continue
            dataset = DATASETS[key][0]
            if dataset not in datasets:
                datasets[dataset] = load(DATA / f"{dataset}.json")
            records = project(datasets[dataset], key, scope, at)
            write(path, {"schema_version": 1, "utc_date": day, "source": key, "scope": scope,
                         "collected_at": at, "status": item, "records": records})
        write(HISTORY / "index.json", index())
        print(f"Snapshot index updated for {day} (UTC)")


if __name__ == "__main__":
    main()
