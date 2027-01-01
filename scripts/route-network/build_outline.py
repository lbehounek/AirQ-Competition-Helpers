"""Adds to airspace.json how far it reaches: the border of the country, from the same map as the network.

usage: build_outline.py <country.osm.pbf> <ISO 3166-1 code> <airspace.json> <new airspace.json>

Give it the file of the whole country, not the filtered one: that has no borders.

The areas of openAIP are those of one country. Without the border the app cannot tell a place
abroad without any airspace in the data from one that really has none, and a course across the
border looked free of prohibited areas (2027-01-01).

The border goes into the field `covered`: one ring of [longitude, latitude] places, the last
the same as the first. It is simplified to TOLERANCE_M, so a leg that near to the border can be
told wrong. Nothing else in the file changes, so airspace need not be fetched again.
"""
import json
import math
import sys

from build_network import SCALE, simplify

TOLERANCE_M = 50


def ring_of(ways):
    """The ways of a border joined into one closed ring of places. `ways` are lists of places, each in any direction.

    Stops for anything but one ring: a country with an exclave, or a border with a piece
    missing in the map, would otherwise be told smaller or larger than it is.
    """
    at = {}
    for number, way in enumerate(ways):
        for end in (way[0], way[-1]):
            at.setdefault(end, []).append(number)
    odd = [end for end, touching in at.items() if len(touching) != 2]
    if odd:
        raise SystemExit(f'the border is not closed at {odd[:3]}')
    ring, used, number = list(ways[0]), {0}, 0
    while ring[-1] != ring[0]:
        number = next(other for other in at[ring[-1]] if other != number)
        if number in used:
            raise SystemExit('the border meets itself')
        used.add(number)
        way = ways[number]
        ring += (way if way[0] == ring[-1] else way[::-1])[1:]
    if len(used) != len(ways):
        raise SystemExit(f'the border is more than one ring: {len(used)} of {len(ways)} ways')
    return ring


def farthest(points, line):
    """How far in metres the worst of `points` is from `line`, both lists of places in units of SCALE."""
    ky = 1.11195
    # Lines are looked up by rows of latitude; the nearest one is never more than a row away.
    row = 1000
    rows = {}
    for a, b in zip(line, line[1:]):
        for y in range(min(a[1], b[1]) // row - 1, max(a[1], b[1]) // row + 2):
            rows.setdefault(y, []).append((a, b))
    worst = 0
    for x, y in points:
        kx = 1.11319 * math.cos(math.radians(y / SCALE))  # of the place itself: the country is high enough for 5 % of difference
        nearest = math.inf
        for (ax, ay), (bx, by) in rows.get(y // row, ()):
            px, py, dx, dy = (x - ax) * kx, (y - ay) * ky, (bx - ax) * kx, (by - ay) * ky
            size = dx * dx + dy * dy
            t = max(0, min(1, (px * dx + py * dy) / size)) if size else 0
            nearest = min(nearest, (px - t * dx) ** 2 + (py - t * dy) ** 2)
        worst = max(worst, nearest)
    return math.sqrt(worst)


def crossing_itself(ring):
    """Two sides of a ring that cross, or None. Simplifying can do that, and inside would be outside there."""
    def side(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    def apart(a, b, c, d, axis):
        return max(a[axis], b[axis]) < min(c[axis], d[axis]) or max(c[axis], d[axis]) < min(a[axis], b[axis])

    sides = sorted(zip(ring, ring[1:]), key=lambda s: min(s[0][0], s[1][0]))
    for i, (a, b) in enumerate(sides):
        east = max(a[0], b[0])
        for c, d in sides[i + 1:]:
            if min(c[0], d[0]) > east:
                break  # sorted from the west, so nothing later can reach this one
            if {a, b} & {c, d} or apart(a, b, c, d, 1):
                continue  # neighbours, or two pieces of one straight line
            if side(a, b, c) * side(a, b, d) <= 0 and side(c, d, a) * side(c, d, b) <= 0:
                return a, b, c, d
    return None


def untangled(ring, border):
    """A simplified ring with places of the border put back where its sides cross.

    Two bends of a river nearer to each other than the tolerance can be cut so that they cross.
    The border itself does not, so halving the sides that cross comes to an end.
    """
    where = {place: i for i, place in enumerate(border[:-1])}
    while crossed := crossing_itself(ring):
        back = {}
        for start, end in (crossed[:2], crossed[2:]):
            i, k = where[start], where[end] or len(border) - 1
            if k - i > 1:
                back[start] = border[(i + k) // 2]
        if not back:
            raise SystemExit(f'the border crosses itself: {crossed}')
        ring = [place for one in ring[:-1] for place in ((one, back[one]) if one in back else (one,))] + [ring[-1]]
    return ring


def outline_of(ways, tolerance_m=TOLERANCE_M):
    """The ring for the file, and the greatest distance in metres between it and the border in the map."""
    border = ring_of(ways)
    ring = untangled(simplify(border, tolerance_m), border)
    return [[x / SCALE, y / SCALE] for x, y in ring], farthest(border, ring)


def with_outline(text, outline):
    """The text of airspace.json with the ring before its areas. Everything else stays byte for byte."""
    before, mark, after = text.partition('"areas":[')
    if not mark or '"covered"' in before:
        raise SystemExit('this is no airspace.json without a border')
    return f'{before}"covered":{json.dumps(outline, separators=(",", ":"))},{mark}{after}'


def border_ways(source, country):
    """The ways of the border of a country in the map, as lists of places in units of SCALE."""
    import osmium  # only here, so that the tests need no package

    wanted, name = set(), ('ISO3166-1', country)
    for relation in osmium.FileProcessor(source, osmium.osm.RELATION).with_filter(osmium.filter.TagFilter(name)):
        if relation.tags.get('boundary') == 'administrative' and relation.tags.get('admin_level') == '2':
            wanted |= {member.ref for member in relation.members if member.type == 'w' and member.role in ('outer', 'inner')}
    ways = osmium.FileProcessor(source, osmium.osm.NODE | osmium.osm.WAY).with_locations() \
        .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.IdFilter(wanted))
    found = [[(round(node.lon * SCALE), round(node.lat * SCALE)) for node in way.nodes] for way in ways]
    if not found or len(found) != len(wanted):
        raise SystemExit(f'the map holds {len(found)} of {len(wanted)} ways of the border of {country}')
    return found


def main(source, country, airspace, target):
    with open(airspace, encoding='utf-8', newline='') as file:
        text = file.read()
    outline, error = outline_of(border_ways(source, country))
    with open(target, 'w', encoding='utf-8', newline='') as out:
        out.write(with_outline(text, outline))
    print(f'{len(outline)} places, at most {error:.0f} m from the border')


if __name__ == '__main__':
    main(*sys.argv[1:5])
