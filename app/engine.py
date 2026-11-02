"""
Motor de Cálculo y Acceso a Datos SPHEREx.
Fachada orientada a compatibilidad con la suite TDD que delega en las clases
de Dominio (AstroCalculator) e Infraestructura (CandidateService).
"""
from typing import List, Dict, Any
from app.domain.services.astro_calculator import AstroCalculator
from app.services.candidate_service import CandidateService

_default_service = CandidateService()

def calculate_angular_shift_arcsec(ra1: float, dec1: float, ra2: float, dec2: float) -> float:
    """Calcula el desplazamiento angular (aproximación tangencial rápida) en arcsec."""
    return AstroCalculator.calculate_angular_shift_arcsec(ra1, dec1, ra2, dec2)

def query_candidates_duckdb(limit: int = 20) -> List[Dict[str, Any]]:
    """Consulta columnar ultrarrápida en DuckDB con límite de payload < 50 KB."""
    return _default_service.get_candidates(limit=limit)
