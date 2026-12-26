#!/usr/bin/env python3
"""Put the place data online: pack it, store it on GitHub, publish the site again.

    python3 pipeline/publish.py --data public/data

The data changes every week and would blow up the history of the code, so it is
stored as files of the release "data" instead. Needs GitHub's command line program
`gh`, signed in with an account that may write to the repository.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

RELEASE = 'data'
NOTES = 'Places from OpenStreetMap, brought up to date every week. (c) OpenStreetMap contributors, ODbL 1.0.'


def gh(*words: str, may_fail: bool = False) -> str | None:
    """Runs a GitHub command and returns what it prints, or None if it failed and that is fine."""
    done = subprocess.run(['gh', *words], capture_output=True, text=True)
    if done.returncode and not may_fail:
        raise SystemExit(f'gh {" ".join(words[:2])} failed: {done.stderr.strip()}')
    return None if done.returncode else done.stdout


def pack(folder: Path, archive: Path) -> int:
    """Packs all data files. Leaves out who packed them and hidden files of the computer."""
    def anonymous(entry: tarfile.TarInfo) -> tarfile.TarInfo:
        entry.uid = entry.gid = 0
        entry.uname = entry.gname = ''
        return entry

    files = sorted(f for f in folder.rglob('*.json') if not f.name.startswith('.'))
    with tarfile.open(archive, 'w:gz') as tar:
        for file in files:
            tar.add(file, file.relative_to(folder).as_posix(), filter=anonymous)
    return len(files)


def publish(folder: Path) -> None:
    here = json.loads((folder / 'meta.json').read_text(encoding='utf-8'))
    online = gh('release', 'download', RELEASE, '--pattern', 'meta.json', '--output', '-', may_fail=True)
    newest = json.loads(online)['osm_date'] if online else ''
    if here['osm_date'] < newest:
        raise SystemExit(f'The data online is newer ({newest}) than the data here ({here["osm_date"]}). Run update_spots.py first.')
    with tempfile.TemporaryDirectory() as temporary:
        archive = Path(temporary) / 'data.tar.gz'
        files = pack(folder, archive)
        print(f'{files:,} files, {archive.stat().st_size / 1e6:.0f} MB, OpenStreetMap data of {here["osm_date"]}')
        if online is None and gh('release', 'view', RELEASE, may_fail=True) is None:
            gh('release', 'create', RELEASE, '--title', 'Place data', '--notes', NOTES)
        gh('release', 'upload', RELEASE, str(archive), str(folder / 'meta.json'), '--clobber')
    gh('workflow', 'run', 'deploy.yml', '--ref', 'main')
    print('Stored. GitHub tests and publishes the site now, that takes a few minutes.')


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--data', type=Path, default=Path('public/data'), help='folder with the data')
    publish(parser.parse_args().data)
    return 0


if __name__ == '__main__':
    sys.exit(main())
