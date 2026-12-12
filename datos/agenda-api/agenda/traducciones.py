"""Textos de un evento en el idioma pedido."""


def texto(evento: dict, campo: str, idioma: str):
    return evento.get(f"{campo}_{idioma}")
