"""Carga y valida la política operativa de decisión editorial IE México."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml


ROOT = Path(__file__).resolve().parents[1]
DECISION_POLICY_PATH = ROOT / "config" / "editorial-decision-policy.yaml"
EXPECTED_MIX = {"optimization": 0.50, "cluster_consolidation": 0.30, "new_content": 0.20}
EXPECTED_BLOCKS = {
    "missing_primary_sources",
    "unresolved_cannibalization",
    "duplicate_search_intent",
    "direct_mutation_of_published_post",
    "publish_attempt",
}


class EditorialPolicyError(RuntimeError):
    """La política no conserva los límites operativos obligatorios."""


def validate_decision_policy(policy: Any) -> dict[str, Any]:
    if not isinstance(policy, dict):
        raise EditorialPolicyError("Política editorial inválida.")
    governance = policy.get("governance", {})
    if governance.get("publish_allowed") is not False:
        raise EditorialPolicyError("La publicación debe permanecer bloqueada.")
    if governance.get("direct_update_published_allowed") is not False:
        raise EditorialPolicyError("No se permiten cambios directos a publicaciones.")
    if governance.get("max_drafts_per_run") != 1:
        raise EditorialPolicyError("Cada ejecución admite como máximo un borrador.")
    mix = policy.get("mix_next_45_days", {})
    actual_mix = {name: mix.get(name) for name in EXPECTED_MIX}
    if actual_mix != EXPECTED_MIX or round(sum(actual_mix.values()), 10) != 1:
        raise EditorialPolicyError("La distribución editorial debe ser 50/30/20.")
    if set(policy.get("hard_blocks", [])) != EXPECTED_BLOCKS:
        raise EditorialPolicyError("Los bloqueos editoriales obligatorios están incompletos.")
    sources = policy.get("source_documents", [])
    if len(sources) != 4 or any(not item.get("name") or not item.get("role") or not item.get("sha256") for item in sources):
        raise EditorialPolicyError("Deben registrarse los cuatro anexos históricos con checksum.")
    return policy


def load_decision_policy(path: Path = DECISION_POLICY_PATH) -> dict[str, Any]:
    return validate_decision_policy(yaml.safe_load(Path(path).read_text(encoding="utf-8")))
