<?php
/**
 * An HTTPS server on 127.0.0.1:$argv[1] whose certificate nobody signed. Notes in
 * $RELAY_TEST_DIR/received whatever a client tells it all the same.
 */

$directory = getenv('RELAY_TEST_DIR');
$key = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1']);
$certificate = openssl_csr_sign(openssl_csr_new(['commonName' => '127.0.0.1'], $key), null, $key, 1);
openssl_x509_export($certificate, $certificatePem);
openssl_pkey_export($key, $keyPem);
file_put_contents("$directory/server.pem", $certificatePem . $keyPem);

$context = stream_context_create(['ssl' => ['local_cert' => "$directory/server.pem"]]);
$server = stream_socket_server("tls://127.0.0.1:{$argv[1]}", context: $context);
while (true) {
    // @: every client that refuses the certificate is a warning here.
    $client = @stream_socket_accept($server, 60);
    if ($client) {
        file_put_contents("$directory/received", json_encode(['told' => fread($client, 8192)]) . "\n", FILE_APPEND);
        fwrite($client, "HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        fclose($client);
    }
}
