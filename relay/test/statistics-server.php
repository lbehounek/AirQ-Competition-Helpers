<?php
/**
 * Stands in for the statistics server in the tests: notes every request as one
 * JSON line in $RELAY_TEST_DIR/received and answers as told in .../answer.json
 * (`status`, `body`, `location`, `seconds` to wait; all optional).
 */

$directory = getenv('RELAY_TEST_DIR');
file_put_contents("$directory/received", json_encode([
    'method' => $_SERVER['REQUEST_METHOD'],
    'path' => $_SERVER['REQUEST_URI'],
    'headers' => array_change_key_case(getallheaders()),
    'body' => json_decode(file_get_contents('php://input'), true),
]) . "\n", FILE_APPEND);

$answer = json_decode(file_get_contents("$directory/answer.json"), true);
sleep($answer['seconds'] ?? 0);
http_response_code($answer['status'] ?? 200);
if (isset($answer['location'])) {
    header("Location: {$answer['location']}");
}
echo $answer['body'] ?? '{"cache":"token"}';
