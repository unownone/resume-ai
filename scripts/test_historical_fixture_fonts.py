import json
import unittest
from pathlib import Path

from historical_fixture_fonts import select_version, version_metadata

REGISTRY = json.loads((Path(__file__).resolve().parents[1]/'packages/fonts/source-font-versions.json').read_text())['records']
OLD = next(f for f in REGISTRY if f['kind']=='historical' and f['weight']==700 and f['style']=='normal')
CURRENT = next(f for f in REGISTRY if f['kind']=='default' and f['postScript']==OLD['postScript'])
RESOURCE = (OLD['postScript'],(OLD['headRevisionFixed'],OLD['nameVersion']))


class HistoricalFixtureFontTests(unittest.TestCase):
    def test_exact_original_version_and_independent_hash(self):
        self.assertEqual(select_version([RESOURCE], REGISTRY, OLD['sha256'])['versionId'], OLD['versionId'])

    def test_same_name_unknown_or_current_version_is_not_selected(self):
        self.assertIsNone(select_version([(OLD['postScript'],None)],REGISTRY,OLD['sha256']))
        self.assertIsNone(select_version([(CURRENT['postScript'],(CURRENT['headRevisionFixed'],CURRENT['nameVersion']))],REGISTRY,OLD['sha256']))
        self.assertIsNone(select_version([RESOURCE,(OLD['postScript'],None)],REGISTRY,OLD['sha256']))

    def test_missing_or_ambiguous_original_hash(self):
        self.assertIsNone(select_version([RESOURCE],REGISTRY,''))
        self.assertIsNone(select_version([RESOURCE],REGISTRY,'a'+OLD['sha256']))
        self.assertIsNone(select_version([RESOURCE],[*REGISTRY,OLD],OLD['sha256']))

    def test_bad_metadata_rejected(self):
        for data in [b'', b'\x00\x01\x00\x00'+bytes(8), b'OTTO'+bytes(100)]:
            self.assertIsNone(version_metadata(data))


if __name__=='__main__':
    unittest.main()
