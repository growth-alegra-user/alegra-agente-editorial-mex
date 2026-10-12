"""Validaciones con evidencia; un booleano declarado nunca sustituye una comprobación."""
from datetime import datetime, timezone
from difflib import SequenceMatcher
from hashlib import sha256
from html import unescape
from html.parser import HTMLParser
from pathlib import Path
import json
import re
from urllib.parse import parse_qs, unquote, urlsplit

from jsonschema import Draft202012Validator
from PIL import Image
import requests

from tools.validate_content import validate_manifest
from workflows.radar.topic_selector import conflicts, normalize


class Document(HTMLParser):
    def __init__(self, content):
        super().__init__()
        self.texts, self.headings, self.links, self.images = [], [], [], []
        self.heading = None
        self.feed(content)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in ('h1', 'h2', 'h3', 'h4'):
            self.heading = tag
        if tag == 'a':
            self.links.append(attrs.get('href', ''))
        if tag == 'img':
            self.images.append(attrs)

    def handle_endtag(self, tag):
        if tag == self.heading:
            self.heading = None

    def handle_data(self, data):
        self.texts.append(data)
        if self.heading:
            self.headings.append((self.heading, data.strip()))

    @property
    def text(self):
        return unescape(' '.join(self.texts))


def safe_url(url, hosts, prefix=None):
    if not isinstance(url, str):
        return False
    decoded = url
    for _ in range(3):
        decoded = unquote(decoded)
    try:
        parsed = urlsplit(decoded)
        port = parsed.port
    except ValueError:
        return False
    return (parsed.scheme == 'https' and parsed.hostname in hosts
            and port in (None, 443) and not parsed.username and not parsed.password
            and not re.search(r'(?:19|20)\d{2}', decoded)
            and (prefix is None or parsed.path.startswith(prefix))
            and not any(part in ('.', '..') for part in parsed.path.split('/')))


class PublicProbe:
    """GET público sin auth, sin redirects ni reintentos automáticos.

    Adapters de smoke test son funciones de confianza registradas por infraestructura,
    no código/commands provenientes del manifiesto. 200 por sí solo no prueba utilidad.
    """
    def __init__(self, hosts, adapters=None):
        self.hosts = hosts
        self.adapters = {'download-sha256': self.download_test, **(adapters or {})}
        self.session = requests.Session()
        self.session.trust_env = True  # conserva proxy y CA del entorno

    def check(self, url):
        if not safe_url(url, self.hosts):
            return False
        try:
            response = self.session.get(url, timeout=20, allow_redirects=False,
                                        headers={'Accept': '*/*'})
            return response.status_code == 200 and bool(response.content)
        except requests.RequestException:
            return False

    def functional(self, asset):
        adapter = self.adapters.get(asset['functional_test']['adapter'])
        if adapter is None:
            return False
        try:
            return adapter(asset['url'], asset['functional_test']) is True
        except Exception:
            return False

    def download_test(self, url, test):
        if not safe_url(url, self.hosts) or test['input'] != 'download':
            return False
        response = self.session.get(url, timeout=20, allow_redirects=False)
        return (response.status_code == 200 and bool(response.content)
                and sha256(response.content).hexdigest() == test['expected'])


