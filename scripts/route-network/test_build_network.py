"""Rules of build_network.py. Run by scripts/route-network.test.mjs, or alone:

python3 -B scripts/route-network/test_build_network.py
"""
import gzip
import math
import unittest

from build_network import (
    classify, edges_of, is_hidden_water, layers_of, metres, pack, rail_links, road_numbers, short_tunnels, simplify, volts,
)

RAIL = {'railway': 'rail'}
STREAM = {'waterway': 'stream'}
ORIGIN = 1_500_000, 5_000_000


def at(east, north=0):
    """The place this many metres from 15 E, 50 N."""
    return ORIGIN[0] + round(east / 0.71555), ORIGIN[1] + round(north / 1.11195)


def line(*metres_east, kind=(0, '')):
    """A way along the 50th parallel through points this many metres from the start."""
    return kind, [at(m) for m in metres_east]


def built(*ways):
    """The edges of each layer made of `(tags, points)`, as the program makes them."""
    return {layer: edges_of(found) for layer, found in layers_of(ways, report=lambda text: None).items()}


def together(edges):
    """Into how many separate pieces the edges fall."""
    groups = []
    for _, points in edges:
        ends = {points[0], points[-1]}
        meeting = [group for group in groups if group & ends]
        groups = [group for group in groups if group not in meeting] + [ends.union(*meeting)]
    return len(groups)


def read(tile):
    """A tile of format 2 by its description, apart from the program that writes it: (sets, edges)."""
    data = iter(gzip.decompress(tile))

    def number():
        value = shift = 0
        while True:
            byte = next(data)
            value |= (byte & 127) << shift
            shift += 7
            if byte < 128:
                return value

    def signed():
        value = number()
        return -(value + 1) // 2 if value % 2 else value // 2

    sets = [bytes(next(data) for _ in range(number())).decode() for _ in range(number())]
    edges, sx, sy = [], 0, 0
    for _ in range(number()):
        kind, numbers = number(), number() if sets else 0
        x, y, points = sx, sy, []
        for _ in range(number()):
            x, y = x + signed(), y + signed()
            points.append((x, y))
        sx, sy = points[0]
        edges.append(((kind, sets[numbers - 1] if numbers else ''), points))
    assert next(data, None) is None, 'something is left behind the last edge'
    return sets, edges


class Tunnels(unittest.TestCase):
    """Review of 2026-12-31: every tunnel of a railway was left out, also one of 9 m."""

    def test_of_a_railway_is_decided_by_its_length(self):
        self.assertEqual(classify({**RAIL, 'tunnel': 'yes'}), ('rail', 0))
        for length, stays in ((9, True), (299, True), (302, False), (2000, False)):
            with self.subTest(length=length):
                tunnel = line(0, length / 2, length)
                self.assertEqual(short_tunnels([tunnel], 300), [tunnel] if stays else [])

    def test_in_pieces_is_measured_as_one(self):
        halves = [line(0, 200), line(200, 400)]
        self.assertEqual(short_tunnels(halves, 300), [])
        self.assertEqual(short_tunnels([line(0, 100), line(200, 100)], 300), [line(0, 100), line(200, 100)])
        # Two tunnels that do not meet are two tunnels.
        self.assertEqual(len(short_tunnels([line(0, 200), line(900, 1100)], 300)), 2)

    def test_that_another_one_joins_in_the_middle_is_one_too(self):
        branch = (0, ''), [at(200), at(200, 50)]
        self.assertEqual(short_tunnels([line(0, 200, 400), branch], 300), [])

    def test_that_is_short_joins_the_line_on_both_sides(self):
        before, tunnel, after = ([at(a), at(b)] for a, b in ((0, 1000), (1000, 1050), (1050, 2000)))
        [(_, joined)] = built((RAIL, before), ({**RAIL, 'tunnel': 'yes'}, tunnel), (RAIL, after))['rail']
        self.assertEqual(sorted(joined), [at(0), at(2000)])
        self.assertEqual(len(built((RAIL, before), (RAIL, after))['rail']), 2)

    def test_of_other_things(self):
        self.assertEqual(classify({'highway': 'primary', 'tunnel': 'yes'}), ('road', 2))
        self.assertIsNone(classify({**RAIL, 'tunnel': 'yes', 'service': 'yard'}))


