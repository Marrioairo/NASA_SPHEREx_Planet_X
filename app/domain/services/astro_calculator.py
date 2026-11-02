import math

class AstroCalculator:
    """
    Servicio de Dominio: Cálculos trigonométricos celestes y astrometría WCS.
    """

    @staticmethod
    def calculate_angular_shift_arcsec(ra1: float, dec1: float, ra2: float, dec2: float) -> float:
        """
        Calcula el desplazamiento angular (aproximación tangencial rápida) en segundos de arco (arcsec).
        Fórmula: sqrt((Delta_RA * cos(dec_promedio))^2 + Delta_Dec^2) * 3600
        """
        dec_mean_rad = math.radians((dec1 + dec2) / 2.0)
        delta_ra = (ra2 - ra1) * math.cos(dec_mean_rad)
        delta_dec = dec2 - dec1
        shift_deg = math.hypot(delta_ra, delta_dec)
        return shift_deg * 3600.0

    @classmethod
    def is_significant_motion(cls, shift_arcsec: float, threshold_arcsec: float = 1.0) -> bool:
        """Determina si el objeto presenta movimiento propio medible entre épocas."""
        return shift_arcsec >= threshold_arcsec

