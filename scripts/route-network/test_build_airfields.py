"""Rules of build_airfields.py. Run by scripts/route-network.test.mjs, or alone:

python3 -B scripts/route-network/test_build_airfields.py
"""
import unittest

from build_airfields import airfield, without_doubles

FIELD = {'aeroway': 'aerodrome', 'name': 'Letiště Kolín', 'icao': 'LKKO'}
HERE = [(15.17, 50.0)]


def kind(**tags):
    """The kind of an airfield with these tags besides the usual ones, None when it is left out."""
    entry = airfield({**FIELD, **{key.replace('__', ':'): value for key, value in tags.items()}}, HERE)
    return entry and entry['kind']


class Airfields(unittest.TestCase):
    def test_entry_has_the_name_the_code_and_the_middle_and_nothing_else(self):
        tags = {**FIELD, 'operator': 'Jan Novák', 'phone': '+420 000', 'email': 'a@example.com', 'note': 'x'}
        self.assertEqual(airfield(tags, [(15.0, 50.0), (15.2, 50.0), (15.2, 50.1), (15.0, 50.0)]),
                         {'name': 'Letiště Kolín', 'code': 'LKKO', 'kind': 'airfield', 'at': [15.1, 50.05]})

    def test_kinds(self):
        self.assertEqual(kind(), 'airfield')
        self.assertEqual(kind(icao=None, local_ref='LKBOLE'), 'ultralight')
        self.assertEqual(kind(icao=None), 'strip')
        self.assertEqual(kind(aerodrome='international'), 'airport')
        self.assertEqual(kind(aerodrome__type='international'), 'airport')
        self.assertEqual(kind(landuse='military'), 'military')
        self.assertEqual(kind(military='airfield'), 'military')
        # Pardubice
        self.assertEqual(kind(military='airfield', aerodrome='international'), 'airport')

    def test_closed_ones_and_heliports_are_left_out(self):
        for tags in ({'closed': 'yes'}, {'disused': 'yes'}, {'abandoned': 'yes'}, {'aeroway': 'heliport'}, {'aeroway': None, 'disused:aeroway': 'aerodrome'}):
            with self.subTest(tags=tags):
                self.assertIsNone(airfield({**FIELD, **tags}, HERE))
        self.assertEqual(kind(disused='no'), 'airfield')

    def test_a_strip_belongs_there_only_with_a_code(self):
        self.assertIsNone(kind(aeroway='airstrip', icao=None))
        self.assertEqual(kind(aeroway='airstrip', icao=None, local_ref='LKBITO'), 'ultralight')
        # The number of a meadow is not a code.
        self.assertIsNone(kind(aeroway='airstrip', icao=None, ref='9203699', local_ref='11/29'))

    def test_a_name_has_to_say_where_it_is(self):
        for name in (None, '', 'Nouzová plocha', 'nouzová dráha', 'Letiště'):
            with self.subTest(name=name):
                self.assertIsNone(kind(name=name))
        self.assertEqual(airfield({**FIELD, 'name': ' letiště\n Choceň'}, HERE)['name'], 'Letiště Choceň')
        self.assertIsNone(airfield(FIELD, []))

    def test_another_name_only_when_it_says_something_new(self):
        def also(name):
            return airfield({**FIELD, 'alt_name': name}, HERE).get('also')
        self.assertEqual(also('Letiště Žireč'), 'Letiště Žireč')
        for name in ('LKKO', 'Kolín', 'nouzová plocha', None):
            self.assertIsNone(also(name))


class Doubles(unittest.TestCase):
    def entry(self, name, code=None, east=0.0):
        return {'name': name, **({'code': code} if code else {}), 'kind': 'strip', 'at': [15.0 + east, 50.0]}

    def names(self, *entries):
        return [(entry['name'], entry.get('code')) for entry in without_doubles(entries)]

    def test_one_airfield_mapped_twice_is_there_once_with_its_code(self):
        self.assertEqual(self.names(self.entry('Kolín Airstrip'), self.entry('Letiště Kolín', 'LKKO', 0.01)), [('Letiště Kolín', 'LKKO')])
        self.assertEqual(self.names(self.entry('Kolín', 'LKKO'), self.entry('Elsewhere', 'LKKO', 1)), [('Kolín', 'LKKO')])
        self.assertEqual(len(self.names(self.entry('Kolín'), self.entry('Letiště Kolín'))), 1)

    def test_neighbours_and_namesakes_are_not_one(self):
        for other in (self.entry('Kolín', 'LKKOLI', 0.001), self.entry('Kolín', None, 0.1), self.entry('Letiště Praha')):
            with self.subTest(other=other):
                self.assertEqual(len(self.names(self.entry('Letiště Kolín', 'LKKO'), other)), 2)


if __name__ == '__main__':
    unittest.main()
