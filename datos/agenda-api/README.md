# agenda-api

API de la agenda de eventos que usan varios ayuntamientos (Peñarrota, Sotoalbo y Villaclara).
La consumen la app móvil, la web y los tótems de cada municipio; ninguno de esos clientes está en este repositorio.

```bash
pip install fastapi uvicorn pytest
uvicorn agenda.api:app --reload
pytest
```

Los eventos de ejemplo están en `agenda/eventos.json`. Las horas son hora local de España.
