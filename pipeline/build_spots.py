#!/usr/bin/env python3
"""Build the spot data for the Vanlife app from OpenStreetMap.

What it does, in four steps:

1. Ask QLever (a free, fast copy of the whole OpenStreetMap database run by the
   University of Freiburg) for every place that matters to somebody living in a
   van: places to sleep, water, dump stations, toilets, showers, laundries, LPG,
   and every low bridge or height bar on a road.
2. Clean the records: turn the free-text tags into yes / no / unknown, parse
   heights such as 13'6" or 2,5 m, drop private places and duplicates.
3. Cut the world into map tiles (zoom 7, roughly 200 km wide in central Europe)
   and write one small JSON file per tile. The app loads only the tiles it needs
   and can keep them for offline use.
4. Write meta.json with the counts and the date of the data, and stop with an
   error if a category shrank suspiciously since the last build.

Only the Python standard library is used. Run it with:

    python3 pipeline/build_spots.py --out public/data

It takes a quarter of an hour or longer, mostly waiting for the free server. Between two
runs update_spots.py keeps the data up to date.

Data: (c) OpenStreetMap contributors, Open Database License (ODbL).
"""
from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import io
import json
import math
import re
import shutil
import sys
import time
import urllib.error
import urllib.request
import zlib
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

ENDPOINT = 'https://qlever.dev/api/osm-planet'
USER_AGENT = 'osm-extract/1.1 (small open source map, runs once a week at most)'
ZOOM = 7
FORMAT_VERSION = 1

PREFIXES = '''
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX osm: <https://www.openstreetmap.org/>
PREFIX meta: <https://www.openstreetmap.org/meta/>
'''


def key(name: str) -> str:
    """The address QLever uses for an OpenStreetMap key such as 'tourism'."""
    return f'<https://www.openstreetmap.org/wiki/Key:{name}>'


# --------------------------------------------------------------------------
# What we collect
# --------------------------------------------------------------------------

# A rule names the tags a place must have, and the values that count. A place
# belongs to a kind if it follows one of its rules. build_spots.py turns them into
# questions for the database, update_spots.py compares them with changed places.
Rule = dict[str, tuple[str, ...]]
ALLOWED = ('yes', 'designated', 'official', 'permissive')

# Places to sleep. The number is the code stored in the tiles; never reuse one.
STOPOVER, CAMPSITE, PARKING, REST_AREA, SERVICES = 0, 1, 2, 3, 4

SLEEP: dict[int, tuple[str, list[Rule]]] = {
    STOPOVER: ('stopover', [{'tourism': ('caravan_site',)}]),
    CAMPSITE: ('campsite', [{'tourism': ('camp_site',)}]),
    PARKING: ('parking', [{'amenity': ('parking',), who: ALLOWED} for who in ('motorhome', 'caravans', 'caravan')]),
    REST_AREA: ('rest_area', [{'highway': ('rest_area',)}]),
    SERVICES: ('services', [{'highway': ('services',)}]),
}

# Things you need along the way.
WATER, DUMP, TOILETS, SHOWER, LAUNDRY, LPG, REPAIR, BOTTLES = 10, 11, 12, 13, 14, 15, 16, 17

SERVICE: dict[int, tuple[str, list[Rule]]] = {
    WATER: ('water', [
        {'amenity': ('drinking_water',)},
        {'amenity': ('water_point',)},
        {'man_made': ('water_tap',)},
        {'natural': ('spring',), 'drinking_water': ('yes',)},
    ]),
    DUMP: ('dump', [{'amenity': ('sanitary_dump_station',)}]),
    TOILETS: ('toilets', [{'amenity': ('toilets',)}]),
    SHOWER: ('shower', [{'amenity': ('shower',)}]),
    LAUNDRY: ('laundry', [{'shop': ('laundry',)}]),
    LPG: ('lpg', [{'fuel:lpg': ('yes',)}]),
    REPAIR: ('repair', [{'shop': ('caravan',)}, {'craft': ('caravan',)}]),
    BOTTLES: ('bottles', [{'shop': ('gas',)}]),
}
LABELS = {kind: label for kind, (label, _) in {**SLEEP, **SERVICE}.items()}


def follows(rule: Rule, tags: dict[str, str]) -> bool:
    return all(tags.get(name) in values for name, values in rule.items())


