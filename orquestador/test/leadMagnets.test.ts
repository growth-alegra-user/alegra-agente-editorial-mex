import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bloqueAviso, compatibleConMercado, decidirLeadMagnet, type Herramienta } from '../src/jobs/leadMagnets.ts';

const tool = (p: Partial<Herramienta> = {}): Herramienta => ({
  id: 'facturador-pa',
  title: 'Facturador gratuito DGI',
  publicUrl: 'https://blog.alegra.com/panama/facturador-gratuito-dgi/',
  program: 'IE',
  market: 'pa',
  type: 'calculadora',
  status: 'publish',
  targetIcp: 'empresario',
  primaryIntent: 'facturar',
  topics: ['factura electronica panama', 'cufe'],
  applicableCountries: ['pa'],
  description: 'Emite facturas electrónicas válidas para la DGI',
  inputs: ['datos del cliente'],
  outputs: ['factura'],
  lastVerifiedAt: '2026-11-01',
  ...p,
});

test('reutiliza una herramienta publicada del mismo mercado', () => {
  const d = decidirLeadMagnet({ catalogo: [tool()], market: 'pa', intencion: 'facturar', keyword: 'cufe factura electronica' });
  assert.equal(d.estado, 'EXISTING_LEAD_MAGNET_REUSE');
  assert.equal(d.reutilizacion?.publicUrl.includes('panama'), true);
});

test('no reutiliza una calculadora fiscal de otro país', () => {
  assert.equal(compatibleConMercado(tool(), 'mx'), false);
  const d = decidirLeadMagnet({ catalogo: [tool()], market: 'mx', intencion: 'facturar', keyword: 'factura electronica' });
  assert.notEqual(d.estado, 'EXISTING_LEAD_MAGNET_REUSE');
});

test('sí permite una herramienta regional realmente neutral', () => {
  const neutral = tool({ id: 'calc-vacaciones', market: 'co', type: 'checklist', applicableCountries: ['*'], title: 'Checklist de vacaciones', topics: ['vacaciones'] });
  assert.equal(compatibleConMercado(neutral, 'mx'), true);
  const d = decidirLeadMagnet({ catalogo: [neutral], market: 'mx', intencion: 'vacaciones', keyword: 'vacaciones' });
  assert.equal(d.estado, 'EXISTING_LEAD_MAGNET_REUSE');
});

test('una URL vacía o no publicada no se inserta', () => {
  assert.equal(compatibleConMercado(tool({ publicUrl: '' }), 'pa'), false);
  assert.equal(compatibleConMercado(tool({ status: 'draft' }), 'pa'), false);
  const d = decidirLeadMagnet({ catalogo: [tool({ status: 'draft' })], market: 'pa', intencion: 'facturar', keyword: 'cufe' });
  assert.equal(d.estado, 'NEW_LEAD_MAGNET_RECOMMENDATION');
});

test('SAD nunca se reutiliza en IE', () => {
  assert.equal(compatibleConMercado(tool({ program: 'SAD' }), 'pa'), false);
});

test('ICP contador no se reutiliza para empresario', () => {
  assert.equal(compatibleConMercado(tool({ targetIcp: 'contador' }), 'pa'), false);
});

test('evita recomendaciones duplicadas por mercado e intención', () => {
  const d = decidirLeadMagnet({
    catalogo: [],
    market: 've',
    intencion: 'declaracion de islr',
    keyword: 'declaracion de islr',
    recomendacionesPrevias: [{ market: 've', tipo: 'checklist', intencion: 'declaracion de islr' }],
  });
  assert.equal(d.estado, 'NO_LEAD_MAGNET_NEEDED');
});

test('recomienda una nueva cuando hay brecha real y explica cómo construirla', () => {
  const d = decidirLeadMagnet({ catalogo: [], market: 've', intencion: 'declaracion de islr', keyword: 'calendario de declaracion de islr' });
  assert.equal(d.estado, 'NEW_LEAD_MAGNET_RECOMMENDATION');
  assert.equal(d.recomendacion?.type, 'calendario');
  assert.match(d.recomendacion?.productionNotesForClaude ?? '', /producción manual/);
  assert.equal(d.recomendacion?.proposedCta.length > 0, true);
});

test('no fuerza herramienta en un tema que no la necesita', () => {
  const d = decidirLeadMagnet({ catalogo: [], market: 'mx', intencion: 'que es un crm', keyword: 'que es un crm', intencionAccionable: false });
  assert.equal(d.estado, 'NO_LEAD_MAGNET_NEEDED');
});

test('una recomendación pendiente no se anuncia como herramienta creada', () => {
  const d = decidirLeadMagnet({ catalogo: [], market: 've', intencion: 'x', keyword: 'calendario fiscal' });
  const aviso = bloqueAviso(d);
  assert.match(aviso, /pendiente de producción manual/);
  assert.equal(aviso.includes('http'), false);
});

test('si el artículo ya trae herramienta, no se recomienda otra', () => {
  const d = decidirLeadMagnet({ catalogo: [], market: 'pa', intencion: 'validar factura', keyword: 'validar factura electronica', yaTieneHerramienta: true });
  assert.equal(d.estado, 'NO_LEAD_MAGNET_NEEDED');
  assert.match(d.motivo, /activo interactivo/);
});

test('el aviso de reutilización lleva la URL verificada', () => {
  const d = decidirLeadMagnet({ catalogo: [tool()], market: 'pa', intencion: 'facturar', keyword: 'cufe factura electronica' });
  const aviso = bloqueAviso(d);
  assert.match(aviso, /https:\/\/blog\.alegra\.com\/panama/);
});

test('un catálogo sin configurar no se interpreta como «no hay herramientas»', () => {
  const d = decidirLeadMagnet({ catalogo: [], market: 'pa', intencion: 'validar', keyword: 'validar factura', catalogoEstado: 'NOT_CONFIGURED' });
  assert.equal(d.estado, 'NEEDS_DATA');
  assert.match(d.motivo, /no está configurado/);
});

test('un catálogo inaccesible tampoco decide', () => {
  const d = decidirLeadMagnet({ catalogo: [], market: 've', intencion: 'islr', keyword: 'calendario islr', catalogoEstado: 'UNAVAILABLE' });
  assert.equal(d.estado, 'NEEDS_DATA');
});

test('catálogo vacío verificado sí permite recomendar o descartar', () => {
  const r = decidirLeadMagnet({ catalogo: [], market: 've', intencion: 'islr', keyword: 'calendario islr', catalogoEstado: 'EMPTY_VERIFIED' });
  assert.equal(r.estado, 'NEW_LEAD_MAGNET_RECOMMENDATION');
  const n = decidirLeadMagnet({ catalogo: [], market: 've', intencion: 'que es islr', keyword: 'que es islr', catalogoEstado: 'EMPTY_VERIFIED', intencionAccionable: false });
  assert.equal(n.estado, 'NO_LEAD_MAGNET_NEEDED');
});
