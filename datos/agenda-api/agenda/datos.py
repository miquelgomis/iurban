"""Carga del catálogo de eventos."""
import json
from pathlib import Path

_RUTA = Path(__file__).with_name("eventos.json")


def cargar() -> list[dict]:
    return json.loads(_RUTA.read_text(encoding="utf-8"))
