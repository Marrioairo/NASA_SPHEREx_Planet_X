from typing import List, Literal
from pydantic import BaseModel, Field, field_validator
from app.core.config import config

TargetType = Literal["comets", "asteroids", "stars", "brown_dwarfs", "planet_x"]

class SpherexCandidate(BaseModel):
    """
    Entidad de Dominio: Candidato de detección temporal de SPHEREx.
    Asegura los invariantes astrofísicos y anti-alucinación definidos por la misión.
    """
    object_id: str = Field(..., min_length=3, description="Identificador único del objeto")
    target_type: TargetType = Field(..., description="Clasificación del objeto astronómico")
    epoch_interval_months: int = Field(default=config.EPOCH_INTERVAL_MONTHS, ge=6, le=6)
    ra_e1: float = Field(..., ge=0.0, lt=360.0, description="Ascensión Recta Época 1 (grados)")
    dec_e1: float = Field(..., ge=-90.0, le=90.0, description="Declinación Época 1 (grados)")
    ra_e2: float = Field(..., ge=0.0, lt=360.0, description="Ascensión Recta Época 2 (grados)")
    dec_e2: float = Field(..., ge=-90.0, le=90.0, description="Declinación Época 2 (grados)")
    shift_arcsec: float = Field(..., ge=0.0, description="Desplazamiento angular medido en arcsec")
    wavelength_microns_range: tuple[float, float] = Field(
        default=config.WAVELENGTH_RANGE_MICRONS,
        description="Rango espectral del instrumento en micras"
    )
    spectral_bands: List[float] = Field(
        ...,
        min_length=config.SPECTRAL_BANDS_COUNT,
        max_length=config.SPECTRAL_BANDS_COUNT,
        description="Flujos calibrados de las 102 bandas espectrales de SPHEREx"
    )
    tile_e1_webp: str = Field(..., description="Ruta o URI del tile visual en Época 1")
    tile_e2_webp: str = Field(..., description="Ruta o URI del tile visual en Época 2")

    @field_validator("spectral_bands")
    @classmethod
    def validate_102_bands(cls, v: List[float]) -> List[float]:
        if len(v) != config.SPECTRAL_BANDS_COUNT:
            raise ValueError(f"SPHEREx requiere exactamente {config.SPECTRAL_BANDS_COUNT} bandas espectrales.")
        return v

