"""Exportación de un evento a iCalendar (.ics) para añadirlo al calendario del móvil."""
from datetime import datetime, timezone


def _marca(fecha: str, hora: str) -> str:
    dt = datetime.fromisoformat(f"{fecha}T{hora}")
    return dt.replace(tzinfo=timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def a_ics(evento: dict) -> str:
    lineas = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//agenda-api//ES",
        "BEGIN:VEVENT",
        f"UID:{evento['id']}@agenda-api",
        f"DTSTART:{_marca(evento['fecha'], evento['inicio'])}",
        f"DTEND:{_marca(evento['fecha'], evento['fin'])}",
        f"SUMMARY:{evento['titulo_es']}",
        "END:VEVENT",
        "END:VCALENDAR",
    ]
    return "\r\n".join(lineas) + "\r\n"