class Culverts(unittest.TestCase):
    """Review of 2027-01-01: a brook ended at every road, 63,048 times in the country."""

    def brook(self, culvert, **tags):
        """A brook with a culvert of this many metres in it."""
        return built((STREAM, [at(0), at(500)]), ({**STREAM, **tags}, [at(500), at(500 + culvert)]), (STREAM, [at(500 + culvert), at(1500)]))['water']

    def test_that_are_short_keep_the_brook_in_one_piece(self):
        for word in ('culvert', 'yes', 'pipe', 'flooded', 'covered', 'x'):
            self.assertEqual(len(self.brook(12, tunnel=word)), 1, word)
            self.assertEqual(len(self.brook(99, tunnel=word)), 1, word)

    def test_that_are_long_cut_it(self):
        # Until 2027-01-01 `pipe`, `flooded` and `covered` of any length were drawn as an open brook.
        for word in ('culvert', 'yes', 'pipe', 'flooded', 'covered', 'x'):
            self.assertEqual(len(self.brook(102, tunnel=word)), 2, word)
        for tags in ({'covered': 'yes'}, {'location': 'underground'}):
            self.assertEqual(len(self.brook(102, **tags)), 2, tags)
            self.assertEqual(len(self.brook(50, **tags)), 1, tags)

    def test_are_known_from_an_open_brook(self):
        for tags in ({}, {'tunnel': 'no'}, {'covered': 'no'}, {'location': 'overground'}):
            self.assertFalse(is_hidden_water({**STREAM, **tags}), tags)
            self.assertEqual(len(self.brook(900, **tags)), 1)

    def test_of_a_whole_country_are_grouped_quickly(self):
        # The grouping was quadratic: 20,000 pieces took minutes. Counted in steps, not in seconds.
        steps = 0

        class Counted(list):
            def __iter__(self):
                nonlocal steps
                steps += 1
                return super().__iter__()

        pieces = [((2, ''), Counted([at(200 * i), at(200 * i + 20)])) for i in range(20_000)]
        self.assertEqual(len(short_tunnels(pieces, 100)), 20_000)
        self.assertLess(steps, 200_000)


class Sidings(unittest.TestCase):
    """Found 2026-12-31: at Kralupy nad Vltavou 79 m of the main line are tagged as a siding too."""

    def test_that_are_the_line_itself_stay(self):
        for usage in ('main', 'branch'):
            self.assertEqual(classify({**RAIL, 'service': 'siding', 'usage': usage}), ('rail', 0))

    def test_and_other_tracks_beside_the_line_are_left_out(self):
        for service in ('siding', 'yard', 'spur'):
            for usage in ({}, {'usage': 'industrial'}, {'usage': 'tourism'}):
                self.assertIsNone(classify({**RAIL, 'service': service, **usage}))
        for service in ('yard', 'spur'):
            self.assertIsNone(classify({**RAIL, 'service': service, 'usage': 'main'}))
        self.assertIsNone(classify({**RAIL, 'usage': 'crane'}))

    def test_of_the_line_leave_no_hole_in_it(self):
        ways = [({'usage': 'main'}, [at(0), at(1000)]), ({'usage': 'main', 'service': 'siding'}, [at(1000), at(1079)]), ({'usage': 'main'}, [at(1079), at(2000)])]
        self.assertEqual(len(built(*(({**RAIL, **tags}, points) for tags, points in ways))['rail']), 1)


