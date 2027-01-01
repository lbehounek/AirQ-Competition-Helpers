"""Rules of build_outline.py. Run by scripts/route-network.test.mjs, or alone:

python3 -B scripts/route-network/test_build_outline.py
"""
import json
import unittest

from build_outline import crossing_itself, farthest, outline_of, ring_of, with_outline

# A square of about 7 x 11 km in three ways, the middle one drawn the other way round.
A, B, C, D = (1500000, 5000000), (1510000, 5000000), (1510000, 5010000), (1500000, 5010000)
SQUARE = [[A, B], [D, C, B], [D, A]]


class Outline(unittest.TestCase):
    def test_the_ways_are_joined_whatever_their_direction(self):
        self.assertEqual(ring_of(SQUARE), [A, B, C, D, A])

    def test_a_border_that_is_not_one_ring_stops_the_build(self):
        exclave = [(x + 50000, y) for x, y in (A, B, C, A)]
        for what, ways in {'a way missing': SQUARE[:2], 'an exclave': [*SQUARE, exclave[:2], exclave[1:]]}.items():
            with self.subTest(what), self.assertRaises(SystemExit):
                ring_of(ways)

    def test_simplifying_says_how_far_it_went_from_the_border(self):
        # A bend of 30 m in the southern side goes, one of 300 m stays.
        small, large = (1503000, 5000027), (1507000, 5000270)
        outline, error = outline_of([[A, small, (1505000, 5000000), large, B], [B, C, D, A]], 50)
        self.assertIn([15.07, 50.0027], outline)
        self.assertNotIn([15.03, 50.00027], outline)
        self.assertEqual(outline[0], outline[-1])
        self.assertTrue(20 < error <= 50, error)
        self.assertEqual(farthest([A, (1505000, 5000000)], [A, B]), 0)

    def test_an_outline_never_crosses_itself(self):
        # The southern side bends 50 m down and a narrow bay from the north ends in that bend.
        # Cut straight, the side would go through the bay.
        bend = [A, (1504000, 5000000), (1505000, 4999955), (1506000, 5000000), B]
        bay = [C, (1505100, 5010000), (1505000, 4999980), (1504900, 5010000), D]
        ways = [bend, [B, C], bay, [D, A]]
        self.assertIsNone(crossing_itself(ring_of(ways)))
        outline, _ = outline_of(ways, 200)
        self.assertIsNone(crossing_itself([(round(x * 1e5), round(y * 1e5)) for x, y in outline]))
        self.assertIsNotNone(crossing_itself([A, C, B, D, A]))

    def test_the_rest_of_the_file_stays_byte_for_byte(self):
        text = '{"format":1,"data":"2026-12-30","attribution":"openAIP","areas":[{"name":"Říp, \\"areas\\"","ring":[[14.10,50.0]]}]}'
        ring = [[15.0, 50.0], [15.1, 50.0], [15.1, 50.1], [15.0, 50.0]]
        new = with_outline(text, ring)
        self.assertEqual(json.loads(new)['covered'], ring)
        self.assertEqual(new.replace('"covered":[[15.0,50.0],[15.1,50.0],[15.1,50.1],[15.0,50.0]],', ''), text)
        for other in (new, '{"format":1}'):
            with self.assertRaises(SystemExit):
                with_outline(other, ring)


if __name__ == '__main__':
    unittest.main()
