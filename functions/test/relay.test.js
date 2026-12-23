/**
 * Relay rules: what is forwarded, what is dropped and what is never logged.
 * Run: pnpm test (also in .github/workflows/test.yml).
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import CATALOGUE from '../src/catalogue.json' with { type: 'json' };
import { HOSTNAMES, WEBSITE_ID } from '../src/config.js';
import { MAX_BODY_BYTES, clientIpFrom, createRelay } from '../src/relay.js';

const BACKEND = 'https://stats.example.com';
const KEY = 'test-key-0123456789';
const HOST = HOSTNAMES[0];
// Documentation addresses (RFC 5737 / RFC 3849).
const VISITOR = '203.0.113.7';

/** A report as the page script builds it, with overrides. */
const report = (overrides = {}) => ({
  h: HOST, l: 'cs-CZ', r: '', s: '1920x1080', t: 'AirQ Map Corridors', u: '/map-corridors/', w: WEBSITE_ID, ...overrides,
});
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64');

/** Collects log lines, so that a test can search them for private data. */
function recorder() {
  const lines = [];
  const add = (...args) => { lines.push(args.map(String).join(' ')); };
  return { lines, log: add, info: add, warn: add, error: add };
}

/**
 * Send one request through a relay with a fake statistics server. Returns the
 * visitor's response, the requests that left and the log.
 */
async function send(p, { headers = {}, method = 'POST', upstream, rawBody, ...options } = {}) {
  const requests = [];
  const log = recorder();
  const handler = createRelay({
    websiteId: WEBSITE_ID,
    hostnames: HOSTNAMES,
    backendUrl: () => BACKEND,
    ingestKey: () => KEY,
    log,
    fetchImpl: async (url, init) => {
      requests.push({ url, init, headers: init.headers, body: JSON.parse(init.body) });
      return upstream ? upstream(init) : new Response('{"cache":"token"}', { status: 200 });
    },
    ...options,
  });
  const lower = Object.fromEntries(
    Object.entries({ 'x-forwarded-for': `${VISITOR}, 192.0.2.1`, 'user-agent': 'TestBrowser/1.0', ...headers })
      .map(([k, v]) => [k.toLowerCase(), v]),
  );
  const response = { headers: {} };
  const res = {
    set: (k, v) => { response.headers[k.toLowerCase()] = v; return res; },
    status: (code) => { response.status = code; return res; },
    end: (body) => { response.body = body; },
  };
  const body = p === undefined ? undefined : { p };
  await handler({
    method, body, rawBody: rawBody ?? Buffer.from(`p=${encodeURIComponent(p ?? '')}`), get: (name) => lower[name.toLowerCase()],
  }, res);
  return { response, requests, lines: log.lines, payload: requests[0]?.body.payload };
}

describe('a normal report', () => {
  test('is forwarded with the known fields only, and answered with an empty 204', async () => {
    const { response, requests } = await send(encode(report({ n: 'map_exported', d: { kind: 'kml', result: 'ok' } })));
    // Empty 204: on a 200 with a body the page script would store a token.
    assert.deepEqual(response, { headers: { 'cache-control': 'no-store' }, status: 204, body: undefined });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, `${BACKEND}/api/send`);
    assert.deepEqual(requests[0].body, {
      type: 'event',
      payload: {
        website: WEBSITE_ID, hostname: HOST, url: '/map-corridors/', referrer: '', language: 'cs-CZ', screen: '1920x1080',
        name: 'map_exported', data: { kind: 'kml', result: 'ok' }, ip: VISITOR,
      },
    });
    assert.equal(requests[0].headers['user-agent'], 'TestBrowser/1.0');
    assert.equal(requests[0].init.redirect, 'error');
  });

  test('unknown fields are dropped, a client-sent ip among them', async () => {
    const { payload } = await send(encode(report({ ip: '198.51.100.9', userAgent: 'x', id: 'person-1', tag: 'x' })));
    assert.deepEqual(Object.keys(payload).sort(), ['hostname', 'ip', 'language', 'referrer', 'screen', 'url', 'website']);
    assert.equal(payload.ip, VISITOR);
  });

  test('a client-sent ip does not survive even when the address is unknown', async () => {
    const { payload } = await send(encode(report({ ip: '198.51.100.9' })), { headers: { 'x-forwarded-for': undefined } });
    assert.ok(!('ip' in payload));
  });

  test('language and screen in an unexpected form are left out', async () => {
    // The second one passed until 2026-12-24: words joined like language subtags.
    for (const l of ['a name, not a language', 'abc-janicka-novakova-plasy']) {
      const { payload } = await send(encode(report({ l, s: ['1920x1080'] })));
      assert.ok(!('language' in payload) && !('screen' in payload), l);
    }
    for (const l of ['cs', 'en-GB', 'zh-Hant-TW', 'es-419']) {
      assert.equal((await send(encode(report({ l })))).payload.language, l);
    }
  });
});

