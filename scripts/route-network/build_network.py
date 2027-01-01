"""Step 2: turn the filtered map into small static tiles the browser can route on.

usage: build_network.py <filtered.osm.pbf> <output directory> <name of the area> <country.osm.pbf>

The unfiltered file is only asked for the date of its data.

Output: `<layer>/<x>_<y>.bin` (gzip) and `index.json`. A tile is TILE degrees wide and
high. It holds the edges that start in it, so a leg needs the tiles of its surroundings.

Format 2 of an unpacked tile, everything a varint (LEB128; signed values zigzag):
  number of sets of road numbers, per set: length in bytes, then that many bytes of UTF-8;
  number of edges, then per edge: class, [set], number of points, x and y of every point.
A set is what a road is called, its numbers joined with `;`, see `road_numbers`. `set` is 0 for
a road without a number, otherwise the position of its set, from 1. It is there only when the
tile has any set, so the layers other than road only have a 0 at the beginning.
x and y are in 1/100000 of a degree, each the difference from the point before; the first
point of an edge from the first point of the edge before it.

In this program a way and an edge are `(kind, points)`, and a kind is `(class, set)`: two
pieces of a road are one only when both are the same.

There are no node ids: edges meet where their end points have the same coordinates. OSM
gives a shared node one position, so rounding keeps it shared, and a bridge over a road
stays unconnected because the two ways have no node there.
"""
import gzip
import heapq
import json
import math
import re
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

TILE = 0.2           # degrees; about 14 x 22 km in the Czech Republic
SCALE = 100_000      # 1/100000 of a degree, about 1 m
TOLERANCE_M = 5      # how far a simplified line may leave the mapped one

# layer -> tag -> class number. The router weighs the classes (shared-route-network/classes.ts).
# A layer is also a directory; the app knows them by the same names (LAYERS in classes.ts).
LAYERS = {
    'road': {
        'highway': {
            'motorway': 0, 'trunk': 1, 'primary': 2, 'secondary': 3, 'tertiary': 4, 'unclassified': 5,
            'residential': 6, 'living_street': 6,
            'motorway_link': 7, 'trunk_link': 7, 'primary_link': 7, 'secondary_link': 7, 'tertiary_link': 7,
        },
    },
    # Not 'track', the word of OpenStreetMap: the check of the web bundle refuses a path with it.
    'lane': {'highway': {'track': 0}},
    'rail': {'railway': {'rail': 0, 'narrow_gauge': 1}},
    'water': {'waterway': {'river': 0, 'canal': 1, 'stream': 2}},
    # By voltage, see `classify`.
    'power': {'power': {'line': 0}},
}
# Classes of the straight links this program adds, see `rail_links` and `power_links`.
RAIL_LINK, POWER_LINK = 2, 3
# Sidings and yards are a tangle next to the line itself. A crossover stays: on a double line
# it is the only way from one track to the other.
SKIPPED_RAIL_SERVICE = {'siding', 'yard', 'spur'}
# A track cannot be a siding and the line itself, but some are tagged as both where the line runs
# through a station (Kralupy nad Vltavou). Without them the line ends there, so the line wins.
# Only for sidings: a yard or a spur of a main line is still what it says.
RUNNING_LINE = {'main', 'branch'}
# A pilot follows the railway over a short tunnel: he sees both ends at once. Without it the
# line had a hole there, also under a road (a "tunnel" of 9 m), and a leg went a long way round.
SHORT_TUNNEL_M = 300
# The same for water. Every road over a brook is a culvert, and without them the brook was a row
# of pieces; a longer one is a stream that nobody sees, under a field or a town.
SHORT_CULVERT_M = 100
# Lines of 22 and 35 kV stand on low single poles, hard to follow from the air.
FOLLOWED_VOLTS, HIGHEST_VOLTS = 110_000, 220_000
# Tracks of one line lie 4 to 5 m apart, in a station up to 12 m. A link between them is made at
# every junction and end, unless the other track can be reached within TRACK_APART_M anyway.
# Tracks that run together differ by a few degrees; those of a bridge over a line cross it.
TRACK_REACH_M, TRACK_APART_M, TRACK_DEGREES = 12, 30, 15
# Lines end at the fence or the portal of a substation and go on from another one. A link is made
# when both of its ends are in one substation or at most SUBSTATION_EDGE_M from it, and the two
# lines do not meet within LINE_APART_M. Without a substation in the map only over HOLE_M: a line
# that ends near another one is otherwise just that.
LINE_REACH_M, LINE_APART_M, SUBSTATION_EDGE_M, HOLE_M = 300, 1000, 25, 25