def pattern(rule: Rule) -> str:
    """A rule in the language of the database."""
    parts = []
    for name, values in rule.items():
        if len(values) == 1:
            parts.append(f'?x {key(name)} "{values[0]}" .')
        else:
            quoted = ' '.join(f'"{v}"' for v in values)
            parts.append(f'VALUES ?ok {{ {quoted} }} ?x {key(name)} ?ok .')
    return ' '.join(parts)


SLEEP_KEYS = [
    'name', 'fee', 'charge', 'opening_hours', 'seasonal', 'website', 'contact:website', 'url',
    'phone', 'contact:phone', 'capacity', 'capacity:motorhome', 'capacity:caravans', 'maxstay',
    'maxheight', 'maxlength', 'maxweight', 'motorhome', 'caravans', 'caravan', 'tents',
    'power_supply', 'drinking_water', 'water_supply', 'sanitary_dump_station', 'shower', 'toilets',
    'internet_access', 'dog', 'access', 'reservation', 'backcountry', 'scout', 'group_only', 'surface',
    'operator', 'disused', 'abandoned',
]
SERVICE_KEYS = [
    'name', 'brand', 'fee', 'access', 'drinking_water', 'wheelchair', 'seasonal', 'self_service',
    'disused', 'abandoned', 'operational_status',
]

# Yes/no facts are stored as two bit masks (one for "yes", one for "no"), so
# "unknown" stays unknown. The order is part of the file format.
SLEEP_BITS = ['fee', 'power', 'water', 'dump', 'shower', 'toilets', 'wifi', 'dog',
              'motorhome', 'caravan', 'tent', 'reservation']
SERVICE_BITS = ['fee', 'drinkable', 'wheelchair', 'customers', 'seasonal']

# Roads a van can use. Foot and cycle paths have height limits too, but nobody
# drives a van there.
DRIVABLE = {
    'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary',
    'secondary_link', 'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street',
    'service', 'road', 'track',
}
BARS = ('height_restrictor', 'gate', 'lift_gate', 'swing_gate')
MAX_LIMIT_M = 3.8  # higher limits do not matter to anything this app is for


# --------------------------------------------------------------------------
# Talking to QLever
# --------------------------------------------------------------------------

class QLever:
    """Small client that keeps to the server's fair-use budget.

    The server gives every client 30 s of query time per minute and 600 s per
    hour. A full build needs about 200 s. When the budget is used up, the
    server says how long to wait, and this client waits.

    With a cache folder every answer is kept on disk, so a build that was
    interrupted continues where it stopped instead of asking everything again.
    """

    MAX_WAITING = 2 * 3600  # seconds per query, all waits together
    CACHE_AGE = 24 * 3600

    def __init__(self, endpoint: str = ENDPOINT, verbose: bool = True, cache: Path | None = None):
        self.endpoint = endpoint
        self.verbose = verbose
        self.cache = cache

    def rows(self, query: str, label: str = '') -> list[list[str]]:
        body = (PREFIXES + query).encode()
        stored = self.cache / (hashlib.sha256(body).hexdigest()[:24] + '.csv.gz') if self.cache else None
        if stored and stored.exists() and time.time() - stored.stat().st_mtime < self.CACHE_AGE:
            text = gzip.decompress(stored.read_bytes()).decode('utf-8')
            self.say(f'{label}: from the last run')
            return list(csv.reader(io.StringIO(text)))[1:]
        started = time.monotonic()
        text = self.ask(body, label)
        took = time.monotonic() - started
        table = list(csv.reader(io.StringIO(text)))
        self.say(f'{label}: {len(table) - 1:,} rows in {took:.1f} s')
        if stored:
            stored.parent.mkdir(parents=True, exist_ok=True)
            stored.write_bytes(gzip.compress(text.encode('utf-8'), 6))
        time.sleep(min(20, 1 + took))
        return table[1:]

    def ask(self, body: bytes, label: str) -> str:
        """One query, repeated while the server is busy."""
        waited, failures = 0, 0
        while True:
            request = urllib.request.Request(self.endpoint, data=body, headers={
                'Content-Type': 'application/sparql-query',
                'Accept': 'text/csv',
                'Accept-Encoding': 'gzip',
                'User-Agent': USER_AGENT,
            })
            try:
                with urllib.request.urlopen(request, timeout=300) as response:
                    return unzip(response.read()).decode('utf-8')
            except urllib.error.HTTPError as error:
                text = unzip(error.read()).decode('utf-8', 'replace')
                error.close()
                reason = f'HTTP {error.code}: {" ".join(text.split())[:300]}'
                if error.code not in (429, 500, 502, 503, 504):
                    raise RuntimeError(f'{label}: {reason}') from error
                wait = retry_delay(text)
            except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
                reason, wait = str(error), None
            if wait is None:  # a real failure, not the budget
                failures += 1
                wait = 20 * failures
            waited += wait
            if failures > 7 or waited > self.MAX_WAITING:
                raise RuntimeError(f'{label}: gave up. {reason}')
            self.say(f'{label}: waiting {wait} s ({reason[:60]})')
            time.sleep(wait)

    def say(self, text: str) -> None:
        if self.verbose:
            print('  ' + text, flush=True)

    def data_date(self) -> str:
        """The date up to which the server knows OpenStreetMap, or '' if unknown."""
        # The server follows OpenStreetMap all the time, but its label only names the day it was started.
        newest = self.rows(f'SELECT (MAX(?t) AS ?newest) WHERE {{ {pattern(SLEEP[CAMPSITE][1][0])} ?x meta:timestamp ?t }}', 'newest edit')
        if newest and newest[0][0]:
            return newest[0][0][:10]
        try:
            request = urllib.request.Request(self.endpoint + '?cmd=stats', headers={'User-Agent': USER_AGENT})
            with urllib.request.urlopen(request, timeout=60) as response:
                return find_data_date(json.load(response).get('name-index', ''))
        except (urllib.error.URLError, ValueError, TimeoutError):
            return ''