describe('who may report', () => {
  for (const hostname of HOSTNAMES) {
    test(`${hostname} is accepted`, async () => {
      assert.equal((await send(encode(report({ h: hostname })))).requests.length, 1);
    });
  }
  const quiet = {
    'another website': report({ w: '00000000-0000-4000-8000-000000000000' }),
    'a preview channel': report({ h: 'airq-competition-helpers--web-preview-abc123.web.app' }),
    localhost: report({ h: 'localhost' }),
    'an event name with free text': report({ n: 'Plasy 2026' }),
    // Shaped like a name of ours, but not in the catalogue (review of 2026-12-23).
    'an unknown event name': report({ n: 'plasy_2026' }),
    'an inherited property as event name': report({ n: 'constructor' }),
    'a list instead of an event name': report({ n: ['map_exported'] }),
  };
  for (const [what, value] of Object.entries(quiet)) {
    test(`${what} is dropped with a 204`, async () => {
      const { response, requests } = await send(encode(value));
      assert.equal(response.status, 204);
      assert.equal(requests.length, 0);
    });
  }
  const malformed = {
    'no form field': undefined,
    'text that is not base64': 'not base64!',
    'base64 that is not JSON': Buffer.from('hello').toString('base64'),
    'a JSON array': encode([1]),
    'a website id that is no id': encode(report({ w: 'x' })),
    'a missing hostname': encode(report({ h: undefined })),
  };
  for (const [what, p] of Object.entries(malformed)) {
    test(`${what} is a 400`, async () => {
      const { response, requests } = await send(p);
      assert.equal(response.status, 400);
      assert.equal(requests.length, 0);
    });
  }
  test('only POST is answered', async () => {
    assert.equal((await send(encode(report()), { method: 'GET' })).response.status, 405);
  });
  test('a body over the cap is a 413, one at the cap is not', async () => {
    const p = encode(report());
    assert.equal((await send(p, { rawBody: Buffer.alloc(MAX_BODY_BYTES + 1) })).response.status, 413);
    assert.equal((await send(p, { rawBody: Buffer.alloc(MAX_BODY_BYTES) })).response.status, 204);
  });
});

describe('a competition never reaches the statistics', () => {
  // The real shape of an address between the apps.
  const ID = 'comp-1766500000000-ab12cd34';
  const query = `?competitionId=${ID}&discipline=precision`;

  test('page address and referrer lose their query string and anything below the page', async () => {
    for (const app of ['/photo-helper/', '/map-corridors/']) {
      for (const u of [`${app}${query}`, `${app}${ID}`, `${app}index.html${query}#${ID}`]) {
        const { payload, requests } = await send(encode(report({ u, r: `https://${HOST}${u}` })));
        assert.equal(payload.url, app);
        assert.equal(payload.referrer, `https://${HOST}/`);
        assert.ok(!JSON.stringify(requests[0].body).includes(ID));
      }
    }
  });
  test('an unknown path counts as the start page', async () => {
    for (const u of [`/${ID}`, '/photo-helper-old/x', '//evil.example.com/photo', undefined, 7]) {
      assert.equal((await send(encode(report({ u })))).payload.url, '/');
    }
  });
  test('another site is reduced to its origin, anything else to nothing', async () => {
    assert.equal((await send(encode(report({ r: 'https://www.example.org/secret/path?token=1' })))).payload.referrer, 'https://www.example.org/');
    for (const r of ['javascript:alert(1)', 'nonsense', 5, undefined]) {
      assert.equal((await send(encode(report({ r })))).payload.referrer, '');
    }
  });
});

