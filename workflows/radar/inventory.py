"""Snapshot normalizado IE México; metadata y Rank Math, exclusivamente lectura."""
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from html import unescape
import re
from urllib.parse import urlsplit

from tools.rankmath_reader import RankMathReader, unavailable_result
from tools.wordpress_client import DEFAULT_BASE_URL, INVENTORY_STATUSES, WordPressInventoryClient


class InventoryError(RuntimeError):
    pass


def parse_date(value):
    if not isinstance(value, str) or not value:
        raise InventoryError('Fecha de inventario no verificable.')
    date = datetime.fromisoformat(value.replace('Z', '+00:00'))
    return date.replace(tzinfo=timezone.utc) if date.tzinfo is None else date.astimezone(timezone.utc)


def plain_text(value):
    if isinstance(value, dict):
        value = value.get('raw') if isinstance(value.get('raw'), str) else value.get('rendered')
    if not isinstance(value, str):
        raise InventoryError('Texto de inventario no verificable.')
    return unescape(re.sub(r'<[^>]*>', '', value)).strip()


@dataclass(frozen=True)
class InventoryPost:
    post_id: int
    title: str
    slug: str
    status: str
    canonical_url: str  # link REST; no afirma inspección del <head>.
    primary_keyword: str | None
    seo_score: int | str
    modified_at: str
    content_type: str
    categories: list[int]
    tags: list[int]
    published_at: str | None
    featured_media: int
    excerpt: str
    focus_keyword: str | None
    is_noindex: bool | None
    seo_evidence: dict


def normalize_post(row, seo):
    post_id = row.get('id')
    if type(post_id) is not int or post_id <= 0 or row.get('status') not in INVENTORY_STATUSES:
        raise InventoryError('ID o estado de inventario inválido.')
    if row.get('type') != 'post' or not isinstance(row.get('slug'), str):
        raise InventoryError('Tipo o slug de inventario inválido.')
    url = row.get('link')
    parsed = urlsplit(url) if isinstance(url, str) else None
    if (not parsed or parsed.scheme != 'https' or parsed.hostname != 'blog.alegra.com'
            or not parsed.path.startswith('/mexico/') or parsed.username or parsed.password):
        raise InventoryError('Inventario fuera del mercado México.')
    taxonomies = {}
    for key in ('categories', 'tags'):
        value = row.get(key)
        if not isinstance(value, list) or any(type(item) is not int or item <= 0 for item in value):
            raise InventoryError('Taxonomías no verificables.')
        taxonomies[key] = value
    medium = row.get('featured_media')
    if type(medium) is not int or medium < 0:
        raise InventoryError('Imagen destacada no verificable.')
    if type(seo.get('post_id')) is not int or seo['post_id'] != post_id:
        seo = unavailable_result(post_id, reason='resource_mismatch')
    score = seo.get('seo_score')
    score = score if type(score) is int and 0 <= score <= 100 else 'no disponible'
    keyword = seo.get('focus_keyword')
    keyword = keyword.strip() if isinstance(keyword, str) and keyword.strip() else None
    primary = (keyword.split(',')[0].strip() or None) if keyword else None
    noindex = seo.get('is_noindex') if type(seo.get('is_noindex')) is bool else None
    return InventoryPost(post_id=post_id, title=plain_text(row.get('title')), slug=row['slug'],
        status=row['status'], canonical_url=url, primary_keyword=primary, seo_score=score,
        modified_at=parse_date(row.get('modified_gmt')).isoformat(), content_type=row['type'],
        categories=taxonomies['categories'], tags=taxonomies['tags'],
        published_at=(parse_date(row['date_gmt']).isoformat() if row.get('date_gmt') else None), featured_media=medium,
        excerpt=plain_text(row.get('excerpt')), focus_keyword=keyword, is_noindex=noindex,
        seo_evidence={key: seo.get(key) for key in ('endpoint', 'post_id', 'queried_at', 'reason')})


class InventoryCollector:
    def __init__(self, *, client_factory=WordPressInventoryClient, rank_reader_factory=RankMathReader,
                 per_page=100, max_pages=1000, rank_config=None):
        self.client_factory, self.rank_reader_factory = client_factory, rank_reader_factory
        self.per_page, self.max_pages = per_page, max_pages
        self.rank_config = rank_config or {}

    def collect(self):
        stamp = datetime.now(timezone.utc).isoformat()
        snapshot = {'version': 1, 'market': 'mexico', 'complete': False,
                    'captured_at': stamp, 'completed_at': None, 'body_downloaded': False,
                    'counts_by_status': {status: None for status in INVENTORY_STATUSES},
                    'posts': [], 'queries': [], 'rank_math_complete': False,
                    'rank_math_reason': 'not_queried', 'publish_blocked': True}
        try:
            client = self.client_factory()
            if client.base_url != DEFAULT_BASE_URL:
                raise InventoryError('Entorno WordPress incorrecto.')
            raw, seen = [], set()
            for status in INVENTORY_STATUSES:
                page_set = client.list_posts(status, per_page=self.per_page, max_pages=self.max_pages)
                if page_set['total'] != len(page_set['posts']) or any(row.get('status') != status for row in page_set['posts']):
                    raise InventoryError('Colección incompleta o estado incorrecto.')
                snapshot['queries'].extend(page_set['queries'])
                snapshot['counts_by_status'][status] = page_set['total']
                for row in page_set['posts']:
                    if row.get('id') in seen:
                        raise InventoryError('Post presente en múltiples estados; repetir snapshot.')
                    seen.add(row.get('id'))
                    raw.append(row)
            try:
                enriched = self.rank_reader_factory(**self.rank_config).read_many(seen)
            except Exception:
                enriched = {'complete': False, 'results': {}, 'reason': 'read_failed', 'queries': []}
            snapshot['rank_math_complete'] = enriched['complete']
            snapshot['rank_math_reason'] = enriched['reason']
            snapshot['rank_math_queries'] = enriched['queries']
            for row in raw:
                seo = enriched['results'].get(row['id'], unavailable_result(row['id'], reason='read_failed'))
                snapshot['posts'].append(asdict(normalize_post(row, seo)))
            snapshot['complete'] = True
            snapshot['completed_at'] = datetime.now(timezone.utc).isoformat()
            snapshot['reason'] = 'complete'
        except Exception:
            # No devolver mensajes ni payloads privados del transporte; descartar parciales.
            snapshot.update(complete=False, reason='inventory_failed', posts=[],
                            counts_by_status={status: None for status in INVENTORY_STATUSES})
        return snapshot
