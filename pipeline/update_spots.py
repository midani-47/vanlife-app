#!/usr/bin/env python3
"""Keep the spot data up to date with the changes of the last days.

OpenStreetMap publishes one file a day with everything that was changed anywhere
in the world (80 to 150 MB). This program reads the files since the last update and
picks out what matters to somebody in a van: new places, changed places and
places that are gone. It needs no database, so it also runs on the free machines
of GitHub, which the database behind build_spots.py does not serve.

    python3 pipeline/update_spots.py --data public/data

If it did not run for a while, it simply reads more files the next time.

A change file names the corners of a road or an area, but it only says where they
are if they were changed on the same day. So a height limit that somebody adds
to an old road has no position here and waits for the next full collection. The
program prints how many places it had to leave out for that reason.

Only the Python standard library is used.
Data: (c) OpenStreetMap contributors, Open Database License (ODbL).
"""
from __future__ import annotations

import argparse
import gzip
import http.client
import json
import re
import sys
import time
import urllib.request
import zlib
from array import array
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path
from typing import BinaryIO, Container, NamedTuple
from xml.parsers import expat

import build_spots as b

DAYS = 'https://planet.openstreetmap.org/replication/day'
LETTER = {'node': 'n', 'way': 'w', 'relation': 'r'}
Point = tuple[float, float]  # latitude, longitude

RULES = [rule for _, rules in (*b.SLEEP.values(), *b.SERVICE.values()) for rule in rules]
KEYS = {name for rule in RULES for name in rule} | {'maxheight'}


def is_ours(tags: dict[str, str]) -> bool:
    """Does the app show such a place? Most of the four million changes a day are houses and hedges."""
    if KEYS.isdisjoint(tags):
        return False
    return any(b.follows(rule, tags) for rule in RULES) or b.limit_of(tags) is not None


# --------------------------------------------------------------------------
# Reading a change file
# --------------------------------------------------------------------------

class Change(NamedTuple):
    version: int
    gone: bool  # deleted, or no longer something the app shows
    point: Point | None  # only for nodes, everything else has corners
    corners: list[int]
    tags: dict[str, str]
    edited: str  # when
    edit: str  # number of the edit; everything a person saves at once has the same


class Day:
    """The changes of one day: every place that matters, and where all the changed nodes are.

    The files have 1.7 GB when unpacked. They are read piece by piece, and the
    positions go into plain number arrays, so 1 GB of memory is enough.
    """

    def __init__(self, known: Container[str]):
        self.known = known  # what is in the data already; its changes matter even if the tags are gone
        self.changes: dict[str, Change] = {}
        self._ids, self._lats, self._lons = array('q'), array('d'), array('d')
        self._deleting = False
        self._head: dict[str, str] = {}
        self._tags: dict[str, str] = {}
        self._corners: list[str] = []

    def read(self, stream: BinaryIO) -> Day:
        parser = expat.ParserCreate()
        parser.StartElementHandler = self._start
        parser.EndElementHandler = self._end
        while piece := stream.read(1 << 20):
            parser.Parse(piece)
        parser.Parse(b'', True)  # raises an error if the file breaks off
        return self

    def where(self, nodes: set[int]) -> dict[int, Point]:
        """Positions of these nodes, as far as they changed on this day."""
        return {n: (self._lats[i], self._lons[i]) for i, n in enumerate(self._ids) if n in nodes}

    # The two functions below run about 20 million times per file, the most frequent case comes first.

    def _start(self, name: str, a: dict[str, str]) -> None:
        if name == 'nd':
            self._corners.append(a['ref'])
        elif name == 'tag':
            self._tags[a['k']] = a['v']
        elif name in LETTER:
            self._head, self._tags, self._corners = a, {}, []
            if name == 'node' and 'lat' in a and not self._deleting:
                self._ids.append(int(a['id']))
                self._lats.append(float(a['lat']))
                self._lons.append(float(a['lon']))
        elif name in ('create', 'modify', 'delete'):
            self._deleting = name == 'delete'

    def _end(self, name: str) -> None:
        if name not in LETTER:
            return
        a, tags = self._head, self._tags
        oid = LETTER[name] + a['id']
        ours = bool(tags) and not self._deleting and is_ours(tags)
        before = self.changes.get(oid)
        if not ours and not before and oid not in self.known:
            return
        version = int(a.get('version', 0))
        if before and before.version > version:
            return
        point = (float(a['lat']), float(a['lon'])) if 'lat' in a else None
        self.changes[oid] = Change(version, not ours, point, [int(c) for c in self._corners], tags, a.get('timestamp', ''), a.get('changeset', ''))


