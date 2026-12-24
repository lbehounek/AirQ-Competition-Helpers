<?php
// Runs before the relay in the tests (auto_prepend_file). On 127.0.0.1 every
// visitor has the same address, so a test names another one, as the web server
// would see it.
if (isset($_SERVER['HTTP_X_TEST_REMOTE_ADDR'])) {
    $_SERVER['REMOTE_ADDR'] = $_SERVER['HTTP_X_TEST_REMOTE_ADDR'];
}
