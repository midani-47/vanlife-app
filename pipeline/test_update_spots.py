"""Tests for the weekly update. They never touch the network."""
import gzip
import io
import json
import sys
import tempfile
import unittest
import urllib.error
from datetime import date
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent))
import build_spots as b  # noqa: E402
import update_spots as u  # noqa: E402


def element(kind, number, tags=None, corners=(), version=2, edit=1, **more):
    """One changed place as it stands in a change file. A node says where it is: lat=47, lon=13."""
    head = ''.join(f' {k}="{v}"' for k, v in {'id': number, 'version': version, 'timestamp': '2026-12-24T10:00:00Z', 'changeset': edit, **more}.items())
    inside = ''.join(f'<nd ref="{c}"/>' for c in corners) + ''.join(f'<tag k="{k}" v="{v}"/>' for k, v in (tags or {}).items())
    return f'<{kind}{head}>{inside}</{kind}>'


def changes(create=(), modify=(), delete=()):
    blocks = ''.join(f'<{name}>{"".join(items)}</{name}>' for name, items in (('create', create), ('modify', modify), ('delete', delete)) if items)
    return f'<?xml version="1.0" encoding="UTF-8"?><osmChange version="0.6">{blocks}</osmChange>'.encode()


CAMP = {'tourism': 'camp_site'}


def camp(oid, lat=4700000, lon=1300000, name=0):
    return [b.CAMPSITE, oid, lat, lon, 0, 0, name, 0]


def low_road(oid, height=250):
    return [height, 4700000, 1300000, 4700000, 1300100, 0, oid]


class Applying(unittest.TestCase):
    """What a change file does to the data."""

    def apply(self, xml, places=(), limits=()):
        self.data = u.Data(list(places), list(limits))
        self.said = self.data.apply(u.Day(self.data).read(io.BytesIO(xml)))
        return {r[1]: r for records in self.data.places.values() for r in records}

    def test_a_new_place(self):
        place = self.apply(changes(create=[element('node', 1, {**CAMP, 'name': 'Am See', 'fee': 'no'}, lat=47.5, lon=13.5)]))['n1']
        self.assertEqual(place, [b.CAMPSITE, 'n1', 4750000, 1350000, 0, 1, 'Am See', {'t': 202612}])
        self.assertEqual(self.said['new'], 1)

    def test_a_changed_place(self):
        place = self.apply(changes(modify=[element('node', 1, {**CAMP, 'name': 'Wadern'}, lat=47.1, lon=13.1)]), [camp('n1', name='Waders')])['n1']
        self.assertEqual((place[2], place[3], place[6]), (4710000, 1310000, 'Wadern'))
        self.assertEqual(self.said['changed'], 1)

    def test_places_that_are_gone(self):
        here = [camp('n1'), camp('n2'), camp('n3'), camp('n4')]
        left = self.apply(changes(
            modify=[element('node', 2, {'tourism': 'hotel'}, lat=47, lon=13), element('node', 3, {**CAMP, 'access': 'private'}, lat=47, lon=13)],
            delete=[element('node', 1)]), here)
        self.assertEqual(list(left), ['n4'])
        self.assertEqual(self.said['gone'], 3)

    def test_houses_and_hedges_are_ignored(self):
        self.assertEqual(self.apply(changes(create=[
            element('node', 1, lat=47, lon=13), element('way', 2, {'building': 'yes'}, [1, 1]), element('way', 3, {'highway': 'residential'}, [1, 1]),
        ])), {})
        self.assertEqual(sum(self.said.values()), 0)

    def test_one_place_can_be_two_things(self):
        self.apply(changes(create=[element('node', 1, {'highway': 'rest_area', 'amenity': 'toilets'}, lat=47, lon=13)]))
        self.assertEqual([r[0] for r in self.data.places['n1']], [b.REST_AREA, b.TOILETS])
        self.assertEqual(self.said['new'], 1)

    def test_drinking_water_is_drinkable_and_a_tap_is_not_sure(self):
        found = self.apply(changes(create=[element('node', 1, {'amenity': 'drinking_water'}, lat=47, lon=13), element('node', 2, {'man_made': 'water_tap'}, lat=47, lon=13)]))
        self.assertEqual((found['n1'][4], found['n2'][4]), (2, 0))

    def test_an_area_lies_between_its_corners(self):
        corners = [element('node', n, lat=lat, lon=lon) for n, lat, lon in ((1, 47, 13), (2, 47, 13.2), (3, 47.2, 13.2), (4, 47.2, 13))]
        place = self.apply(changes(create=[*corners, element('way', 9, CAMP, [1, 2, 3, 4, 1])]))['w9']
        self.assertEqual((place[2], place[3]), (4710000, 1310000))

    def test_an_area_stays_where_it_is_if_only_one_corner_moved(self):
        place = self.apply(changes(modify=[element('node', 1, lat=47.3, lon=13.3), element('way', 9, {**CAMP, 'name': 'New'}, [1, 2, 3, 1])]), [camp('w9')])['w9']
        self.assertEqual((place[2], place[3], place[6]), (4700000, 1300000, 'New'))

    def test_a_large_campsite_without_corners_stays_too(self):
        place = self.apply(changes(modify=[element('relation', 9, {**CAMP, 'name': 'New'})]), [camp('r9')])['r9']
        self.assertEqual((place[2], place[3], place[6]), (4700000, 1300000, 'New'))

    def test_a_new_area_that_nobody_can_place_is_left_out(self):
        self.assertEqual(self.apply(changes(create=[element('way', 9, CAMP, [1, 2, 3])])), {})
        self.assertEqual((self.said['left out'], self.said['new']), (1, 0))

    def test_the_newest_version_counts(self):
        found = self.apply(changes(
            create=[element('node', 1, {**CAMP, 'name': 'Third'}, version=3, lat=47, lon=13), element('node', 2, CAMP, version=1, lat=47, lon=13)],
            modify=[element('node', 1, {**CAMP, 'name': 'Second'}, version=2, lat=47, lon=13)],
            delete=[element('node', 2, version=2)]))
        self.assertEqual([r[6] for r in found.values()], ['Third'])