def unzip(raw: bytes) -> bytes:
    """Answers, and error messages too, may arrive compressed."""
    return gzip.decompress(raw) if raw[:2] == b'\x1f\x8b' else raw


def retry_delay(text: str) -> int | None:
    """The waiting time the server asks for, or None if it names none."""
    match = re.search(r'retry in (\d+)\s*s', text)
    return int(match.group(1)) + 2 if match else None


def find_data_date(text: str) -> str:
    dates = re.findall(r'(20\d\d-\d\d-\d\d)', text)
    if dates:
        return max(dates)
    match = re.search(r'planet-(\d\d)(\d\d)(\d\d)', text)
    return f'20{match.group(1)}-{match.group(2)}-{match.group(3)}' if match else ''


# --------------------------------------------------------------------------
# Cleaning
# --------------------------------------------------------------------------

def short_id(iri: str) -> str:
    """https://www.openstreetmap.org/way/123 -> w123"""
    kind, number = iri.rstrip('/').rsplit('/', 2)[-2:]
    return kind[0] + number


def parse_point(wkt: str) -> tuple[float, float] | None:
    """'POINT(16.7 40.8)' -> (40.8, 16.7), as latitude, longitude."""
    match = re.match(r'\s*POINT\s*\(\s*(-?[\d.eE+-]+)\s+(-?[\d.eE+-]+)\s*\)', wkt)
    if not match:
        return None
    lon, lat = float(match.group(1)), float(match.group(2))
    return (lat, lon) if -90 <= lat <= 90 and -180 <= lon <= 180 else None


def parse_ends(wkt: str) -> tuple[tuple[float, float], tuple[float, float]] | None:
    """First and last point of a line (or twice the same point for a node)."""
    pairs = re.findall(r'(-?\d+(?:\.\d+)?(?:[eE]-?\d+)?)\s+(-?\d+(?:\.\d+)?(?:[eE]-?\d+)?)', wkt)
    if not pairs:
        return None
    (lon1, lat1), (lon2, lat2) = pairs[0], pairs[-1]
    return (float(lat1), float(lon1)), (float(lat2), float(lon2))


