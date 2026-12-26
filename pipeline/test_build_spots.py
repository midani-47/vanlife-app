"""Tests for the data build. They never touch the network.

    python3 -m unittest discover -s pipeline -p 'test_*.py'
"""
import gzip
import io
import json
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent))
import build_spots as b  # noqa: E402

SHARED = Path(__file__).parent.parent / 'tests' / 'shared'


def facts(names, record):
    """The yes/no facts of a record as a readable dictionary."""
    yes, no = record[4], record[5]
    return {n: True if yes >> i & 1 else False for i, n in enumerate(names) if (yes | no) >> i & 1}


class Measures(unittest.TestCase):
    def test_heights_as_people_write_them(self):
        for text, metres in {
            '2.5': 2.5, '2,5': 2.5, '2.5 m': 2.5, '3m': 3.0, '250 cm': 2.5, "8'6\"": 2.59, "13'": 3.96, '11 ft': 3.35,
            "7' 6\"": 2.29, '8 ft 2 in': 2.49, '3.10 metres': 3.1,
        }.items():
            self.assertEqual(b.parse_metres(text), metres, text)

    def test_heights_that_are_no_heights(self):
        for text in ('', 'default', 'none', 'below_default', '2.5;3', 'low', '3.5 t', '-2'):
            self.assertIsNone(b.parse_metres(text), text)

    def test_weights(self):
        self.assertEqual(b.parse_tonnes('3.5'), 3.5)
        self.assertEqual(b.parse_tonnes('3,5 t'), 3.5)
        self.assertEqual(b.parse_tonnes('3500 kg'), 3.5)
        self.assertIsNone(b.parse_tonnes('heavy'))


class Facts(unittest.TestCase):
    def test_yes_no_unknown(self):
        for text in ('yes', 'designated', 'customers', 'hot', 'yes;hot', 'schuko', 'cee_blue', 'leashed'):
            self.assertIs(b.tri(text), True, text)
        for text in ('no', 'none', 'no;private'):
            self.assertIs(b.tri(text), False, text)
        for text in (None, '', 'maybe', 'unknown'):
            self.assertIsNone(b.tri(text), text)

    def test_links(self):
        self.assertEqual(b.clean_url('www.example.org/'), 'https://www.example.org')
        self.assertEqual(b.clean_url(None, 'http://example.org/a?b=1;http://two.example'), 'http://example.org/a?b=1')
        for bad in ('javascript:alert(1)', 'see facebook', 'https://' + 'a' * 200 + '.org', 'data:text/html,x'):
            self.assertEqual(b.clean_url(bad), '', bad)

    def test_long_texts_are_cut(self):
        self.assertEqual(b.clean_text('  two \n words ', 20), 'two words')
        self.assertEqual(len(b.clean_text('x' * 50, 20)), 20)