def validate_delivery(manifest, schema, policy, inventory, selection, asset_root, probe):
    checks = []
    def add(name, ok, detail, critical=True):
        checks.append({'name': name, 'passed': bool(ok), 'critical': critical, 'detail': detail})
    structural = list(Draft202012Validator(schema).iter_errors(manifest))
    add('schema', not structural, 'Contrato completo' if not structural else
        'Campos inválidos: ' + ', '.join('.'.join(map(str, e.path)) or 'root' for e in structural))
    if structural:
        return checks
    rules = policy['pipeline']
    errors = validate_manifest(manifest)
    add('legacy_manifest', not errors, '; '.join(errors) or 'URL y recursos declarados')
    host = rules['internal_host']
    add('url', safe_url(manifest['url'], [host], rules['internal_prefix'])
        and not urlsplit(manifest['url']).query and not urlsplit(manifest['url']).fragment,
        'HTTPS México, sin años (también codificados), parámetros ni credenciales')
    seo, content = manifest['seo'], manifest['content']
    doc = Document(content)
    words = normalize(doc.text).split()
    key = normalize(seo['primary_keyword'])
    add('topic_binding', key == normalize(selection.topic['primary_keyword'])
        and normalize(seo['intent']) == normalize(selection.topic['intent']), 'Keyword e intención del radar')
    matches = conflicts(selection.topic, inventory['posts'], rules['overlap_threshold'])
    others = [p for p in matches if selection.post_id is None or p.get('id') != selection.post_id]
    add('cannibalization', not others and selection.action != 'review', 'Sin intención solapada con otra URL')
    duplicates = [p for p in inventory['posts'] if p.get('id') != selection.post_id and
                  SequenceMatcher(None, normalize(doc.text), normalize(Document(p['content']).text),
                                  autojunk=False).ratio() >= rules['duplicate_threshold']]
    add('duplicate_content', not duplicates, 'Comparación normalizada del cuerpo con todo el inventario')
    density = {}
    natural = True
    for keyword in [seo['primary_keyword'], *seo['secondary_keywords']]:
        tokens = normalize(keyword).split()
        count = sum(words[i:i+len(tokens)] == tokens for i in range(len(words)-len(tokens)+1))
        pct = count / max(1, len(words)) * 100
        density[keyword] = round(pct, 3)
        natural &= count > 0 and pct <= rules['keyword_density_max']
        natural &= not re.search(r'(?:' + re.escape(normalize(keyword)) + r'\s*){3}', normalize(doc.text))
    add('keyword_naturalness', natural, density)
    h1 = [t for tag, t in doc.headings if tag == 'h1']
    h2 = [t for tag, t in doc.headings if tag == 'h2']
    intro = content.split('<h2', 1)[0]
    intro_words = len(normalize(Document(intro).text).split()) - sum(len(normalize(t).split()) for t in h1)
    add('ie_structure', h1 == [manifest['title']] and key in normalize(h1[0])
        and 120 <= intro_words <= 180 and len(h2) >= 3
        and all(token in content for token in ('Preguntas frecuentes', 'Fuentes', 'En resumen',
                                              '#0d1f3c', '#00c9a7', '#e0f7f4', '#TipAlegra'))
        and content.index('Preguntas frecuentes') < content.index('Fuentes') < content.index('En resumen'),
        'H1, introducción 120–180, secciones y bloques México')
    add('seo_proposal', len(seo['meta_title']) <= 60 and len(seo['meta_description']) <= 160
        and key in normalize(seo['meta_description'])
        and seo['rank_math_target'] >= policy['seo']['rank_math_target'], 'Propuesta SEO y objetivo >75; no es score real')
    add('faq_aeo', all(q['question'] in doc.text and q['answer'] in doc.text
                      for q in [*manifest['aeo'], *manifest['faqs']]), 'Respuestas visibles, no solo manifiesto')
    native_faq_ok = False
    try:
        blocks = re.findall(r'<!-- wp:rank-math/faq-block (\{.*?\}) -->', content, re.S)
        block_questions = json.loads(blocks[0])['questions'] if len(blocks) == 1 else []
        native_faq_ok = len(block_questions) == len(manifest['faqs']) and all(
            q.get('title') == faq['question'] and q.get('content') == faq['answer']
            and q.get('visible') is True and isinstance(q.get('id'), str) and q['id']
            for q, faq in zip(block_questions, manifest['faqs']))
        native_faq_ok &= len({q['id'] for q in block_questions}) == len(block_questions)
    except (ValueError, KeyError, TypeError, IndexError):
        pass
    add('native_faq', native_faq_ok and content.count('<!-- wp:rank-math/faq-block ') == 1
        and 'application/ld+json' not in content.lower() and '<script' not in content.lower(),
        'Un bloque FAQ by Rank Math; sin scripts ni JSON-LD manual')
    add('product_safety', not re.search(r'Alegra.{0,100}(?:calcula.{0,25}nómina|timbra.{0,25}nómina|gestiona.{0,25}IMSS|calcula.{0,25}PTU)', doc.text, re.I),
        'Restricciones de producto México; revisión editorial adicional obligatoria')
    add('editorial_review', bool(manifest['editorial']['review_evidence'])
        and bool(manifest['editorial']['product_claims_review'])
        and all(normalize(manifest['editorial'][key]) not in ('pendiente', 'no verificable')
                for key in ('review_evidence', 'product_claims_review')), 'Evidencia de tono, alcance, claims y diferenciación')
    links = manifest['internal_links']
    add('internal_links', 1 <= len(links) <= 4 and all(
        safe_url(l['url'], [host], rules['internal_prefix']) and l['url'] in doc.links
        and l['anchor'] in doc.text and probe.check(l['url']) for l in links), 'Enlaces contextuales México activos')
    # No dejar enlaces del cuerpo fuera del control del manifiesto.
    declared = {l['url'] for l in links} | {s['url'] for s in manifest['sources']} | {
        manifest['cta']['url'], manifest['value_asset']['url']}
    add('all_body_links', set(doc.links) <= declared and all(probe.check(u) for u in set(doc.links)),
        'Todos los destinos declarados y comprobados sin redirecciones')
    asset = manifest['value_asset']
    add('value_asset', normalize(asset['related_keyword']) == key and asset['url'] in doc.links
        and probe.check(asset['url']) and probe.functional(asset), 'Activo accesible y smoke test funcional con resultado esperado')
    known_hashes = {p.get('cover_sha256') for p in inventory['posts']}
    for name, visual in manifest['visuals'].items():
        image_ok = False
        try:
            path = (asset_root / visual['path']).resolve()
            if not path.is_relative_to(asset_root.resolve()):
                raise ValueError('Ruta fuera de entregables')
            digest = sha256(path.read_bytes()).hexdigest()
            with Image.open(path) as img:
                width, height = img.size
                img.verify()
            size_ok = width * 9 == height * 16 if name == 'cover' else (width, height) == (1080, 1080)
            image_ok = (size_ok and digest == visual['sha256'] and digest not in known_hashes
                        and normalize(visual['review_evidence']) not in ('pendiente', 'no verificable'))
        except (OSError, ValueError, Image.DecompressionBombError):
            pass
        visible = any(i.get('src') == visual['url'] and i.get('alt') == visual['alt'] for i in doc.images)
        add(name, image_ok and visible and probe.check(visual['url']),
            'Archivo decodificable, dimensiones, hash único, alt, metadata, revisión visual y URL activa')
    add('distinct_visuals', manifest['visuals']['cover']['sha256'] != manifest['visuals']['infographic']['sha256'],
        'Portada e infografía distintas')
    cta = manifest['cta']
    parsed = urlsplit(cta['url'])
    params = parse_qs(parsed.query or parsed.fragment.partition('?')[2])
    add('contextual_cta', parsed.hostname == 'app.alegra.com' and parsed.path.startswith('/user/register')
        and params.get('country') == ['mx'] and params.get('utm_source') == ['blog']
        and params.get('utm_medium') in (['bofu-cta'], ['tofu-cta'])
        and params.get('utm_content') == ['cta-final']
        and params.get('utm_campaign') == [urlsplit(manifest['url']).path.rstrip('/').split('/')[-1]]
        and cta['url'] in doc.links and cta['text'] in doc.text and probe.check(cta['url']), 'CTA beneficio contextual + UTM México')
    add('source_evidence', all(s['url'] in doc.links
                              and urlsplit(s['url']).hostname in rules['official_source_hosts']
                              for s in manifest['sources']),
        'Fuentes visibles con institución y fecha; claims revisados por productor')
    return checks


def inventory_valid(inventory, max_age):
    try:
        stamp = datetime.fromisoformat(inventory['captured_at'])
        age = (datetime.now(timezone.utc) - stamp).total_seconds() / 3600
        posts = inventory['posts']
        fields = ('primary_keyword', 'intent', 'content', 'url')
        return inventory['complete'] is True and 0 <= age <= max_age and isinstance(posts, list) and all(
            all(isinstance(p.get(k), str) and p[k] for k in fields) for p in posts)
    except (KeyError, TypeError, ValueError):
        return False
