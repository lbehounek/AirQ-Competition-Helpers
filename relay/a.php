<?php
/**
 * Relay for the web apps' usage statistics (self-hosted Umami), served as
 * https://behounek.it/a.php from our own PHP hosting.
 *
 * The page script posts `p=BASE64(JSON)` with one-letter field names; this file
 * checks it, removes what must not be stored and forwards it.
 * Design and reasons: docs/architecture/web-statistics-design.md.
 * Upload: .claude/skills/web-deploy/SKILL.md § Statistics relay.
 *
 * What it guarantees, whatever a client sends:
 *  - only our website id and hostnames are forwarded: it is no open proxy;
 *  - only known fields are forwarded, in a known shape;
 *  - the page address is one of three constants, so a competition id cannot pass
 *    even if a page sent one;
 *  - an event, its fields and their values are entries of the catalogue below or
 *    of the page script's own short list. Free within their pattern are only the
 *    browser language, the screen size and the origin of another site (a link's
 *    target or the referrer);
 *  - it never logs the payload, the visitor's address, the key or the name of the
 *    statistics server;
 *  - the answer has no body. The page script would store a 200 with a body in the
 *    visitor's browser. One part of this is up to the host: PHP itself complains
 *    about some hand-made requests before this file starts, and only
 *    `display_errors = Off` in the host's php.ini keeps that out of the answer. The
 *    upload steps check it.
 *
 * Status codes: 204 sent or dropped on purpose, 400 malformed, 405 not a POST,
 * 413 too large, 502 the statistics server failed, 500 a fault of this file.
 *
 * ONE self-contained file on purpose: that is all the hosting takes over.
 */

declare(strict_types=1);

/** The one website this relay reports for. Public: it is in every page. */
const WEBSITE_ID = '14ebe072-298f-4936-93b9-7978c2c74170';

/**
 * Hostnames whose reports count. Everything else (preview channels, other
 * people's copies) is answered and dropped, so that testing never mixes with real
 * usage. A custom domain has to be added here before it is used.
 */
const HOSTNAMES = ['airq-competition-helpers.web.app', 'airq-competition-helpers.firebaseapp.com'];

/** Largest accepted request body. A page view has about 300 bytes. */
const MAX_BODY_BYTES = 8 * 1024;

/** How long the statistics server may take before the report is given up. */
const TIMEOUT_SECONDS = 3;