# --------------------------------------------------------------------------
# Changing the data
# --------------------------------------------------------------------------

def middle(points: list[Point]) -> Point:
    return sum(p[0] for p in points) / len(points), sum(p[1] for p in points) / len(points)


class Data:
    """All places and height limits of the app, by their OpenStreetMap id."""

    def __init__(self, places: list[list], limits: list[list]):
        self.places: dict[str, list[list]] = defaultdict(list)
        for r in places:
            self.places[r[1]].append(r)
        self.limits: dict[str, list] = {r[6]: r for r in limits}

    @classmethod
    def load(cls, folder: Path) -> Data:
        def records(layer: str) -> list[list]:
            return [r for file in sorted((folder / layer).glob('*.json')) for r in json.loads(file.read_text(encoding='utf-8'))]
        return cls(records('sleep') + records('service'), records('limits'))

    def __contains__(self, oid: str) -> bool:
        return oid in self.places or oid in self.limits

    def apply(self, day: Day) -> Counter:
        """Replaces every changed place by its new version. Returns what happened."""
        said: Counter = Counter()
        corners = day.where({c for change in day.changes.values() if not change.gone for c in change.corners})
        lost: dict[str, list[tuple[set[int], list]]] = defaultdict(list)  # roads that lost their height limit, by edit
        nowhere: list[tuple[str, Change, int, int]] = []  # height limits without a position
        for oid, change in day.changes.items():
            old, old_limit = self.places.pop(oid, []), self.limits.pop(oid, None)
            records, limit = [], None
            if not change.gone:
                point = self._point(change, corners, old)
                records = b.records_of(oid, *(point or (0, 0)), change.tags, change.edited)
                if records and not point:
                    said['left out'] += 1
                    records = []
                if low := b.limit_of(change.tags):
                    ends = self._ends(change, corners, old_limit)
                    if ends:
                        limit = [low[0], *ends, low[1], oid]
                    else:
                        nowhere.append((oid, change, *low))
            if records:
                self.places[oid] = records
            if limit:
                self.limits[oid] = limit
            elif old_limit:
                lost[change.edit].append((set(change.corners), old_limit))
            here, was_here = bool(records or limit), bool(old or old_limit)
            if here or was_here:
                said['changed' if here and was_here else 'new' if here else 'gone'] += 1
        for oid, change, height, kind in nowhere:
            # Did somebody split a road? Then the part under the bridge has a new number, but it touches the old road.
            road = next((old for touching, old in lost[change.edit] if not touching.isdisjoint(change.corners)), None)
            if road:
                self.limits[oid] = [height, *road[1:5], kind, oid]
                said['new'] += 1
            else:
                said['left out'] += 1
        return said

    @staticmethod
    def _point(change: Change, corners: dict[int, Point], old: list[list]) -> Point | None:
        """Where a place is, or None if neither the file nor the old data know."""
        if change.point:
            return change.point
        known = [corners[c] for c in set(change.corners) if c in corners]
        if old and len(known) < len(set(change.corners)) or not known:
            return (old[0][2] / 1e5, old[0][3] / 1e5) if old else None  # a few corners moved, the place did not
        return middle(known)

    @staticmethod
    def _ends(change: Change, corners: dict[int, Point], old: list | None) -> list[int] | None:
        """Both ends of a road with a height limit, written like in the data."""
        start = end = change.point
        if change.corners:
            start, end = corners.get(change.corners[0]), corners.get(change.corners[-1])
        if start and end:
            return b.limit_record('', start, end, 0, 0)[1:5]
        return old[1:5] if old else None

    def tidy(self) -> tuple[list[list], list[list], list[list]]:
        """Places to sleep, services and limits, without the places that were mapped twice."""
        kinds: dict[int, list[list]] = defaultdict(list)
        for records in self.places.values():
            for r in records:
                kinds[r[0]].append(r)
        sleep, services = ([r for kind in group for r in b.drop_twins(kinds[kind], b.twins_within(kind))] for group in (b.SLEEP, b.SERVICE))
        return sleep, services, list(self.limits.values())


