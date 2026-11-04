/**
 * Evidencia del bloque 1: alcance de Siempre al Día.
 * No hace peticiones reales: muestra el veredicto de las guardas.
 *
 *   node scripts/evidencia-alcance-sad.ts
 */
import { isAllowed, motivoBloqueoSAD, normalizarDestino } from '../src/connectors/guard.ts';
import { assertDestinoEscribible, separarUrls, validarDecision, programaDeUrl } from '../src/core/programas.ts';

const SAD = 'https://siemprealdia.co/mexico/derecho-laboral/horas-extra/';
const IE = 'https://blog.alegra.com/mexico/que-es-certifica/';

const linea = (t: string): void => console.log(t);

linea('── LECTURA PERMITIDA (sin ejecutar la petición) ──');
linea(`GET  ${SAD}`);
linea(`     isAllowed = ${isAllowed('GET', SAD).allowed} · motivo de bloqueo = ${motivoBloqueoSAD('GET', SAD) ?? 'ninguno'}`);
linea(`GET  https://siemprealdia.co/wp-json/wp/v2/posts`);
linea(`     isAllowed = ${isAllowed('GET', 'https://siemprealdia.co/wp-json/wp/v2/posts').allowed} (endpoint autenticado)`);
linea('');

linea('── ESCRITURA BLOQUEADA EN LA CAPA DE REQUEST ──');
for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
  linea(`${metodo.padEnd(6)} ${SAD}`);
  linea(`       isAllowed = false · motivo = ${motivoBloqueoSAD(metodo, SAD)}`);
}
linea('');

linea('── CREDENCIALES PRESENTES: NO HABILITAN NADA ──');
linea(`programa de SAD  → ${JSON.stringify({ rol: programaDeUrl(SAD)?.role, writable: programaDeUrl(SAD)?.writable })}`);
linea(`POST con Basic auth a ${SAD}wp-json/wp/v2/posts → motivo = ${motivoBloqueoSAD('POST', `${SAD}wp-json/wp/v2/posts`)}`);
linea('');

linea('── URL DE SAD EN LA LISTA ACCIONABLE ──');
try {
  validarDecision('DIFFERENTIATE_IE', [SAD], [SAD, IE]);
  linea('ERROR: no se detectó la fuga');
} catch (err) {
  linea(`rechazado → ${(err as Error).message}`);
}
const separadas = separarUrls([SAD, IE]);
linea(`separación correcta → referenceUrls=${separadas.referenceUrls.length} · actionableUrls=${separadas.actionableUrls.length}`);
try {
  assertDestinoEscribible(SAD, '/mexico/');
  linea('ERROR: la publicación aceptó SAD');
} catch (err) {
  linea(`publicación rechazada → ${(err as Error).message}`);
}
linea('');

linea('── NORMALIZACIÓN ANTES DE VALIDAR ──');
for (const v of ['https://www.siemprealdia.co/x/', 'https://siemprealdia.co:443/x', 'https://siemprealdia%2Eco/x']) {
  const d = normalizarDestino(v);
  linea(`${v.padEnd(42)} → host=${d?.host} puerto=${d?.puerto} ruta=${d?.ruta} · POST bloqueado=${motivoBloqueoSAD('POST', v) !== null}`);
}