class Places(unittest.TestCase):
    def sleep(self, kind, **tags):
        return b.sleep_record(kind, 'n1', 47.123456, 13.5, tags, '2024-03-05T10:00:00Z')

    def test_a_stopover(self):
        r = self.sleep(b.STOPOVER, name='Stellplatz am See', fee='yes', charge='12 EUR', power_supply='yes', drinking_water='yes',
                       sanitary_dump_station='no', opening_hours='Apr-Oct', maxheight='3.2 m', capacity='20', website='example.org')
        self.assertEqual(r[:4], [b.STOPOVER, 'n1', 4712346, 1350000])
        self.assertEqual(facts(b.SLEEP_BITS, r), {'fee': True, 'power': True, 'water': True, 'dump': False, 'motorhome': True})
        self.assertEqual(r[7], {'w': 'https://example.org', 'h': 'Apr-Oct', 'c': '12 EUR', 'H': 3.2, 'n': 20, 't': 202403})

    def test_private_and_closed_places_are_left_out(self):
        for tags in ({'access': 'private'}, {'access': 'no'}, {'disused': 'yes'}, {'abandoned': 'yes'}, {'scout': 'yes'}, {'group_only': 'yes'}):
            self.assertIsNone(self.sleep(b.CAMPSITE, **tags), tags)

    def test_a_campsite_for_tents_is_not_for_vans(self):
        self.assertEqual(facts(b.SLEEP_BITS, self.sleep(b.CAMPSITE, tents='only')), {'motorhome': False, 'caravan': False, 'tent': True})
        self.assertIs(facts(b.SLEEP_BITS, self.sleep(b.CAMPSITE, caravans='no'))['motorhome'], False)
        self.assertIs(facts(b.SLEEP_BITS, self.sleep(b.CAMPSITE, backcountry='yes'))['motorhome'], False)
        self.assertIs(facts(b.SLEEP_BITS, self.sleep(b.CAMPSITE, backcountry='yes', motorhome='yes'))['motorhome'], True)

    def test_a_campsite_without_details_stays_unknown(self):
        r = self.sleep(b.CAMPSITE)
        self.assertEqual((r[4], r[5], r[6]), (0, 0, 0))
        self.assertEqual(r[7], {'t': 202403})

    def test_a_price_means_a_fee_and_a_donation_does_not(self):
        self.assertIs(facts(b.SLEEP_BITS, self.sleep(b.STOPOVER, charge='8 EUR'))['fee'], True)
        self.assertIs(facts(b.SLEEP_BITS, self.sleep(b.STOPOVER, fee='donation'))['fee'], False)

    def test_services(self):
        tap = b.service_record(b.WATER, 'n2', 47, 13, {'_potable': '1'})
        self.assertEqual(facts(b.SERVICE_BITS, tap), {'drinkable': True})
        self.assertIsNone(b.service_record(b.WATER, 'n2', 47, 13, {'drinking_water': 'no'}))
        self.assertIsNone(b.service_record(b.LAUNDRY, 'n2', 47, 13, {'self_service': 'no'}))
        self.assertIsNone(b.service_record(b.TOILETS, 'n2', 47, 13, {'access': 'private'}))
        shop = b.service_record(b.REPAIR, 'n3', 47, 13, {'name': 'Camper Huber', 'wheelchair': 'limited'})
        self.assertEqual(shop[6], 'Camper Huber')

    def test_twins_are_merged_and_the_richer_one_stays(self):
        poor = [b.STOPOVER, 'n1', 4700000, 1300000, 0, 0, 0, 0]
        rich = [b.STOPOVER, 'w1', 4700050, 1300050, 7, 0, 'Lake', {'h': '24/7'}]
        other_name = [b.STOPOVER, 'w2', 4700060, 1300060, 1, 0, 'Harbour', 0]
        far = [b.STOPOVER, 'w3', 4701000, 1300000, 0, 0, 0, 0]
        self.assertEqual(sorted(r[1] for r in b.drop_twins([poor, rich, other_name, far])), ['w1', 'w2', 'w3'])

    def test_equal_twins_do_not_depend_on_the_order(self):
        a, c = ([b.PARKING, oid, 4700000, lon, 0, 0, 'P', 0] for oid, lon in (('w1', 1300000), ('w2', 1300050)))
        self.assertEqual([[r[1] for r in b.drop_twins(order)] for order in ([a, c], [c, a])], [['w1'], ['w1']])

    def test_twins_across_a_grid_line(self):
        a = [b.DUMP, 'n1', 4700000, -1, 0, 0, 0]
        c = [b.DUMP, 'n2', 4700000, 1, 0, 0, 0]
        self.assertEqual(len(b.drop_twins([a, c], 60)), 1)


class Geometry(unittest.TestCase):
    def test_reading_positions(self):
        self.assertEqual(b.parse_point('POINT(16.7 40.8)'), (40.8, 16.7))
        self.assertIsNone(b.parse_point('POINT(400 40.8)'))
        self.assertIsNone(b.parse_point('LINESTRING(1 2,3 4)'))
        self.assertEqual(b.parse_ends('LINESTRING(1 2,3 4,5.5 6)'), ((2, 1), (6, 5.5)))
        self.assertEqual(b.parse_ends('POINT(1 2)'), ((2, 1), (2, 1)))
        self.assertEqual(b.short_id('https://www.openstreetmap.org/way/123'), 'w123')

    def test_tiles_match_the_app(self):
        for t in json.loads((SHARED / 'tiles.json').read_text()):
            self.assertEqual(b.tile_of(t['lat'], t['lon'], t['zoom']), (t['x'], t['y']), t['name'])

    def test_overview_counts_places_but_not_motorway_services(self):
        rows = [[b.STOPOVER, 'n1', 4710000, 1310000], [b.CAMPSITE, 'n2', 4712000, 1312000], [b.SERVICES, 'n3', 4712000, 1312000], [b.CAMPSITE, 'n4', -100, -100]]
        south, north = b.overview(rows)
        self.assertEqual(south, [0, 0, 1])
        self.assertIn(north, ([4710, 1310, 2], [4712, 1312, 2]))


class Safety(unittest.TestCase):
    def test_a_category_that_shrinks_is_noticed(self):
        before = {'stopover': 1000, 'campsite': 1000, 'lpg': 50}
        self.assertEqual(b.compare({'stopover': 990, 'campsite': 700, 'lpg': 1}, before), ['campsite: 1,000 -> 700'])
        self.assertEqual(b.compare({'stopover': 2000, 'campsite': 900}, before), [])
        self.assertEqual(len(b.compare({}, before)), 2)


def refusal(code, text, squeeze=True):
    body = text.encode()
    return urllib.error.HTTPError('https://example.org', code, 'no', {}, io.BytesIO(gzip.compress(body) if squeeze else body))


