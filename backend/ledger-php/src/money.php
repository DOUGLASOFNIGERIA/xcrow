<?php

declare(strict_types=1);

/**
 * Exact decimal money helpers built on bcmath. All amounts are decimal
 * strings at the currency's precision; no floats ever touch the ledger.
 */

function money_normalize(string $amount, int $decimals): string
{
    $amount = trim($amount);
    if ($amount === '' || !preg_match('/^\d+(\.\d+)?$/', $amount)) {
        throw new InvalidArgumentException('invalid amount');
    }
    $parts = explode('.', $amount, 2);
    $whole = ltrim($parts[0], '0');
    if ($whole === '') {
        $whole = '0';
    }
    $frac = $parts[1] ?? '';
    if (strlen($frac) > $decimals) {
        $extra = substr($frac, $decimals);
        if (trim($extra, '0') !== '') {
            throw new InvalidArgumentException('maximum ' . $decimals . ' decimal places for this currency');
        }
        $frac = substr($frac, 0, $decimals);
    }
    $frac = str_pad($frac, $decimals, '0');
    $out = $decimals > 0 ? $whole . '.' . $frac : $whole;
    if (bccomp($out, '0', $decimals) <= 0) {
        throw new InvalidArgumentException('amount must be greater than zero');
    }
    return $out;
}

function money_add(string $a, string $b, int $scale): string
{
    return bcadd($a, $b, $scale);
}

function money_sub(string $a, string $b, int $scale): string
{
    return bcsub($a, $b, $scale);
}

function money_cmp(string $a, string $b, int $scale): int
{
    return bccomp($a, $b, $scale);
}

function money_zero(int $scale): string
{
    return $scale > 0 ? '0.' . str_repeat('0', $scale) : '0';
}

/** Platform fee = floor(amount * bps / 10000) at currency precision. */
function money_fee(string $amount, int $bps, int $scale): string
{
    if ($bps <= 0) {
        return money_zero($scale);
    }
    $raw = bcmul($amount, (string) $bps, $scale + 6);
    return bcdiv($raw, '10000', $scale);
}
