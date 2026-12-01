"""Regression cases for evidence retention and release boundaries."""
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import collect
import common
import snapshot
import sources
import validate

AT = "2026-12-01T00:10:00Z"
LATER = "2026-12-01T00:30:00Z"
COMPANY = {"id": "example", "openrouter_model_ids": [], "openrouter_author": "example"}


class CollectionTests(unittest.TestCase):
    def test_retains_last_success_on_failure_and_replaces_on_success(self):
        dataset, statuses = common.empty_dataset(), {}
        endpoint = sources.API["hackernews"]
        row = {"id": "123", "collected_at": AT}
        collect.apply_results(dataset, statuses, "hackernews", [
            ("example/a", "example", endpoint, AT, [row], None),
            ("example/b", "example", endpoint, AT, [row], None),
        ])
        self.assertEqual(len(dataset["records"]), 1)
        self.assertEqual(len(dataset["records"][0]["scopes"]), 2)
        collect.apply_results(dataset, statuses, "hackernews", [
            ("example/a", "example", endpoint, LATER, None, "HTTP 429 · 接口限流"),
            ("example/b", "example", endpoint, LATER, [], None),
        ])
        a = statuses["hackernews:example/a"]
        self.assertEqual((a["status"], a["last_success_at"], a["count"]), ("stale", AT, 1))
        self.assertEqual(dataset["records"][0]["scopes"], ["hackernews:example/a"])
        self.assertEqual(statuses["hackernews:example/b"]["count"], 0)

    def test_official_daily_preserves_exact_total_and_extends_history(self):
        rows = [{"date": "2026-11-29", "model_permaslug": "example/model", "total_tokens": "9007199254740999"}]
        with patch.dict(os.environ, {"OPENROUTER_API_KEY": "unit-test-only"}), patch.object(
            sources, "request", return_value={"data": rows, "meta": {"as_of": AT}}
        ):
            results = sources.usage_api([COMPANY], AT)
        self.assertEqual(results[0]["total_tokens"], rows[0]["total_tokens"])
        self.assertEqual(results[0]["attribution"], f"Source: OpenRouter (openrouter.ai/rankings), as of {AT}.")
        self.assertEqual(results[0]["company_id"], "example")
        status, dataset = {}, common.empty_dataset()
        endpoint = sources.API["usage_api"]
        collect.apply_results(dataset, status, "usage_api", [("all", None, endpoint, AT, results, None)])
        newer = dict(results[0], id="api:2026-11-30:example/model", date="2026-11-30", collected_at=LATER)
        collect.apply_results(dataset, status, "usage_api", [("all", None, endpoint, LATER, [newer], None)])
        self.assertEqual(len(dataset["records"]), 2)

    def test_hn_title_is_used_for_classification_but_never_published(self):
        hits = [
            {"objectID": "123", "title": "Example API pricing", "author": "person", "story_text": "private fixture", "points": 0},
            {"objectID": "124", "title": "ExampleX", "points": 8},
        ]
        with patch.object(sources, "request", return_value={"hits": hits}):
            rows = sources.hackernews(COMPANY, "Example", AT)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["topics"], ["pricing", "integration"])
        self.assertEqual(rows[0]["points"], 0)
        self.assertIsNone(rows[0]["comments"])
        self.assertTrue({"title", "author", "story_text"}.isdisjoint(rows[0]))
        with self.assertRaises(ValueError):
            validate.validate_record(dict(rows[0], scopes=["scope"], title="external"), {"hn_story"})

    def test_github_does_not_fetch_issues_without_public_repo_verification(self):
        with patch.object(sources, "request", return_value={"private": True}) as request:
            company = dict(COMPANY, github_repos=["org/example"], huggingface_accounts=[], keywords=[])
            group = collect.collect_groups([company], None, None)["github"]
            _, results = collect.run_group("github", group, [company])
        self.assertEqual(request.call_count, 1)
        self.assertTrue(all(result[-1] for result in results))

    def test_huggingface_excludes_nonpublic_and_unrelated_repositories(self):
        models = [{"id": "team/one", "private": False, "downloads": 0}, {"id": "team/two", "private": True},
                  {"id": "other/three", "private": False}]
        with patch.object(sources, "request", return_value=models):
            result = sources.huggingface(COMPANY, "team", AT)
        self.assertEqual([row["id"] for row in result], ["team/one"])
        self.assertEqual(result[0]["downloads_30d"], 0)
        self.assertIsNone(result[0]["likes"])

    def test_prices_keep_missing_distinct_from_zero(self):
        self.assertIsNone(sources.price(None))
        self.assertIsNone(sources.price("-1"))
        self.assertEqual(sources.price("0"), "0")
        self.assertEqual(sources.price("0.00000015"), "0.15000000")


class SnapshotTests(unittest.TestCase):
    def test_first_successful_price_snapshot_is_immutable_and_validated(self):
        with tempfile.TemporaryDirectory() as directory:
            data = Path(directory)
            history = data / "history"
            with patch.object(snapshot, "DATA", data), patch.object(snapshot, "HISTORY", history), patch.object(
                snapshot, "today", return_value=AT[:10]
            ):
                for at, price in [(AT, "5"), (LATER, "3")]:
                    record = {
                        "id": "example/model", "input_usd_per_million": price, "output_usd_per_million": None,
                        "source_url": "https://openrouter.ai/example/model", "collected_at": at, "platform": "OpenRouter",
                        "scopes": ["models:all"],
                    }
                    status = {"source": "models", "platform": "OpenRouter", "dataset": "models", "scope": "all", "company_id": None,
                              "source_url": sources.API["models"], "attempted_at": at, "last_success_at": at,
                              "status": "ok", "count": 1, "error": None}
                    common.write(data / "models.json", {"records": [record]})
                    common.write(data / "sync_status.json", {"sources": {"models:all": status}})
                    snapshot.main()
                path = history / AT[:10] / "models.json"
                validate.validate_snapshot(path, AT[:10])
                saved = common.load(path)["records"][0]
                self.assertEqual(saved["input_usd_per_million"], "5")
                self.assertEqual(saved["kind"], "local_price_observation")


if __name__ == "__main__":
    unittest.main()
