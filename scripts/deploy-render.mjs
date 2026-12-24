import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const key = readFileSync(`${process.env.LOCALAPPDATA}/Temp/opencode/render-key.txt`, 'utf8').trim();
const tursoToken = readFileSync('deploy/.turso-token', 'utf8').trim();
const crypto = await import('node:crypto');
const jwtSecret = crypto.randomBytes(32).toString('hex');
const internalKey = crypto.randomBytes(24).toString('hex');

const payload = {
  type: 'web_service',
  name: 'xcrow',
  ownerId: 'tea-dca97gdg1s2s73avi8kg',
  repo: 'https://github.com/DOUGLASOFNIGERIA/xcrow',
  branch: 'main',
  serviceDetails: {
    runtime: 'docker',
    envSpecificDetails: {
      dockerfilePath: './Dockerfile',
      dockerContext: '.',
    },
    healthCheckPath: '/api/health',
    plan: 'free',
  },
  autoDeploy: 'yes',
  envVars: [
    { key: 'XCROW_INTERNAL_KEY', value: internalKey },
    { key: 'XCROW_JWT_SECRET', value: jwtSecret },
    { key: 'XCROW_ADMIN_EMAIL', value: 'admin@xcrow.dev' },
    { key: 'TURSO_DATABASE_URL', value: 'libsql://xcrow-prod-cyberhawk.aws-us-east-1.turso.io' },
    { key: 'TURSO_AUTH_TOKEN', value: tursoToken },
  ],
};

let out;
for (let attempt = 0; attempt < 8; attempt++) {
  try {
    out = execFileSync('curl.exe', [
      '-sS', '-m', '30', '-X', 'POST',
      '-H', `Authorization: Bearer ${key}`,
      '-H', 'Content-Type: application/json',
      '--data-binary', '@-',
      'https://api.render.com/v1/services',
    ], { input: JSON.stringify(payload), encoding: 'utf8' });
    break;
  } catch (e) {
    if (attempt === 7) throw e;
  }
}
const json = JSON.parse(out);
if (json.id) {
  writeFileSync(`${process.env.LOCALAPPDATA}/Temp/opencode/render-service.json`, JSON.stringify(json, null, 2));
  console.log('created', json.id, json.name, json.service?.dashboardUrl || json.dashboardUrl);
  console.log('serviceUrl', json.service?.serviceDetails?.url || json.serviceDetails?.url || '(pending)');
} else {
  console.log('API response:', out);
}