class Limits(unittest.TestCase):
    """Height limits, the part where a mistake costs a roof."""

    apply = Applying.apply
    ROAD = {'highway': 'secondary'}

    def test_a_new_limit(self):
        ends = [element('node', 1, lat=47, lon=13), element('node', 2, lat=47.001, lon=13.001)]
        self.apply(changes(create=[*ends, element('way', 9, {**self.ROAD, 'maxheight': '2.5', 'tunnel': 'yes'}, [1, 5, 2])]))
        self.assertEqual(self.data.limits['w9'], [250, 4700000, 1300000, 4700100, 1300100, 1, 'w9'])

    def test_a_height_bar(self):
        self.apply(changes(create=[element('node', 1, {'barrier': 'height_restrictor', 'maxheight': '2'}, lat=47, lon=13)]))
        self.assertEqual(self.data.limits['n1'], [200, 4700000, 1300000, 4700000, 1300000, 2, 'n1'])

    def test_a_corrected_height_keeps_the_position(self):
        self.apply(changes(modify=[element('way', 9, {**self.ROAD, 'maxheight': '2.2'}, [1, 2])]), limits=[low_road('w9')])
        self.assertEqual(self.data.limits['w9'], [220, 4700000, 1300000, 4700000, 1300100, 0, 'w9'])

    def test_a_limit_that_no_longer_exists(self):
        self.apply(changes(modify=[element('way', 8, self.ROAD, [1, 2]), element('way', 9, {**self.ROAD, 'maxheight': '4.5'}, [1, 2])]), limits=[low_road('w8'), low_road('w9')])
        self.assertEqual(self.data.limits, {})
        self.assertEqual(self.said['gone'], 2)

    def test_the_bridge_survives_when_a_road_is_split(self):
        self.apply(changes(
            create=[element('way', 20, {**self.ROAD, 'maxheight': '2.3'}, [2, 3], version=1, edit=7)],
            modify=[element('way', 9, self.ROAD, [1, 2], edit=7)]), limits=[low_road('w9')])
        self.assertEqual(self.data.limits, {'w20': [230, 4700000, 1300000, 4700000, 1300100, 0, 'w20']})

    def test_another_road_in_the_same_edit_does_not_get_the_position(self):
        self.apply(changes(
            create=[element('way', 20, {**self.ROAD, 'maxheight': '2.3'}, [50, 51], version=1, edit=7)],
            modify=[element('way', 9, self.ROAD, [1, 2], edit=7)]), limits=[low_road('w9')])
        self.assertEqual(self.data.limits, {})
        self.assertEqual(self.said['left out'], 1)


class Address(io.BytesIO):
    """An answer of a server, for urlopen."""


class FakePlanet:
    """The download server of OpenStreetMap with a few days on it."""

    def __init__(self, newest, days, trouble=0):
        self.newest, self.days, self.trouble, self.asked = newest, days, trouble, []

    @staticmethod
    def state(number, day):
        return f'#Sat Dec 26 00:01:00 UTC 2026\nsequenceNumber={number}\ntimestamp={day}T00\\:00\\:00Z\n'.encode()

    def __call__(self, request, timeout=0):
        path = request.full_url.removeprefix(u.DAYS + '/')
        self.asked.append(path)
        if self.trouble:
            self.trouble -= 1
            raise urllib.error.URLError('connection lost')
        if path == 'state.txt':
            return Address(self.state(*self.newest))
        number = int(path.split('.')[0].replace('/', ''))
        day, xml = self.days[number]
        return Address(self.state(number, day) if path.endswith('.state.txt') else gzip.compress(xml))


