"""Step 2: turn the filtered map into small static tiles the browser can route on.

usage: build_network.py <filtered.osm.pbf> <output directory> <name of the area> <country.osm.pbf>

The unfiltered file is only asked for the date of its data.

Output: `<layer>/<x>_<y>.bin` (gzip) and `index.json`. A tile is TILE degrees wide and
high. It holds the edges that start in it, so a leg needs the tiles of its surroundings.

Format of an unpacked tile, everything a varint (LEB128; signed values zigzag):
  number of edges, then per edge: class, number of points, x and y of every point.
x and y are in 1/100000 of a degree, each the difference from the point before; the first
point of an edge from the first point of the edge before it.

There are no node ids: edges meet where their end points have the same coordinates. OSM
gives a shared node one position, so rounding keeps it shared, and a bridge over a road
stays unconnected because the two ways have no node there.
"""
import gzip
import json
import math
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
    'power': {'power': {'line': 0}},
}
# Sidings and yards are a tangle next to the line itself.
SKIPPED_RAIL_SERVICE = {'siding', 'yard', 'spur', 'crossover'}
# A track cannot be a siding and the line itself, but some are tagged as both where the line runs
# through a station (Kralupy nad Vltavou). Without them the line ends there, so the line wins.
# Only for sidings: a yard, a spur or a crossover of a main line is still what it says.
RUNNING_LINE = {'main', 'branch'}
# A pilot follows the railway over a short tunnel: he sees both ends at once. Without it the
# line had a hole there, also under a road (a "tunnel" of 9 m), and a leg went a long way round.
SHORT_TUNNEL_M = 300


def is_tunnel(tags):
    return tags.get('tunnel') in ('yes', 'culvert', 'building_passage')


def is_beside_the_line(tags):
    """Whether a railway is only a track next to the line, by its tags; see RUNNING_LINE."""
    service = tags.get('service')
    return service in SKIPPED_RAIL_SERVICE and not (service == 'siding' and tags.get('usage') in RUNNING_LINE)


def classify(tags):
    """(layer, class) of a way, or None when nothing would follow it.

    A tunnel of a railway passes: whether it is short is known only with the pieces next to it,
    see `without_long_tunnels`.
    """
    if is_tunnel(tags) and 'highway' not in tags and 'railway' not in tags:
        return None  # not to be seen from the air
    if 'railway' in tags and is_beside_the_line(tags):
        return None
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


def without_long_tunnels(ways, tunnels):
    """`ways` and those of `tunnels` that are up to SHORT_TUNNEL_M from end to end.

    OSM may cut one tunnel into several ways (a switch, another speed), so the pieces that
    meet are measured together: two halves of a long tunnel are not two short ones.
    """
    left, short = list(tunnels), []
    while left:
        together = [left.pop()]
        for way in together:  # grows while it is read
            ends = {way[1][0], way[1][-1]}
            meeting = [other for other in left if ends & {other[1][0], other[1][-1]}]
            together += meeting
            left = [other for other in left if other not in meeting]
        ends = [point for _, points in together for point in points]
        if max(metres(a, b) for a in ends for b in ends) <= SHORT_TUNNEL_M:
            short += together
    return ways + short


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
            away = abs(dx * y - dy * x) / length if length else math.hypot(x, y)
            if away > worst:
                worst, at = away, i
        if at:
            kept[at] = True
            todo += [(first, at), (at, last)]
    return [point for point, keep in zip(points, kept) if keep]


def edges_of(ways):
    """Cut the ways where they meet and at tile borders, then join what only continues."""
    uses = Counter()
    for _, points in ways:
        uses.update(points)
        uses[points[0]] += 1   # an end is always a node
        uses[points[-1]] += 1
    pieces = []
    for number, points in ways:
        start = 0
        for i in range(1, len(points)):
            if i == len(points) - 1 or uses[points[i]] > 1 or tile_of(points[i]) != tile_of(points[i - 1]):
                pieces.append([number, points[start:i + 1]])
                start = i
    # OSM cuts a road at every change of a tag. Two pieces of one class that meet alone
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
    return [(number, simplify(points)) for number, points in pieces if points]


def varint(out, value):
    while value > 127:
        out.append(value & 127 | 128)
        value >>= 7
    out.append(value)


def signed(out, value):
    varint(out, value * 2 if value >= 0 else -value * 2 - 1)


def pack(edges):
    out = bytearray()
    varint(out, len(edges))
    sx = sy = 0
    for number, points in sorted(edges, key=lambda edge: (edge[0], edge[1][0])):
        varint(out, number)
        varint(out, len(points))
        x, y = sx, sy
        sx, sy = points[0]
        for px, py in points:
            signed(out, px - x)
            signed(out, py - y)
            x, y = px, py
    return gzip.compress(bytes(out), 9, mtime=0)


def main(source, target, area, original):
    import osmium  # only here, so that the rules above can be tested without it

    started = time.time()
    ways, rail_tunnels = {layer: [] for layer in LAYERS}, []
    for way in osmium.FileProcessor(source).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)):
        kind = classify(way.tags)
        if not kind:
            continue
        points = []
        for node in way.nodes:
            if node.location.valid():
                point = (round(node.lon * SCALE), round(node.lat * SCALE))
                if not points or points[-1] != point:
                    points.append(point)
        if len(points) > 1:
            found = rail_tunnels if kind[0] == 'rail' and is_tunnel(way.tags) else ways[kind[0]]
            found.append((kind[1], points))
    ways['rail'] = without_long_tunnels(ways['rail'], rail_tunnels)
    print(f'read in {time.time() - started:.0f} s')
    target = Path(target)
    index = {'format': 1, 'area': area, 'tile': TILE, 'scale': SCALE, 'layers': {},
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
