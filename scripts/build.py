"""Build the static Pages artifact from an explicit list of public paths."""
from pathlib import Path
import re
import shutil

from common import CONFIG, DATA, ROOT, load, locked
from validate import KINDS, require, validate, validate_focus, validate_snapshot

SITE = ROOT / "dist"
WEB = ROOT / "web"
ASSETS = ("index.html", "styles.css", "app.js", "ui.js", "market.js", "models.js", "research.js", "focus.js",
          "vendor/echarts.min.js", "vendor/echarts-LICENSE.txt", "vendor/echarts-NOTICE.txt")
PUBLIC_DATA = tuple(f"{key}.json" for key in KINDS) + ("sync_status.json", "history/index.json")
SNAPSHOT_PATH = re.compile(r"history/\d{4}-\d{2}-\d{2}/[a-z_]+(?:-[a-f0-9]{16})?\.json")


def copy(source, destination):
    require(source.is_file() and not source.is_symlink(), f"missing or invalid publication file: {source}")
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, destination)


def main():
    with locked():
        validate()
        focus = CONFIG.with_name("research-focus.json")
        validate_focus(focus, CONFIG)
        index = load(DATA / "history/index.json")
        files = []
        for day in index["days"]:
            require(all(SNAPSHOT_PATH.fullmatch(item) and Path(item).parent.name == day["date"] for item in day["files"]),
                    "invalid history path")
            require(day["price_path"] is None or day["price_path"] in day["files"], "invalid price index")
            for item in day["files"]:
                validate_snapshot(DATA / item, day["date"])
            files.extend(day["files"])
        require(not SITE.is_symlink(), "dist cannot be a symlink")
        if SITE.exists():
            shutil.rmtree(SITE)
        for asset in ASSETS:
            copy(WEB / asset, SITE / asset)
        for asset in (*PUBLIC_DATA, *files):
            copy(DATA / asset, SITE / "data" / asset)
        copy(CONFIG, SITE / "config/companies.json")
        copy(focus, SITE / "config/research-focus.json")
        (SITE / ".nojekyll").touch()
        print(f"Built {SITE} with {len(files)} historical snapshots")


if __name__ == "__main__":
    main()
