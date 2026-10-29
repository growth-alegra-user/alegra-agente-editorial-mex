#!/usr/bin/env node
/**
 * Lista las propiedades GA4 visibles para la cuenta de servicio.
 * Se usa una vez por mercado para llenar `ga4PropertyId` en la configuración.
 */

import { createSign } from 'node:crypto';
import { loadEnv, serviceAccountPath } from '../src/auth.ts';
import { readFileSync } from 'node:fs';

const SCOPES = ['https://www.googleapis.com/auth/analytics.readonly'];

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function main(): Promise<void> {
  loadEnv();
  const sa = JSON.parse(readFileSync(serviceAccountPath(), 'utf8')) as {
    client_email: string;
    private_key: string;
    token_uri: string;
  };

  const now = Math.floor(Date.now() / 1000);
  const signingInput = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: SCOPES.join(' '),
      aud: sa.token_uri,
      iat: now,
      exp: now + 3600,
    }),
  )}`;
  const signer = createSign('RSA-SHA256');
  signer.update(signingInput);
  const jwt = `${signingInput}.${b64url(signer.sign(sa.private_key))}`;

  const tokenRes = await fetch(sa.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) throw new Error(`Sin token: ${JSON.stringify(tokenJson).slice(0, 200)}`);

  const res = await fetch('https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  const json = (await res.json()) as {
    accountSummaries?: Array<{
      displayName?: string;
      propertySummaries?: Array<{ property?: string; displayName?: string }>;
    }>;
  };
  if (!res.ok) throw new Error(`Admin API ${res.status}: ${JSON.stringify(json).slice(0, 300)}`);

  let total = 0;
  for (const acc of json.accountSummaries ?? []) {
    console.log(`\nCUENTA: ${acc.displayName}`);
    for (const prop of acc.propertySummaries ?? []) {
      const id = (prop.property ?? '').split('/')[1] ?? '?';
      console.log(`  ${id.padEnd(12)} ${prop.displayName ?? ''}`);
      total += 1;
    }
  }
  console.log(`\nTOTAL PROPIEDADES: ${total}`);
}

main().catch((err) => {
  console.error(`✖ ${(err as Error).message}`);
  process.exit(1);
});
