"""Selección determinista IE: evidencia primero; nunca autoriza un post inferido."""
from dataclasses import dataclass
import re
import unicodedata


def normalize(text):
    text = unicodedata.normalize('NFKD', text.casefold())
    return ' '.join(re.findall(r'[a-z0-9]+', ''.join(c for c in text if not unicodedata.combining(c))))


def overlap(a, b):
    left, right = set(normalize(a).split()), set(normalize(b).split())
    return len(left & right) / max(1, len(left | right))


def conflicts(topic, posts, threshold=0.65):
    """Keywords/intención específica; incluir artículos publicados, drafts y planificados."""
    result = []
    for post in posts:
        keys = [post['primary_keyword'], *post.get('secondary_keywords', [])]
        exact = normalize(topic['primary_keyword']) in map(normalize, keys)
        intent = normalize(topic['intent']) == normalize(post['intent'])
        similar = max(overlap(topic['primary_keyword'], key) for key in keys) >= threshold
        if exact or intent or similar:
            result.append(post)
    return result


@dataclass(frozen=True)
class Selection:
    topic: dict
    action: str
    post_id: int | None
    reason: str


def select_topic(topics, inventory, target_post_id=None, threshold=0.65):
    if not topics:
        raise ValueError('Radar sin candidatos.')
    # Prioridad editorial, no score de Rank Math ni volumen inventado.
    topic = max(topics, key=lambda t: t['urgency'] * t['impact'] / t['effort'])
    matches = conflicts(topic, inventory, threshold)
    if target_post_id is not None:
        if type(target_post_id) is not int or target_post_id <= 0:
            raise ValueError('Post ID explícito inválido.')
        target = [p for p in inventory if p.get('id') == target_post_id]
        if len(target) != 1 or target[0] not in matches:
            raise ValueError('El post explícito no corresponde al tema seleccionado.')
        if any(p.get('id') != target_post_id for p in matches):
            return Selection(topic, 'review', target_post_id, 'Solapamiento con otras entradas; diferenciar antes de escribir.')
        return Selection(topic, 'optimize', target_post_id, 'Actualizar únicamente el ID explícito.')
    if matches:
        return Selection(topic, 'review', None, 'Optimización recomendada; requiere identificar explícitamente una entrada.')
    return Selection(topic, 'create', None, 'Intención sin cobertura en el inventario suministrado.')
