<?php

declare(strict_types=1);

final class ApiException extends RuntimeException
{
    public function __construct(
        public readonly int $status,
        public readonly string $errorCode,
        string $message
    ) {
        parent::__construct($message);
    }
}

final class Api
{
    private Store|TursoStore $store;

    /** @var array<string, array> */
    private array $currencies;

    public function __construct(private readonly array $config)
    {
        $tursoUrl = getenv('TURSO_DATABASE_URL') ?: '';
        $tursoToken = getenv('TURSO_AUTH_TOKEN') ?: '';
        $this->store = ($tursoUrl !== '' && $tursoToken !== '')
            ? new TursoStore($tursoUrl, $tursoToken, $config['dataDir'])
            : new Store($config['dataDir']);
        $this->currencies = load_currencies($config['sharedDir']);
    }

    public function handle(): void
    {
        try {
            $this->route();
        } catch (ApiException $e) {
            $this->json($e->status, ['error' => $e->getMessage(), 'code' => $e->errorCode]);
        } catch (InvalidArgumentException $e) {
            $this->json(422, ['error' => $e->getMessage(), 'code' => 'invalid_input']);
        } catch (Throwable $e) {
            error_log('[ledger] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
            $this->json(500, ['error' => 'internal ledger error', 'code' => 'internal']);
        }
    }

    private function route(): void
    {
        $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
        $path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

        $key = $_SERVER['HTTP_X_INTERNAL_KEY'] ?? '';
        if (!hash_equals((string) $this->config['internalKey'], $key)) {
            throw new ApiException(401, 'unauthorized', 'Invalid service key.');
        }

        if ($method === 'GET' && $path === '/internal/health') {
            $this->json(200, ['service' => 'xcrow-ledger', 'status' => 'ok', 'engine' => 'php']);
            return;
        }
        if ($method === 'GET' && $path === '/internal/currencies') {
            $this->json(200, ['currencies' => array_values($this->currencies)]);
            return;
        }
        if ($method === 'POST' && $path === '/internal/wallets') {
            $this->json(200, $this->initWallet());
            return;
        }
        if ($method === 'GET' && preg_match('#^/internal/wallets/([^/]+)$#', $path, $m)) {
            $this->json(200, $this->getWallet($m[1]));
            return;
        }
        if ($method === 'POST' && $path === '/internal/holds') {
            $this->json(201, $this->hold());
            return;
        }
        if ($method === 'POST' && preg_match('#^/internal/holds/([^/]+)/release$#', $path, $m)) {
            $this->json(200, $this->release($m[1]));
            return;
        }
        if ($method === 'POST' && preg_match('#^/internal/holds/([^/]+)/refund$#', $path, $m)) {
            $this->json(200, $this->refund($m[1]));
            return;
        }
        if ($method === 'GET' && preg_match('#^/internal/transactions/([^/]+)$#', $path, $m)) {
            $this->json(200, ['transactions' => $this->transactions($m[1])]);
            return;
        }
        if ($method === 'POST' && $path === '/internal/deposits') {
            $this->json(200, $this->deposit());
            return;
        }
        if ($method === 'POST' && $path === '/internal/withdrawals') {
            $this->json(200, $this->withdraw());
            return;
        }
        if ($method === 'GET' && $path === '/internal/stats') {
            $this->json(200, $this->stats());
            return;
        }
        throw new ApiException(404, 'not_found', 'No such ledger endpoint.');
    }

    // ---------- wallets ----------

    private function initWallet(): array
    {
        $req = $this->body();
        $userId = $this->requireField($req, 'userId');
        return $this->store->withLock(function () use ($userId): array {
            $balances = $this->store->read('balances', []);
            if (!isset($balances[$userId])) {
                $balances[$userId] = [];
                $this->store->write('balances', $balances);
            }
            return ['userId' => $userId, 'balances' => (object) $balances[$userId]];
        });
    }

    private function getWallet(string $userId): array
    {
        return $this->store->withLock(function () use ($userId): array {
            $balances = $this->store->read('balances', []);
            return ['userId' => $userId, 'balances' => (object) ($balances[$userId] ?? [])];
        });
    }

    // ---------- holds ----------

    private function hold(): array
    {
        $req = $this->body();
        $escrowId = $this->requireField($req, 'escrowId');
        $userId = $this->requireField($req, 'userId');
        $cur = $this->currency($this->requireField($req, 'currency'));
        $scale = (int) $cur['decimals'];
        $amount = money_normalize($this->requireField($req, 'amount'), $scale);
        $code = $cur['code'];
        $idem = $this->idemKey();

        return $this->store->withLock(function () use ($escrowId, $userId, $code, $amount, $scale, $idem): array {
            return $this->idempotent($idem, function () use ($escrowId, $userId, $code, $amount, $scale): array {
                $balances = $this->store->read('balances', []);
                $holds = $this->store->read('holds', []);
                $available = $balances[$userId][$code]['available'] ?? money_zero($scale);
                if (money_cmp($available, $amount, $scale) < 0) {
                    throw new ApiException(402, 'insufficient_funds', 'Insufficient available ' . $code . ' balance.');
                }
                $held = $balances[$userId][$code]['held'] ?? money_zero($scale);
                $balances[$userId][$code]['available'] = money_sub($available, $amount, $scale);
                $balances[$userId][$code]['held'] = money_add($held, $amount, $scale);
                $holdId = 'hld_' . bin2hex(random_bytes(9));
                $holds[$holdId] = [
                    'holdId' => $holdId,
                    'escrowId' => $escrowId,
                    'userId' => $userId,
                    'currency' => $code,
                    'amount' => $amount,
                    'status' => 'held',
                    'createdAt' => $this->isoNow(),
                ];
                $this->store->write('balances', $balances);
                $this->store->write('holds', $holds);
                $this->journal('hold', $userId, $code, $amount, 'out', 'Funds secured in escrow', [
                    'escrowId' => $escrowId, 'holdId' => $holdId,
                ]);
                return $holds[$holdId];
            });
        });
    }

    private function release(string $holdId): array
    {
        $req = $this->body();
        $beneficiaryId = $this->requireField($req, 'beneficiaryId');
        $feeBps = (int) ($req['feeBps'] ?? 0);
        if ($feeBps < 0 || $feeBps > 1000) {
            throw new InvalidArgumentException('feeBps must be between 0 and 1000');
        }
        $idem = $this->idemKey();

        return $this->store->withLock(function () use ($holdId, $beneficiaryId, $feeBps, $idem): array {
            return $this->idempotent($idem, function () use ($holdId, $beneficiaryId, $feeBps): array {
                $holds = $this->store->read('holds', []);
                $hold = $holds[$holdId] ?? null;
                if ($hold === null) {
                    throw new ApiException(404, 'hold_not_found', 'Hold not found.');
                }
                if ($hold['status'] === 'released') {
                    return $this->releaseView($hold);
                }
                if ($hold['status'] !== 'held') {
                    throw new ApiException(409, 'invalid_hold', 'Hold is ' . $hold['status'] . '.');
                }
                $cur = $this->currency($hold['currency']);
                $scale = (int) $cur['decimals'];
                $amount = $hold['amount'];
                $fee = money_fee($amount, $feeBps, $scale);
                $net = money_sub($amount, $fee, $scale);
                $balances = $this->store->read('balances', []);

                $buyer = $hold['userId'];
                $held = $balances[$buyer][$hold['currency']]['held'] ?? money_zero($scale);
                $balances[$buyer][$hold['currency']]['held'] = money_sub($held, $amount, $scale);

                $sellerAvail = $balances[$beneficiaryId][$hold['currency']]['available'] ?? money_zero($scale);
                $balances[$beneficiaryId][$hold['currency']]['available'] = money_add($sellerAvail, $net, $scale);

                $feeAvail = $balances['__fees__'][$hold['currency']]['available'] ?? money_zero($scale);
                $balances['__fees__'][$hold['currency']]['available'] = money_add($feeAvail, $fee, $scale);

                $hold['status'] = 'released';
                $hold['fee'] = $fee;
                $hold['net'] = $net;
                $hold['beneficiaryId'] = $beneficiaryId;
                $hold['releasedAt'] = $this->isoNow();
                $holds[$holdId] = $hold;

                $this->store->write('balances', $balances);
                $this->store->write('holds', $holds);

                $this->journal('release_out', $buyer, $hold['currency'], $amount, 'out', 'Escrow funds released', [
                    'escrowId' => $hold['escrowId'], 'holdId' => $holdId,
                ]);
                $this->journal('release_in', $beneficiaryId, $hold['currency'], $net, 'in', 'Escrow payout received', [
                    'escrowId' => $hold['escrowId'], 'holdId' => $holdId, 'fee' => $fee,
                ]);
                if (money_cmp($fee, '0', $scale) > 0) {
                    $this->journal('fee', '__fees__', $hold['currency'], $fee, 'in', 'Platform fee', [
                        'escrowId' => $hold['escrowId'], 'holdId' => $holdId,
                    ]);
                }
                return $this->releaseView($hold);
            });
        });
    }

    private function releaseView(array $hold): array
    {
        return [
            'holdId' => $hold['holdId'],
            'status' => $hold['status'],
            'fee' => $hold['fee'] ?? '0',
            'net' => $hold['net'] ?? $hold['amount'],
            'beneficiaryId' => $hold['beneficiaryId'] ?? '',
            'currency' => $hold['currency'],
            'amount' => $hold['amount'],
        ];
    }

    private function refund(string $holdId): array
    {
        $idem = $this->idemKey();
        return $this->store->withLock(function () use ($holdId, $idem): array {
            return $this->idempotent($idem, function () use ($holdId): array {
                $holds = $this->store->read('holds', []);
                $hold = $holds[$holdId] ?? null;
                if ($hold === null) {
                    throw new ApiException(404, 'hold_not_found', 'Hold not found.');
                }
                if ($hold['status'] === 'refunded') {
                    return $this->refundView($hold);
                }
                if ($hold['status'] !== 'held') {
                    throw new ApiException(409, 'invalid_hold', 'Hold is ' . $hold['status'] . '.');
                }
                $cur = $this->currency($hold['currency']);
                $scale = (int) $cur['decimals'];
                $amount = $hold['amount'];
                $buyer = $hold['userId'];
                $balances = $this->store->read('balances', []);

                $held = $balances[$buyer][$hold['currency']]['held'] ?? money_zero($scale);
                $balances[$buyer][$hold['currency']]['held'] = money_sub($held, $amount, $scale);
                $available = $balances[$buyer][$hold['currency']]['available'] ?? money_zero($scale);
                $balances[$buyer][$hold['currency']]['available'] = money_add($available, $amount, $scale);

                $hold['status'] = 'refunded';
                $hold['refundedAt'] = $this->isoNow();
                $holds[$holdId] = $hold;

                $this->store->write('balances', $balances);
                $this->store->write('holds', $holds);
                $this->journal('refund_in', $buyer, $hold['currency'], $amount, 'in', 'Escrow refunded to buyer', [
                    'escrowId' => $hold['escrowId'], 'holdId' => $holdId,
                ]);
                return $this->refundView($hold);
            });
        });
    }

    private function refundView(array $hold): array
    {
        return [
            'holdId' => $hold['holdId'],
            'status' => $hold['status'],
            'fee' => '0',
            'net' => $hold['amount'],
            'beneficiaryId' => $hold['userId'],
            'currency' => $hold['currency'],
            'amount' => $hold['amount'],
        ];
    }

    // ---------- deposits / withdrawals ----------

    private function deposit(): array
    {
        $req = $this->body();
        $userId = $this->requireField($req, 'userId');
        $cur = $this->currency($this->requireField($req, 'currency'));
        $scale = (int) $cur['decimals'];
        $amount = money_normalize($this->requireField($req, 'amount'), $scale);
        $method = (string) ($req['method'] ?? 'card');
        $code = $cur['code'];
        $idem = $this->idemKey();

        return $this->store->withLock(function () use ($userId, $code, $amount, $scale, $method, $idem): array {
            return $this->idempotent($idem, function () use ($userId, $code, $amount, $scale, $method): array {
                $balances = $this->store->read('balances', []);
                $available = $balances[$userId][$code]['available'] ?? money_zero($scale);
                $balances[$userId][$code]['available'] = money_add($available, $amount, $scale);
                $this->store->write('balances', $balances);
                $this->journal('deposit', $userId, $code, $amount, 'in', 'Deposit via ' . $method, ['method' => $method]);
                return ['userId' => $userId, 'balances' => (object) $balances[$userId]];
            });
        });
    }

    private function withdraw(): array
    {
        $req = $this->body();
        $userId = $this->requireField($req, 'userId');
        $cur = $this->currency($this->requireField($req, 'currency'));
        $scale = (int) $cur['decimals'];
        $amount = money_normalize($this->requireField($req, 'amount'), $scale);
        $destination = $this->requireField($req, 'destination');
        $code = $cur['code'];
        $idem = $this->idemKey();

        return $this->store->withLock(function () use ($userId, $code, $amount, $scale, $destination, $idem): array {
            return $this->idempotent($idem, function () use ($userId, $code, $amount, $scale, $destination): array {
                $balances = $this->store->read('balances', []);
                $available = $balances[$userId][$code]['available'] ?? money_zero($scale);
                if (money_cmp($available, $amount, $scale) < 0) {
                    throw new ApiException(402, 'insufficient_funds', 'Insufficient available ' . $code . ' balance.');
                }
                $balances[$userId][$code]['available'] = money_sub($available, $amount, $scale);
                $this->store->write('balances', $balances);
                $this->journal('withdrawal', $userId, $code, $amount, 'out', 'Withdrawal to ' . $destination, ['destination' => $destination]);
                return ['userId' => $userId, 'balances' => (object) $balances[$userId]];
            });
        });
    }

    // ---------- transactions & stats ----------

    private function transactions(string $userId): array
    {
        $out = [];
        foreach ($this->store->journal() as $row) {
            if (($row['userId'] ?? '') !== $userId) {
                continue;
            }
            $out[] = [
                'id' => $row['id'] ?? '',
                'type' => $row['type'] ?? '',
                'currency' => $row['currency'] ?? '',
                'amount' => $row['amount'] ?? '0',
                'direction' => $row['direction'] ?? 'in',
                'escrowId' => $row['escrowId'] ?? '',
                'holdId' => $row['holdId'] ?? '',
                'description' => $row['description'] ?? '',
                'createdAt' => $row['at'] ?? '',
            ];
        }
        return array_reverse(array_slice($out, -200));
    }

    private function stats(): array
    {
        return $this->store->withLock(function (): array {
            $balances = $this->store->read('balances', []);
            $holds = $this->store->read('holds', []);
            $totals = [];
            foreach ($balances as $userId => $wallet) {
                foreach ($wallet as $code => $entry) {
                    $scale = (int) ($this->currencies[$code]['decimals'] ?? 2);
                    if (!isset($totals[$code])) {
                        $totals[$code] = ['available' => money_zero($scale), 'held' => money_zero($scale), 'fees' => money_zero($scale)];
                    }
                    if ($userId === '__fees__') {
                        $totals[$code]['fees'] = money_add($totals[$code]['fees'], (string) ($entry['available'] ?? '0'), $scale);
                    } else {
                        $totals[$code]['available'] = money_add($totals[$code]['available'], (string) ($entry['available'] ?? '0'), $scale);
                        $totals[$code]['held'] = money_add($totals[$code]['held'], (string) ($entry['held'] ?? '0'), $scale);
                    }
                }
            }
            $heldCount = 0;
            foreach ($holds as $h) {
                if (($h['status'] ?? '') === 'held') {
                    $heldCount++;
                }
            }
            return [
                'currencies' => $totals,
                'holdsHeld' => $heldCount,
                'holdsTotal' => count($holds),
                'wallets' => max(0, count($balances) - (isset($balances['__fees__']) ? 1 : 0)),
                'journalEntries' => count($this->store->journal()),
            ];
        });
    }

    // ---------- helpers ----------

    private function idempotent(string $key, callable $fn): array
    {
        if ($key === '') {
            return $fn();
        }
        $idem = $this->store->read('idem', []);
        if (isset($idem[$key])) {
            return $idem[$key];
        }
        $result = $fn();
        $idem[$key] = $result;
        $this->store->write('idem', $idem);
        return $result;
    }

    private function journal(string $type, string $userId, string $currency, string $amount, string $direction, string $description, array $extra = []): void
    {
        $this->store->appendJournal([
            'id' => 'txn_' . bin2hex(random_bytes(8)),
            'at' => $this->isoNow(),
            'type' => $type,
            'userId' => $userId,
            'currency' => $currency,
            'amount' => $amount,
            'direction' => $direction,
            'description' => $description,
        ] + $extra);
    }

    private function currency(string $code): array
    {
        $code = strtoupper(trim($code));
        if (!isset($this->currencies[$code])) {
            throw new ApiException(422, 'unknown_currency', 'Unsupported currency: ' . $code);
        }
        return $this->currencies[$code];
    }

    private function body(): array
    {
        $raw = file_get_contents('php://input');
        if ($raw === false || trim($raw) === '') {
            return [];
        }
        $data = json_decode($raw, true);
        if (!is_array($data)) {
            throw new InvalidArgumentException('invalid JSON body');
        }
        return $data;
    }

    private function requireField(array $req, string $field): string
    {
        $value = trim((string) ($req[$field] ?? ''));
        if ($value === '') {
            throw new InvalidArgumentException($field . ' is required');
        }
        return $value;
    }

    private function idemKey(): string
    {
        return trim((string) ($_SERVER['HTTP_IDEMPOTENCY_KEY'] ?? ''));
    }

    private function isoNow(): string
    {
        return (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d\TH:i:s.v\Z');
    }

    private function json(int $status, array $payload): void
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode($payload, JSON_UNESCAPED_SLASHES);
    }
}

/** @return array<string, array> */
function load_currencies(string $sharedDir): array
{
    $path = rtrim($sharedDir, '/\\') . DIRECTORY_SEPARATOR . 'currencies.json';
    $raw = file_get_contents($path);
    if ($raw === false) {
        throw new RuntimeException('cannot read currency registry at ' . $path);
    }
    $list = json_decode($raw, true);
    if (!is_array($list)) {
        throw new RuntimeException('invalid currency registry');
    }
    $out = [];
    foreach ($list as $c) {
        $out[$c['code']] = $c;
    }
    return $out;
}
