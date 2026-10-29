"""Contexto reproducible de skills y brief para productores intercambiables."""
from hashlib import sha256
from pathlib import Path

SKILLS = ('alegra-base', 'alegra-blog-ie', 'ie-estrategia-editorial',
          'ie-mexico-prompt-maestro', 'on-page-seo-auditor',
          'alegra-infografias-mx', 'marketing70-conversion')


def skill_context(root):
    """SKILL.md es canónico y obligatorio; references/ es opcional y recursivo.

    Cargar solo recursos Markdown presentes en la distribución instalada, sin
    inferir requisitos a partir de rutas de otras distribuciones de la skill.
    """
    root = Path(root)
    paths = [root / 'AGENTS.md']
    for skill in SKILLS:
        paths.append(root / 'skills' / skill / 'SKILL.md')
        paths.extend(sorted(p for p in (root / 'skills' / skill / 'references').rglob('*.md')
                            if p.is_file()))
    # Las claves se comparan siempre con barra normal: en Windows
    # str(Path) devuelve 'skills\\x\\SKILL.md' y las comprobaciones del contrato
    # (y del brief) esperan 'skills/x/SKILL.md'.
    documents = {p.relative_to(root).as_posix(): p.read_text(encoding='utf-8') for p in paths}
    return documents, {p: sha256(t.encode()).hexdigest() for p, t in documents.items()}


def build_brief(selection, documents):
    """El proveedor recibe las skills completas, nunca solo nombres de capacidades."""
    return {
        'action': selection.action, 'target_post_id': selection.post_id,
        'topic': selection.topic, 'market': 'México', 'audience': 'dueños de pymes',
        'skills': documents,
        'canonical_blog_skill': 'skills/alegra-blog-ie/SKILL.md',
        'constraints': [
            'No años en URL; conservar permalink de optimizaciones.',
            'No prometer nómina, IMSS, INFONAVIT ni PTU como funciones de Alegra México.',
            'SEO metadata solo propuesta; no escribir meta ni schema.',
            'Introducción 120–180 palabras, respuesta directa, H2 por intención.',
            'FAQ by Rank Math nativo en CMS; Fuentes, En resumen, CTA UTM, relacionados.',
            'Interlinks #0d1f3c/#00c9a7; nota #fffbe6/#ffc107; Tip #e0f7f4/#00c9a7.',
            'Herramienta funcional relacionada; valor antes de fricción; no inventar prueba social.',
            'Portada única hiperrealista 16:9; infografía imagegen narrativa cuadrada 1080.',
            'No inventar SERP, posiciones, datos fiscales ni score Rank Math.',
        ],
    }


class BundleProducer:
    """Adaptador local: consume una entrega completa, no llama modelos ni CMS.

    Otro productor puede implementar prepare(brief) con LLM/imagegen y conservar
    evidencias. La validación y la escritura nunca se delegan al productor.
    """
    def __init__(self, manifest):
        self.manifest = manifest

    def prepare(self, brief):
        return self.manifest


class AutonomousProducer:
    """Orquestación de proveedores de confianza, sin credenciales en configuración.

    research(brief) obtiene evidencias/benchmark; write(brief, research) redacta;
    enrich(brief, delivery) genera herramienta e imágenes usando imagegen;
    audit(brief, delivery) revisa voz, claims, SEO/AEO y conversión.
    Cada puerto es un callable Python configurado por infraestructura. Nunca se
    ejecuta código del radar o del manifiesto. El pipeline valida el resultado.
    """
    def __init__(self, *, research, write, enrich, audit):
        self.research, self.write, self.enrich, self.audit = research, write, enrich, audit

    def prepare(self, brief):
        evidence = self.research(brief)
        delivery = self.write(brief, evidence)
        delivery = self.enrich(brief, delivery)
        return self.audit(brief, delivery)
