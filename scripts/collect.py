"""Synchronize one or all adapters. A failed scope keeps its last successful records."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import datetime as dt
import functools

from common import CONFIG, DATA, DATASETS, SourceError, empty_dataset, empty_status, load, locked, now, query, write
import sources


def collect_groups(companies, start_date, end_date):
    groups = {}
    for key in ("models", "usage_api", "usage_public"):
        groups[key] = [(key, "all", None, DATASETS[key][2], getattr(sources, key))]
    groups["usage_api"][0] = (*groups["usage_api"][0][:4],
                             functools.partial(sources.usage_api, start_date=start_date, end_date=end_date))
    groups.update(huggingface=[], hackernews=[], github=[])
    for company in companies:
        company_id = company["id"]
        for source, config_key, adapter in (
            ("huggingface", "huggingface_accounts", sources.huggingface),
            ("hackernews", "keywords", sources.hackernews),
        ):
            for value in company[config_key]:
                api = DATASETS[source][2]
                endpoint = query(api, **{("author" if source == "huggingface" else "query"): value})
                groups[source].append((source, f"{company_id}/{value}", company_id, endpoint,
                                       functools.partial(adapter, company, value)))
        for repo in company["github_repos"]:
            for kind in ("repo", "issues", "releases"):
                suffix = "" if kind == "repo" else f"/{kind}"
                endpoint = f"{DATASETS['github'][2]}/{repo}{suffix}"
                groups["github"].append(("github", f"{company_id}/{repo}/{kind}", company_id, endpoint,
                                         functools.partial(sources.github, company, repo, kind)))
    return groups


def run_group(key, group, companies):
    results = []
    verified_repositories = {}
    for source, scope, company_id, endpoint, adapter in group:
        at = now()
        repository, _, resource = scope.rpartition("/")
        try:
            if source == "github" and resource != "repo" and not verified_repositories.get(repository):
                raise SourceError("公开仓库验证未成功，保留上次采集")
            records = adapter(companies, at) if source in {"models", "usage_api", "usage_public"} else adapter(at)
            if any(not row.get("id") for row in records):
                raise SourceError("记录缺少唯一标识")
            if source == "github" and resource == "repo":
                verified_repositories[repository] = bool(records)
            results.append((scope, company_id, endpoint, at, records, None))
        except SourceError as exc:
            results.append((scope, company_id, endpoint, at, None, str(exc)))
        except (TypeError, ValueError, KeyError, IndexError):
            results.append((scope, company_id, endpoint, at, None, "响应结构或字段无效"))
    return key, results


def apply_results(dataset, status, key, results):
    scopes = dataset["scopes"]
    rows = {row["id"]: row for row in dataset["records"]}
    active = {f"{key}:{result[0]}" for result in results}
    for name in list(scopes):
        if name.startswith(f"{key}:") and name not in active:
            del scopes[name]
            status.pop(name, None)
    for scope, company_id, endpoint, at, updates, failure in results:
        name = f"{key}:{scope}"
        previous = scopes.get(name, [])
        last_success = status.get(name, {}).get("last_success_at")
        if failure is None:
            ids = []
            for row in updates:
                old = rows.get(row["id"])
                if old is None or old["collected_at"] <= row["collected_at"]:
                    rows[row["id"]] = row
                ids.append(row["id"])
            if key == "usage_api":
                ids = previous + ids
            scopes[name] = sorted(set(ids))
            last_success = at
        count = len(scopes.get(name, []))
        status[name] = dict(
            source=key, platform=DATASETS[key][1], dataset=DATASETS[key][0], scope=scope,
            company_id=company_id, source_url=endpoint, attempted_at=at, last_success_at=last_success,
            status="ok" if failure is None else ("stale" if last_success else "unavailable"),
            count=count, error=failure,
        )
    membership = {}
    for name, ids in scopes.items():
        for row_id in ids:
            membership.setdefault(row_id, []).append(name)
    dataset["records"] = [
        dict(rows[row_id], scopes=sorted(names)) for row_id, names in sorted(membership.items())
    ]


def set_date(value):
    return dt.date.fromisoformat(value).isoformat()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", choices=["all", *DATASETS], default="all", nargs="?")
    parser.add_argument("--start-date", type=set_date, help="只影响 usage_api 的 UTC 起始日期")
    parser.add_argument("--end-date", type=set_date, help="只影响 usage_api 的 UTC 结束日期")
    args = parser.parse_args()
    if (args.start_date or args.end_date) and args.source not in {"usage_api", "all"}:
        parser.error("日期仅适用于 usage_api 或 all")
    if args.start_date and args.end_date:
        difference = dt.date.fromisoformat(args.end_date) - dt.date.fromisoformat(args.start_date)
        if not 0 <= difference.days <= 366:
            parser.error("每次回溯日期范围应有序且最长 367 天")
    with locked():
        companies = load(CONFIG)["companies"]
        tasks = collect_groups(companies, args.start_date, args.end_date)
        keys = list(tasks) if args.source == "all" else [args.source]
        status = load(DATA / "sync_status.json", empty_status())
        datasets = {}
        with ThreadPoolExecutor(max_workers=len(keys)) as pool:
            jobs = [pool.submit(run_group, key, tasks[key], companies) for key in keys]
            for job in jobs:
                key, results = job.result()
                name = DATASETS[key][0]
                if name not in datasets:
                    datasets[name] = load(DATA / f"{name}.json", empty_dataset())
                apply_results(datasets[name], status["sources"], key, results)
                ok = sum(item[-1] is None for item in results)
                print(f"{key}: {ok}/{len(results)} scopes successful", flush=True)
        for name in sorted({dataset for dataset, _, _ in DATASETS.values()}):
            path = DATA / f"{name}.json"
            if name in datasets or not path.exists():
                write(path, datasets.get(name, empty_dataset()))
        status["updated_at"] = now()
        write(DATA / "sync_status.json", status)


if __name__ == "__main__":
    main()