// BEGIN CATALOGUE. Generated from frontend/shared-usage/src/events.ts, never edit
// it here: pnpm --dir frontend/shared-usage exec vitest run -u __tests__/catalogue.test.ts
const CATALOGUE = [
    'competition_created' => ['total' => ['0', '1', '11-20', '2-5', '21+', '6-10']],
    'competition_selected' => [],
    'competition_deleted' => [],
    'cleanup_offered' => ['count' => ['0', '1', '11-20', '2-5', '21+', '6-10']],
    'cleanup_confirmed' => ['count' => ['0', '1', '11-20', '2-5', '21+', '6-10'], 'result' => ['ok', 'partial']],
    'cleanup_cancelled' => ['at' => ['banner', 'dialog']],
    'save_failed' => [],
    'save_retried' => [],
    'save_recovered' => [],
    'leave_unsaved_choice' => ['choice' => ['leave', 'retry', 'stay']],
    'tour_started' => ['tour' => ['drawing', 'editor', 'main'], 'start' => ['auto', 'manual']],
    'tour_finished' => ['tour' => ['drawing', 'editor', 'main']],
    'tour_skipped' => ['tour' => ['drawing', 'editor', 'main'], 'seen' => ['0', '1', '11-20', '2-5', '21+', '6-10']],
    'language_changed' => ['language' => ['cz', 'en']],
    'app_opened' => ['app' => ['map_corridors', 'photo_helper'], 'discipline' => ['precision', 'rally']],
    'discipline_changed' => ['discipline' => ['precision', 'rally']],
    'recovery_shown' => ['cause' => ['damaged', 'missing'], 'count' => ['0', '1', '11-20', '2-5', '21+', '6-10']],
    'list_load_failed' => [],
    'competition_action_failed' => ['action' => ['create', 'delete', 'discipline', 'select']],
    'browser_unsupported' => [],
    'route_imported' => ['format' => ['gpx', 'kml', 'other'], 'warnings' => ['0', '1', '11-20', '2-5', '21+', '6-10']],
    'route_refused' => ['format' => ['gpx', 'kml', 'other'], 'reason' => ['app', 'build', 'damaged', 'no_track', 'read', 'storage']],
    'map_style_changed' => ['style' => ['esri_satellite', 'esri_streets', 'mapbox_satellite', 'mapbox_streets', 'mapy_aerial', 'mapy_basic']],
    'marker_added' => ['kind' => ['ground', 'photo']],
    'ground_sign_changed' => ['sign' => ['crossed_legs', 'figure_8', 'hook', 'letter_a', 'letter_c', 'letter_e', 'letter_f', 'letter_g', 'letter_i', 'letter_k', 'letter_l', 'letter_o', 'letter_p', 'letter_r', 'letter_s', 'parallelogram', 'perpendicular', 'pi', 'slanted_cross', 'small_triangle', 'split_rect', 'square_diagonal', 'three_bars', 'triangle', 'triangle_on_line', 'wang']],
    'map_photos_added' => ['count' => ['0', '1', '11-20', '2-5', '21+', '6-10'], 'without_gps' => ['0', '1', '11-20', '2-5', '21+', '6-10']],
    'map_photos_refused' => ['count' => ['0', '1', '11-20', '2-5', '21+', '6-10'], 'reason' => ['corrupt', 'heic', 'read', 'storage', 'unsupported']],
    'map_photo_flagged' => ['flag' => ['reject', 'track', 'turning']],
    'map_sent_to_editor' => ['photos' => ['0', '1', '11-20', '2-5', '21+', '6-10'], 'picked' => ['0', '1', '11-20', '2-5', '21+', '6-10'], 'ground_signs' => ['0', '1', '11-20', '2-5', '21+', '6-10']],
    'map_closed' => ['photos' => ['0', '1', '11-20', '2-5', '21+', '6-10'], 'picked' => ['0', '1', '11-20', '2-5', '21+', '6-10'], 'ground_signs' => ['0', '1', '11-20', '2-5', '21+', '6-10']],
    'variants_compared' => ['count' => ['0', '1', '11-20', '2-5', '21+', '6-10']],
    'set_break_changed' => ['state' => ['cleared', 'set']],
    'first_mile_option_changed' => ['state' => ['off', 'on']],
    'map_exported' => ['kind' => ['answer_sheet', 'kml', 'map_print'], 'result' => ['failed', 'ok']],
    'session_load_failed' => ['kind' => ['damaged', 'unavailable']],
    'session_load_choice' => ['choice' => ['retry', 'start_empty']],
    'photos_added' => ['source' => ['drop', 'import', 'map', 'paste', 'tray'], 'count' => ['0', '1', '11-20', '2-5', '21+', '6-10'], 'to' => ['set', 'tray']],
    'mode_changed' => ['mode' => ['track', 'turning']],
    'layout_changed' => ['layout' => ['landscape', 'portrait']],
    'sets_shuffled' => [],
    'set_overfilled' => ['sets' => ['0', '1', '11-20', '2-5', '21+', '6-10']],
    'photo_edited' => ['tool' => ['brightness', 'circle', 'contrast', 'label_position', 'position', 'sharpness', 'white_balance', 'zoom']],
    'setting_applied_to_all' => ['tool' => ['brightness', 'circle', 'contrast', 'label_position', 'position', 'sharpness', 'white_balance', 'zoom']],
    'pdf_export_started' => ['mode' => ['track', 'turning'], 'layout' => ['landscape', 'portrait'], 'format' => ['four_three', 'sixteen_nine', 'three_two'], 'sets' => ['0', '1', '11-20', '2-5', '21+', '6-10'], 'photos' => ['0', '1', '11-20', '2-5', '21+', '6-10']],
    'pdf_export_finished' => ['sets' => ['0', '1', '11-20', '2-5', '21+', '6-10'], 'photos' => ['0', '1', '11-20', '2-5', '21+', '6-10'], 'seconds' => ['0-2', '11-30', '3-10', '31-60', '61+']],
    'pdf_export_failed' => ['reason' => ['app', 'other', 'overfilled', 'photos']],
    'leftovers_choice' => ['choice' => ['delete', 'keep'], 'count' => ['0', '1', '11-20', '2-5', '21+', '6-10']],
    'editor_start_failed' => ['kind' => ['not_found', 'storage', 'unreadable', 'unsupported']],
    'editor_start_retried' => [],
];
// END CATALOGUE

/** Marks a field whose value is an address, of which only the origin is stored. */
const ORIGIN = 'origin';

/**
 * Every event that may be stored, as `event => [field => allowed values]`: our
 * catalogue and the five events the page script sends by itself. That script also
 * sends the text of a clicked link, the e-mail address, the phone number and the
 * file name; those fields are missing here on purpose.
 */
const EVENTS = CATALOGUE + [
    'scroll_depth' => ['percent' => [25, 50, 75, 90]],
    'external_link' => ['url' => ORIGIN],
    'cta_email' => [],
    'cta_phone' => [],
    'file_download' => [],
];

