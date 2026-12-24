<?php
/**
 * Tests of the statistics relay: what is forwarded, what is dropped and what is
 * never logged. The real file is served by PHP's own web server on 127.0.0.1 and
 * talks to a stand-in for the statistics server, so nothing leaves the machine.
 *
 *   php relay/test/run.php [path of the relay]
 *
 * Without PHP on the machine, in the container image of the version the host runs:
 *
 *   docker run --rm --network none -v "$PWD:/repo:ro" php:8.3-cli-alpine php /repo/relay/test/run.php
 *
 * No framework, because the repository has no other PHP. Exit code 0 when all
 * pass, 1 otherwise. Also run by .github/workflows/test.yml.
 */

declare(strict_types=1);

const WEBSITE = '14ebe072-298f-4936-93b9-7978c2c74170';
const HOST = 'airq-competition-helpers.web.app';
const KEY = 'test-key-0123456789';
// Documentation addresses (RFC 5737 / RFC 3849).
const VISITOR = '203.0.113.7';
const FORGED = '198.51.100.9';
// The real shape of a competition id in an address between the apps.
const COMPETITION = 'comp-1766500000000-ab12cd34';

if (PHP_VERSION_ID < 80300) {
    fwrite(STDERR, 'The host runs PHP 8.3 or newer, this is ' . PHP_VERSION . "\n");
    exit(1);
}

// --- The servers ---------------------------------------------------------------

/** The relay as uploaded: in a web root, with its settings one level above. */
$relay = $argv[1] ?? dirname(__DIR__) . '/a.php';
$site = sys_get_temp_dir() . '/relay-test-' . getmypid();
mkdir("$site/public_html", recursive: true);
copy($relay, "$site/public_html/a.php");
putenv("RELAY_TEST_DIR=$site");

$servers = [];
register_shutdown_function(function () use (&$servers) {
    array_map('proc_terminate', $servers);
});

/** A port of 127.0.0.1 nobody listens on. */
function freePort(): int
{
    $socket = stream_socket_server('tcp://127.0.0.1:0');
    $port = (int) substr(strrchr(stream_socket_get_name($socket, false), ':'), 1);
    fclose($socket);
    return $port;
}

/** Run PHP with these arguments until the tests end; waits until it listens. */
function startServer(int $port, array $arguments): void
{
    global $servers, $site;
    $output = ['file', "$site/servers.txt", 'a'];
    $servers[] = proc_open([PHP_BINARY, ...$arguments], [1 => $output, 2 => $output], $pipes);
    for ($deadline = microtime(true) + 10; !($socket = @fsockopen('127.0.0.1', $port)); usleep(20_000)) {
        if (microtime(true) > $deadline) {
            throw new RuntimeException('A test server did not start: ' . file_get_contents("$site/servers.txt"));
        }
    }
    fclose($socket);
}

[$relayPort, $statisticsPort, $untrustedPort, $trustedPort, $closedPort] = [freePort(), freePort(), freePort(), freePort(), freePort()];
startServer($relayPort, [
    // Every message raised while the relay runs would be shown to the visitor and
    // logged with values, so each test also proves that the relay prevents it. It
    // cannot prevent what PHP prints before the file starts (too many variables, a
    // form without a boundary): the host needs display_errors off for that, see
    // the upload steps in .claude/skills/web-deploy/SKILL.md.
    '-d', 'error_reporting=-1', '-d', 'display_errors=1', '-d', 'display_startup_errors=1',
    '-d', 'log_errors=1', '-d', "error_log=$site/log", '-d', 'zend.exception_ignore_args=0',
    // The tests rewrite the settings files all the time.
    '-d', 'opcache.enable=0',
    // The only certificate the relay trusts here.
    '-d', "curl.cainfo=$site/trusted.pem",
    '-d', 'auto_prepend_file=' . __DIR__ . '/visitor.php',
    '-S', "127.0.0.1:$relayPort", '-t', "$site/public_html",
]);
startServer($statisticsPort, ['-S', "127.0.0.1:$statisticsPort", __DIR__ . '/statistics-server.php']);
startServer($untrustedPort, [__DIR__ . '/https-server.php', (string) $untrustedPort, 'IP:127.0.0.1', "$site/untrusted.pem"]);
startServer($trustedPort, [__DIR__ . '/https-server.php', (string) $trustedPort, 'DNS:localhost', "$site/trusted.pem"]);

// --- Helpers -------------------------------------------------------------------

