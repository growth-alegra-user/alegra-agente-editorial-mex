"""Lectura autenticada de Rank Math IE México; solo GET, nunca calcula scores."""
from __future__ import annotations

from datetime import datetime, timezone
from html import unescape
import os
import re
from typing import Any

from tools.wordpress_client import AUTH_ENV_VAR, DEFAULT_BASE_URL, WordPressClient, WordPressClientError

SOURCE = 'rankmath/v1/links/posts'
SCORE_FIELD = 'seo_score'
ENDPOINT = f'{DEFAULT_BASE_URL}/wp-json/{SOURCE}'
UNAVAILABLE = 'no disponible'


class RankMathReaderError(WordPressClientError):
    """Error local seguro, sin respuestas ni cabeceras externas."""


class _ReadOnlyTransport(WordPressClient):
    @property
    def _api_url(self):
        return f'{self.base_url}/wp-json'

    def _request(self, method, path, **kwargs):
        if method != 'GET' or not (path == SOURCE or re.fullmatch(r'wp/v2/posts/[1-9][0-9]*', path)):
            raise RankMathReaderError('Operación fuera del contrato de solo lectura.')
        return super()._request(method, path, **kwargs)


def unavailable_result(post_id, *, reason, queried_at=None):
    return {'endpoint': ENDPOINT, 'post_id': post_id, 'queried_at': queried_at,
            'seo_score': UNAVAILABLE, 'focus_keyword': None, 'is_noindex': None,
            'reason': reason, 'queries': []}


def publish_score_ready(score, target=76):
    """Requisito necesario, nunca autorización para publicar."""
    return type(score) is int and 0 <= score <= 100 and score > 75 and score >= target


