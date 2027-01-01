"""Step 1: keep only what a rally leg can follow, so that step 2 is fast and small.

usage: filter_osm.py <country.osm.pbf> <filtered.osm.pbf>

The filter runs in C++ (pyosmium); Python sees only the ways that pass. The nodes of
those ways are added by a second pass over the source (BackReferenceWriter).
"""
import sys
import time

import osmium

# Everything build_network.py may put into a layer. Areas and services are left out there.
FOLLOWED = [
    *(('highway', kind + link) for kind in ('motorway', 'trunk', 'primary', 'secondary', 'tertiary') for link in ('', '_link')),
    ('highway', 'unclassified'), ('highway', 'residential'), ('highway', 'living_street'), ('highway', 'track'),
    ('railway', 'rail'), ('railway', 'narrow_gauge'),
    ('waterway', 'river'), ('waterway', 'stream'), ('waterway', 'canal'),
    ('power', 'line'),
    # Not a line: its outline says which power lines meet there, see `power_links`.
    ('power', 'substation'),
]


def main(source: str, target: str) -> None:
    started = time.time()
    kept = 0
    ways = osmium.FileProcessor(source, osmium.osm.WAY).with_filter(osmium.filter.TagFilter(*FOLLOWED))
    with osmium.BackReferenceWriter(target, ref_src=source, overwrite=True, remove_tags=True) as writer:
        for way in ways:
            writer.add_way(way)
            kept += 1
    print(f'{kept} ways kept in {time.time() - started:.0f} s')


if __name__ == '__main__':
    main(*sys.argv[1:3])
