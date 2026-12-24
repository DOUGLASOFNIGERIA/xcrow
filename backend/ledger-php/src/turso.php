<?php

declare(strict_types=1);

/**
 * Turso (libSQL HTTP API) backed store for the PHP ledger.
 * Documents are stored as JSON text in xcrow_state with optimistic version CAS.
 */
final class TursoStore
{
    private readonly string $endpoint;

    public function __construct(
        private readonly string $url,
        private readonly string $token,
        private readonly string $dir,
    ) {
        $base = str_starts_with($url, 'libsql://') ? 'https://' . substr($url, 9) : $url;
        $this->endpoint = rtrim($base, '/') . '/v2/pipeline';
        if (!is_dir($this->dir) && !mkdir($this->dir, 0777, true) && !is_dir($this->dir)) {
            throw new RuntimeException('cannot create ledger data directory');
        }
    }

    public function withLock(callable $fn): mixed
    {
        $fh = fopen($this->dir . '/ledger.lock', 'c+');
        if ($fh === false) {
            throw new RuntimeException('cannot open ledger lock');
        }
        flock($fh, LOCK_EX);
        try {
            return $fn();
        } finally {
            flock($fh, LOCK_UN);
            fclose($fh);
        }
    }

    private static function stmt(string $sql, array $args = []): array
    {
        return ['type' => 'execute', 'stmt' => ['sql' => $sql, 'args' => $args]];
    }

    private static function arg(mixed $value): array
    {
        if ($value === null) {
            return ['type' => 'null'];
        }
        if (is_int($value)) {
            return ['type' => 'integer', 'value' => (string) $value];
        }
        if (is_float($value)) {
            return ['type' => 'float', 'value' => $value];
        }
        return ['type' => 'text', 'value' => (string) $value];
    }