/** A report as the page script builds it, with overrides; null leaves a field out. */
function report(array $overrides = []): array
{
    return array_filter($overrides + [
        'h' => HOST, 'l' => 'cs-CZ', 'r' => '', 's' => '1920x1080', 't' => 'AirQ Map Corridors',
        'u' => '/map-corridors/', 'w' => WEBSITE,
    ], fn ($value) => $value !== null);
}

/** The request body the page script makes of a report. */
function body(mixed $report): string
{
    return 'p=' . rawurlencode(base64_encode(is_string($report) ? $report : json_encode($report)));
}

/** Source of a settings file returning this value. */
function returning(mixed $value): string
{
    return '<?php return ' . var_export($value, true) . ";\n";
}

/**
 * Send one request to the relay. `$options`: `method`, `headers`, `answer` of the
 * statistics server, and the settings files `backend` and `key` as PHP source
 * (null = no such file). Returns the status, the headers, what the statistics
 * server received, its first payload, and the relay's log.
 *
 * Checked every time: no body, nothing cached, no message of PHP itself.
 */
function send(string $body, array $options = []): array
{
    global $site, $relayPort, $statisticsPort;
    $options += [
        'method' => 'POST', 'headers' => [], 'answer' => [],
        'backend' => returning("http://127.0.0.1:$statisticsPort"), 'key' => returning(KEY),
    ];
    foreach (['backend' => 'umami-backend.php', 'key' => 'umami-ingest.php'] as $setting => $file) {
        @unlink("$site/$file");
        if ($options[$setting] !== null) {
            file_put_contents("$site/$file", $options[$setting]);
        }
    }
    file_put_contents("$site/answer.json", json_encode((object) $options['answer']));
    file_put_contents("$site/received", '');
    file_put_contents("$site/log", '');

    $headers = [];
    $request = curl_init("http://127.0.0.1:$relayPort/a.php");
    curl_setopt_array($request, [
        CURLOPT_CUSTOMREQUEST => $options['method'],
        CURLOPT_POSTFIELDS => $body,
        CURLOPT_HTTPHEADER => [...$options['headers'], 'User-Agent: TestBrowser/1.0', 'X-Test-Remote-Addr: ' . ($options['visitor'] ?? VISITOR)],
        CURLOPT_HEADERFUNCTION => function ($request, string $line) use (&$headers) {
            [$name, $value] = explode(':', $line, 2) + [1 => ''];
            $headers[strtolower($name)] = trim($value);
            return strlen($line);
        },
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 10,
    ]);
    $answer = curl_exec($request);
    same('', $answer, 'the answer has a body');
    same('no-store', $headers['cache-control'] ?? null, 'Cache-Control');
    $log = file_get_contents("$site/log");
    same(false, str_contains($log, 'PHP '), "PHP itself complained: $log");

    $received = array_map(fn ($line) => json_decode($line, true), file("$site/received", FILE_IGNORE_NEW_LINES));
    return [
        'status' => curl_getinfo($request, CURLINFO_RESPONSE_CODE),
        'headers' => $headers,
        'received' => $received,
        'payload' => $received[0]['body']['payload'] ?? null,
        'log' => $log,
    ];
}

/** Throw unless both values are identical; the order of array keys does not count. */
function same(mixed $expected, mixed $actual, string $what = 'value'): void
{
    $sorted = function (mixed $value) use (&$sorted) {
        if (is_array($value)) {
            ksort($value);
            return array_map($sorted, $value);
        }
        return $value;
    };
    if ($sorted($expected) !== $sorted($actual)) {
        throw new RuntimeException("$what: expected " . var_export($expected, true) . ', got ' . var_export($actual, true));
    }
}

/** Run one test and print its result; a failure does not stop the others. */
function test(string $name, callable $run): void
{
    global $failed, $passed;
    try {
        $run();
        $passed++;
        echo "ok    $name\n";
    } catch (Throwable $fault) {
        $failed++;
        echo "FAIL  $name\n      {$fault->getMessage()} (line {$fault->getTrace()[0]['line']})\n";
    }
}

/** Data the statistics server gets for an event sent with `$data`. */
$dataOf = fn (string $event, mixed $data) => send(body(report(['n' => $event, 'd' => $data])))['payload']['data'] ?? null;

// The list of the file under test; that it is the right one is checked where it is
// generated, in frontend/shared-usage/__tests__/catalogue.test.ts.
preg_match('~^const CATALOGUE = .*?^\];~ms', file_get_contents($relay), $source);
eval($source[0]);