def parse_metres(text: str) -> float | None:
    """Heights and lengths as people write them: 2.5, 2,5 m, 13'6", 11 ft, 250 cm."""
    text = text.strip().lower().replace(',', '.').replace('\u2032', "'").replace('\u2033', '"').replace('\u2019', "'")
    match = re.fullmatch(r'(\d+(?:\.\d+)?)\s*(m|metres|meters)?', text)
    if match:
        return round(float(match.group(1)), 2)
    match = re.fullmatch(r'(\d+(?:\.\d+)?)\s*cm', text)
    if match:
        return round(float(match.group(1)) / 100, 2)
    match = re.fullmatch(r"(\d+)\s*(?:'|ft|feet)\s*-?\s*(?:(\d+(?:\.\d+)?)\s*(?:\"|''|in|inches)?)?", text)
    if match:
        return round(int(match.group(1)) * 0.3048 + float(match.group(2) or 0) * 0.0254, 2)
    return None


def parse_tonnes(text: str) -> float | None:
    match = re.fullmatch(r'\s*(\d+(?:[.,]\d+)?)\s*(t|kg|lbs|st)?\s*', text.lower())
    if not match:
        return None
    value = float(match.group(1).replace(',', '.'))
    factor = {'kg': 0.001, 'lbs': 0.000453592, 'st': 0.907185}.get(match.group(2) or 't', 1)
    return round(value * factor, 2)


YES = {'yes', 'designated', 'official', 'permissive', 'customers', 'public', 'hot', 'cold', 'outdoor',
       'indoor', 'wlan', 'wifi', 'wired', 'terminal', 'leashed', 'required', 'recommended', 'only', 'interval',
       'seasonal', 'limited', 'intermittent', 'always', 'free', 'outside', 'service', '24/7'}
NO = {'no', 'none', 'private', 'forbidden', 'unsuitable'}


def tri(value: str | None) -> bool | None:
    """Yes, no, or unknown. Several values ('yes;hot') count as yes if one does."""
    if not value:
        return None
    parts = [p.strip().lower() for p in re.split(r'[;,]', value) if p.strip()]
    if any(p in YES or re.match(r'(cee|schuko|nema|type|\d)', p) for p in parts):
        return True
    if parts and all(p in NO for p in parts):
        return False
    return None


def first(*values: bool | None) -> bool | None:
    """True if any value is true, else False if any is false, else unknown."""
    if any(v is True for v in values):
        return True
    return False if any(v is False for v in values) else None


def masks(names: list[str], facts: dict[str, bool | None]) -> tuple[int, int]:
    yes = sum(1 << i for i, n in enumerate(names) if facts.get(n) is True)
    no = sum(1 << i for i, n in enumerate(names) if facts.get(n) is False)
    return yes, no


def clean_text(text: str | None, limit: int) -> str:
    text = re.sub(r'\s+', ' ', text or '').strip()
    return text if len(text) <= limit else text[:limit - 1].rstrip() + '\u2026'


def clean_url(*candidates: str | None) -> str:
    for url in candidates:
        url = (url or '').split(';')[0].strip()
        if not url:
            continue
        if not re.match(r'https?://', url, re.I):
            url = 'https://' + url
        if re.fullmatch(r'https?://[\w.-]+\.[a-z]{2,}(:\d+)?(/\S*)?', url, re.I) and len(url) <= 160:
            return re.sub(r'/$', '', url)
    return ''


def is_gone(tags: dict[str, str]) -> bool:
    return (tags.get('disused') == 'yes' or tags.get('abandoned') == 'yes'
            or tags.get('operational_status') in ('closed', 'out_of_order', 'broken'))