    private function pipeline(array $requests): array
    {
        $body = json_encode(['requests' => $requests], JSON_UNESCAPED_SLASHES);
        $out = null;
        $lastError = 'unknown transport error';

        // Retry transient DNS / connection failures (common on flaky local resolvers).
        for ($try = 0; $try < 5; $try++) {
            $raw = null;
            try {
                if (function_exists('curl_init')) {
                    $ch = curl_init($this->endpoint);
                    curl_setopt_array($ch, [
                        CURLOPT_POST => true,
                        CURLOPT_POSTFIELDS => $body,
                        CURLOPT_RETURNTRANSFER => true,
                        CURLOPT_TIMEOUT => 15,
                        CURLOPT_HTTPHEADER => [
                            'Authorization: Bearer ' . $this->token,
                            'Content-Type: application/json',
                        ],
                    ]);
                    $raw = curl_exec($ch);
                    $err = curl_error($ch);
                    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
                    curl_close($ch);
                    if ($raw === false || $code >= 400) {
                        throw new RuntimeException('Turso request failed: ' . ($err ?: (string) $raw));
                    }
                } elseif (in_array('https', stream_get_wrappers(), true)) {
                    $ctx = stream_context_create(['http' => [
                        'method' => 'POST',
                        'header' => "Authorization: Bearer {$this->token}\r\nContent-Type: application/json\r\n",
                        'content' => $body,
                        'timeout' => 15,
                        'ignore_errors' => true,
                    ]]);
                    $raw = @file_get_contents($this->endpoint, false, $ctx);
                    if ($raw === false) {
                        throw new RuntimeException('Turso request failed');
                    }
                } else {
                    // Fallback for PHP builds without openssl / curl extension (e.g. local Windows demo).
                    $cmd = ['curl', '-sS', '-m', '15', '-X', 'POST',
                        '-H', 'Authorization: Bearer ' . $this->token,
                        '-H', 'Content-Type: application/json',
                        '--data-binary', '@-', $this->endpoint];
                    $proc = proc_open($cmd, [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
                    if (!is_resource($proc)) {
                        throw new RuntimeException('cannot start curl for Turso');
                    }
                    fwrite($pipes[0], $body);
                    fclose($pipes[0]);
                    $raw = stream_get_contents($pipes[1]);
                    $err = stream_get_contents($pipes[2]);
                    fclose($pipes[1]);
                    fclose($pipes[2]);
                    $code = proc_close($proc);
                    if ($code !== 0 || $raw === false) {
                        throw new RuntimeException('Turso curl failed: ' . trim((string) $err));
                    }
                }

                $decoded = json_decode($raw, true);
                if (!is_array($decoded) || !isset($decoded['results'])) {
                    throw new RuntimeException('Invalid Turso response: ' . substr((string) $raw, 0, 240));
                }
                $out = $decoded['results'];
                break;
            } catch (RuntimeException $e) {
                $lastError = $e->getMessage();
                usleep(150000 * ($try + 1));
            }
        }

        if ($out === null) {
            throw new RuntimeException($lastError);
        }
        foreach ($out as $r) {
            if (($r['type'] ?? '') === 'error') {
                throw new RuntimeException('Turso SQL error: ' . ($r['error']['message'] ?? 'unknown'));
            }
        }
        return $out;
    }

    private function ensureTable(): void
    {
        static $ready = false;
        if ($ready) {
            return;
        }
        $this->pipeline([self::stmt(
            'CREATE TABLE IF NOT EXISTS xcrow_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0)',
        )]);
        $ready = true;
    }

    private function row(string $key): ?array
    {
        $this->ensureTable();
        $res = $this->pipeline([self::stmt(
            'SELECT value, version FROM xcrow_state WHERE key = ?',
            [self::arg('ledger_' . $key)],
        )]);
        $rows = $res[0]['response']['result']['rows'] ?? [];
        if (!$rows) {
            return null;
        }
        return [
            'value' => (string) ($rows[0][0]['value'] ?? ''),
            'version' => (int) ($rows[0][1]['value'] ?? 0),
        ];
    }

    public function read(string $name, mixed $default): mixed
    {
        $row = $this->row($name);
        if ($row === null) {
            return $default;
        }
        $data = json_decode($row['value'], true);
        return $data ?? $default;
    }

    public function write(string $name, mixed $data): void
    {
        $this->cas($name, json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
    }

    private function cas(string $name, string $json): void
    {
        $key = 'ledger_' . $name;
        for ($attempt = 0; $attempt < 8; $attempt++) {
            $row = $this->row($name);
            $version = $row ? $row['version'] : 0;
            $res = $this->pipeline([self::stmt(
                'INSERT INTO xcrow_state (key, value, version) VALUES (?, ?, 1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value, version = xcrow_state.version + 1
                 WHERE xcrow_state.version = ?',
                [self::arg($key), self::arg($json), self::arg($version)],
            )]);
            $affected = (int) ($res[0]['response']['result']['affected_row_count'] ?? 0);
            if ($affected === 1) {
                return;
            }
            usleep(15000 * ($attempt + 1));
        }
        throw new RuntimeException('Turso CAS conflict writing ' . $name);
    }

    public function appendJournal(array $entry): void
    {
        for ($attempt = 0; $attempt < 8; $attempt++) {
            $row = $this->row('journal');
            $entries = $row ? (json_decode($row['value'], true) ?: []) : [];
            $entries[] = $entry;
            $json = json_encode($entries, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
            $version = $row ? $row['version'] : 0;
            $res = $this->pipeline([self::stmt(
                'INSERT INTO xcrow_state (key, value, version) VALUES (?, ?, 1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value, version = xcrow_state.version + 1
                 WHERE xcrow_state.version = ?',
                [self::arg('ledger_journal'), self::arg($json), self::arg($version)],
            )]);
            if ((int) ($res[0]['response']['result']['affected_row_count'] ?? 0) === 1) {
                return;
            }
            usleep(15000 * ($attempt + 1));
        }
        throw new RuntimeException('Turso CAS conflict appending journal');
    }

    public function journal(): array
    {
        return $this->read('journal', []);
    }
}
