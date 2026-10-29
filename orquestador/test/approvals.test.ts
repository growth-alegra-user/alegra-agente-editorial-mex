import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createToken, verifyToken, TokenError, fingerprint } from '../src/approvals/tokens.ts';
import { approvalLink } from '../src/approvals/links.ts';
import { recordApproval, currentState, decisionFor, readApprovals, pendingToken } from '../src/approvals/store.ts';
import { createApprovalServer } from '../src/approvals/server.ts';

const SECRET = 'secreto-de-prueba-con-largo-suficiente';
const base = { marketId: 'mx', url: 'https://blog.alegra.com/mexico/x/', action: 'INTERVENIR' };

test('un token válido se verifica y conserva la URL', () => {
  const t = createToken(base, SECRET);
  const p = verifyToken(t, SECRET);
  assert.equal(p.url, base.url);
  assert.equal(p.marketId, 'mx');
  assert.ok(p.nonce.length >= 8);
});

test('un token alterado no pasa', () => {
  const t = createToken(base, SECRET);
  const [payload, firma] = t.split('.');
  const otroPayload = Buffer.from(
    JSON.stringify({ ...JSON.parse(Buffer.from(payload!, 'base64url').toString()), url: 'https://malicioso.example/' }),
  ).toString('base64url');
  assert.throws(() => verifyToken(`${otroPayload}.${firma}`, SECRET), TokenError);
});

test('un token caducado se rechaza', () => {
  const ayer = new Date(Date.now() - 8 * 86_400_000);
  const t = createToken({ ...base, ttlDays: 1 }, SECRET, ayer);
  assert.throws(() => verifyToken(t, SECRET), /caducado/);
});

test('no se firma con un secreto débil', () => {
  assert.throws(() => createToken(base, 'corto'), /al menos 16/);
});

test('un token con firma de otro secreto no pasa', () => {
  const t = createToken(base, SECRET);
  assert.throws(() => verifyToken(t, 'otro-secreto-distinto-largo'), /firma inválida/);
});

test('la huella no expone el token', () => {
  const t = createToken(base, SECRET);
  const f = fingerprint(t);
  assert.equal(f.length, 12);
  assert.ok(!t.includes(f));
});

test('el registro conserva la historia y la última decisión manda', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aprob-'));
  const path = join(dir, 'log.jsonl');
  const ev = {
    at: new Date().toISOString(),
    nonce: 'abc123',
    fingerprint: 'x',
    marketId: 'mx',
    url: base.url,
    action: 'INTERVENIR',
    decision: 'APROBAR' as const,
    actor: 'prueba',
  };

  recordApproval(path, ev);
  recordApproval(path, { ...ev, decision: 'DESCARTAR', at: new Date().toISOString() });

  assert.equal(readApprovals(path).length, 2, 'nunca se sobrescribe: quedan las dos');
  assert.equal(currentState(path).get('abc123')?.decision, 'DESCARTAR');
  assert.equal(decisionFor(path, 'abc123')?.decision, 'DESCARTAR');
  assert.equal(decisionFor(path, 'no-existe'), undefined);

  rmSync(dir, { recursive: true, force: true });
});

test('el servidor: página, aprobación y estado posterior', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'aprob-srv-'));
  const logPath = join(dir, 'log.jsonl');
  const app = createApprovalServer({ secret: SECRET, logPath, pendingPath: join(dir, 'pend.jsonl'), port: 0, defaultActor: 'fernanda' });
  const port = await app.listen();

  try {
    const token = createToken(base, SECRET);
    const nonce = verifyToken(token, SECRET).nonce;
    const href = `http://127.0.0.1:${port}/a/${nonce}?token=${encodeURIComponent(token)}`;

    // 1. La página muestra la URL y los dos botones.
    const g = await fetch(href);
    assert.equal(g.status, 200);
    const html = await g.text();
    assert.ok(html.includes(base.url));
    assert.ok(html.includes('Aprobar'));
    assert.ok(html.includes('Descartar'));

    // 2. Aprobar registra la decisión.
    const post = await fetch(`http://127.0.0.1:${port}/a/${nonce}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ t: token, decision: 'APROBAR' }).toString(),
    });
    assert.equal(post.status, 200);
    assert.match(await post.text(), /Aprobado/);
    assert.equal(decisionFor(logPath, nonce)?.decision, 'APROBAR');
    assert.equal(decisionFor(logPath, nonce)?.actor, 'fernanda');

    // 3. Al volver a abrir, ya no ofrece botones: la decisión existe.
    const g2 = await fetch(href);
    const html2 = await g2.text();
    assert.ok(html2.includes('ya tiene una decisión registrada'));

    // 4. Un token inválido no abre nada.
    const bad = await fetch(`http://127.0.0.1:${port}/a/${nonce}?token=invalido`);
    assert.equal(bad.status, 401);
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('el servidor no acepta un nonce que no corresponde al token', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'aprob-srv2-'));
  const app = createApprovalServer({
    secret: SECRET,
    logPath: join(dir, 'log.jsonl'),
    pendingPath: join(dir, 'pend.jsonl'),
    port: 0,
  });
  const port = await app.listen();
  try {
    const token = createToken(base, SECRET);
    const res = await fetch(`http://127.0.0.1:${port}/a/000000000000?token=${encodeURIComponent(token)}`);
    assert.equal(res.status, 400);
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('el enlace del canal es corto y no lleva el token', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'aprob-link-'));
  const pendingPath = join(dir, 'pend.jsonl');
  const app = createApprovalServer({
    secret: SECRET,
    logPath: join(dir, 'log.jsonl'),
    pendingPath,
    port: 0,
  });
  const port = await app.listen();
  try {
    const link = approvalLink('http://127.0.0.1:' + port, SECRET, base, pendingPath);

    // Corto: /a/<nonce>, sin query ni token.
    assert.match(link.url, /\/a\/[a-f0-9]{12}$/);
    assert.ok(!link.url.includes('token'));

    // El token quedó guardado en el servidor y se puede resolver.
    const guardado = pendingToken(pendingPath, link.nonce);
    assert.ok(guardado && guardado.length > 20);
    assert.equal(verifyToken(guardado!, SECRET).url, base.url);

    // Y la página abre solo con el nonce.
    const g = await fetch(link.url);
    assert.equal(g.status, 200);
    assert.ok((await g.text()).includes(base.url));
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
