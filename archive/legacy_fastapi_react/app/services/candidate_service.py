import json
from typing import List, Dict, Any, Optional
from app.core.config import config
from app.infrastructure.repositories.duckdb_repository import DuckDBCandidateRepository

class CandidateService:
    """
    Servicio de Aplicación: Orquesta la recuperación, filtrado y validación
    de candidatos SPHEREx asegurando los límites de carga útil para la nube.
    """

    def __init__(self, repository: Optional[DuckDBCandidateRepository] = None):
        self.repository = repository or DuckDBCandidateRepository()

    def get_candidates(self, limit: int = config.DEFAULT_CANDIDATES_QUERY) -> List[Dict[str, Any]]:
        """
        Recupera candidatos desde DuckDB y valida que el payload serializado
        no supere la restricción de hardware de 50 KB.
        """
        clamped_limit = max(1, min(limit, config.MAX_CANDIDATES_QUERY))
        candidates = self.repository.query_candidates(limit=clamped_limit)
        
        # Validación de seguridad de payload
        payload_bytes = len(json.dumps(candidates).encode("utf-8"))
        if payload_bytes >= config.MAX_PAYLOAD_KB * 1024:
            raise ValueError(f"Payload crítico excedido: {payload_bytes} bytes >= {config.MAX_PAYLOAD_KB} KB")

        return candidates