describe('event data', () => {
  const dataOf = async (n, d) => (await send(encode(report({ n, d })))).payload.data;

  test('every value of the catalogue passes unchanged', async () => {
    for (const [name, fields] of Object.entries(CATALOGUE)) {
      for (const [field, values] of Object.entries(fields)) {
        for (const value of values) assert.deepEqual(await dataOf(name, { [field]: value }), { [field]: value });
      }
    }
  });
  test('an event without data is stored as its name only', async () => {
    const { payload } = await send(encode(report({ n: 'save_failed', d: { note: 'ok' } })));
    assert.equal(payload.name, 'save_failed');
    assert.ok(!('data' in payload));
  });
  // Review of 2026-12-23: these look like words of the catalogue, and the relay
  // used to check only the look.
  test('a field or a value that the event does not have is dropped, however harmless it looks', async () => {
    const smuggled = { name: 'plasy', lat: '49', lng: '14', n: 37, who: 'jana_novakova', flag: true, format: 'plasy' };
    assert.deepEqual(await dataOf('route_imported', { ...smuggled, warnings: '2-5' }), { warnings: '2-5' });
    // A value of another field of the same event.
    assert.equal(await dataOf('route_imported', { format: '2-5', warnings: 'kml' }), undefined);
  });
  test('anything that could identify a person, a file or a place is dropped', async () => {
    const forbidden = [
      'DSC_0123.JPG', 'Plasy 2026', 'soutěž', 'comp-17665-ab12', '9b2f7a10-1111-4222-8333-444455556666', 'jana@example.com',
      '+420777000111', 49.93, '49.93', 1766500000000, -5, { a: 'kml' }, ['kml'], null, true, 'https://example.com/',
    ];
    for (const value of forbidden) assert.equal(await dataOf('route_imported', { format: value }), undefined);
  });
  test('the page script\'s own events keep the scroll depth and the origin of a link, nothing else', async () => {
    assert.deepEqual(await dataOf('scroll_depth', { percent: 50 }), { percent: 50 });
    assert.equal(await dataOf('scroll_depth', { percent: 37 }), undefined);
    // Link texts and numbers that look like a word of the catalogue.
    assert.deepEqual(await dataOf('external_link', { url: 'https://github.com/some/path?x=1', text: 'mapbox' }), { url: 'https://github.com' });
    assert.equal(await dataOf('external_link', { url: 'javascript:alert(1)' }), undefined);
    assert.equal(await dataOf('cta_phone', { number: '112' }), undefined);
    assert.equal(await dataOf('cta_email', { email: 'jana' }), undefined);
    assert.equal(await dataOf('file_download', { file: 'plasy' }), undefined);
  });
  test('a list, a word or nothing instead of data leaves the event without data', async () => {
    for (const d of [[], ['a'], 'text', null, undefined]) assert.equal(await dataOf('map_exported', d), undefined);
  });
});

describe('the visitor address', () => {
  test('is the left-most forwarded entry', () => {
    assert.equal(clientIpFrom(`${VISITOR}, 192.0.2.1, 192.0.2.2`), VISITOR);
    assert.equal(clientIpFrom('2001:db8::1'), '2001:db8::1');
    assert.equal(clientIpFrom(`::ffff:${VISITOR}`), VISITOR);
  });
  test('is null when it is no address', () => {
    for (const value of [undefined, '', 'unknown', 'example.com, 192.0.2.1']) assert.equal(clientIpFrom(value), null);
  });
});

describe('the ingest key', () => {
  test('is sent when configured', async () => {
    assert.equal((await send(encode(report()))).requests[0].headers['x-ingest-key'], KEY);
  });
  test('without a usable key the report still goes out, without the header', async () => {
    for (const value of ['', 'unset', undefined, `${KEY}\nx-evil: 1`]) {
      const { requests, response, lines } = await send(encode(report()), { ingestKey: () => value });
      assert.equal(response.status, 204);
      assert.ok(!('x-ingest-key' in requests[0].headers));
      assert.equal(lines.length, 1);
    }
  });
});

describe('when the statistics server fails', () => {
  test('its error, a network fault and a missing address stay invisible to the visitor', async () => {
    const failing = [() => new Response('details', { status: 500 }), () => new Response('details', { status: 400 }), () => { throw new TypeError(`connect ${BACKEND}`); }];
    for (const upstream of failing) {
      const { response } = await send(encode(report()), { upstream });
      assert.equal(response.status, 502);
      assert.equal(response.body, undefined);
    }
    const { response, requests } = await send(encode(report()), { backendUrl: () => 'unset' });
    assert.equal(response.status, 204);
    assert.equal(requests.length, 0);
  });
  test('a server that does not answer is given up after the time limit', async () => {
    const upstream = ({ signal }) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); });
    // Keeps Node running: the timer behind AbortSignal.timeout does not.
    const keepAlive = setTimeout(() => {}, 5_000);
    const { response, lines } = await send(encode(report()), { upstream, timeoutMs: 20 });
    clearTimeout(keepAlive);
    assert.equal(response.status, 502);
    assert.match(lines[0], /TimeoutError/);
  });
});

test('no log line holds the payload, the address, the key or the server name', async () => {
  const secrets = [VISITOR, KEY, 'stats.example.com', HOST, 'map_exported', 'TestBrowser', encode(report())];
  const runs = [
    {},
    { ingestKey: () => 'bad key' },
    { backendUrl: () => 'stats.example.com' },
    { upstream: () => new Response(VISITOR, { status: 500 }) },
    { upstream: () => { throw new Error(`${BACKEND} ${VISITOR}`); } },
  ];
  const printed = [];
  for (const options of runs) {
    printed.push(...(await send(encode(report({ n: 'map_exported', d: { kind: 'kml' } })), options)).lines);
    printed.push(...(await send('broken', options)).lines);
  }
  assert.ok(printed.length >= 4, 'nothing was logged, so nothing was checked');
  assert.deepEqual(printed.filter((line) => secrets.some((s) => line.includes(s))), []);
});