class Tracks(unittest.TestCase):
    """Review of 2027-01-01: a way ran 9.7 km to the end of a double track and back on the other one."""

    north = RAIL, [at(0, 4.5), at(3000, 4.5)]

    def links(self, *ways):
        return [points for (number, _), points in built(*ways)['rail'] if number == 2]

    def test_a_crossover_stays(self):
        for usage in ({}, {'usage': 'main'}):
            self.assertEqual(classify({**RAIL, 'service': 'crossover', **usage}), ('rail', 0))

    def test_a_junction_is_joined_to_the_other_track(self):
        south = RAIL, [at(0), at(1500), at(3000)]
        branch = RAIL, [at(1500), at(2000, -60)]
        links = self.links(self.north, south, branch)
        # At both ends of the two tracks and at the junction.
        self.assertEqual(sorted(min(a, b) for a, b in links), [at(0), at(1500), at(3000)])
        for a, b in links:
            self.assertAlmostEqual(metres(a, b), 4.5, delta=1)
        self.assertEqual(together(built(self.north, south, branch)['rail']), 1)

    def test_a_track_more_than_12_m_away_is_another_line(self):
        for away, number in ((11, 2), (14, 0)):
            self.assertEqual(len(self.links(self.north, (RAIL, [at(0, 4.5 + away), at(3000, 4.5 + away)]))), number)

    def test_tracks_that_meet_at_a_switch_need_no_link(self):
        # The end of the second track is 2.5 m from the first one, and 24 m along the tracks.
        self.assertEqual(self.links((RAIL, [at(0), at(1000)]), (RAIL, [at(500), at(512, 2.5)])), [])

    def test_a_line_on_a_bridge_over_another_one_is_not_joined(self):
        below = RAIL, [at(0), at(1500), at(3000)]
        for east in (0, 1400):
            above = {**RAIL, 'bridge': 'yes'}, [at(1500, -8), at(1500 + east, 8)]
            on = RAIL, [at(1500 + east, 8), at(1500 + 2 * east, 500)]
            # Once at a right angle, once along the line below, where only the bridge tells it.
            self.assertEqual(self.links(below, above, on), [], east)

    def test_two_tracks_on_one_bridge_are_joined(self):
        bridge = {**RAIL, 'bridge': 'yes'}
        for layer in ({}, {'layer': '1'}, {'layer': 'x'}):
            self.assertEqual(len(self.links((bridge, [at(0), at(200)]), ({**bridge, **layer}, [at(0, 5), at(200, 5)]))), 2)

    def test_a_track_that_only_comes_near_at_an_angle_is_not_joined(self):
        for degrees, number in ((10, 1), (25, 0)):
            side = RAIL, [at(1000, 8), at(1000 + 400 * math.cos(math.radians(degrees)), 8 + 400 * math.sin(math.radians(degrees)))]
            self.assertEqual(len(self.links((RAIL, [at(0), at(3000)]), side)), number, degrees)

    def test_links_do_not_depend_on_the_order_of_the_ways(self):
        ways = [[at(0, 5 * i), at(700, 5 * i), at(3000, 5 * i)] for i in range(4)]
        sets = [{(source, place) for source, _, _, place in rail_links([((0, ''), way) for way in order], [0] * 4)} for order in (ways, ways[::-1])]
        self.assertTrue(sets[0])
        self.assertEqual(*sets)


