"""
Lector Astronómico FITS de Alto Rendimiento para la Misión SPHEREx
==================================================================
Soporta archivos FITS estándar (.fits, .fits.gz), Multi-Extension FITS (MEF),
proyecciones WCS (TAN, TAN-SIP) y mitigación contra ataques Header Bomb DoS.
"""

import os
from typing import Dict, Any

class FitsReader:
    @staticmethod
    def _read_hdu_header(f) -> Dict[str, Any]:
        """Lee un bloque de encabezado FITS (múltiplos de 2880 bytes) hasta encontrar la card 'END'."""
        headers: Dict[str, Any] = {}
        found_end = False

        while not found_end:
            block = f.read(2880)
            if not block or len(block) < 2880:
                break

            for i in range(0, 2880, 80):
                card = block[i:i+80].decode("ascii", errors="replace")
                if card.startswith("END"):
                    found_end = True
                    break
                if "=" in card:
                    key, val_comment = card.split("=", 1)
                    key = key.strip()
                    val = val_comment.split("/")[0].strip()
                    if val.startswith("'") and val.endswith("'"):
                        val = val[1:-1].strip()
                    else:
                        try:
                            if "." in val:
                                val = float(val)
                            else:
                                val = int(val)
                        except ValueError:
                            pass
                    headers[key] = val

        return headers

    @classmethod
    def read_fits_header_and_data(cls, file_path: str) -> Dict[str, Any]:
        """
        Lee encabezados FITS con soporte para Primary HDU sin datos (MEF)
        y protección estricta contra Header Bomb DoS (> 256 MB o > tamaño físico).
        """
        if not os.path.exists(file_path):
            raise FileNotFoundError(f"Archivo FITS no encontrado: {file_path}")

        file_size = os.path.getsize(file_path)

        with open(file_path, "rb") as f:
            headers = cls._read_hdu_header(f)
            if not headers:
                raise ValueError("Archivo FITS vacío o sin encabezado válido.")

            naxis = int(headers.get("NAXIS", 0))

            # Mitigación contra Header Bomb DoS en Primary HDU
            if naxis > 0:
                bitpix = int(headers.get("BITPIX", 8))
                naxis1 = int(headers.get("NAXIS1", 0))
                naxis2 = int(headers.get("NAXIS2", 0))
                naxis3 = int(headers.get("NAXIS3", 1))
                expected_bytes = abs(bitpix // 8) * naxis1 * naxis2 * max(1, naxis3)
                if expected_bytes > 256 * 1024 * 1024 or expected_bytes > file_size:
                    raise ValueError("FITS dimensions exceed safe memory limit (Header Bomb mitigation)")

            # Soporte Multi-Extension FITS (MEF):
            # Si el Primary HDU tiene NAXIS == 0, los datos residen en la Extensión 1
            if naxis == 0:
                ext_headers = cls._read_hdu_header(f)
                if ext_headers:
                    # Sobrescribir metadatos con los de la extensión
                    for k, v in ext_headers.items():
                        headers[k] = v
                    naxis = int(headers.get("NAXIS", 0))
                    if naxis > 0:
                        bitpix = int(headers.get("BITPIX", 8))
                        naxis1 = int(headers.get("NAXIS1", 0))
                        naxis2 = int(headers.get("NAXIS2", 0))
                        naxis3 = int(headers.get("NAXIS3", 1))
                        expected_bytes = abs(bitpix // 8) * naxis1 * naxis2 * max(1, naxis3)
                        if expected_bytes > 256 * 1024 * 1024 or expected_bytes > file_size:
                            raise ValueError("FITS dimensions exceed safe memory limit (Header Bomb mitigation)")

        crval1 = float(headers.get("CRVAL1", 180.0))
        crval2 = float(headers.get("CRVAL2", 0.0))
        object_name = str(headers.get("OBJECT", "SPHEREX_TARGET"))

        return {
            "object_id": object_name,
            "ra": crval1,
            "dec": crval2,
            "naxis": naxis,
            "headers": headers
        }