$started = microtime(true);
[$passed, $failed] = [0, 0];
echo 'PHP ' . PHP_VERSION . "\n";

// --- A normal report -------------------------------------------------------------

test('is forwarded with the known fields only, and answered with an empty 204', function () {
    $result = send(body(report(['n' => 'map_exported', 'd' => ['kind' => 'kml', 'result' => 'ok']])));
    // Empty 204: on a 200 with a body the page script would store a token.
    same(204, $result['status']);
    same(1, count($result['received']));
    [$request] = $result['received'];
    same(['POST', '/api/send'], [$request['method'], $request['path']]);
    same([
        'type' => 'event',
        'payload' => [
            'website' => WEBSITE, 'hostname' => HOST, 'url' => '/map-corridors/', 'referrer' => '', 'language' => 'cs-CZ',
            'screen' => '1920x1080', 'name' => 'map_exported', 'data' => ['kind' => 'kml', 'result' => 'ok'], 'ip' => VISITOR,
        ],
    ], $request['body']);
    same('TestBrowser/1.0', $request['headers']['user-agent']);
    same('application/json', $request['headers']['content-type']);
    same(KEY, $request['headers']['x-ingest-key']);
});

test('unknown fields are dropped', function () {
    $payload = send(body(report(['ip' => FORGED, 'userAgent' => 'x', 'id' => 'person-1', 'tag' => 'x'])))['payload'];
    same(['website', 'hostname', 'url', 'referrer', 'language', 'screen', 'ip'], array_keys($payload));
});

test('language and screen in an unexpected form are left out', function () {
    // The second one passed until 2026-12-24: words joined like language subtags.
    foreach (['a name, not a language', 'abc-janicka-novakova-plasy', "cs\n", 7, ['cs']] as $language) {
        $payload = send(body(report(['l' => $language, 's' => ['1920x1080']])))['payload'];
        same([], array_intersect(['language', 'screen'], array_keys($payload)));
    }
    foreach (['cs', 'en-GB', 'zh-Hant-TW', 'es-419'] as $language) {
        same($language, send(body(report(['l' => $language])))['payload']['language']);
    }
});

// --- Who may report --------------------------------------------------------------

foreach ([HOST, 'airq-competition-helpers.firebaseapp.com'] as $hostname) {
    test("$hostname is accepted", fn () => same($hostname, send(body(report(['h' => $hostname])))['payload']['hostname']));
}

$dropped = [
    'another website' => ['w' => '00000000-0000-4000-8000-000000000000'],
    'a preview channel' => ['h' => 'airq-competition-helpers--web-preview-abc123.web.app'],
    'localhost' => ['h' => 'localhost'],
    'an event name with free text' => ['n' => 'Plasy 2026'],
    // Shaped like a name of ours, but not in the catalogue (review of 2026-12-23).
    'an unknown event name' => ['n' => 'plasy_2026'],
    'an empty event name' => ['n' => ''],
    'a list instead of an event name' => ['n' => ['map_exported']],
    'a number instead of an event name' => ['n' => 0],
];
foreach ($dropped as $what => $overrides) {
    test("$what is dropped with a 204", function () use ($overrides) {
        $result = send(body(report($overrides)));
        same([204, []], [$result['status'], $result['received']]);
    });
}

$malformed = [
    'an empty body' => '',
    'no form field' => 'q=1',
    'a list as the form field' => 'p[]=' . rawurlencode(base64_encode(json_encode(report()))),
    'a second form field' => body(report()) . '&ip=' . FORGED,
    'text that is not base64' => 'p=not%20base64!',
    'base64 with a line break' => body(report()) . '%0A',
    'base64 that is not JSON' => body('hello'),
    'invalid UTF-8' => body(str_replace('AirQ', "\xC3\x28", json_encode(report()))),
    'nesting without end' => body(str_repeat('[', 3000) . str_repeat(']', 3000)),
    'a JSON array' => body([1]),
    'a JSON word' => body('"text"'),
    'an empty JSON object' => body('{}'),
    'a website id that is no id' => body(report(['w' => 'x'])),
    'a list as the website id' => body(report(['w' => [WEBSITE]])),
    'a missing hostname' => body(report(['h' => null])),
    'a list as the hostname' => body(report(['h' => [HOST]])),
];
foreach ($malformed as $what => $body) {
    test("$what is a 400", function () use ($body) {
        $result = send($body);
        same([400, []], [$result['status'], $result['received']]);
    });
}

