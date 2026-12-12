from datetime import datetime

from agenda.horarios import abierto

CONCIERTO = {"fecha": "2026-12-12", "inicio": "20:00", "fin": "21:30"}
VERBENA = {"fecha": "2026-12-13", "inicio": "23:00", "fin": "02:00"}


def test_concierto_en_curso():
    assert abierto(CONCIERTO, datetime(2026, 12, 12, 20, 45))


def test_concierto_terminado():
    assert not abierto(CONCIERTO, datetime(2026, 12, 12, 22, 0))


def test_todo_el_dia():
    assert abierto({"fecha": "2026-12-19", "todo_el_dia": True}, datetime(2026, 12, 19, 9, 0))


def test_verbena_nocturna():
    assert abierto(VERBENA, datetime(2026, 12, 13, 23, 30))