def is_tunnel(tags):
    """Whether a way is in a tunnel. Water has many words for it (culvert, pipe, flooded, covered), so all but `no` count."""
    return tags.get('tunnel', 'no') != 'no'


def is_hidden_water(tags):
    """Whether a waterway cannot be seen: in a culvert or a tunnel, or only said to be covered."""
    return is_tunnel(tags) or tags.get('covered') == 'yes' or tags.get('location') == 'underground'


def is_beside_the_line(tags):
    """Whether a railway is only a track next to the line, by its tags; see RUNNING_LINE."""
    if tags.get('usage') == 'crane':
        return True  # the rails of a crane in a yard
    service = tags.get('service')
    return service in SKIPPED_RAIL_SERVICE and not (service == 'siding' and tags.get('usage') in RUNNING_LINE)


def volts(tag):
    """The highest voltage in a `voltage` tag such as `110000;22000`. None when none can be read from it.

    The tag is in volts; `110 kV` is understood too. A word (`low`) and 0 say no voltage.
    """
    values = []
    for part in re.split('[;,/]', tag):
        number = re.fullmatch(r'\s*(\d+(?:\.\d+)?)\s*(k?)v?\s*', part, re.IGNORECASE)
        if number:
            values.append(round(float(number[1]) * (1000 if number[2] else 1)))
    return max(values, default=0) or None


def road_numbers(ref):
    """The numbers of a road from its `ref` tag, for comparing: `D7` -> `7`, `16; 7` -> `7;16`, none -> ``.

    A motorway has the number of the road it replaces, and a leg that follows a road goes on from
    one to the other, so they are the same here. So is `III/143`, a number with its class, and
    `22-023`: that is the 23rd bridge of the road 22, written on the bridge itself. Everything
    else stays, `38H` is another road than `38`.
    """
    numbers = set()
    for part in re.split('[;,:/]', re.sub(r'\bI{1,3}\s*/', '', ref)):
        number = re.sub(r'\s+', '', part)
        bridge = re.fullmatch(r'(D?\d+)-\d+[A-Za-z]?', number)
        if bridge:
            number = bridge[1]
        if number.strip('0'):  # a bare 0 is a typing error, D0 is the motorway around Prague
            numbers.add(re.sub(r'^D(?=\d)', '', number))
    # By value, so that it reads as people write it; 7 before 16.
    return ';'.join(sorted(numbers, key=lambda n: (int(re.match(r'\d*', n)[0] or 10 ** 9), n)))


def classify(tags):
    """(layer, class) of a way, or None when nothing would follow it.

    A tunnel of a railway and hidden water pass: whether they are short is known only with the
    pieces next to them, see `short_tunnels`.
    """
    if 'railway' in tags and is_beside_the_line(tags):
        return None
    if tags.get('power') == 'line':
        if 'voltage' not in tags:
            return 'power', 2
        highest = volts(tags['voltage'])
        if highest is None or highest < FOLLOWED_VOLTS:
            return None
        return 'power', 0 if highest >= HIGHEST_VOLTS else 1
    for layer, keys in LAYERS.items():
        for key, classes in keys.items():
            number = classes.get(tags.get(key))
            if number is not None:
                return layer, number
    return None


def metres(a, b):
    """Distance of two points; exact enough for the few hundred metres of a tunnel."""
    kx = 1.11319 * math.cos(math.radians(a[1] / SCALE))  # metres per unit
    return math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * 1.11195)


class Groups:
    """Things that hang together. `find` gives the same answer for two that were joined, directly or not."""

    def __init__(self):
        self.above = {}

    def find(self, thing):
        above = self.above
        while above.setdefault(thing, thing) != thing:
            above[thing] = above[above[thing]]
            thing = above[thing]
        return thing

    def join(self, things):
        first = self.find(things[0])
        for thing in things[1:]:
            self.above[self.find(thing)] = first