def sleep_record(kind: int, oid: str, lat: float, lon: float, tags: dict[str, str], edited: str) -> list | None:
    """One line of a sleep tile, or None if nobody can use the place."""
    if is_gone(tags) or tags.get('access') in ('private', 'no', 'military'):
        return None
    if tags.get('scout') == 'yes' or tags.get('group_only') == 'yes':
        return None
    motorhome, caravan, tent = tri(tags.get('motorhome')), first(tri(tags.get('caravans')), tri(tags.get('caravan'))), tri(tags.get('tents'))
    if tags.get('tents') == 'only' or (tags.get('backcountry') == 'yes' and not motorhome and not caravan):
        motorhome, caravan, tent = False, False, True
    if kind in (STOPOVER, PARKING) and motorhome is None:
        motorhome = True
    # On a campsite a "no caravans" without a word about motorhomes means no vehicles in practice.
    if kind == CAMPSITE and caravan is False and motorhome is None:
        motorhome = False
    facts = {
        'fee': tri(tags.get('fee')) if tags.get('fee') != 'donation' else False,
        'power': tri(tags.get('power_supply')),
        'water': first(tri(tags.get('drinking_water')), tri(tags.get('water_supply'))),
        'dump': tri(tags.get('sanitary_dump_station')),
        'shower': tri(tags.get('shower')),
        'toilets': tri(tags.get('toilets')),
        'wifi': tri(tags.get('internet_access')),
        'dog': tri(tags.get('dog')),
        'motorhome': motorhome, 'caravan': caravan, 'tent': tent,
        'reservation': True if tags.get('reservation') == 'required' else tri(tags.get('reservation')) and None,
    }
    if facts['fee'] is None and tags.get('charge'):
        facts['fee'] = True
    extra: dict[str, object] = {}
    hours = clean_text(tags.get('opening_hours'), 110)
    if not hours and tags.get('seasonal') and tags['seasonal'] not in ('no', 'yes'):
        hours = 'seasonal: ' + clean_text(tags['seasonal'], 40)
    for name, value in (
        ('w', clean_url(tags.get('website'), tags.get('contact:website'), tags.get('url'))),
        ('h', hours),
        ('c', clean_text(tags.get('charge'), 48)),
        ('s', clean_text(tags.get('maxstay'), 24)),
        ('p', clean_text((tags.get('phone') or tags.get('contact:phone') or '').split(';')[0], 26)),
        ('g', clean_text(tags.get('surface'), 16)),
    ):
        if value:
            extra[name] = value
    for name, value in (('H', parse_metres(tags.get('maxheight', ''))), ('L', parse_metres(tags.get('maxlength', ''))),
                        ('W', parse_tonnes(tags.get('maxweight', '')))):
        if value and value < 60:
            extra[name] = value
    capacity = tags.get('capacity:motorhome') or tags.get('capacity:caravans') or tags.get('capacity') or ''
    if capacity.isdigit() and 0 < int(capacity) < 5000:
        extra['n'] = int(capacity)
    if re.match(r'\d{4}-\d\d', edited):
        extra['t'] = int(edited[:4] + edited[5:7])
    yes, no = masks(SLEEP_BITS, facts)
    return [kind, oid, round(lat * 1e5), round(lon * 1e5), yes, no, clean_text(tags.get('name'), 70) or 0, extra or 0]


def service_record(kind: int, oid: str, lat: float, lon: float, tags: dict[str, str]) -> list | None:
    if is_gone(tags) or tags.get('access') in ('private', 'no', 'employees', 'members', 'residents'):
        return None
    if kind == WATER and tags.get('drinking_water') == 'no':
        return None
    if kind == LAUNDRY and tags.get('self_service') == 'no':
        return None
    facts = {
        'fee': tri(tags.get('fee')),
        'drinkable': True if tags.get('_potable') else tri(tags.get('drinking_water')),
        'wheelchair': tri(tags.get('wheelchair')),
        'customers': True if tags.get('access') == 'customers' else None,
        'seasonal': True if tags.get('seasonal') not in (None, 'no') else None,
    }
    if kind != WATER:
        facts['drinkable'] = None
    yes, no = masks(SERVICE_BITS, facts)
    name = '' if kind in (WATER, TOILETS) else clean_text(tags.get('name') or tags.get('brand'), 48)
    return [kind, oid, round(lat * 1e5), round(lon * 1e5), yes, no, name or 0]


def records_of(oid: str, lat: float, lon: float, tags: dict[str, str], edited: str) -> list[list]:
    """Everything a place is to somebody in a van; a rest area with a shower can be two things."""
    found = [sleep_record(kind, oid, lat, lon, tags, edited)
             for kind, (_, rules) in SLEEP.items() if any(follows(r, tags) for r in rules)]
    for kind, (_, rules) in SERVICE.items():
        rule = next((r for r in rules if follows(r, tags)), None)
        if rule:
            found.append(service_record(kind, oid, lat, lon, tags | potable(kind, rule)))
    return [r for r in found if r]


def potable(kind: int, rule: Rule) -> dict[str, str]:
    """amenity=drinking_water and water_point are drinkable by definition, a tap or a spring is not."""
    return {'_potable': '1'} if kind == WATER and 'amenity' in rule else {}