test('a file upload is a 400', function () {
    $form = "--x\r\nContent-Disposition: form-data; name=\"p\"\r\n\r\n" . base64_encode(json_encode(report())) . "\r\n--x--\r\n";
    same(400, send($form, ['headers' => ['Content-Type: multipart/form-data; boundary=x']])['status']);
});

test('only POST is answered', function () {
    foreach (['GET', 'PUT', 'DELETE', 'OPTIONS'] as $method) {
        $result = send(body(report()), ['method' => $method]);
        same([405, []], [$result['status'], $result['received']], $method);
    }
});

test('a body over the cap is a 413, one at the cap is not, announced or not', function () {
    global $relayPort;
    $title = '';
    do {
        $atCap = body(report(['t' => $title .= 'x']));
    } while (strlen($atCap) !== 8192 && strlen($title) < 8192);
    same(8192, strlen($atCap), 'length of the test body');
    same(204, send($atCap)['status']);
    foreach (["{$atCap}x", str_repeat('x', 100_000)] as $tooLong) {
        $result = send($tooLong);
        same([413, []], [$result['status'], $result['received']]);
        // Chunked: the server does not learn the length in advance.
        $socket = fsockopen('127.0.0.1', $relayPort);
        fwrite($socket, "POST /a.php HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n"
            . dechex(strlen($tooLong)) . "\r\n$tooLong\r\n0\r\n\r\n");
        same(true, str_contains((string) fgets($socket), ' 413 '), 'chunked');
        fclose($socket);
    }
});

// --- A competition never reaches the statistics ------------------------------------

test('page address and referrer lose their query string and anything below the page', function () {
    $query = '?competitionId=' . COMPETITION . '&discipline=precision';
    foreach (['/photo-helper/', '/map-corridors/'] as $app) {
        foreach (["$app$query", $app . COMPETITION, "{$app}index.html$query#" . COMPETITION, rtrim($app, '/') . $query] as $address) {
            $result = send(body(report(['u' => $address, 'r' => 'https://' . HOST . $address, 't' => COMPETITION])));
            same([$app, 'https://' . HOST . '/'], [$result['payload']['url'], $result['payload']['referrer']], $address);
            same(false, str_contains(json_encode($result['received']), COMPETITION), 'the id was forwarded');
        }
    }
});

test('an unknown path counts as the start page', function () {
    foreach (['/' . COMPETITION, '/photo-helper-old/x', '//evil.example.com/photo', 'photo-helper', '', null, 7, ['/photo-helper/']] as $address) {
        same('/', send(body(report(['u' => $address])))['payload']['url']);
    }
});

test('another site is reduced to its origin, anything else to nothing', function () {
    $referrers = [
        'https://www.example.org/secret/path?token=1' => 'https://www.example.org/',
        'http://www.example.org:8080?token=1' => 'http://www.example.org:8080/',
        'https://jana:secret@www.example.org/' => 'https://www.example.org/',
        'HTTPS://WWW.Example.org' => 'https://www.example.org/',
        'javascript:alert(1)' => '',
        'ftp://www.example.org/' => '',
        'https://' => '',
        'https://a name/' => '',
        "https://www.example.org\nx" => '',
        'nonsense' => '',
    ];
    foreach ($referrers as $sent => $stored) {
        same($stored, send(body(report(['r' => $sent])))['payload']['referrer'], $sent);
    }
    foreach ([5, null, ['https://www.example.org/']] as $sent) {
        same('', send(body(report(['r' => $sent])))['payload']['referrer']);
    }
});

// --- Event data --------------------------------------------------------------------

test('every value of the catalogue passes unchanged', function () use ($dataOf) {
    same(true, count(CATALOGUE) > 40, 'size of the catalogue');
    foreach (CATALOGUE as $event => $fields) {
        foreach ($fields as $field => $values) {
            foreach ($values as $value) {
                same([$field => $value], $dataOf($event, [$field => $value]), $event);
            }
        }
    }
});

test('an event without data is stored as its name only', function () {
    $payload = send(body(report(['n' => 'save_failed', 'd' => ['note' => 'ok']])))['payload'];
    same(['save_failed', false], [$payload['name'], array_key_exists('data', $payload)]);
});

// Review of 2026-12-23: these look like words of the catalogue, and the relay used
// to check only the look.
test('a field or a value that the event does not have is dropped, however harmless it looks', function () use ($dataOf) {
    $smuggled = ['name' => 'plasy', 'lat' => '49', 'lng' => '14', 'n' => 37, 'who' => 'jana_novakova', 'flag' => true, 'format' => 'plasy'];
    same(['warnings' => '2-5'], $dataOf('route_imported', $smuggled + ['warnings' => '2-5']));
    // A value of another field of the same event.
    same(null, $dataOf('route_imported', ['format' => '2-5', 'warnings' => 'kml']));
});