/**
 * Whether `$value` is a string of the given form. Every pattern ends with \z,
 * because $ would also accept a line break after the value.
 */
function matches(string $pattern, mixed $value): bool
{
    return is_string($value) && preg_match($pattern, $value) === 1;
}

/**
 * `scheme://host[:port]` of an http(s) address, or null. Strict instead of
 * parse_url(), which also finds a "host" in nonsense; browsers send international
 * names in their ASCII form.
 */
function originOf(mixed $address): ?string
{
    $isAddress = is_string($address) && preg_match(
        '~^(https?://)(?:[^/?#@\\\\]*@)?([a-z0-9._-]{1,253}(?::\d{1,5})?)(?:[/?#]|\z)~i',
        $address,
        $part,
    ) === 1;
    return $isAddress ? strtolower($part[1] . $part[2]) : null;
}

/**
 * Which of our three pages an address belongs to. A constant is returned, never a
 * part of the input: Hosting answers any path below a sub-app, so the path could
 * carry an id just like the query string could.
 */
function pageOf(mixed $address): string
{
    foreach (['/photo-helper', '/map-corridors'] as $app) {
        if (matches("~^$app(?:[/?#]|\z)~", $address)) {
            return "$app/";
        }
    }
    return '/';
}

/**
 * Data of a known event reduced to the fields and values it may have (possibly
 * none). Walks the allowed fields, not the ones that were sent.
 */
function scrubData(string $event, mixed $data): array
{
    $kept = [];
    foreach (EVENTS[$event] as $field => $allowed) {
        $value = is_array($data) ? ($data[$field] ?? null) : null;
        if ($allowed === ORIGIN) {
            $value = originOf($value);
        } elseif (!in_array($value, $allowed, true)) {
            $value = null;
        }
        if ($value !== null) {
            $kept[$field] = $value;
        }
    }
    return $kept;
}

/**
 * Turn the request body into the statistics server's payload, or into the status
 * to answer: 400 for something our page script cannot have sent, 204 for a proper
 * report that is not ours to store (other website, hostname or event).
 *
 * The body is read as text and not through $_POST: the script writes exactly one
 * field, so arrays (`p[]=x`), further fields and file uploads are all malformed.
 * The page title is not forwarded, it would add nothing to the page address.
 */
function decodeReport(string $body): array|int
{
    $encoded = str_starts_with($body, 'p=') ? rawurldecode(substr($body, 2)) : '';
    // The pattern as well, because base64_decode() skips white space even when strict.
    if (!matches('~^[A-Za-z0-9+/]+={0,2}\z~', $encoded)) {
        return 400;
    }
    // Null for invalid UTF-8 and for nesting beyond PHP's limit, too.
    $report = json_decode((string) base64_decode($encoded, true), true);
    if (!is_array($report)) {
        return 400;
    }

    $website = $report['w'] ?? null;
    $hostname = $report['h'] ?? null;
    if (!matches('~^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\z~i', $website) || !is_string($hostname)) {
        return 400;
    }
    if ($website !== WEBSITE_ID || !in_array($hostname, HOSTNAMES, true)) {
        return 204;
    }

    $referrer = originOf($report['r'] ?? null);
    $payload = [
        'website' => $website,
        'hostname' => $hostname,
        'url' => pageOf($report['u'] ?? null),
        'referrer' => $referrer === null ? '' : "$referrer/",
    ];
    // Language, optional script, optional region: cs, cs-CZ, zh-Hant-TW, es-419.
    if (matches('~^[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?\z~i', $report['l'] ?? null)) {
        $payload['language'] = $report['l'];
    }
    if (matches('~^\d{1,5}x\d{1,5}\z~', $report['s'] ?? null)) {
        $payload['screen'] = $report['s'];
    }
    if (!array_key_exists('n', $report)) {
        return $payload; // a page view
    }
    if (!is_string($report['n']) || !array_key_exists($report['n'], EVENTS)) {
        return 204;
    }
    $data = scrubData($report['n'], $report['d'] ?? null);
    return $payload + ['name' => $report['n']] + ($data ? ['data' => $data] : []);
}

/**
 * What a settings file one level ABOVE the web root returns, null when there is
 * none. There it is never served, never in git and survives every deploy of the
 * site. The document root is asked first, as in the site's other relay; this
 * file's own place is for a host where that variable is unusual.
 */
function setting(string $file): mixed
{
    $root = rtrim($_SERVER['DOCUMENT_ROOT'] ?? '', '/');
    foreach (array_unique([dirname($root === '' ? __DIR__ : $root), dirname(__DIR__)]) as $directory) {
        // @: with open_basedir a path above the web root raises a warning each time.
        if (@is_readable("$directory/$file")) {
            return include "$directory/$file";
        }
    }
    return null;
}

