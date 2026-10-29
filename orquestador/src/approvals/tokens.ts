/**
 * Tokens de aprobación firmados.
 *
 * Un token dice: «esta URL de este mercado, con esta acción propuesta, caduca
 * tal día». Va firmado con HMAC-SHA256 para que nadie pueda fabricar uno ni
 * cambiar la URL a la que se refiere.
 */

import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';

export type ApprovalPayload = {
  v: 1;
  marketId: string;
  url: string;
  /** Decisión que se está aprobando. */
  action: string;
  /** Epoch en segundos. */
  exp: number;
  /** Identificador corto para poder rastrear la aprobación en el registro. */
  nonce: string;
};

export class TokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TokenError';
  }
}

function b64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function sign(payloadB64: string, secret: string): string {
  return b64url(createHmac('sha256', secret).update(payloadB64).digest());
}

/** Días de validez por defecto: una semana es suficiente para revisar. */
export const DEFAULT_TTL_DAYS = 7;

export function createToken(
  input: { marketId: string; url: string; action: string; ttlDays?: number },
  secret: string,
  now: Date = new Date(),
): string {
  if (!secret || secret.length < 16) {
    throw new TokenError('APP_SECRET debe tener al menos 16 caracteres');
  }
  const ttlDays = input.ttlDays ?? DEFAULT_TTL_DAYS;
  const payload: ApprovalPayload = {
    v: 1,
    marketId: input.marketId,
    url: input.url,
    action: input.action,
    exp: Math.floor(now.getTime() / 1000) + ttlDays * 86_400,
    nonce: randomBytes(6).toString('hex'),
  };
  const payloadB64 = b64url(Buffer.from(JSON.stringify(payload), 'utf8'));
  return `${payloadB64}.${sign(payloadB64, secret)}`;
}

export function verifyToken(token: string, secret: string, now: Date = new Date()): ApprovalPayload {
  const parts = token.split('.');
  if (parts.length !== 2) throw new TokenError('token mal formado');
  const [payloadB64, firma] = parts as [string, string];

  const esperada = Buffer.from(sign(payloadB64, secret));
  const recibida = Buffer.from(firma);
  if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) {
    throw new TokenError('firma inválida');
  }

  let payload: ApprovalPayload;
  try {
    payload = JSON.parse(fromB64url(payloadB64).toString('utf8')) as ApprovalPayload;
  } catch {
    throw new TokenError('contenido ilegible');
  }

  if (payload.v !== 1) throw new TokenError('versión de token desconocida');
  if (typeof payload.url !== 'string' || payload.url === '') throw new TokenError('token sin URL');
  if (Math.floor(now.getTime() / 1000) > payload.exp) throw new TokenError('token caducado');

  return payload;
}

/** Huella corta del token, para el registro sin guardar el token entero. */
export function fingerprint(token: string): string {
  return createHmac('sha256', 'huella').update(token).digest('hex').slice(0, 12);
}