# --------------------------------------------------------------------------
# Talking to OpenStreetMap
# --------------------------------------------------------------------------

class Feed:
    """The daily change files. They are numbered, one number a day."""

    BROKEN = (OSError, EOFError, http.client.HTTPException, zlib.error, expat.ExpatError)

    def __init__(self, address: str = DAYS):
        self.address = address

    def newest(self) -> tuple[int, date]:
        return self._state('state.txt')

    def day(self, number: int, expected: date, known: Container[str]) -> Day:
        path = '/'.join(re.findall('...', f'{number:09d}'))  # 5215 -> 000/005/215
        if self._state(path + '.state.txt') != (number, expected):
            raise SystemExit(f'Change file {number} is not the one of {expected}. Better collect everything again.')
        return self._try(path + '.osc.gz', lambda answer: Day(known).read(gzip.GzipFile(fileobj=answer)))

    def _state(self, path: str) -> tuple[int, date]:
        text = self._try(path, lambda answer: answer.read().decode())
        number, day = re.search(r'sequenceNumber=(\d+)', text), re.search(r'timestamp=(\d{4}-\d\d-\d\d)', text)
        if not number or not day:
            raise SystemExit(f'{path} looks different than expected.')
        return int(number[1]), date.fromisoformat(day[1])

    def _try(self, path: str, use, times: int = 4):
        """Fetches a file and does something with it. Starts again if the connection breaks."""
        request = urllib.request.Request(f'{self.address}/{path}', headers={'User-Agent': b.USER_AGENT})
        for attempt in range(1, times + 1):
            try:
                with urllib.request.urlopen(request, timeout=120) as answer:
                    return use(answer)
            except self.BROKEN as error:
                if attempt == times:
                    raise SystemExit(f'{path}: gave up. {error}') from error
                time.sleep(20 * attempt)


# --------------------------------------------------------------------------

def update(folder: Path, feed: Feed, most_days: int = 60) -> dict | None:
    """Brings the data in a folder up to date. Returns the new meta.json, or None if there is nothing to do."""
    meta = json.loads((folder / 'meta.json').read_text(encoding='utf-8'))
    done = date.fromisoformat(meta['osm_date'])  # everything before this day is in the data
    number, newest = feed.newest()
    days = [newest - timedelta(back) for back in range((newest - done).days - 1, -1, -1)][:most_days]
    if not days:
        print(f'Nothing new since {done}.')
        return None
    data = Data.load(folder)
    for day in days:
        started = time.monotonic()
        said = data.apply(feed.day(number - (newest - day).days, day, data))
        words = ', '.join(f'{said[word]:,} {word}' for word in ('new', 'changed', 'gone', 'left out'))
        print(f'  until {day}: {words} ({time.monotonic() - started:.0f} s)', flush=True)
    dates = {'osm_date': days[-1].isoformat(), 'full': meta.get('full') or meta['osm_date']}
    # Real life does not close one place in twenty within a few days, so that would be a mistake.
    return b.write_all(folder, *data.tidy(), dates, meta['counts'], tolerance=0.05)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--data', type=Path, default=Path('public/data'), help='folder with the data of the last build')
    options = parser.parse_args()
    before = json.loads((options.data / 'meta.json').read_text(encoding='utf-8'))
    after = update(options.data, Feed())
    if after:
        print(f'Data of {before["osm_date"]} is now data of {after["osm_date"]}, last collected in full on {after["full"]}')
        for name, count in after['counts'].items():
            print(f'  {count:>9,}  {count - before["counts"].get(name, 0):+6,}  {name}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
