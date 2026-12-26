"""Tests for putting the data online. GitHub is replaced by a list of the commands."""
import json
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent))
import publish as p  # noqa: E402


class Publishing(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.data = Path(folder.name) / 'data'
        (self.data / 'sleep').mkdir(parents=True)
        (self.data / 'sleep' / '68-45.json').write_text('[]', encoding='utf-8')
        (self.data / 'sleep' / '.68-45.json').write_text('left over', encoding='utf-8')
        (self.data / '.DS_Store').write_text('names of folders', encoding='utf-8')
        (self.data / 'meta.json').write_text(json.dumps({'osm_date': '2026-12-26'}), encoding='utf-8')

    def publish(self, online: str | None, release: bool = True):
        """Runs publish() with a pretended GitHub and returns the commands it was asked to run."""
        asked = []

        def gh(*words, may_fail=False):
            asked.append(' '.join(words[:2]))
            if words[1] == 'download':
                return json.dumps({'osm_date': online}) if online else None
            if words[1] == 'upload':
                with tarfile.open(words[3]) as tar:
                    self.packed = tar.getmembers()
            return '' if release or words[1] != 'view' else None

        with mock.patch.object(p, 'gh', gh), mock.patch('builtins.print'):
            p.publish(self.data)
        return asked

    def test_stores_and_publishes(self):
        self.assertEqual(self.publish('2026-12-19'), ['release download', 'release upload', 'workflow run'])
        self.assertEqual([f.name for f in self.packed], ['meta.json', 'sleep/68-45.json'])

    def test_says_nothing_about_the_computer(self):
        self.publish('2026-12-26')
        self.assertEqual({(f.uid, f.gid, f.uname, f.gname) for f in self.packed}, {(0, 0, '', '')})

    def test_the_first_time(self):
        self.assertEqual(self.publish(None, release=False), ['release download', 'release view', 'release create', 'release upload', 'workflow run'])

    def test_never_replaces_newer_data(self):
        with self.assertRaisesRegex(SystemExit, 'online is newer'):
            self.publish('2026-12-27')

    def test_reports_what_github_says(self):
        failed = mock.Mock(returncode=1, stderr='not signed in\n', stdout='')
        with mock.patch('subprocess.run', return_value=failed):
            self.assertIsNone(p.gh('release', 'view', 'data', may_fail=True))
            with self.assertRaisesRegex(SystemExit, 'gh release view failed: not signed in'):
                p.gh('release', 'view', 'data')


if __name__ == '__main__':
    unittest.main()
