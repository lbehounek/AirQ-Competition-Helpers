"""Step 3: the list of airfields for the search box of the map, from the same map as the network.

usage: build_airfields.py <country.osm.pbf> <output directory of build_network.py>/airfields.json

Give it the file of the whole country, not the filtered one: that has no airfields.

Which ones, by the tags of OpenStreetMap:
  - `aeroway=aerodrome`, and `aeroway=airstrip` when it has a code. Which of the two a field
    for ultralights has is an accident of the mapping; a strip without a code is mostly one
    for spraying crops.
  - It must have a name with a word to search by; "Nouzová plocha" alone has none.
  - Closed ones are left out: `closed`, `disused` or `abandoned` = yes. The usual way to
    close one, `disused:aeroway=aerodrome`, is not `aeroway` any more.
  - Military ones stay, with a kind of their own. They are the best landmarks there are.
  - Heliports are left out. They have a tag of their own, `aeroway=heliport`.

Kept is the name, the code, the kind and one place. Operators, telephones and the rest of
what the map knows are not.
"""
import json
import math
import os
import re
import sys
import unicodedata

ICAO = re.compile(r'[A-Z]{4}')
# Codes of the Czech register of ultralight fields: LKBOLE, ULKOZO. Another `ref` is a number of a meadow.
NATIONAL = re.compile(r'[A-Z]{6}')
CLOSED = ('closed', 'disused', 'abandoned')
# What a name can consist of without saying where the airfield is.
GENERIC = {'airfield', 'airstrip', 'draha', 'letiste', 'nouzova', 'nouzove', 'plocha', 'slz', 'strip', 'ucelove', 'ul', 'ulm'}
# Two airfields nearer than this with a word in common are one, mapped twice.
SAME_PLACE_M = 1500


def text(value):
    """A name in one form of Unicode, on one line, beginning with a capital."""
    line = ' '.join(unicodedata.normalize('NFC', value or '').split())
    return line[:1].upper() + line[1:]


def words(name):
    """The words a name says something by, small and without diacritics."""
    plain = ''.join(c for c in unicodedata.normalize('NFD', name.lower()) if not unicodedata.combining(c))
    return {word for word in re.findall(r'\w+', plain) if word not in GENERIC and not word.isdigit()}


def code_of(tags):
    """The ICAO code, else the national one, else None."""
    for key, form in (('icao', ICAO), ('local_ref', NATIONAL)):
        if form.fullmatch(tags.get(key) or ''):
            return tags.get(key)
    return None


def kind_of(tags, code):
    """What it is: airport, military, airfield, ultralight, or strip for one without any code."""
    if 'international' in (tags.get('aerodrome'), tags.get('aerodrome:type')):
        return 'airport'  # also a military one with public flights, Pardubice
    if tags.get('military') or tags.get('landuse') == 'military':
        return 'military'
    if code is None:
        return 'strip'
    return 'airfield' if ICAO.fullmatch(code) else 'ultralight'


def airfield(tags, points):
    """The entry of the list for one object of the map, or None when it does not belong there.

    `points` are places [longitude, latitude] of its outline; the entry gets their middle.
    """
    code = code_of(tags)
    if tags.get('aeroway') not in ('aerodrome', 'airstrip') or (tags.get('aeroway') == 'airstrip' and code is None):
        return None
    if any(tags.get(key) not in (None, 'no') for key in CLOSED):
        return None
    name, also = text(tags.get('name')), text(tags.get('alt_name'))
    if not words(name) or not points:
        return None
    entry = {'name': name}
    # Only when it brings something new: Tchořovice for Blatná, not LKBE for LKBE.
    if words(also) - words(name) - {(code or '').lower()}:
        entry['also'] = also
    if code:
        entry['code'] = code
    lng, lat = ([point[axis] for point in points] for axis in (0, 1))
    return {**entry, 'kind': kind_of(tags, code), 'at': [round((min(lng) + max(lng)) / 2, 5), round((min(lat) + max(lat)) / 2, 5)]}


def metres(a, b):
    """Distance of two places; exact enough for neighbours."""
    return math.hypot((a[0] - b[0]) * 111_195 * math.cos(math.radians(a[1])), (a[1] - b[1]) * 111_195)


def is_double(entry, other):
    """Whether two entries are one airfield, mapped as a point and once more as an area."""
    if 'code' in entry and 'code' in other:
        return entry['code'] == other['code']
    return metres(entry['at'], other['at']) < SAME_PLACE_M and bool(words(entry['name']) & words(other['name']))


def without_doubles(entries):
    """Each airfield once, sorted. Of a double the one with a code stays, then the one given first."""
    kept = []
    for entry in sorted(entries, key=lambda entry: 'code' not in entry):  # keeps the order otherwise
        if not any(is_double(entry, other) for other in kept):
            kept.append(entry)
    return sorted(kept, key=lambda entry: (entry['name'], entry['at']))


def read(source):
    """(tags, places) of everything in the map with `aeroway` that may be an airfield, areas first.

    Three passes over the file, each filtered in C++: the objects, then the ways that make up
    the areas, then the nodes of all these ways. Locations of all nodes of a country at once
    would take gigabytes.
    """
    import osmium  # only here, so that the rules above can be tested without it

    def of_ids(kind, ids):
        return osmium.FileProcessor(source, kind).with_filter(osmium.filter.IdFilter(ids)) if ids else ()

    nodes, ways, relations = [], [], []
    for found in osmium.FileProcessor(source).with_filter(osmium.filter.TagFilter(('aeroway', 'aerodrome'), ('aeroway', 'airstrip'))):
        tags = dict(found.tags)
        if found.is_node():
            nodes.append((tags, [(found.lon, found.lat)]))
        elif found.is_way():
            ways.append((tags, [node.ref for node in found.nodes]))
        elif found.is_relation():
            relations.append((tags, [(member.type, member.ref) for member in found.members]))
    part_of = {way.id: [node.ref for node in way.nodes]
               for way in of_ids(osmium.osm.WAY, {ref for _, members in relations for kind, ref in members if kind == 'w'})}
    areas = [(tags, [node for kind, ref in members for node in (part_of.get(ref, []) if kind == 'w' else [ref] if kind == 'n' else [])])
             for tags, members in relations] + ways
    place = {node.id: (node.lon, node.lat) for node in of_ids(osmium.osm.NODE, {ref for _, refs in areas for ref in refs})}
    return [(tags, [place[ref] for ref in refs if ref in place]) for tags, refs in areas] + nodes


def main(source, target):
    import osmium

    found = read(source)
    entries = [entry for entry in (airfield(tags, points) for tags, points in found) if entry]
    airfields = without_doubles(entries)
    if not airfields:
        raise SystemExit('no airfields: is it the file of the whole country?')
    day = osmium.io.Reader(source).header().get('osmosis_replication_timestamp')[:10]
    with open(target, 'w', encoding='utf-8') as out:
        json.dump({'format': 1, 'data': day, 'attribution': '© OpenStreetMap contributors, ODbL', 'airfields': airfields}, out, ensure_ascii=False, separators=(',', ':'))
    kinds = [entry['kind'] for entry in airfields]
    print(f'{len(found)} in the map, {len(airfields)} airfields, {len(entries) - len(airfields)} doubles, {os.path.getsize(target) / 1e3:.1f} kB: '
          + ', '.join(f'{kinds.count(kind)} {kind}' for kind in sorted(set(kinds))))


if __name__ == '__main__':
    main(*sys.argv[1:3])
