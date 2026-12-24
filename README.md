# Kairos

Kairos planifica las visitas de los ensayos clínicos de un hospital y las reorganiza cuando falla una máquina o alguien no puede ir. Lo hizo el equipo Porks in Paris en la hackathon BitsxLaMarató 2026, para el reto de la Unidad de Memoria de Sant Pau, que lleva ensayos de Alzheimer.

**[Ver el vídeo (1 min 24 s)](https://drive.google.com/file/d/1m_GShisff1cqPk4gwYgySvHVh0IeN71K/view)**

![Propuesta de Kairos ante una avería del PET, con las citas que se mueven y la ventana del protocolo de cada una](docs/img/propuesta.png)

## El problema

Cada paciente de un ensayo sigue un protocolo. Las pruebas tienen un orden, unas fechas límite y necesitan una máquina, una sala y un profesional libres a la vez. Si el PET se avería un día, mover una cita puede dejar sin hueco a otra persona o incumplir el protocolo.

La demo tiene 503 citas de 15 participantes en dos ensayos que comparten equipos. Todos los datos son sintéticos.

## Cómo lo resuelve

1. **Mide el alcance.** Al registrar una avería o una ausencia, Kairos localiza las citas afectadas.
2. **Busca una solución.** El motor usa CP-SAT, el optimizador de Google OR-Tools. Primero intenta mover solo las citas afectadas. Si no basta, abre también las de la misma visita y las que compiten por el mismo equipo.
3. **Ofrece alternativas.** Una cambia el menor número de citas y otra evita viajes extra al hospital. Si coinciden, enseña una sola.
4. **Comprueba el resultado.** Un auditor que no usa el optimizador revisa la agenda entera antes de mostrarla.
5. **Decide una persona.** Coordinación aprueba o rechaza, y la decisión queda en el historial.

Con la agenda inicial, una avería del PET el 3 de febrero da a elegir entre mover 7 citas con 1 día extra de hospital o mover 8 sin ningún día extra. En la captura y en el vídeo son 4 y 5 porque antes se ha aprobado el cambio que pidió una familia.

![Calendario semanal de Kairos con las citas de los dos ensayos](docs/img/calendario.png)

La interfaz está en catalán. Las capturas y el vídeo están traducidos al castellano.

## Resultados con los datos del reto

| Pregunta | Resultado |
|---|---|
| ¿Cuántos días de hospital necesita el ensayo principal? | 143 días-persona, frente a 189 si se coge siempre el primer hueco libre |
| ¿Aguanta los imprevistos? | Tiene respuesta para las 106 incidencias simuladas de PET, resonancia, ausencias e informes |
| ¿Por qué no menos días? | El mínimo es 140, pero esa agenda deja 14 de las 106 incidencias sin solución |
| ¿Caben los 5 pacientes del segundo ensayo? | Sí, con 11 h 20 min más de PET, y la agenda resiste las 274 incidencias dobles simuladas |

Un día-persona es un día en que una persona tiene que ir al hospital. El [plan de investigación](docs/prd/P-2612-sant-pau.md) explica las cotas, los experimentos y sus supuestos.

## Límites

- Es un prototipo. No está conectado a ningún sistema de Sant Pau ni se ha probado con pacientes.
- Los mensajes a las familias son simulados. No sale ninguno.
- La reparación optimiza dentro del grupo de citas que abre y con un tiempo máximo. No garantiza el óptimo de toda la agenda.
- No hay autenticación. No introduzcas datos personales.

## Ejecutarlo

Necesitas Node 22.12 o posterior, npm, [uv](https://docs.astral.sh/uv/) y los CSV del reto. El repositorio no los incluye, así que con un clon limpio la demo no arranca. La [guía de la demo](docs/guia-demo.md), en catalán, explica dónde copiarlos y cómo generar el resto de los ficheros.

```bash
./scripts/demo
```

Abre http://127.0.0.1:8766/ para trabajar con la agenda o http://127.0.0.1:8766/#demo para el recorrido guiado.

Para pasar las pruebas de Python:

```bash
.venv/bin/python -m pytest -q
.venv/bin/python -m unittest discover -s lab -p 'check_*.py'
```

## Código

| Carpeta | Contenido |
|---|---|
| `apps/api` | API en FastAPI, motor de reparación, diagnóstico de capacidad e historial |
| `apps/web` | Interfaz en React y TypeScript |
| `lab` | Planificador, auditor y experimentos |
| `protocols` | Protocolo del segundo ensayo, que es una hipótesis del equipo |
| `docs` | Plan de investigación y guía de la demo |

Desarrollamos el proyecto con ayuda de agentes de IA. La [guía](docs/guia-demo.md) detalla ese punto y las bases de la hackathon.