def limit_of(tags: dict[str, str]) -> tuple[int, int] | None:
    """A height limit as centimetres and kind (0 road, 1 tunnel, 2 bar or gate), or None if no van ever meets it."""
    metres = parse_metres(tags.get('maxheight', ''))
    if not metres or not 1.2 <= metres <= MAX_LIMIT_M:
        return None
    if tags.get('highway') in DRIVABLE:
        if tags.get('access') in ('private', 'no') or tags.get('service') in ('parking_aisle', 'driveway', 'drive-through'):
            return None
        return round(metres * 100), 1 if tags.get('tunnel') not in (None, 'no') else 0
    return (round(metres * 100), 2) if tags.get('barrier') in BARS else None


def twins_within(kind: int) -> int:
    """How close, in metres, two entries have to be to count as the same place."""
    if kind in SLEEP:
        return 160
    return 12 if kind in (WATER, TOILETS, SHOWER) else 60  # taps and toilets stand close together for a reason


def drop_twins(records: list[list], metres: float = 160) -> list[list]:
    """Remove places that were mapped twice, once as a point and once as an area.

    Two records are twins if they have the same kind and name (or no name at
    all) and lie within `metres` of each other. The one that says more stays. If
    both say the same, the id decides and not the order in which they came:
    links and saved places point to it.
    """
    def richness(r: list) -> int:
        return bin(r[4]).count('1') + bin(r[5]).count('1') + (len(r[7]) if len(r) > 7 and r[7] else 0) + (3 if r[6] else 0)

    cell = metres / 111_320
    grid: dict[tuple[int, int], list[list]] = defaultdict(list)
    kept: list[list] = []
    for record in sorted(records, key=lambda r: (-richness(r), r[1])):
        lat, lon = record[2] / 1e5, record[3] / 1e5
        squeeze = max(0.05, math.cos(math.radians(lat)))
        gy, gx = int(lat // cell), int(lon * squeeze // cell)
        twin = False
        for ny in (gy - 1, gy, gy + 1):
            for nx in (gx - 1, gx, gx + 1):
                for other in grid.get((ny, nx), ()):
                    same = other[0] == record[0] and (other[6] == record[6] or not record[6])
                    if same and distance_m(lat, lon, other[2] / 1e5, other[3] / 1e5) <= metres:
                        twin = True
                        break
        if not twin:
            kept.append(record)
            grid[(gy, gx)].append(record)
    return kept


def distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    a, b = math.radians(lat1), math.radians(lat2)
    h = (math.sin((b - a) / 2) ** 2
         + math.cos(a) * math.cos(b) * math.sin(math.radians(lon2 - lon1) / 2) ** 2)
    return 12_742_000 * math.asin(min(1, math.sqrt(h)))


def tile_of(lat: float, lon: float, zoom: int = ZOOM) -> tuple[int, int]:
    """Web-map tile that contains a point (the usual slippy-map formula)."""
    n = 1 << zoom
    lat = max(-85.0511, min(85.0511, lat))
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return min(n - 1, max(0, x)), min(n - 1, max(0, y))


# --------------------------------------------------------------------------
# Collecting
# --------------------------------------------------------------------------

def fetch_places(server: QLever, where: str, keys: list[str], label: str, with_dates: bool):
    """Positions, tags and (optionally) last-edit dates of all places in a category."""
    points = {short_id(x): parse_point(w) for x, w in server.rows(
        f'SELECT DISTINCT ?x (geof:centroid(?w) AS ?c) WHERE {{ {where} ?x geo:hasGeometry/geo:asWKT ?w }}',
        f'{label} positions') if w}
    tags: dict[str, dict[str, str]] = defaultdict(dict)
    # A few keys at a time keeps every single query light for the server.
    for start in range(0, len(keys), 13):
        part = keys[start:start + 13]
        values = ' '.join(key(k) for k in part)
        for x, k, v in server.rows(
                f'SELECT DISTINCT ?x ?k ?v WHERE {{ VALUES ?k {{ {values} }} {where} ?x ?k ?v }}', f'{label} tags'):
            tags[short_id(x)][k.rsplit('Key:', 1)[-1]] = v
    dates: dict[str, str] = {}
    if with_dates:
        dates = {short_id(x): t for x, t in server.rows(
            f'SELECT DISTINCT ?x ?t WHERE {{ {where} ?x meta:timestamp ?t }}', f'{label} dates')}
    return points, tags, dates


def collect_places(server: QLever, kinds: dict[int, tuple[str, list[Rule]]], keys: list[str], with_dates: bool) -> list[list]:
    records = []
    for kind, (label, rules) in kinds.items():
        seen: set[str] = set()
        batch = []
        for rule in rules:
            points, tags, dates = fetch_places(server, pattern(rule), keys, label, with_dates)
            for oid, point in points.items():
                if point and oid not in seen:
                    seen.add(oid)
                    if kind in SLEEP:
                        record = sleep_record(kind, oid, *point, tags.get(oid, {}), dates.get(oid, ''))
                    else:
                        record = service_record(kind, oid, *point, tags.get(oid, {}) | potable(kind, rule))
                    if record:
                        batch.append(record)
        records += drop_twins(batch, twins_within(kind))
    return records


def collect_limits(server: QLever) -> list[list]:
    """Low bridges, tunnels and height bars: [height in cm, lat, lon, lat, lon, kind, id].

    A road under a bridge is stored with both its ends. That lets the app tell
    "the route drives under it" from "the route crosses over it".
    """
    spelled = server.rows(f'SELECT ?h (COUNT(?x) AS ?n) WHERE {{ ?x {key("maxheight")} ?h }} GROUP BY ?h', 'height spellings')
    low = [h for h, _ in spelled if (m := parse_metres(h)) and 1.2 <= m <= MAX_LIMIT_M]
    bars = ' '.join(f'"{b}"' for b in BARS)
    records, seen = [], set()

    def add(x: str, wkt: str, tags: dict[str, str]):
        oid, ends, limit = short_id(x), parse_ends(wkt), limit_of({k: v for k, v in tags.items() if v})
        if ends and limit and oid not in seen:
            seen.add(oid)
            records.append(limit_record(oid, *ends, *limit))

    for start in range(0, len(low), 250):
        values = ' '.join('"' + h.replace('\\', '\\\\').replace('"', '\\"') + '"' for h in low[start:start + 250])
        for x, h, hw, wkt, service, access, tunnel in server.rows(f'''SELECT DISTINCT ?x ?h ?hw ?w ?s ?a ?t WHERE {{
              VALUES ?h {{ {values} }} ?x {key("maxheight")} ?h . ?x {key("highway")} ?hw .
              ?x geo:hasGeometry/geo:asWKT ?w .
              OPTIONAL {{ ?x {key("service")} ?s }} OPTIONAL {{ ?x {key("access")} ?a }} OPTIONAL {{ ?x {key("tunnel")} ?t }} }}''',
                'low roads'):
            add(x, wkt, {'maxheight': h, 'highway': hw, 'service': service, 'access': access, 'tunnel': tunnel})
        for x, h, wkt in server.rows(f'''SELECT DISTINCT ?x ?h ?w WHERE {{
              VALUES ?h {{ {values} }} ?x {key("maxheight")} ?h .
              VALUES ?b {{ {bars} }} ?x {key("barrier")} ?b .
              ?x geo:hasGeometry/geo:asWKT ?w }}''', 'height bars'):
            add(x, wkt, {'maxheight': h, 'barrier': BARS[0]})
    return records


def limit_record(oid: str, start: tuple[float, float], end: tuple[float, float], height: int, kind: int) -> list:
    return [height, *(round(x * 1e5) for x in (*start, *end)), kind, oid]


# --------------------------------------------------------------------------
# Writing
# --------------------------------------------------------------------------

def dump(path: Path, value: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def write_tiles(out: Path, folder: str, records: list[list], where) -> dict[str, int]:
    tiles: dict[tuple[int, int], list[list]] = defaultdict(list)
    for record in records:
        tiles[tile_of(*where(record))].append(record)
    for (x, y), content in tiles.items():
        content.sort(key=lambda r: tuple(str(v) for v in r[:4]))
        dump(out / folder / f'{x}-{y}.json', content)
    return {f'{x}-{y}': len(c) for (x, y), c in sorted(tiles.items())}


def overview(records: list[list], step: float = 0.25) -> list[list[int]]:
    """
    Groups of sleeping places for the zoomed-out map: one per quarter degree, as
    [latitude, longitude, number] with the position in hundredths of a degree. The
    position is that of one of the places, picked by chance but always the same,
    so that the dots follow coasts and valleys instead of forming a grid.
    """
    cells: dict[tuple[int, int], list[list]] = defaultdict(list)
    for r in records:
        if r[0] != SERVICES:
            cells[math.floor(r[2] / 1e5 / step), math.floor(r[3] / 1e5 / step)].append(r)
    chosen = [(min(c, key=lambda r: zlib.crc32(r[1].encode())), len(c)) for _, c in sorted(cells.items())]
    return [[round(r[2] / 1e3), round(r[3] / 1e3), n] for r, n in chosen]


def compare(counts: dict[str, int], previous: dict[str, int], tolerance: float = 0.2) -> list[str]:
    """Categories that shrank by more than `tolerance` since the last build."""
    return [f'{name}: {previous[name]:,} -> {counts.get(name, 0):,}' for name in previous
            if previous[name] >= 200 and counts.get(name, 0) < previous[name] * (1 - tolerance)]


def build(out: Path, previous: Path | None, server: QLever) -> dict:
    date = server.data_date()  # asked first: collecting takes a while, and the world goes on editing
    print('Places to sleep')
    sleep = collect_places(server, SLEEP, SLEEP_KEYS, True)
    print('Things you need')
    services = collect_places(server, SERVICE, SERVICE_KEYS, False)
    print('Height limits')
    limits = collect_limits(server)
    before = json.loads(previous.read_text(encoding='utf-8')).get('counts', {}) if previous and previous.exists() else {}
    return write_all(out, sleep, services, limits, {'osm_date': date, 'full': date}, before)


def write_all(out: Path, sleep: list[list], services: list[list], limits: list[list], dates: dict[str, str],
              before: dict[str, int], tolerance: float = 0.2) -> dict:
    """All files of the app. The old ones stay if a category lost suspiciously many places."""
    counts = dict(sorted(Counter(LABELS[r[0]] for r in sleep + services).items()))
    counts['limits'] = len(limits)
    shrunk = compare(counts, before, tolerance)
    if shrunk:
        raise SystemExit(f'Refusing to publish, these categories shrank by more than {tolerance:.0%}:\n  ' + '\n  '.join(shrunk))

    temporary = out.with_name(out.name + '.new')
    shutil.rmtree(temporary, ignore_errors=True)
    index = {
        'sleep': write_tiles(temporary, 'sleep', sleep, lambda r: (r[2] / 1e5, r[3] / 1e5)),
        'service': write_tiles(temporary, 'service', services, lambda r: (r[2] / 1e5, r[3] / 1e5)),
        'limits': write_tiles(temporary, 'limits', limits, lambda r: ((r[1] + r[3]) / 2e5, (r[2] + r[4]) / 2e5)),
    }
    dump(temporary / 'overview.json', overview(sleep))
    dump(temporary / 'index.json', index)
    meta = {
        'format': FORMAT_VERSION, 'zoom': ZOOM,
        'built': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
        **dates,  # osm_date: everything before this day is in; full: the day of the last full collection
        'counts': counts,
        'sleep_bits': SLEEP_BITS, 'service_bits': SERVICE_BITS,
        'licence': 'OpenStreetMap contributors, ODbL 1.0',
    }
    dump(temporary / 'meta.json', meta)
    shutil.rmtree(out, ignore_errors=True)
    temporary.rename(out)
    return meta


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--out', type=Path, default=Path('public/data'))
    parser.add_argument('--previous', type=Path, help='meta.json of the last build, to catch a sudden loss of data')
    parser.add_argument('--cache', type=Path, help='folder for raw answers, so that an interrupted build can continue')
    options = parser.parse_args()
    started = time.monotonic()
    meta = build(options.out, options.previous, QLever(cache=options.cache))
    size = sum(f.stat().st_size for f in options.out.rglob('*.json'))
    files = sum(1 for _ in options.out.rglob('*.json'))
    print(f'\nDone in {(time.monotonic() - started) / 60:.1f} min: {files:,} files, {size / 1e6:.0f} MB, OSM data of {meta["osm_date"]}')
    for name, count in meta['counts'].items():
        print(f'  {count:>9,}  {name}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