class Client(unittest.TestCase):
    """How the client behaves towards a busy or broken server."""

    def ask(self, *answers, **options):
        slept = []
        replies = [a if isinstance(a, Exception) else mock.MagicMock(__enter__=lambda s, a=a: io.BytesIO(a)) for a in answers]
        with mock.patch('urllib.request.urlopen', side_effect=replies), mock.patch('time.sleep', slept.append):
            return b.QLever(verbose=False, **options).rows('SELECT', 'test'), slept

    def test_waits_as_long_as_the_server_asks(self):
        rows, slept = self.ask(refusal(429, 'Query budget used up. Please retry in 47s.'), gzip.compress(b'x\n1\n2\n'))
        self.assertEqual(rows, [['1'], ['2']])
        self.assertEqual(slept[0], 49)

    def test_gives_up_on_a_broken_query_at_once(self):
        with self.assertRaisesRegex(RuntimeError, 'HTTP 400: Parse error'):
            self.ask(refusal(400, 'Parse error'))

    def test_gives_up_after_many_real_failures(self):
        with self.assertRaisesRegex(RuntimeError, 'gave up'):
            self.ask(*[refusal(502, 'bad gateway', False) for _ in range(20)])

    def test_an_interrupted_build_does_not_ask_twice(self):
        with tempfile.TemporaryDirectory() as folder:
            first, _ = self.ask(b'x\n1\n', cache=Path(folder))
            again, _ = self.ask(cache=Path(folder))  # no answers left: any request would fail
            self.assertEqual(first, again)

    def test_reads_the_date_of_the_data(self):
        self.assertEqual(b.find_data_date('OpenStreetMap, 2026-12-20 and 2026-12-01'), '2026-12-20')
        self.assertEqual(b.find_data_date('planet-261220.osm.pbf'), '2026-12-20')
        self.assertEqual(b.find_data_date('something else'), '')


OSM = 'https://www.openstreetmap.org/'
TAG = OSM + 'wiki/Key:'


class FakeServer:
    """Answers like the real one, with a handful of places near Salzburg."""

    answers = {
        'stopover positions': [[OSM + 'node/1', 'POINT(13.04 47.8)'], [OSM + 'way/2', 'POINT(13.0401 47.8001)'], [OSM + 'node/3', '']],
        'stopover tags': [[OSM + 'way/2', TAG + 'name', 'Stellplatz'], [OSM + 'way/2', TAG + 'fee', 'no']],
        'stopover dates': [[OSM + 'way/2', '2025-06-01T00:00:00Z']],
        'campsite positions': [[OSM + 'way/4', 'POINT(13.5 47.7)'], [OSM + 'way/5', 'POINT(13.6 47.7)']],
        'campsite tags': [[OSM + 'way/5', TAG + 'access', 'private']],
        'water positions': [[OSM + 'node/6', 'POINT(13.05 47.81)']],
        'height spellings': [['2.5', '10'], ['4', '99'], ['default', '5'], ["8'", '1']],
        'low roads': [
            [OSM + 'way/7', '2.5', 'secondary', 'LINESTRING(13 47,13.001 47)', '', '', ''],
            [OSM + 'way/8', '2.5', 'footway', 'LINESTRING(13 47,13.001 47)', '', '', ''],
            [OSM + 'way/9', '2.5', 'service', 'LINESTRING(13 47,13.001 47)', 'parking_aisle', '', ''],
            [OSM + 'way/10', "8'", 'primary', 'LINESTRING(13 47,13.001 47)', '', '', 'yes'],
        ],
        'height bars': [[OSM + 'node/11', '2.5', 'POINT(13.02 47.02)']],
    }

    def rows(self, query, label=''):
        return self.answers.get(label, [])

    def data_date(self):
        return '2026-12-20'


class Everything(unittest.TestCase):
    def test_a_whole_build(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch('builtins.print'):
            out = Path(folder) / 'data'
            meta = b.build(out, None, FakeServer())
            read = lambda name: json.loads((out / name).read_text(encoding='utf-8'))  # noqa: E731
            index = read('index.json')
            (tile,) = index['sleep']
            places = read(f'sleep/{tile}.json')
            self.assertEqual([(p[0], p[1], p[6]) for p in places], [(b.STOPOVER, 'w2', 'Stellplatz'), (b.CAMPSITE, 'w4', 0)])
            self.assertEqual(index['sleep'][tile], 2)
            self.assertEqual([r[1] for r in read(f'service/{tile}.json')], ['n6'])
            limits = sorted(row for name in index['limits'] for row in read(f'limits/{name}.json'))
            self.assertEqual([(r[0], r[5], r[6]) for r in limits], [(244, 1, 'w10'), (250, 0, 'w7'), (250, 2, 'n11')])
            self.assertEqual(meta['counts'], {'campsite': 1, 'stopover': 1, 'water': 1, 'limits': 3})
            self.assertEqual(read('meta.json')['osm_date'], '2026-12-20')
            self.assertFalse((Path(folder) / 'data.new').exists())

    def test_a_shrunken_build_keeps_the_old_files(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch('builtins.print'):
            out = Path(folder) / 'data'
            out.mkdir()
            (out / 'meta.json').write_text('{"counts": {"stopover": 36000}}')
            with self.assertRaisesRegex(SystemExit, 'stopover: 36,000 -> 1'):
                b.build(out, out / 'meta.json', FakeServer())
            self.assertEqual([p.name for p in out.iterdir()], ['meta.json'])


if __name__ == '__main__':
    unittest.main()
