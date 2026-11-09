import math

class AstroCalculator:
    """
    Servicio de Dominio: Cálculos trigonométricos celestes y astrometría WCS.
    Implementa trigonometría esférica exacta (Haversine esférico) con manejo
    explícito del meridiano cero (wrap-around 0°/360°).
    """

    @staticmethod
    def calculate_haversine_distance_deg(ra1: float, dec1: float, ra2: float, dec2: float) -> float:
        """
        Calcula la distancia angular exacta sobre la esfera celeste en grados (Haversine).
        Maneja el wrap-around del meridiano 0°/360° de Ascensión Recta.
        """
        # Wrap-around en RA: menor separación angular en el círculo de 360 grados
        diff_ra = abs(ra2 - ra1) % 360.0
        delta_ra_deg = min(diff_ra, 360.0 - diff_ra)
        delta_dec_deg = abs(dec2 - dec1)

        delta_ra_rad = math.radians(delta_ra_deg)
        delta_dec_rad = math.radians(delta_dec_deg)
        dec1_rad = math.radians(dec1)
        dec2_rad = math.radians(dec2)

        # Fórmula de Haversine esférica
        a = (
            math.sin(delta_dec_rad / 2.0) ** 2
            + math.cos(dec1_rad) * math.cos(dec2_rad) * (math.sin(delta_ra_rad / 2.0) ** 2)
        )
        c = 2.0 * math.asin(min(1.0, math.sqrt(max(0.0, a))))
        return math.degrees(c)

    @classmethod
    def calculate_angular_shift_arcsec(cls, ra1: float, dec1: float, ra2: float, dec2: float) -> float:
        """
        Calcula el desplazamiento angular celeste exacto en segundos de arco (arcsec).
        """
        dist_deg = cls.calculate_haversine_distance_deg(ra1, dec1, ra2, dec2)
        return dist_deg * 3600.0

    @classmethod
    def is_significant_motion(cls, shift_arcsec: float, threshold_arcsec: float = 1.0) -> bool:
        """Determina si el objeto presenta movimiento propio medible entre épocas."""
        return shift_arcsec >= threshold_arcsec
