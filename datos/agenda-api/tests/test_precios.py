from agenda.precios import parse_precio


def test_gratis():
    assert parse_precio("gratis") == 0.0


def test_numero():
    assert parse_precio(12) == 12.0


def test_euros_con_coma():
    assert parse_precio("3,50") == 3.5


def test_desconocido():
    assert parse_precio(None) is None