class Power(unittest.TestCase):
    """Review of 2027-01-01: lines of 22 kV were as good as those of 400 kV, and every substation was a hole."""

    def test_is_sorted_by_the_highest_voltage(self):
        for voltage, number in (
            ('400000', 0), ('220000', 0), ('110000', 1), ('110000;22000', 1), ('22000;110000', 1), ('400000;110000', 0),
            (' 110000 ; 22000', 1), ('110 kV', 1), ('110kV/22kV', 1), ('220000;', 0),
        ):
            self.assertEqual(classify({'power': 'line', 'voltage': voltage}), ('power', number), voltage)
        self.assertEqual(classify({'power': 'line'}), ('power', 2))

    def test_under_110_kv_is_left_out(self):
        for voltage in ('22000', '35000;22000', '109999', '3000', '400', '0', 'low', '', ';', 'yes', '-110000'):
            self.assertIsNone(classify({'power': 'line', 'voltage': voltage}), voltage)

    def test_a_voltage_that_cannot_be_read_is_told_about(self):
        for voltage in ('low', '0', '', 'yes'):
            self.assertIsNone(volts(voltage), voltage)
        said = []
        layers_of([({'power': 'line', 'voltage': v}, [at(0), at(9)]) for v in ('low', 'low', '0', '22000')], said.append)
        self.assertIn("{'0': 1, 'low': 2}", '\n'.join(said))

    def lines(self, gap, *others, fence=True, voltage='110000'):
        """Two lines that end this many metres from each other, in one substation or without any."""
        yard = [({'power': 'substation'}, [at(950, -60), at(1050 + gap, -60), at(1050 + gap, 60), at(950, 60), at(950, -60)])]
        tags = {'power': 'line', 'voltage': voltage}
        return built((tags, [at(0), at(1000)]), (tags, [at(1000 + gap), at(3000)]), *others, *(yard if fence else []))['power']

    def test_lines_that_end_at_one_substation_are_joined(self):
        for gap, number in ((40, 1), (299, 1), (305, 0)):
            links = [points for (kind, _), points in self.lines(gap) if kind == 3]
            self.assertEqual(links, [[at(1000), at(1000 + gap)]] * number, gap)

    def test_lines_without_a_substation_only_over_a_small_hole(self):
        for gap, pieces in ((20, 1), (30, 2)):
            self.assertEqual(together(self.lines(gap, fence=False)), pieces, gap)

    def test_a_line_that_only_passes_by_the_substation_is_not_joined(self):
        # The longest links by distance alone were of this kind, for example 17.30413 E 49.57109 N.
        passing = {'power': 'line', 'voltage': '110000'}, [at(900, 200), at(1200, 200)]
        self.assertEqual(together(self.lines(40, passing)), 2)
        through = {'power': 'line', 'voltage': '110000'}, [at(1020, 200), at(1020, -200)]
        self.assertEqual(together(self.lines(40, through)), 1)

    def test_a_hole_is_closed_also_when_the_lines_meet_far_away(self):
        # Otherwise a way had to go round through the whole network to the other side of a yard.
        round_about = {'power': 'line', 'voltage': '110000'}, [at(0), at(0, 2000), at(3000, 2000), at(3000)]
        self.assertEqual(sum(kind == 3 for (kind, _), _ in self.lines(40, round_about)), 1)

    def test_lines_that_meet_in_the_substation_need_no_link(self):
        bar = {'power': 'line', 'voltage': '110000', 'line': 'busbar'}, [at(900), at(900, 50), at(1100, 50), at(1100)]
        ways = [({'power': 'line', 'voltage': '110000'}, points) for points in ([at(0), at(900), at(1000)], [at(1040), at(1100), at(3000)])]
        yard = {'power': 'substation'}, [at(800, -90), at(1200, -90), at(1200, 90), at(800, 90), at(800, -90)]
        self.assertFalse(any(kind == 3 for (kind, _), _ in built(*ways, bar, yard)['power']))

    def test_an_outline_that_is_not_closed_is_no_substation(self):
        line_of = {'power': 'line', 'voltage': '110000'}
        edges = built((line_of, [at(0), at(1000)]), (line_of, [at(1100), at(3000)]), ({'power': 'substation'}, [at(950, -60), at(1150, -60), at(1150, 60)]))['power']
        self.assertEqual(together(edges), 2)


class Numbers(unittest.TestCase):
    """2027-01-01: a leg along a main road should stay on its number, so the tiles carry it."""

    def test_are_written_in_one_way(self):
        for ref, expected in {
            '7': '7', 'D7': '7', 'D7;7': '7', '16; 7': '7;16', '7;16': '7;16', 'D35;D46': '35;46', '647;470': '470;647',
            '24623 /24627': '24623;24627', '2407, 2409': '2407;2409', 'I/7': '7', 'III/143': '143', 'II/607;D8': '8;607',
            '38H': '38H', 'MO': 'MO', 'S 214': 'S214', 'D 1': '1', 'Div': 'Div', '100;9;MO': '9;100;MO',
            '': '', ' ': '', ';': '', '0': '', '3059/0': '3059', 'D0': '0', 'D0;D1': '0;1', '0129; 0128': '0128;0129', '1504; 1504; 1505': '1504;1505',
        }.items():
            self.assertEqual(road_numbers(ref), expected, ref)

    def test_of_a_bridge_are_the_road_it_is_on(self):
        # `22-023` on 40 m of the road 22 made a leg along it look for another way.
        for ref, expected in {'22-023': '22', 'D8-055 1': '8', '570 - 006': '570', '373-140P': '373', '193-022b': '193', 'KT-03': 'KT-03'}.items():
            self.assertEqual(road_numbers(ref), expected, ref)

    def test_part_the_edges_and_only_they(self):
        def road(ref, a, b):
            return {'highway': 'primary', **({'ref': ref} if ref else {})}, [at(a), at(b)]

        edges = built(road('7', 0, 100), road('D7', 100, 200), road('16', 200, 300), road('', 300, 400))['road']
        self.assertEqual(sorted((kind, [points[0], points[-1]]) for kind, points in edges),
                         [((2, ''), [at(300), at(400)]), ((2, '16'), [at(200), at(300)]), ((2, '7'), [at(0), at(200)])])

    def test_are_only_on_roads(self):
        edges = built(({**RAIL, 'ref': '120'}, [at(0), at(100)]), ({'highway': 'track', 'ref': '5'}, [at(0), at(100)]))
        self.assertEqual([edges['rail'][0][0], edges['lane'][0][0]], [(0, ''), (0, '')])


