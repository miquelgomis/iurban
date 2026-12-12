"""Precio de un evento, tal como lo escriben los ayuntamientos en el panel."""


def parse_precio(valor):
    """Devuelve el precio en euros (float) o None si no se sabe."""
    if valor is None:
        return None
    if isinstance(valor, (int, float)):
        return float(valor)
    txt = valor.strip().lower()
    if txt == "gratis":
        return 0.0
    return float(txt.replace("€", "").replace(",", ".").strip())
