"""Rules of build_network.py. Run by scripts/route-network.test.mjs, or alone:

python3 -B scripts/route-network/test_build_network.py
"""
import unittest

from build_network import classify, edges_of, without_long_tunnels

RAIL = {'railway': 'rail'}


def line(*metres_east):
    """A way of class 0 along the 50th parallel through points this many metres from the start."""
    return 0, [(1_500_000 + round(m / 0.71555), 5_000_000) for m in metres_east]


class Tunnels(unittest.TestCase):
    """Review of 2026-12-31: every tunnel of a railway was left out, also one of 9 m."""

    def test_of_a_railway_is_decided_by_its_length(self):
        self.assertEqual(classify({**RAIL, 'tunnel': 'yes'}), ('rail', 0))
        for length, stays in ((9, True), (299, True), (302, False), (2000, False)):
            with self.subTest(length=length):
                tunnel = line(0, length / 2, length)
                self.assertEqual(without_long_tunnels([], [tunnel]), [tunnel] if stays else [])

    def test_in_pieces_is_measured_as_one(self):
        halves = [line(0, 200), line(200, 400)]
        self.assertEqual(without_long_tunnels([], halves), [])
        self.assertCountEqual(without_long_tunnels([], [line(0, 100), line(200, 100)]), [line(0, 100), line(200, 100)])
        # Two tunnels that do not meet are two tunnels.
        self.assertEqual(len(without_long_tunnels([], [line(0, 200), line(900, 1100)])), 2)

    def test_that_is_short_joins_the_line_on_both_sides(self):
        before, tunnel, after = line(0, 1000), line(1000, 1050), line(1050, 2000)
        [(_, joined)] = edges_of(without_long_tunnels([before, after], [tunnel]))
        self.assertEqual(sorted(joined), line(0, 2000)[1])
        self.assertEqual(len(edges_of([before, after])), 2)

    def test_of_other_things(self):
        for tunnel in ('yes', 'culvert', 'building_passage'):
            self.assertIsNone(classify({'waterway': 'stream', 'tunnel': tunnel}))
        self.assertEqual(classify({'highway': 'primary', 'tunnel': 'yes'}), ('road', 2))
        self.assertIsNone(classify({**RAIL, 'tunnel': 'yes', 'service': 'yard'}))


class Sidings(unittest.TestCase):
    """Found 2026-12-31: at Kralupy nad Vltavou 79 m of the main line are tagged as a siding too."""

    def test_that_are_the_line_itself_stay(self):
        for usage in ('main', 'branch'):
            self.assertEqual(classify({**RAIL, 'service': 'siding', 'usage': usage}), ('rail', 0))

    def test_and_other_tracks_beside_the_line_are_left_out(self):
        for service in ('siding', 'yard', 'spur', 'crossover'):
            for usage in ({}, {'usage': 'industrial'}, {'usage': 'tourism'}):
                self.assertIsNone(classify({**RAIL, 'service': service, **usage}))
        for service in ('yard', 'spur', 'crossover'):
            self.assertIsNone(classify({**RAIL, 'service': service, 'usage': 'main'}))

    def test_of_the_line_leave_no_hole_in_it(self):
        ways = [({'usage': 'main'}, line(0, 1000)), ({'usage': 'main', 'service': 'siding'}, line(1000, 1079)), ({'usage': 'main'}, line(1079, 2000))]
        kept = [way for tags, way in ways if classify({**RAIL, **tags})]
        self.assertEqual(len(edges_of(kept)), 1)


if __name__ == '__main__':
    unittest.main()
