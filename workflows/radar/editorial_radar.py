"""Radar base: señales revisables y recomendaciones, sin scraping ni escritura CMS."""
from datetime import datetime, timezone
from difflib import SequenceMatcher
from itertools import combinations

from tools.wordpress_client import INVENTORY_STATUSES
from workflows.radar.inventory import InventoryError, parse_date
from workflows.radar.topic_selector import normalize, overlap

OPPORTUNITIES = {'stale_content', 'low_seo_score', 'keyword_unavailable', 'missing_featured_media'}


def validate_snapshot(snapshot, max_age_hours=24, now=None):
    now = now or datetime.now(timezone.utc)
    try:
        if snapshot.get('complete') is not True or snapshot.get('market') != 'mexico':
            raise ValueError
        age = (now - parse_date(snapshot['captured_at'])).total_seconds() / 3600
        if not 0 <= age <= max_age_hours or snapshot.get('body_downloaded') is not False:
            raise ValueError
        posts = snapshot['posts']
        ids = [p['post_id'] for p in posts]
        if len(set(ids)) != len(ids) or any(type(i) is not int or i <= 0 for i in ids):
            raise ValueError
        for status in INVENTORY_STATUSES:
            if snapshot['counts_by_status'][status] != sum(p['status'] == status for p in posts):
                raise ValueError
        if any(p['status'] not in INVENTORY_STATUSES for p in posts):
            raise ValueError
    except (KeyError, ValueError, TypeError, InventoryError):
        raise InventoryError('Radar bloqueado: inventario incompleto, inválido o vencido.') from None


def signals(snapshot, *, stale_days=180, title_similarity=0.85, intent_overlap=0.65, max_age_hours=24, now=None):
    now = now or datetime.now(timezone.utc)
    validate_snapshot(snapshot, max_age_hours, now=now)
    findings = []
    def add(kind, posts, evidence):
        findings.append({'kind': kind, 'post_ids': [p['post_id'] for p in posts],
                         'classification': 'review_signal', 'confirmed_cannibalization': False,
                         'evidence': evidence})
    posts = snapshot['posts']
    titles = {p['post_id']: normalize(p['title']) for p in posts}
    keywords = {p['post_id']: normalize(p['primary_keyword'] or '') for p in posts}
    tokens = {post_id: set(title.split()) for post_id, title in titles.items()}
    for left, right in combinations(posts, 2):
        pair = [left, right]
        if left['slug'] and left['slug'] == right['slug']:
            add('duplicate_slug', pair, {'slug': left['slug']})
        if keywords[left['post_id']] and keywords[left['post_id']] == keywords[right['post_id']]:
            add('repeated_primary_keyword', pair, {'primary_keyword': left['primary_keyword']})
        if left['title'] and right['title']:
            matcher = SequenceMatcher(None, titles[left['post_id']], titles[right['post_id']])
            similarity = matcher.ratio() if matcher.real_quick_ratio() >= title_similarity and matcher.quick_ratio() >= title_similarity else 0
            if similarity >= title_similarity:
                add('similar_titles', pair, {'similarity': round(similarity, 4), 'threshold': title_similarity})
            a, b = tokens[left['post_id']], tokens[right['post_id']]
            intent_similarity = len(a & b) / max(1, len(a | b))
            if intent_similarity >= intent_overlap:
                add('potential_duplicate_intent', pair, {'basis': 'title_token_overlap',
                    'overlap': round(intent_similarity, 4), 'threshold': intent_overlap,
                    'limitation': 'Intención inferida de metadatos; requiere revisión SERP/contenido.'})
    for post in posts:
        age = (now - parse_date(post['modified_at'])).days
        if age >= stale_days:
            add('stale_content', [post], {'modified_at': post['modified_at'], 'days_since_modified': age, 'threshold_days': stale_days})
        if type(post['seo_score']) is int and post['seo_score'] <= 75:
            add('low_seo_score', [post], {'seo_score': post['seo_score'], 'source': post['seo_evidence']})
        if not post['primary_keyword']:
            add('keyword_unavailable', [post], {'source': post['seo_evidence'],
                'limitation': 'No disponible no equivale a ausencia definitiva de keyword.'})
        if post['featured_media'] == 0:
            add('missing_featured_media', [post], {'featured_media': 0})
    return findings


