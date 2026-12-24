<?php

declare(strict_types=1);

/**
 * File-backed store with an exclusive lock around every mutation.
 * JSON snapshots are replaced atomically; the journal is append-only.
 */
final class Store
{
    public function __construct(private readonly string $dir)
    {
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

    public function read(string $name, mixed $default): mixed
    {
        $path = $this->dir . '/' . $name . '.json';
        if (!is_file($path)) {
            return $default;
        }
        $raw = file_get_contents($path);
        if ($raw === false || trim($raw) === '') {
            return $default;
        }
        $data = json_decode($raw, true);
        return $data ?? $default;
    }

    public function write(string $name, mixed $data): void
    {
        $path = $this->dir . '/' . $name . '.json';
        $tmp = $path . '.tmp';
        $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
        if ($json === false || file_put_contents($tmp, $json) === false) {
            throw new RuntimeException('cannot write ' . $name);
        }
        if (!rename($tmp, $path)) {
            throw new RuntimeException('cannot replace ' . $name);
        }
    }

    public function appendJournal(array $entry): void
    {
        $line = json_encode($entry, JSON_UNESCAPED_SLASHES) . PHP_EOL;
        file_put_contents($this->dir . '/journal.jsonl', $line, FILE_APPEND);
    }

    public function journal(): array
    {
        $path = $this->dir . '/journal.jsonl';
        if (!is_file($path)) {
            return [];
        }
        $out = [];
        $fh = fopen($path, 'r');
        if ($fh === false) {
            return [];
        }
        while (($line = fgets($fh)) !== false) {
            $row = json_decode(trim($line), true);
            if (is_array($row)) {
                $out[] = $row;
            }
        }
        fclose($fh);
        return $out;
    }
}