test('anything that could identify a person, a file or a place is dropped', function () use ($dataOf) {
    $forbidden = [
        'DSC_0123.JPG', 'Plasy 2026', 'soutěž', 'comp-17665-ab12', '9b2f7a10-1111-4222-8333-444455556666', 'jana@example.com',
        '+420777000111', 49.93, '49.93', 1766500000000, -5, 0, ['a' => 'kml'], ['kml'], null, true, 'https://example.com/',
    ];
    foreach ($forbidden as $value) {
        same(null, $dataOf('route_imported', ['format' => $value]));
    }
});

test("the page script's own events keep the scroll depth and the origin of a link, nothing else", function () use ($dataOf) {
    same(['percent' => 50], $dataOf('scroll_depth', ['percent' => 50]));
    same(null, $dataOf('scroll_depth', ['percent' => 37]));
    // Link texts and numbers that look like a word of the catalogue.
    same(['url' => 'https://github.com'], $dataOf('external_link', ['url' => 'https://github.com/some/path?x=1', 'text' => 'mapbox']));
    same(null, $dataOf('external_link', ['url' => 'javascript:alert(1)']));
    same(null, $dataOf('external_link', ['url' => ['https://github.com/']]));
    same(null, $dataOf('cta_phone', ['number' => '112']));
    same(null, $dataOf('cta_email', ['email' => 'jana']));
    same(null, $dataOf('file_download', ['file' => 'plasy']));
});

test('a list, a word or nothing instead of data leaves the event without data', function () use ($dataOf) {
    foreach ([[], ['a'], 'text', 7, true, null] as $data) {
        same(null, $dataOf('map_exported', $data));
    }
});

// --- The visitor's address -----------------------------------------------------------

test('the address comes from the connection only, never from the client', function () {
    $forged = ['X-Forwarded-For: ' . FORGED, 'X-Real-IP: ' . FORGED, 'Client-IP: ' . FORGED, 'Forwarded: for=' . FORGED];
    $result = send(body(report(['ip' => FORGED])), ['headers' => $forged]);
    same(VISITOR, $result['payload']['ip']);
    same(false, str_contains(json_encode($result['received']), FORGED), 'the forged address was forwarded');
});

test('IPv6 is kept, IPv4 in IPv6 clothing is unwrapped, anything else is left out', function () {
    foreach (['2001:db8::1' => '2001:db8::1', '::ffff:' . VISITOR => VISITOR, '::1' => '::1', 'unknown' => null] as $seen => $stored) {
        $payload = send(body(report(['ip' => FORGED])), ['visitor' => $seen])['payload'];
        same($stored, $payload['ip'] ?? null, "'$seen'");
    }
});

// --- Settings above the web root -------------------------------------------------------

test('without a usable key the report still goes out, without the header', function () {
    foreach ([null, returning(''), returning('unset'), returning(KEY . "\nx-evil: 1"), returning(KEY . "\n"), returning([KEY]), KEY] as $source) {
        $result = send(body(report()), ['key' => $source]);
        same([204, 1], [$result['status'], count($result['received'])]);
        same([], preg_grep('~ingest|evil~', array_keys($result['received'][0]['headers'])));
        // A file that is there but wrong is a mistake somebody has to hear of.
        same($source === null ? 0 : 1, substr_count($result['log'], "\n"), 'log lines');
    }
});

test('without the address of the statistics server nothing is sent, and one line says so', function () {
    foreach ([null, returning(''), returning('stats.example.com'), returning(['https://stats.example.com']), 'https://stats.example.com'] as $source) {
        $result = send(body(report()), ['backend' => $source]);
        same([204, [], 1], [$result['status'], $result['received'], substr_count($result['log'], "\n")]);
    }
});

test('a settings file with stray characters or a syntax error shows the visitor nothing', function () {
    global $statisticsPort;
    // send() checks that the answer has no body.
    $stray = "\u{FEFF}\n" . returning("http://127.0.0.1:$statisticsPort") . "?>\n\ntext";
    same(204, send(body(report()), ['backend' => $stray])['status']);
    same(500, send(body(report()), ['backend' => '<?php return secret-address.example.com'])['status']);
});

// --- When the statistics server fails ----------------------------------------------------

