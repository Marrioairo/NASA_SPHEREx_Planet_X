class MissionConfig:
    """Configuración central e invariantes de la misión SPHEREx & Planet X."""
    MISSION_NAME: str = "NASA_SPHEREx_Planet_X_Web_Visualizer"
    MAX_PAYLOAD_KB: int = 50
    SPECTRAL_BANDS_COUNT: int = 102
    EPOCH_INTERVAL_MONTHS: int = 6
    WAVELENGTH_RANGE_MICRONS: tuple[float, float] = (0.75, 5.0)
    MAX_CANDIDATES_QUERY: int = 50
    DEFAULT_CANDIDATES_QUERY: int = 20

config = MissionConfig()

