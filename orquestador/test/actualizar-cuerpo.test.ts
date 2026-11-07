import { test } from 'node:test';
import assert from 'node:assert/strict';

import { cuerpoSoloContenido } from '../src/drafts/actualizarCuerpo.ts';

test('al actualizar el cuerpo solo viaja content', () => {
  const cuerpo = cuerpoSoloContenido('<p>hola</p>');
  assert.deepEqual(Object.keys(cuerpo), ['content']);
  assert.equal(cuerpo.content, '<p>hola</p>');
});

test('no viajan titulo, slug, extracto ni meta', () => {
  const cuerpo = cuerpoSoloContenido('<p>hola</p>');
  for (const prohibido of ['title', 'slug', 'excerpt', 'meta', 'status']) {
    assert.equal(prohibido in cuerpo, false, `${prohibido} no debe enviarse`);
  }
});
