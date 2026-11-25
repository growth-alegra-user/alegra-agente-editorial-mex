/**
 * Aduana de las prioridades editoriales.
 *
 * El radar puede escribir `config/editorial/prioridades/<mercado>.radar.json`,
 * pero no puede colar un titular como si fuera una norma leída. Aquí se rechaza:
 *   - un `estado: "validada"` sin hechos con artículo (salvo en «mantener», que
 *     no produce afirmaciones nuevas);
 *   - una URL que no pertenece al mercado;
 *   - un tema sin consultas o con una sola palabra suelta.
 */

export type ProblemaPrioridad = { indice: number; id: string; error: string };

const SEMAFOROS = new Set(['rojo', 'amarillo', 'verde']);
const ACCIONES = new Set(['intervenir', 'mantener', 'crear']);
const ESTADOS = new Set(['pendiente', 'parcial', 'validada']);

export function validarPrioridades(items: unknown[], prefijo: string): ProblemaPrioridad[] {
  const problemas: ProblemaPrioridad[] = [];
  const ids = new Set<string>();

  items.forEach((crudo, i) => {
    const p = crudo as Record<string, unknown>;
    const id = typeof p.id === 'string' ? p.id : `(sin id #${i + 1})`;
    const sumar = (error: string): void => {
      problemas.push({ indice: i, id, error });
    };

    if (typeof p.id !== 'string' || !/^[a-z0-9][a-z0-9-]{3,}$/.test(p.id)) {
      sumar('id inválido: usa minúsculas, números y guiones');
    } else if (ids.has(p.id)) {
      sumar('id repetido');
    } else {
      ids.add(p.id);
    }

    if (typeof p.tema !== 'string' || p.tema.trim().length < 8) sumar('tema ausente o demasiado corto');
    if (!SEMAFOROS.has(String(p.semaforo))) sumar(`semaforo inválido: ${String(p.semaforo)}`);
    if (!ACCIONES.has(String(p.accion))) sumar(`accion inválida: ${String(p.accion)}`);

    const consultas = Array.isArray(p.consultas) ? p.consultas : [];
    if (consultas.length === 0) sumar('sin consultas: el tema no se puede emparejar con una corrida');
    for (const c of consultas) {
      if (typeof c !== 'string' || c.trim().length < 8) sumar(`consulta demasiado corta: «${String(c)}»`);
    }

    if (p.accion === 'intervenir') {
      if (typeof p.url !== 'string') sumar('accion intervenir exige url');
      else if (!p.url.startsWith(prefijo)) sumar(`la URL no es del mercado: ${p.url}`);
    }
    if (p.accion === 'crear' && p.url) sumar('accion crear no lleva url: es una pieza nueva');

    const v = (p.validacion ?? {}) as Record<string, unknown>;
    if (!ESTADOS.has(String(v.estado))) sumar(`validacion.estado inválido: ${String(v.estado)}`);
    if (typeof v.motivo !== 'string' || v.motivo.trim().length < 10) sumar('validacion.motivo ausente');

    const hechos = Array.isArray(v.hechos) ? (v.hechos as Array<Record<string, unknown>>) : [];
    if (v.estado === 'validada') {
      if (hechos.length === 0 && p.accion !== 'mantener') sumar('«validada» sin hechos: no puede afirmar nada');
      hechos.forEach((h, j) => {
        if (typeof h.dato !== 'string' || h.dato.trim().length < 15) sumar(`hecho ${j + 1}: falta el dato`);
        if (typeof h.articulo !== 'string' || h.articulo.trim().length < 3) sumar(`hecho ${j + 1}: falta el artículo que lo respalda`);
      });
    }
    if (v.estado === 'pendiente' && hechos.length > 0) {
      sumar('«pendiente» con hechos: o se valida (con artículo) o no se listan hechos');
    }
  });

  return problemas;
}
