"""Fixtures técnicos: texto y gráficos ficticios, nunca un artículo real."""
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
import json
from PIL import Image


def fixture(directory):
    root = Path(directory)
    topic = {'primary_keyword': 'tema ficticio alfa', 'intent': 'resolver laboratorio alfa',
             'urgency': 1, 'impact': 2, 'effort': 1}
    title = 'Tema ficticio alfa en México'
    intro = 'tema ficticio alfa variable ficticia beta ' + ' '.join('muestra' + str(i) for i in range(124))
    url = 'https://blog.alegra.com/mexico/tema-ficticio-alfa/'
    internal = 'https://blog.alegra.com/mexico/relacion-ficticia/'
    tool = 'https://blog.alegra.com/mexico/recurso-ficticio/'
    cta = 'https://app.alegra.com/user/register/?country=mx&utm_source=blog&utm_medium=bofu-cta&utm_campaign=tema-ficticio-alfa&utm_content=cta-final'
    questions = [{'question': '¿Prueba ficticia ' + str(i) + '?', 'answer': 'Respuesta ficticia ' + str(i)} for i in range(4)]
    sources = [{'title': 'Fuente ficticia ' + str(i), 'url': 'https://www.sat.gob.mx/fuente-ficticia-' + str(i),
                'institution': 'SAT', 'consulted_at': datetime.now(timezone.utc).isoformat()} for i in range(5)]
    visuals = {}
    for name, size, color in [('cover', (160, 90), 'navy'), ('infographic', (1080, 1080), 'green')]:
        path = root / (name + '.png')
        Image.new('RGB', size, color).save(path)
        visuals[name] = {'declared': True, 'path': path.name, 'url': 'https://blog.alegra.com/mexico/' + path.name,
            'media_id': 1 if name == 'cover' else 2, 'style': 'hyperrealistic' if name == 'cover' else 'narrative',
            'aspect_ratio': '16:9' if name == 'cover' else '1:1', 'alt': name + ' ficticio', 'title': name,
            'caption': 'Fixture ficticio', 'description': 'Prueba offline', 'generation_prompt': 'Fixture sin generación real',
            'review_evidence': 'fixture técnico, no revisión de una imagen editorial', 'sha256': sha256(path.read_bytes()).hexdigest()}
    body = f'<h1>{title}</h1><!-- wp:paragraph --><p>{intro}</p><!-- /wp:paragraph -->'
    body += '<h2>Laboratorio</h2><div style="color:#0d1f3c;background:#00c9a7">'
    body += f'<a href="{internal}">Relación ficticia</a></div><div style="background:#e0f7f4">#TipAlegra</div>'
    body += f'<a href="{tool}">Recurso ficticio</a>'
    for visual in visuals.values():
        body += f'<img src="{visual["url"]}" alt="{visual["alt"]}">'
    block_questions = [{'id': 'faq-fixture-' + str(i), 'title': q['question'], 'content': q['answer'], 'visible': True}
                       for i, q in enumerate(questions)]
    body += '<h2>Preguntas frecuentes</h2><!-- wp:rank-math/faq-block ' + json.dumps({'questions': block_questions}, ensure_ascii=False) + ' -->'
    body += ''.join(f'<h3>{q["question"]}</h3><p>{q["answer"]}</p>' for q in questions)
    body += '<!-- /wp:rank-math/faq-block --><h2>Fuentes</h2>'
    body += ''.join(f'<a href="{s["url"]}">{s["title"]}</a>' for s in sources)
    body += f'<h2>En resumen</h2><p>Fixture alfa.</p><a href="{cta}">Revisa fixture</a>'
    manifest = {'version': 1, 'synthetic': True, 'title': title, 'url': url,
        'seo': {'primary_keyword': topic['primary_keyword'], 'secondary_keywords': ['variable ficticia beta'],
                'intent': topic['intent'], 'meta_title': title, 'meta_description': 'Tema ficticio alfa: fixture técnico de México.', 'rank_math_target': 76},
        'editorial': {'category': 'Administración y finanzas', 'funnel': 'MOFU', 'sector': 'ficticio', 'register': 'tuteo',
                      'differentiator': 'fixture', 'review_evidence': 'fixture', 'product_claims_review': 'fixture'},
        'content': body, 'aeo': questions[:1], 'faqs': questions, 'sources': sources,
        'internal_links': [{'url': internal, 'anchor': 'Relación ficticia'}],
        'value_asset': {'type': 'template', 'name': 'Fixture', 'url': tool, 'related_keyword': topic['primary_keyword'],
                        'functional_test': {'adapter': 'fixture', 'input': '1', 'expected': '1'}},
        'visuals': visuals, 'cta': {'text': 'Revisa fixture', 'url': cta, 'benefit': 'Prueba offline'},
        'optimization': {'replacements': []}}
    inventory = {'complete': True, 'captured_at': datetime.now(timezone.utc).isoformat(), 'posts': []}
    evidence = {link: {'active': True, 'functional': True} for link in
                [internal, tool, cta, *[s['url'] for s in sources], *[v['url'] for v in visuals.values()]]}
    return topic, manifest, inventory, evidence
