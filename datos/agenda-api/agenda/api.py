from datetime import datetime

from fastapi import FastAPI, HTTPException
from fastapi.responses import PlainTextResponse

from .datos import cargar
from .exportar import a_ics
from .horarios import abierto
from .precios import parse_precio
from .traducciones import texto

app = FastAPI(title="agenda-api")


def _ficha(e: dict, idioma: str) -> dict:
    return {
        "id": e["id"],
        "municipio": e["municipio"],
        "titulo": texto(e, "titulo", idioma),
        "fecha": e["fecha"],
        "inicio": e.get("inicio"),
        "fin": e.get("fin"),
        "lugar": e.get("lugar"),
        "precio": parse_precio(e.get("precio")),
    }


@app.get("/eventos")
def listar(municipio: str, q: str | None = None, idioma: str = "es",
           pagina: int = 1, por_pagina: int = 20):
    eventos = cargar()
    if q:
        eventos = [e for e in eventos if q.lower() in e["titulo_es"].lower()]
    else:
        eventos = [e for e in eventos if e["municipio"] == municipio]
    inicio = pagina * por_pagina
    return [_ficha(e, idioma) for e in eventos[inicio:inicio + por_pagina]]


@app.get("/eventos/ahora")
def ahora(municipio: str, idioma: str = "es"):
    momento = datetime.now()
    return [_ficha(e, idioma) for e in cargar()
            if e["municipio"] == municipio and abierto(e, momento)]


@app.get("/eventos/{evento_id}.ics", response_class=PlainTextResponse)
def ics(evento_id: str):
    for e in cargar():
        if e["id"] == evento_id:
            return a_ics(e)
    raise HTTPException(404, "No existe ese evento")


@app.get("/eventos/{evento_id}")
def detalle(evento_id: str, idioma: str = "es"):
    for e in cargar():
        if e["id"] == evento_id:
            return _ficha(e, idioma)
    raise HTTPException(404, "No existe ese evento")