class RankMathReader:
    """Solo expone read(); reutiliza autenticación, TLS y timeout del cliente WP.

    Un título es una pista de búsqueda, nunca un identificador. Sin pista obtiene
    el título mediante GET del ID objetivo. Si la búsqueda no lo encuentra,
    recorre la colección sin búsqueda. Cada fase tiene un límite de páginas.
    """
    def __init__(self, *, endpoint=SOURCE, score_field=SCORE_FIELD, per_page=100,
                 max_pages=100, session=None):
        if endpoint != SOURCE or score_field != SCORE_FIELD:
            raise RankMathReaderError('Fuente Rank Math no permitida.')
        if (type(per_page) is not int or not 1 <= per_page <= 100
                or type(max_pages) is not int or not 1 <= max_pages <= 1000):
            raise RankMathReaderError('Límite de paginación inválido.')
        self.per_page, self.max_pages = per_page, max_pages
        self._transport = _ReadOnlyTransport(session=session)

    @staticmethod
    def _id_matches(value, post_id):
        return ((type(value) is int and value == post_id)
                or (isinstance(value, str) and value.isascii() and value.isdecimal()
                    and int(value) == post_id))

    def read(self, post_id: int, *, search: str | None = None) -> dict[str, Any]:
        if type(post_id) is not int or post_id <= 0:
            raise RankMathReaderError('Post ID objetivo inválido.')
        if search is not None and not isinstance(search, str):
            raise RankMathReaderError('Pista de búsqueda inválida.')
        result = unavailable_result(post_id, reason='not_found',
                                    queried_at=datetime.now(timezone.utc).isoformat())
        credential = os.environ.get(AUTH_ENV_VAR)
        def clean_text(value):
            return (isinstance(value, str) and (not credential or credential not in value))
        def get(path, params):
            result['queries'].append({
                'endpoint': f'{DEFAULT_BASE_URL}/wp-json/{path}', 'post_id': post_id,
                'queried_at': datetime.now(timezone.utc).isoformat(),
                'page': params.get('page'), 'search_used': bool(params.get('search')),
            })
            return self._transport._request('GET', path, params=params)
        try:
            if search is None:
                try:
                    post = get(f'wp/v2/posts/{post_id}', {'context': 'edit'})
                    if self._id_matches(post.get('id'), post_id):
                        title = post.get('title', {})
                        candidate = (title.get('raw') or title.get('rendered')) if isinstance(title, dict) else None
                        if clean_text(candidate):
                            search = unescape(re.sub(r'<[^>]+>', '', candidate)).strip()
                except WordPressClientError:
                    # La colección Rank Math puede ser legible aunque falle el GET del post.
                    pass
            if search and not clean_text(search):
                result['reason'] = 'unsafe_search'
                return result
            phases = [search, None] if search else [None]
            limited = False
            for hint in phases:
                previous = None
                for page in range(1, self.max_pages + 1):
                    params = {'post_id': post_id, 'page': page, 'per_page': self.per_page}
                    if hint:
                        params['search'] = hint
                    data = get(SOURCE, params)
                    rows = data.get('posts')
                    if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
                        result['reason'] = 'invalid_response'
                        return result
                    matches = [row for row in rows if self._id_matches(row.get('post_id'), post_id)]
                    if len(matches) > 1:
                        result['reason'] = 'ambiguous_match'
                        return result
                    if matches:
                        row = matches[0]
                        score = row.get(SCORE_FIELD)
                        result['seo_score'] = score if type(score) is int and 0 <= score <= 100 else UNAVAILABLE
                        keyword = row.get('focus_keyword')
                        result['focus_keyword'] = keyword if clean_text(keyword) else None
                        noindex = row.get('is_noindex')
                        result['is_noindex'] = noindex if type(noindex) is bool else None
                        result['reason'] = 'matched' if result['seo_score'] != UNAVAILABLE else 'invalid_score'
                        return result
                    if not rows:
                        break
                    signature = tuple(str(row.get('post_id')) for row in rows)
                    if signature == previous:
                        limited = True  # El servidor ignora page: no generar un bucle.
                        break
                    previous = signature
                    pages = data.get('pages')
                    if type(pages) is int and pages >= 0:
                        if page >= pages:
                            break
                    elif len(rows) < self.per_page:
                        break
                    if page == self.max_pages:
                        limited = True
            result['reason'] = 'pagination_limit' if limited else 'not_found'
        except Exception:
            # No propagar mensajes ni chained tracebacks que puedan contener auth.
            result['reason'] = 'read_failed'
        return result

    def read_many(self, post_ids):
        """Enriquece un inventario con una sola colección paginada, sin leer cuerpos.

        La disponibilidad SEO es opcional; complete=False identifica lectura
        parcial o fallida y no convierte los resultados pendientes en ausencia.
        """
        targets = set(post_ids)
        if any(type(post_id) is not int or post_id <= 0 for post_id in targets):
            raise RankMathReaderError('IDs de inventario inválidos.')
        stamp = datetime.now(timezone.utc).isoformat()
        results = {post_id: unavailable_result(post_id, reason='not_found', queried_at=stamp)
                   for post_id in targets}
        output = {'complete': not targets, 'results': results, 'queries': [], 'reason': 'complete'}
        if not targets:
            return output
        seen, previous = set(), None
        credential = os.environ.get(AUTH_ENV_VAR)
        try:
            for page in range(1, self.max_pages + 1):
                output['queries'].append({'endpoint': ENDPOINT, 'page': page,
                                          'queried_at': datetime.now(timezone.utc).isoformat()})
                data = self._transport._request('GET', SOURCE,
                    params={'page': page, 'per_page': self.per_page})
                rows = data.get('posts')
                if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
                    output['reason'] = 'invalid_response'
                    break
                for row in rows:
                    raw_id = row.get('post_id')
                    post_id = raw_id if type(raw_id) is int else (
                        int(raw_id) if isinstance(raw_id, str) and raw_id.isascii() and raw_id.isdecimal() else None)
                    if post_id not in targets:
                        continue
                    result = results[post_id]
                    if post_id in seen:
                        result.update(seo_score=UNAVAILABLE, focus_keyword=None, is_noindex=None,
                                      reason='ambiguous_match')
                        continue
                    seen.add(post_id)
                    score = row.get(SCORE_FIELD)
                    keyword = row.get('focus_keyword')
                    result['seo_score'] = score if type(score) is int and 0 <= score <= 100 else UNAVAILABLE
                    result['focus_keyword'] = keyword if isinstance(keyword, str) and (
                        not credential or credential not in keyword) else None
                    result['is_noindex'] = row.get('is_noindex') if type(row.get('is_noindex')) is bool else None
                    result['reason'] = 'matched' if result['seo_score'] != UNAVAILABLE else 'invalid_score'
                signature = tuple(str(row.get('post_id')) for row in rows)
                pages = data.get('pages')
                if not rows or (type(pages) is int and page >= pages) or (
                        type(pages) is not int and len(rows) < self.per_page):
                    output['complete'] = True
                    break
                if signature == previous:
                    output['reason'] = 'pagination_limit'
                    break
                previous = signature
            else:
                output['reason'] = 'pagination_limit'
        except Exception:
            output['reason'] = 'read_failed'
        if not output['complete']:
            for post_id in targets - seen:
                results[post_id]['reason'] = output['reason']
        return output
