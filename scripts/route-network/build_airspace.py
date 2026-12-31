"""Airspace of one country as a small file the browser can draw, from the OpenAIP API.

usage: OPENAIP_API_KEY=... build_airspace.py <country code> <airspace.json>

Kept is what a course at a few hundred metres can meet: areas that begin under 5,000 ft or
FL 50. Left out are the FIR and the information sectors, which cover the whole country. The
data are CC BY-NC 4.0, so the app has to name openAIP and must not be sold. They are what
volunteers enter: a help for drawing, never a replacement of the AIP and of NOTAM.
"""
import json
import os
import sys
import urllib.request
from datetime import datetime, timezone

API = 'https://api.core.openaip.net/api/airspaces'
# OpenAIP type -> what it is called here. A type that is not listed is left out and reported.
KINDS = {1: 'R', 2: 'D', 3: 'P', 4: 'CTR', 5: 'TMZ', 6: 'RMZ', 7: 'TMA', 8: 'TRA', 9: 'TSA', 13: 'ATZ', 14: 'MATZ', 21: 'glide', 28: 'drop', 29: 'R'}
LEFT_OUT = {10: 'FIR', 33: 'information sector'}
FEET, FLIGHT_LEVEL = 1, 6
DATUM = {0: 'GND', 1: 'MSL', 2: 'STD'}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """A redirect would send the key, which is in a header, to another address."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise SystemExit(f'refused a redirect ({code})')


def fetch(country, key):
    """Every airspace of the country; fails when the pages do not add up to the count."""
    opener, items, page = urllib.request.build_opener(NoRedirect), [], 1
    while True:
        request = urllib.request.Request(f'{API}?country={country}&limit=1000&page={page}', headers={
            'x-openaip-api-key': key, 'Accept': 'application/json',
            'User-Agent': 'airspace-build/1.0',  # without any the API answers 403
        })
        with opener.open(request, timeout=60) as answer:
            data = json.load(answer)
        items += data['items']
        if page >= (data.get('totalPages') or 1):
            break
        page += 1
    if not items or len(items) != data['totalCount']:
        raise SystemExit(f"got {len(items)} of {data['totalCount']} areas")
    return items


def feet(limit):
    """A vertical limit in feet; a flight level as if the pressure were the standard one."""
    if limit['unit'] not in (FEET, FLIGHT_LEVEL):
        raise SystemExit(f'unknown unit of height: {limit}')
    return limit['value'] * (100 if limit['unit'] == FLIGHT_LEVEL else 1)


def words(limit):
    """A vertical limit as pilots write it: GND, 1000 ft AGL, 5000 ft, FL 95."""
    if limit['unit'] == FLIGHT_LEVEL:
        return f"FL {limit['value']}"
    if limit['value'] == 0:
        return 'GND'
    return f"{limit['value']} ft" + (' AGL' if DATUM[limit['referenceDatum']] == 'GND' else '')


def outline(item):
    """The outline of an area as [longitude, latitude] places; a metre is enough, and the file is a third of the size.

    Stops the build for anything but one ring. The app knows no holes, and an area drawn
    without its hole would forbid a place where flying is allowed (2026-12-31).
    """
    geometry = item['geometry']
    if geometry['type'] != 'Polygon':
        raise SystemExit(f"{item['name']}: a {geometry['type']} is not handled")
    if len(geometry['coordinates']) != 1:
        raise SystemExit(f"{item['name']}: an area of {len(geometry['coordinates'])} rings is not handled")
    return [[round(x, 5), round(y, 5)] for x, y in geometry['coordinates'][0]]


def main(country, target):
    areas, unknown = [], {}
    for item in fetch(country, os.environ['OPENAIP_API_KEY']):
        kind = KINDS.get(item['type'])
        if kind is None:
            if item['type'] not in LEFT_OUT:
                unknown.setdefault(item['type'], []).append(item['name'])
            continue
        lower, upper = item['lowerLimit'], item['upperLimit']
        if feet(lower) >= 5000:
            continue
        areas.append({
            'name': item['name'].strip(), 'kind': kind, 'from': words(lower), 'to': words(upper), 'ground': feet(lower) == 0,
            'ring': outline(item),
        })
    areas.sort(key=lambda area: (area['kind'], area['name']))
    with open(target, 'w', encoding='utf-8') as out:
        json.dump({'format': 1, 'data': datetime.now(timezone.utc).strftime('%Y-%m-%d'), 'attribution': 'openAIP, CC BY-NC 4.0', 'areas': areas}, out, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(areas)} areas, {os.path.getsize(target) / 1e6:.2f} MB')
    if unknown:
        print('NOT INCLUDED, unknown type:', unknown)


if __name__ == '__main__':
    main(*sys.argv[1:3])
