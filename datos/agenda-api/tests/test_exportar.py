from agenda.exportar import a_ics


def test_ics_tiene_evento():
    ics = a_ics({"id": "ev-1", "titulo_es": "Prueba", "fecha": "2026-12-12", "inicio": "20:00", "fin": "21:00"})
    assert "BEGIN:VEVENT" in ics
    assert "SUMMARY:Prueba" in ics