class Updating(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.data = Path(folder.name) / 'data'
        with mock.patch('builtins.print'):
            b.write_all(self.data, [camp('n1'), camp('n2', 4800000)], [], [low_road('w9')], {'osm_date': '2026-12-23'}, {})

    def update(self, planet, **options):
        with mock.patch('urllib.request.urlopen', planet), mock.patch('time.sleep'), mock.patch('builtins.print'):
            return u.update(self.data, u.Feed(), **options)

    def read(self, name):
        return json.loads((self.data / name).read_text(encoding='utf-8'))

    def names(self):
        return sorted(r[1] for file in (self.data / 'sleep').glob('*.json') for r in json.loads(file.read_text(encoding='utf-8')))

    DAYS = {
        5217: ('2026-12-25', changes(create=[element('node', 5, CAMP, lat=50, lon=10)], delete=[element('node', 2)])),
        5216: ('2026-12-24', changes(create=[element('node', 4, CAMP, lat=49, lon=10)])),
        5218: ('2026-12-26', changes(delete=[element('node', 5, version=3)])),
    }

    def test_reads_all_missing_days_in_order(self):
        planet = FakePlanet((5218, '2026-12-26'), self.DAYS)
        meta = self.update(planet)
        self.assertEqual(self.names(), ['n1', 'n4'])
        self.assertEqual((meta['osm_date'], meta['full']), ('2026-12-26', '2026-12-23'))
        self.assertEqual(meta['counts'], {'campsite': 2, 'limits': 1})
        self.assertEqual([p for p in planet.asked if p.endswith('.gz')], ['000/005/216.osc.gz', '000/005/217.osc.gz', '000/005/218.osc.gz'])
        self.assertEqual(sum(self.read('index.json')['sleep'].values()), 2)

    def test_a_long_break_is_made_up_in_steps(self):
        planet = FakePlanet((5218, '2026-12-26'), self.DAYS)
        self.assertEqual(self.update(planet, most_days=2)['osm_date'], '2026-12-25')
        self.assertEqual(self.names(), ['n1', 'n4', 'n5'])
        self.assertEqual(self.update(planet)['osm_date'], '2026-12-26')
        self.assertEqual(self.names(), ['n1', 'n4'])

    def test_nothing_new(self):
        before = self.read('meta.json')
        self.assertIsNone(self.update(FakePlanet((5215, '2026-12-23'), {})))
        self.assertEqual(self.read('meta.json'), before)

    def test_tries_again_after_trouble(self):
        self.assertIsNotNone(self.update(FakePlanet((5218, '2026-12-26'), self.DAYS, trouble=3)))
        with self.assertRaisesRegex(SystemExit, 'gave up'):
            self.update(FakePlanet((5219, '2026-12-27'), {}, trouble=99))

    def test_half_a_file_changes_nothing(self):
        day, xml = self.DAYS[5216]
        with self.assertRaisesRegex(SystemExit, 'gave up'):
            self.update(FakePlanet((5216, day), {5216: (day, xml[:-30])}))
        self.assertEqual(self.names(), ['n1', 'n2'])

    def test_refuses_the_file_of_another_day(self):
        with self.assertRaisesRegex(SystemExit, 'not the one of 2026-12-24'):
            self.update(FakePlanet((5216, '2026-12-24'), {5216: ('2026-12-20', changes())}))

    def test_stops_if_too_much_disappears(self):
        many = [camp(f'n{i}', 4000000 + i * 1000) for i in range(1, 301)]
        with mock.patch('builtins.print'):
            b.write_all(self.data, many, [], [], {'osm_date': '2026-12-23'}, {})
        purge = changes(delete=[element('node', i) for i in range(1, 31)])
        with self.assertRaisesRegex(SystemExit, 'campsite: 300 -> 270'):
            self.update(FakePlanet((5216, '2026-12-24'), {5216: ('2026-12-24', purge)}))
        self.assertEqual(len(self.names()), 300)

    def test_dates(self):
        with mock.patch('urllib.request.urlopen', FakePlanet((5218, '2026-12-26'), self.DAYS)):
            self.assertEqual(u.Feed().newest(), (5218, date(2026, 12, 26)))


if __name__ == '__main__':
    unittest.main()
