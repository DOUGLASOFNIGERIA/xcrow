import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const token = readFileSync('deploy/.turso-token', 'utf8').trim();
const url = 'https://xcrow-prod-cyberhawk.aws-us-east-1.turso.io/v2/pipeline';
const body = JSON.stringify({ requests: [
  { type: 'execute', stmt: { sql: 'DELETE FROM xcrow_state', args: [] } },
  { type: 'execute', stmt: { sql: 'DELETE FROM audit_logs', args: [] } },
] });

let lastError;
for (let attempt = 0; attempt < 6; attempt++) {
  try {
    const out = execFileSync('curl.exe', [
      '-sS', '-m', '15', '-X', 'POST',
      '-H', `Authorization: Bearer ${token}`,
      '-H', 'Content-Type: application/json',
      '--data-binary', '@-', url,
    ], { input: body, encoding: 'utf8' });
    console.log(out.trim());
    process.exit(0);
  } catch (e) {
    lastError = e;
  }
}
console.error('turso clear failed:', lastError?.message);
process.exit(1);