def recommend(snapshot, queue, *, findings=None, max_age_hours=24, now=None):
    validate_snapshot(snapshot, max_age_hours, now)
    if not isinstance(queue, dict) or any(not isinstance(queue.get(key, []), list)
                                         for key in ('topics', 'regulatory_changes', 'seo_opportunities')):
        raise InventoryError('Cola editorial inválida.')
    findings = findings if findings is not None else signals(snapshot, now=now)
    posts = snapshot['posts']
    by_id = {p['post_id']: p for p in posts}
    recommendations = []
    def append(action, post_id, title, source, reasons, evidence, priority, review=False):
        if action == 'optimize' and post_id not in by_id:
            raise InventoryError('Optimización requiere post_id existente y explícito.')
        recommendations.append({'action': action, 'post_id': post_id, 'title': title,
            'source': source, 'reasons': reasons, 'evidence': evidence, 'priority': priority,
            'requires_review': review, 'authorized_to_write': False})
    for source in ('topics', 'regulatory_changes', 'seo_opportunities'):
        for topic in queue.get(source, []):
            if (not isinstance(topic, dict) or not all(isinstance(topic.get(k), str) and topic[k].strip()
                    for k in ('title', 'primary_keyword', 'intent', 'evidence'))
                    or not all(type(topic.get(k)) is int and 1 <= topic[k] <= 3 for k in ('urgency', 'impact', 'effort'))):
                raise InventoryError('Tema sin contrato o evidencia verificable.')
            matches = [p for p in posts if (p['primary_keyword'] and normalize(p['primary_keyword']) == normalize(topic['primary_keyword']))
                or overlap(topic['title'], p['title']) >= 0.65 or normalize(topic['intent']) == normalize(p['title'])]
            explicit = topic.get('post_id')
            if explicit is not None:
                if type(explicit) is not int or explicit not in by_id:
                    raise InventoryError('post_id de la cola no existe en inventario.')
                target = by_id[explicit]
            elif matches:
                target = max(matches, key=lambda p: overlap(topic['title'], p['title']))
            else:
                target = None
            append('optimize' if target else 'new_article', target['post_id'] if target else None,
                topic['title'], source, ['Actualizar URL existente' if target else 'Tema recibido sin coincidencia en metadatos'],
                {'submitted_evidence': topic['evidence'], 'intent': topic['intent'],
                 'primary_keyword': topic['primary_keyword'], 'matching_post_ids': [p['post_id'] for p in matches],
                 'basis': 'metadata_match; no es un benchmark SERP'},
                topic['urgency'] * topic['impact'] / topic['effort'], review=bool(matches))
    for post in posts:
        relevant = [f for f in findings if f['kind'] in OPPORTUNITIES and f['post_ids'] == [post['post_id']]]
        if relevant:
            append('optimize', post['post_id'], post['title'], 'inventory', [f['kind'] for f in relevant],
                   {'signals': relevant, 'status': post['status']}, len(relevant), review=True)
    # Una entrada puede tener varios insumos: agrupar sin perder evidencia ni motivos.
    merged = {}
    for recommendation in recommendations:
        key = ('optimize', recommendation['post_id']) if recommendation['action'] == 'optimize' else ('new_article', normalize(recommendation['title']))
        if key not in merged:
            merged[key] = recommendation
        else:
            previous = merged[key]
            previous['reasons'] = list(dict.fromkeys(previous['reasons'] + recommendation['reasons']))
            previous.setdefault('additional_evidence', []).append(recommendation['evidence'])
            previous['priority'] = max(previous['priority'], recommendation['priority'])
            previous['requires_review'] |= recommendation['requires_review']
    return sorted(merged.values(), key=lambda r: (-r['priority'], r['post_id'] or 0, r['title']))
