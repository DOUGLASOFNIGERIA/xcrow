<?php

declare(strict_types=1);

require __DIR__ . '/../src/store.php';
require __DIR__ . '/../src/turso.php';
require __DIR__ . '/../src/money.php';
require __DIR__ . '/../src/api.php';

error_reporting(E_ALL);
ini_set('display_errors', '0');

$config = [
    'dataDir' => getenv('XCROW_LEDGER_DATA') ?: __DIR__ . '/../data',
    'sharedDir' => getenv('XCROW_SHARED_DIR') ?: __DIR__ . '/../../../shared',
    'internalKey' => getenv('XCROW_INTERNAL_KEY') ?: 'xcrow-dev-internal-key',
];

(new Api($config))->handle();