/** The key the statistics server asks its relays for, or null to send without it. */
function ingestKey(): ?string
{
    $key = setting('umami-ingest.php');
    // Anything but a plain token (a line break above all) would break the header.
    if (matches('~^[A-Za-z0-9_-]{16,128}\z~', $key)) {
        return $key;
    }
    if ($key !== null) {
        error_log('a.php: umami-ingest.php does not return a valid key, sending without it');
    }
    return null;
}

/**
 * The visitor's address as the web server saw it, or null. Never one the client
 * names, neither in the report nor in X-Forwarded-For: nothing stands between the
 * visitor and this host.
 */
function visitorIp(): ?string
{
    // An IPv4 address seen by a dual-stack socket.
    $address = preg_replace('~^::ffff:(?=\d+\.)~i', '', $_SERVER['REMOTE_ADDR'] ?? '');
    return filter_var($address, FILTER_VALIDATE_IP) ?: null;
}

/** Send one checked payload; returns the status for the visitor. */
function forward(array $payload): int
{
    $server = originOf(setting('umami-backend.php'));
    if ($server === null) {
        error_log('a.php: umami-backend.php is missing or returns no address, nothing is sent');
        return 204;
    }
    // In the payload, because the proxy in front of the statistics server replaces
    // address headers with ours, and then every visitor would come from this host.
    $ip = visitorIp();
    $key = ingestKey();

    $request = curl_init("$server/api/send");
    curl_setopt_array($request, [
        CURLOPT_POSTFIELDS => json_encode(['type' => 'event', 'payload' => $payload + ($ip === null ? [] : ['ip' => $ip])]),
        CURLOPT_HTTPHEADER => [
            'Content-Type: application/json',
            // Browser and device are derived from it, so it must be the visitor's.
            'User-Agent: ' . (($_SERVER['HTTP_USER_AGENT'] ?? '') ?: 'Mozilla/5.0'),
            ...($key === null ? [] : ["X-Ingest-Key: $key"]),
        ],
        CURLOPT_TIMEOUT => TIMEOUT_SECONDS,
        // The key and the visitor's address go to that one server, to nobody it
        // points to and to nobody who only claims to be it.
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        // Return the answer instead of printing it; it is not used.
        CURLOPT_RETURNTRANSFER => true,
    ]);
    curl_exec($request);

    // The number only (6 DNS, 7 refused, 28 timeout, 60 certificate): the text of
    // curl_error() holds the server's name.
    $error = curl_errno($request);
    $status = curl_getinfo($request, CURLINFO_RESPONSE_CODE);
    if ($error === 0 && $status >= 200 && $status < 300) {
        return 204;
    }
    error_log('a.php: ' . ($error === 0 ? "the statistics server answered $status" : "sending failed, curl error $error"));
    return 502;
}

/** Decide the status for this request, sending the report on when it is ours. */
function handle(): int
{
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        return 405;
    }
    // The announced length first, so that a large body is not even read; then the
    // real one, because a chunked request announces none.
    if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > MAX_BODY_BYTES) {
        return 413;
    }
    $body = (string) file_get_contents('php://input', length: MAX_BODY_BYTES + 1);
    if (strlen($body) > MAX_BODY_BYTES) {
        return 413;
    }
    $report = decodeReport($body);
    return is_int($report) ? $report : forward($report);
}

/**
 * Let our pages, and no others, see the status of their request.
 *
 * Reports arrive without this: sendBeacon does not ask, and the XMLHttpRequest the
 * script falls back to is a "simple" request (POST, form encoding, no header of its
 * own), which is sent first and judged afterwards. The header only keeps the
 * browser from writing an error into the visitor's console for each such report.
 * For the same reason no browser asks with OPTIONS first, so OPTIONS is a 405 like
 * every other method. `Vary: Origin` is not needed, the answer is never cached.
 */
function allowOurPages(): void
{
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if (in_array($origin, array_map(fn (string $host) => "https://$host", HOSTNAMES), true)) {
        header("Access-Control-Allow-Origin: $origin");
    }
}

// Whatever goes wrong from here on, the visitor gets a status and nothing else: no PHP
// message, and no stray character of a settings file (a line break after its closing tag
// is enough). What PHP printed before this file started cannot be taken back.
ini_set('display_errors', '0');
ob_start();
try {
    $status = handle();
} catch (Throwable $fault) {
    // The class only. An uncaught one would log the arguments, that is the report.
    error_log('a.php: ' . $fault::class . ' in line ' . $fault->getLine());
    $status = 500;
}
ob_end_clean();

http_response_code($status);
header('Cache-Control: no-store');
allowOurPages();
