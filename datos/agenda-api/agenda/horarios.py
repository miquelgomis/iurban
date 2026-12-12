"""Horarios de los eventos: ¿está en curso en un momento dado?"""
from datetime import datetime, time


def _hora(txt: str) -> time:
    h, m = txt.split(":")
    return time(int(h), int(m))


def abierto(evento: dict, momento: datetime) -> bool:
    """True si el evento está en curso en `momento` (hora local)."""
    if evento.get("todo_el_dia"):
        return evento["fecha"] == momento.date().isoformat()
    if evento["fecha"] != momento.date().isoformat():
        return False
    inicio = _hora(evento["inicio"])
    fin = _hora(evento["fin"])
    return inicio <= momento.time() < fin
