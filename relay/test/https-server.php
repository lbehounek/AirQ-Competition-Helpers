<?php
/**
 * An HTTPS server on 127.0.0.1:$argv[1] with a self-signed certificate for the
 * subject alternative name $argv[2]; the certificate and its key are left in the
 * file $argv[3], for a client that is to trust it. Notes in
 * $RELAY_TEST_DIR/received what it was told.
 */

[, $port, $name, $file] = $argv;
// PHP takes the alternative name from an OpenSSL configuration only. The common
// name alone is not enough: not every build of curl looks at it (Alpine's did not).
file_put_contents("$file.cnf", "[req]\ndistinguished_name = none\n[none]\n[names]\nsubjectAltName = $name\n");
$options = ['config' => "$file.cnf", 'x509_extensions' => 'names'];
$key = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1']);
$certificate = openssl_csr_sign(openssl_csr_new(['commonName' => 'test'], $key, $options), null, $key, 1, $options);
openssl_x509_export($certificate, $certificatePem);
openssl_pkey_export($key, $keyPem);
file_put_contents($file, $certificatePem . $keyPem);

$context = stream_context_create(['ssl' => ['local_cert' => $file]]);
$server = stream_socket_server("tls://127.0.0.1:$port", context: $context);
while (true) {
    // @: every client that refuses the certificate is a warning here.
    $client = @stream_socket_accept($server, 60);
    if ($client) {
        // To the end of the JSON: closing with unread data would reset the
        // connection, and the client could lose the answer.
        for ($told = ''; !str_ends_with($told, '}') && !feof($client);) {
            $told .= fread($client, 8192);
        }
        // Nothing: a client may look at the name only after the handshake, and leave.
        if ($told !== '') {
            file_put_contents(getenv('RELAY_TEST_DIR') . '/received', json_encode(['told' => $told]) . "\n", FILE_APPEND);
            fwrite($client, "HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        }
        fclose($client);
    }
}