test('its errors and a network fault are a 502 without details', function () {
    global $closedPort;
    foreach ([['status' => 500, 'body' => 'details'], ['status' => 400, 'body' => 'details'], ['status' => 403]] as $answer) {
        same(502, send(body(report()), ['answer' => $answer])['status']);
    }
    same(502, send(body(report()), ['backend' => returning("http://127.0.0.1:$closedPort")])['status']);
});

test('a redirect is not followed', function () {
    global $statisticsPort;
    foreach ([302, 307] as $status) {
        $result = send(body(report()), ['answer' => ['status' => $status, 'location' => "http://127.0.0.1:$statisticsPort/elsewhere"]]);
        same([502, ['/api/send']], [$result['status'], array_column($result['received'], 'path')]);
    }
});

test('a server with a certificate nobody signed is told nothing', function () {
    global $untrustedPort;
    $result = send(body(report()), ['backend' => returning("https://127.0.0.1:$untrustedPort")]);
    same([502, []], [$result['status'], $result['received']]);
    same(true, str_contains($result['log'], 'curl error 60'), "refused for another reason: {$result['log']}");
});

test('a server with a trusted certificate for another name is told nothing', function () {
    global $trustedPort;
    // Under its own name it is told the report, so the refusal below is about the name.
    $result = send(body(report()), ['backend' => returning("https://localhost:$trustedPort")]);
    same([204, 1], [$result['status'], count($result['received'])], $result['log']);
    $result = send(body(report()), ['backend' => returning("https://127.0.0.1:$trustedPort")]);
    same([502, []], [$result['status'], $result['received']]);
    same(true, str_contains($result['log'], 'curl error 60'), "refused for another reason: {$result['log']}");
});

test('a server that does not answer is given up after three seconds', function () {
    $start = microtime(true);
    $result = send(body(report()), ['answer' => ['seconds' => 5]]);
    $seconds = microtime(true) - $start;
    same([502, true], [$result['status'], $seconds > 2.5 && $seconds < 4.5], "after $seconds s");
    sleep(2); // the stand-in serves one request at a time and is still waiting
});

// --- Across sites, and in the log -----------------------------------------------------------

test('only our own pages may read the status', function () {
    foreach (['https://' . HOST, 'https://airq-competition-helpers.firebaseapp.com'] as $origin) {
        same($origin, send(body(report()), ['headers' => ["Origin: $origin"]])['headers']['access-control-allow-origin'] ?? null);
        // Also when something is wrong, otherwise the console shows the wrong error.
        same($origin, send('', ['headers' => ["Origin: $origin"]])['headers']['access-control-allow-origin'] ?? null);
    }
    foreach (['https://example.com', 'http://' . HOST, 'https://' . HOST . '.example.com', 'null', null] as $origin) {
        $headers = send(body(report()), ['headers' => $origin === null ? [] : ["Origin: $origin"]])['headers'];
        same([], preg_grep('~^access-control~', array_keys($headers)), (string) $origin);
    }
});

test('no log line holds the payload, the address, the key or the server name', function () {
    global $statisticsPort, $closedPort;
    $private = body(report(['n' => 'map_exported', 'd' => ['kind' => 'kml']]));
    // The first label alone: PHP's message about a broken settings file quotes a piece of it.
    $secrets = [VISITOR, KEY, '127.0.0.1', 'secretstats', HOST, WEBSITE, 'map_exported', 'TestBrowser', substr($private, 2, 40)];
    $situations = [
        [],
        ['key' => returning('bad key')],
        ['key' => null, 'answer' => ['status' => 403, 'body' => VISITOR]],
        ['backend' => null],
        ['backend' => returning('secretstats.example.com')],
        // Quotes forgotten. With the semicolon, otherwise it is only a syntax error
        // and the message names nothing.
        ['backend' => '<?php return secretstats.example.com;'],
        ['backend' => returning("http://127.0.0.1:$closedPort")],
        ['answer' => ['status' => 302, 'location' => "http://127.0.0.1:$statisticsPort/" . VISITOR]],
    ];
    $log = '';
    foreach ($situations as $options) {
        $log .= send($private, $options)['log'] . send('p=broken', $options)['log'];
    }
    same(true, substr_count($log, "\n") >= 7, 'something was logged, so something was checked');
    same([], array_values(array_filter($secrets, fn ($secret) => str_contains($log, $secret))), $log);
});

printf("%d passed, %d failed in %.1f s\n", $passed, $failed, microtime(true) - $started);
exit($failed > 0 ? 1 : 0);