class Tiles(unittest.TestCase):
    def test_of_roads_carry_the_numbers(self):
        edges = [((3, '16'), [at(50), at(60)]), ((2, ''), [at(-700, 30), at(0), at(30, -9)]), ((2, '7;16'), [at(0), at(50)]), ((2, 'Š1'), [at(0), at(0, 50)])]
        sets, found = read(pack(edges))
        self.assertEqual(sets, ['16', '7;16', 'Š1'])
        self.assertEqual(sorted(found), sorted(edges))

    def test_without_numbers_begin_with_0_and_have_none_at_the_edges(self):
        edges = [((2, ''), [at(0), at(50)]), ((0, ''), [at(50), at(60), at(60, 300)])]
        tile = pack(edges)
        self.assertEqual(gzip.decompress(tile)[:3], bytes([0, 2, 0]))
        self.assertEqual(read(tile), ([], sorted(edges)))

    def test_with_more_than_127_sets(self):
        edges = [((4, str(1000 + i)), [at(i), at(i + 1)]) for i in range(300)]
        self.assertEqual(sorted(read(pack(edges))[1]), edges)

    def test_do_not_depend_on_the_order_of_the_ways(self):
        ways = [((2, str(i % 3)), [at(i), at(i, 90)]) for i in range(9)]
        self.assertEqual(pack(ways), pack(ways[::-1]))


class Lines(unittest.TestCase):
    """Faults found with fresh eyes on 2027-01-01."""

    def test_a_loop_is_an_edge_unless_it_is_a_point(self):
        def loop(size):
            return edges_of([((0, ''), [at(0), at(size), at(size, size), at(0, size), at(0)])])

        self.assertEqual(loop(3), [])  # was an edge of no length
        self.assertEqual([len(points) for _, points in loop(20)], [5])

    def test_a_square_keeps_the_roads_at_its_sides_together(self):
        square = {'highway': 'residential', 'area': 'yes'}, [at(0), at(30), at(30, 30), at(0, 30), at(0)]
        edges = built(square, ({'highway': 'residential'}, [at(-100), at(0)]), ({'highway': 'residential'}, [at(30, 30), at(200, 30)]))['road']
        self.assertEqual(together(edges), 1)

    def test_a_turn_back_is_not_cut_off(self):
        # By the distance from the endless line through the ends the turn had none, and disappeared.
        turn = [at(0), at(900), at(600, 2)]
        self.assertEqual(simplify(turn), turn)
        self.assertEqual(simplify([at(0), at(300, 3), at(600)]), [at(0), at(600)])
        self.assertEqual(simplify([at(0), at(300, 8), at(600)]), [at(0), at(300, 8), at(600)])

    def test_a_line_that_is_in_the_map_twice_is_one_edge(self):
        points = [at(0), at(100, 40), at(200)]
        self.assertEqual(edges_of([((2, ''), points), ((0, ''), points[::-1])]), [((0, ''), points[::-1])])
        # Also when only a part of it is there twice, and the rest stays whole.
        self.assertEqual(len(edges_of([((0, ''), points), ((0, ''), points[:2])])), 1)


if __name__ == '__main__':
    unittest.main()
