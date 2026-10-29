/**
 * Construye el enlace de aprobación que viaja al canal.
 *
 * El token firmado se guarda en el servidor; la URL solo lleva el `nonce`. Así
 * el enlace cabe en un mensaje de Chat, se puede teclear a mano y la firma no
 * viaja por el canal ni queda en el historial del navegador.
 */

import { createToken, verifyToken } from './tokens.ts';
import { registerPending } from './store.ts';

export type ApprovalLink = {
  url: string;
  nonce: string;
  expiresAt: string;
};

export function approvalLink(
  baseUrl: string,
  secret: string,
  input: { marketId: string; url: string; action: string; ttlDays?: number },
  pendingPath: string,
  extras: { plan?: string[]; invariants?: string[]; draftSlug?: string } = {},
  now: Date = new Date(),
): ApprovalLink {
  const token = createToken(input, secret, now);
  const payload = verifyToken(token, secret, now);

  registerPending(pendingPath, {
    at: now.toISOString(),
    nonce: payload.nonce,
    token,
    marketId: payload.marketId,
    url: payload.url,
    action: payload.action,
    ...(extras.plan ? { plan: extras.plan } : {}),
    ...(extras.invariants ? { invariants: extras.invariants } : {}),
    ...(extras.draftSlug ? { draftSlug: extras.draftSlug } : {}),
  });

  const root = baseUrl.replace(/\/+$/, '');
  return {
    url: `${root}/a/${payload.nonce}`,
    nonce: payload.nonce,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
  };
}