def short_tunnels(tunnels, longest_m):
    """Those of `tunnels` (ways, whatever they have behind their points) up to `longest_m` from end to end.

    OSM may cut one tunnel into several ways (a switch, another speed), so the pieces that
    meet are measured together: two halves of a long tunnel are not two short ones.
    """
    groups = Groups()
    for _, points, *_ in tunnels:
        groups.join(points)
    ends = defaultdict(set)
    for _, points, *_ in tunnels:
        ends[groups.find(points[0])] |= {points[0], points[-1]}

    def is_short(points):
        # First by the sides of the box around them: a sewer of a town has hundreds of ends.
        xs, ys = zip(*points)
        west, east, south, north = min(xs), max(xs), min(ys), max(ys)
        if max(metres((west, south), (east, south)), metres((west, south), (west, north))) > longest_m:
            return False
        return all(metres(a, b) <= longest_m for a in points for b in points)

    short = {group for group, points in ends.items() if is_short(points)}
    return [way for way in tunnels if groups.find(way[1][0]) in short]


class Segments:
    """The straight pieces of ways, to be asked for those near a point."""

    def __init__(self, ways, reach_m):
        self.ways, self.reach_m = ways, reach_m
        # A cell is as large as the reach, so the nine around a point have everything.
        # Metres per degree at 52 degrees, north of every place here: a cell is never too small.
        self.cell = (math.ceil(reach_m / 1.11319 / math.cos(math.radians(52))), math.ceil(reach_m / 1.11195))
        self.cells = defaultdict(list)
        for way, (_, points) in enumerate(ways):
            for at in range(len(points) - 1):
                (ax, ay), (bx, by) = points[at:at + 2]
                for x in range(min(ax, bx) // self.cell[0], max(ax, bx) // self.cell[0] + 1):
                    for y in range(min(ay, by) // self.cell[1], max(ay, by) // self.cell[1] + 1):
                        self.cells[x, y].append((way, at))

    def near(self, point):
        """[(metres, way, number of the piece, nearest place on it)] within reach, the nearest first."""
        x, y = (point[i] // self.cell[i] for i in (0, 1))
        pieces = {piece for dx in (-1, 0, 1) for dy in (-1, 0, 1) for piece in self.cells.get((x + dx, y + dy), ())}
        found = []
        for way, at in pieces:
            place = nearest_place(point, *self.ways[way][1][at:at + 2])
            away = metres(point, place)
            if away <= self.reach_m:
                found.append((away, way, at, place))
        return sorted(found)


def nearest_place(point, a, b):
    """The place on the straight piece a-b nearest to `point`, rounded to the grid as every other point."""
    kx, ky = 1.11319 * math.cos(math.radians(point[1] / SCALE)), 1.11195
    dx, dy = (b[0] - a[0]) * kx, (b[1] - a[1]) * ky
    square = dx * dx + dy * dy
    along = ((point[0] - a[0]) * kx * dx + (point[1] - a[1]) * ky * dy) / square if square else 0
    along = min(1, max(0, along))
    return round(a[0] + (b[0] - a[0]) * along), round(a[1] + (b[1] - a[1]) * along)


def neighbours_of(ways):
    """point -> the points next to it along the ways. One neighbour is a dead end, three or more a junction."""
    neighbours = defaultdict(set)
    for _, points in ways:
        for a, b in zip(points, points[1:]):
            neighbours[a].add(b)
            neighbours[b].add(a)
    return neighbours


def walk(neighbours, start, limit_m):
    """point -> metres from `start` along the ways, for the points up to `limit_m` away."""
    away, todo = {start: 0}, [(0, start)]
    while todo:
        so_far, point = heapq.heappop(todo)
        if so_far > away[point]:
            continue
        for other in neighbours[point]:
            there = so_far + metres(point, other)
            if there <= limit_m and there < away.get(other, math.inf):
                away[other] = there
                heapq.heappush(todo, (there, other))
    return away


def links_between(ways, is_source, reach_m, apart_m, is_allowed):
    """Where to join ways that do not meet: `(from, way, piece, place)` for `with_links`.

    A link goes from an end or a junction (`is_source` says by the number of points next to it)
    straight to the nearest place of another way within `reach_m`. Not when that place is at most
    `apart_m` away along the ways already, with the links made before, and only when
    `is_allowed(metres, from, way, piece, place)`. The shortest links come first, so a group of ends
    is joined by as few and as short ones as possible, and the same ways always give the same links.
    """
    neighbours = neighbours_of(ways)
    segments = Segments(ways, reach_m)
    wanted = [(away, source, way, at, place)
              for source, beside in neighbours.items() if is_source(len(beside))
              for away, way, at, place in segments.near(source)]
    links, places_on = [], defaultdict(list)
    for away, source, way, at, place in sorted(wanted):
        if not is_allowed(away, source, way, at, place):
            continue
        ends = [*ways[way][1][at:at + 2], *places_on[way, at]]
        reached = walk(neighbours, source, apart_m)
        if any(end in reached and reached[end] + metres(end, place) <= apart_m for end in ends):
            continue
        links.append((source, way, at, place))
        places_on[way, at].append(place)
        for end in [source, *ends]:
            neighbours[place].add(end)
            neighbours[end].add(place)
    return links


def with_links(ways, links, number):
    """`ways` and a straight way of the class `number` for each of `links`, `(from, way, piece, place)`.

    The place becomes a point of the way it lies on: edges meet only in points.
    """
    places = defaultdict(set)
    for _, way, at, place in links:
        places[way].add((at, place))
    linked = list(ways)
    for way, added in places.items():
        kind, points = ways[way]
        longer = []
        for at, point in enumerate(points):
            longer.append(point)
            # Two links may come to one piece; in the order along it.
            for place in sorted((p for i, p in added if i == at), key=lambda p: metres(point, p)):
                if place != longer[-1] and place != points[at + 1]:
                    longer.append(place)
        linked[way] = kind, longer
    straight = dict.fromkeys((min(a, b), max(a, b)) for a, _, _, b in links if a != b)
    return linked + [((number, ''), list(pair)) for pair in straight]


def degrees_between(a, b, c, d):
    """The angle of the straight lines a-b and c-d, 0 to 90: a line has no beginning."""
    directions = []
    for start, end in ((a, b), (c, d)):
        kx = 1.11319 * math.cos(math.radians(start[1] / SCALE))
        directions.append(math.degrees(math.atan2((end[1] - start[1]) * 1.11195, (end[0] - start[0]) * kx)))
    apart = abs(directions[0] - directions[1]) % 180
    return min(apart, 180 - apart)


def level_of(tags):
    """Above or below the ground a way is: its `layer`, or 1 for a bridge and -1 for a tunnel without one."""
    try:
        return int(tags.get('layer', ''))
    except ValueError:
        return 1 if tags.get('bridge', 'no') != 'no' else -1 if is_tunnel(tags) else 0


def rail_links(ways, levels):
    """Links from the junctions and ends of tracks to the tracks beside them; `levels` are those of the ways.

    The two tracks of a line meet only at some switches. Without a link a way that came on one of
    them and has to leave on the other ran to the next switch and back, up to 10 km (2027-01-01).
    """
    neighbours, levels_at = neighbours_of(ways), defaultdict(set)
    for (_, points), level in zip(ways, levels):
        for point in points:
            levels_at[point].add(level)

    def runs_beside(away, source, way, at, place):
        return levels[way] in levels_at[source] and any(
            degrees_between(source, other, *ways[way][1][at:at + 2]) <= TRACK_DEGREES for other in neighbours[source])

    return links_between(ways, lambda beside: beside != 2, TRACK_REACH_M, TRACK_APART_M, runs_beside)


class Outlines:
    """Closed lines around places, to be asked which of them a point lies in or next to."""

    def __init__(self, outlines, edge_m):
        self.edges = Segments([(None, outline) for outline in outlines], edge_m)
        # Which outlines may have a point inside: those whose box touches its cell.
        self.boxes = defaultdict(list)
        for number, outline in enumerate(outlines):
            xs, ys = zip(*outline)
            for x in range(min(xs) // 1000, max(xs) // 1000 + 1):
                for y in range(min(ys) // 1000, max(ys) // 1000 + 1):
                    self.boxes[x, y].append(number)
        self.outlines = outlines

    def at(self, point):
        """The numbers of the outlines around `point` or at most the given metres from it."""
        x, y = point
        inside = set()
        for number in self.boxes.get((x // 1000, y // 1000), ()):
            outline = self.outlines[number]
            # A ray to the east crosses the line around the point an odd number of times.
            crossed = sum((ay > y) != (by > y) and x < ax + (bx - ax) * (y - ay) / (by - ay)
                          for (ax, ay), (bx, by) in zip(outline, outline[1:]))
            if crossed % 2:
                inside.add(number)
        return inside | {number for _, number, _, _ in self.edges.near(point)}


def power_links(ways, substations):
    """Links from the ends of power lines to other lines at the same substation; `substations` are their outlines.

    A pilot who follows a line to a substation sees where it goes on. In the map the lines end at
    its portals, each on its own, or at the bars inside. Distance alone is not enough: of 871 ends
    with another line within 300 m, 97 had no substation in common with it, and the longest gaps
    were all to a line that only passes by (measured 2027-01-01).
    """
    around = Outlines(substations, SUBSTATION_EDGE_M)

    def belongs(away, source, way, at, place):
        return away <= HOLE_M or bool(around.at(source) & around.at(place))

    return links_between(ways, lambda beside: beside == 1, LINE_REACH_M, LINE_APART_M, belongs)


def tile_of(point):
    return (point[0] // round(TILE * SCALE), point[1] // round(TILE * SCALE))


def simplify(points, tolerance_m=TOLERANCE_M):
    """Douglas-Peucker; the two ends always stay. `build_outline.py` uses it for the border, with a tolerance of its own."""
    if len(points) < 3:
        return points
    kx = 1.11319 * math.cos(math.radians(points[0][1] / SCALE))  # metres per unit
    ky = 1.11195
    kept = [False] * len(points)
    kept[0] = kept[-1] = True
    todo = [(0, len(points) - 1)]
    while todo:
        first, last = todo.pop()
        ax, ay = points[first]
        dx, dy = (points[last][0] - ax) * kx, (points[last][1] - ay) * ky
        length = math.hypot(dx, dy)
        worst, at = tolerance_m, 0
        for i in range(first + 1, last):
            x, y = (points[i][0] - ax) * kx, (points[i][1] - ay) * ky
            # From the piece a-b, not from the endless line through it: where a line turns back
            # (two tracks that meet at a switch) the whole turn lies on that line.
            along = min(1, max(0, (x * dx + y * dy) / length ** 2)) if length else 0
            away = math.hypot(x - dx * along, y - dy * along)
            if away > worst:
                worst, at = away, i
        if at:
            kept[at] = True
            todo += [(first, at), (at, last)]
    return [point for point, keep in zip(points, kept) if keep]


def edges_of(ways):
    """Cut the ways where they meet and at tile borders, then join what only continues.

    Takes and gives `(kind, points)`; a kind is anything that can be compared.
    """
    uses = Counter()
    for _, points in ways:
        uses.update(points)
        uses[points[0]] += 1   # an end is always a node
        uses[points[-1]] += 1
    pieces = []
    drawn = set()  # some lines are in the map twice, and a second copy would only be a second edge
    for kind, points in sorted(ways, key=lambda way: way[0]):  # of two copies the better class stays
        start = 0
        for i in range(1, len(points)):
            if i == len(points) - 1 or uses[points[i]] > 1 or tile_of(points[i]) != tile_of(points[i - 1]):
                piece = points[start:i + 1]
                start = i
                name = tuple(min(piece, piece[::-1]))
                if name not in drawn:
                    drawn.add(name)
                    pieces.append([kind, piece])
    # OSM cuts a road at every change of a tag. Two pieces of one kind that meet alone
    # in a point are one edge; the graph gets several times smaller.
    at = defaultdict(list)
    for index, (_, points) in enumerate(pieces):
        at[points[0]].append(index)
        at[points[-1]].append(index)
    alias = list(range(len(pieces)))

    def current(index):
        while alias[index] != index:
            alias[index] = alias[alias[index]]
            index = alias[index]
        return index

    for node, touching in at.items():
        if len(touching) != 2:
            continue
        a, b = (current(index) for index in touching)
        if a == b or pieces[a][0] != pieces[b][0] or tile_of(pieces[a][1][0]) != tile_of(pieces[b][1][0]):
            continue
        first, second = pieces[a][1], pieces[b][1]
        first = first if first[-1] == node else first[::-1]
        second = second if second[0] == node else second[::-1]
        if tile_of(first[0]) != tile_of(node):
            continue  # the joined edge would start in the neighbouring tile
        pieces[a][1] = first + second[1:]
        pieces[b][1] = None
        alias[b] = a
    edges = [(kind, simplify(points)) for kind, points in pieces if points]
    # A loop smaller than the tolerance has shrunk to one point, there and back.
    return [(kind, points) for kind, points in edges if len(points) > 2 or points[0] != points[-1]]


def varint(out, value):
    while value > 127:
        out.append(value & 127 | 128)
        value >>= 7
    out.append(value)


def signed(out, value):
    varint(out, value * 2 if value >= 0 else -value * 2 - 1)


def pack(edges):
    """The content of a tile, packed; the format is described at the top of this file."""
    out = bytearray()
    sets = sorted({numbers for (_, numbers), _ in edges if numbers})
    place = {numbers: at for at, numbers in enumerate(['', *sets])}
    varint(out, len(sets))
    for numbers in sets:
        text = numbers.encode()
        varint(out, len(text))
        out += text
    varint(out, len(edges))
    sx = sy = 0
    for (number, numbers), points in sorted(edges):
        varint(out, number)
        if sets:
            varint(out, place[numbers])
        varint(out, len(points))
        x, y = sx, sy
        sx, sy = points[0]
        for px, py in points:
            signed(out, px - x)
            signed(out, py - y)
            x, y = px, py
    return gzip.compress(bytes(out), 9, mtime=0)


def layers_of(found, report=print):
    """layer -> its ways as `(kind, points)`, by all the rules above.

    `found` gives the tags and the points of every way of the map. What the rules decided is
    said to `report`, one line each, to be compared with the build before.
    """
    ways = {layer: [] for layer in LAYERS}
    rail_tunnels, hidden_water, substations, unreadable = [], [], [], Counter()
    for tags, points in found:
        if tags.get('power') == 'substation':
            if len(points) > 3 and points[0] == points[-1]:
                substations.append(points)
            continue
        if tags.get('power') == 'line' and 'voltage' in tags and volts(tags['voltage']) is None:
            unreadable[tags['voltage']] += 1
        kind = classify(tags)
        if not kind or len(points) < 2:
            continue
        layer, number = kind
        way = (number, road_numbers(tags.get('ref', '')) if layer == 'road' else ''), points
        if layer == 'rail':
            (rail_tunnels if is_tunnel(tags) else ways[layer]).append((*way, level_of(tags)))
        elif layer == 'water' and is_hidden_water(tags):
            hidden_water.append(way)
        else:
            ways[layer].append(way)

    seen_through = short_tunnels(rail_tunnels, SHORT_TUNNEL_M)
    report(f'rail   tunnels up to {SHORT_TUNNEL_M} m: {len(seen_through)} ways of {len(rail_tunnels)}')
    tracks = ways['rail'] + seen_through
    levels = [level for _, _, level in tracks]
    tracks = [(kind, points) for kind, points, _ in tracks]
    links = rail_links(tracks, levels)
    ways['rail'] = with_links(tracks, links, RAIL_LINK)
    report(f'rail   links between tracks: {len(links)}')

    culverts = short_tunnels(hidden_water, SHORT_CULVERT_M)
    ways['water'] += culverts
    report(f'water  culverts up to {SHORT_CULVERT_M} m: {len(culverts)} ways of {len(hidden_water)}')

    links = power_links(ways['power'], substations)
    ways['power'] = with_links(ways['power'], links, POWER_LINK)
    report(f'power  links: {len(links)}, substations in the map: {len(substations)}')
    report(f'power  left out, no voltage can be read from: {dict(sorted(unreadable.items()))}')
    return ways


def ways_of(source):
    """The tags and the points of every way of a filtered file, for `layers_of`."""
    import osmium  # only here, so that the rules above can be tested without it

    for way in osmium.FileProcessor(source).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)):
        points = []
        for node in way.nodes:
            if node.location.valid():
                point = (round(node.lon * SCALE), round(node.lat * SCALE))
                if not points or points[-1] != point:
                    points.append(point)
        yield way.tags, points


def main(source, target, area, original):
    import osmium

    started = time.time()
    ways = layers_of(ways_of(source))
    print(f'read in {time.time() - started:.0f} s')
    target = Path(target)
    index = {'format': 2, 'area': area, 'tile': TILE, 'scale': SCALE, 'layers': {},
             'data': osmium.io.Reader(original).header().get('osmosis_replication_timestamp')[:10], 'attribution': '© OpenStreetMap contributors, ODbL'}
    for layer, found in ways.items():
        tiles = defaultdict(list)
        for edge in edges_of(found):
            tiles[tile_of(edge[1][0])].append(edge)
        (target / layer).mkdir(parents=True, exist_ok=True)
        sizes = {}
        for (x, y), edges in sorted(tiles.items()):
            data = pack(edges)
            (target / layer / f'{x}_{y}.bin').write_bytes(data)
            sizes[f'{x}_{y}'] = len(data)
        index['layers'][layer] = sizes
        print(f'{layer:6} ways {len(found):7} edges {sum(map(len, tiles.values())):7} tiles {len(tiles):4} '
              f'{sum(sizes.values()) / 1e6:6.2f} MB, largest tile {max(sizes.values(), default=0) / 1e3:.0f} kB')
    (target / 'index.json').write_text(json.dumps(index, separators=(',', ':')))
    print(f'done in {time.time() - started:.0f} s')


if __name__ == '__main__':
    main(*sys.argv[1:5])
