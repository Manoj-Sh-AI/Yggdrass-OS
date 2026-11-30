"""One-off: join the journals and Yggdras logs written before 2026-11-30 to the mesh.

Journals from before PR #88 and every Yggdras log were saved with no links. This adds the
same links new ones get now: `about` the notes and hubs the day's work touched (a log also
about that day's journal) and a `precedes` chain day to day. Links only: no fact, title or
body is changed, and rerunning adds nothing twice.

Dry run by default (prints slugs only); `--apply` writes. Run inside the backend container:

    python scripts/relink_day_notes.py [--apply] [--timezone Europe/Berlin]
"""

from __future__ import annotations

import argparse
import json
import re
from datetime import date

from yggdress_app import call_work
from yggdress_app.daily_log import LOG_SLUG, _window, weave
from yggdress_app.database import Database
from yggdress_app.hosted import home
from yggdress_app.local_runtime import brain_http
from yggdress_app.notes_proxy import NotesProxy

DAY = re.compile(r"(\d{4}-\d{2}-\d{2})$")


class DryNotes:
    """Reads go to the Brain; link writes are only recorded."""

    def __init__(self, notes):
        self.real, self.planned = notes, []
        outer = self

        class Http:
            def call(self, method, path, body=None):
                if method == "POST" and path.endswith("/link"):
                    outer.planned.append((path.split("/")[1], body["verb"], body["target_slug"]))
                    return {"done": True}
                return outer.real.http.call(method, path, body)

        self.http = Http()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--timezone", default="Europe/Berlin")
    args = parser.parse_args()
    config = json.loads((home() / "runtime.json").read_text(encoding="utf-8"))
    database = Database(config["database_url"])
    real = NotesProxy(brain_http(config["brain_env"]))
    notes = real if args.apply else DryNotes(real)
    catalogue = call_work._catalogue(notes)
    journals = sorted(n["slug"] for n in catalogue if call_work.JOURNAL_SLUG.match(n["slug"]))
    logs = sorted(n["slug"] for n in catalogue if LOG_SLUG.match(n["slug"]))
    for slug in journals:
        day = date.fromisoformat(DAY.search(slug)[1])
        start, end = _window(day, args.timezone)
        with database.connect() as db:
            targets = call_work.day_targets(db, start, end)
        call_work.link_about(notes, catalogue, slug, targets, call_work.outgoing(notes, slug))
        call_work.chain(notes, catalogue, slug, call_work.JOURNAL_SLUG)
    for slug in logs:
        day = date.fromisoformat(DAY.search(slug)[1])
        weave(database, notes, slug, day, args.timezone, catalogue)
    print(f"journals: {len(journals)}, logs: {len(logs)}")
    if not args.apply:
        for source, verb, target in notes.planned:
            print(f"would link {source} -{verb}-> {target}")
        print("dry run: nothing written. Rerun with --apply.")
    else:
        print("links written.")


if __name__ == "__main__":
    main()
