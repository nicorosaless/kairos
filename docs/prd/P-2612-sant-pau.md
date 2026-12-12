# KAIROS · Plan de implementación para la Unitat de Memòria de Sant Pau

12 de diciembre de 2026 · Porks in Paris · Estudio sintético NEURO-RUTA 02 v2.1

## Decisión y criterio de éxito

Coordinación debe poder contestar, al perder una franja de imagen, qué visitas peligran, qué cambios permitirían recuperarlas, cuánto cuestan a cada familia y qué debe confirmar el servicio externo. El prototipo de investigación mide si el núcleo de planificación es viable. El siguiente paso es validar la decisión con quien lleva la agenda.

El hospital gestiona alrededor de doce ensayos pequeños. El producto entra por las exportaciones actuales. Aspira a ser el espacio de coordinación de la unidad y, después, un motor reutilizable. El repositorio es independiente de Argmin. Adopta su separación entre evidencia, modelo, plan y evaluación. La prioridad es que coordinación pueda verificar una decisión, primero con datos del reto y luego en un piloto en paralelo con su proceso habitual.

### Qué está construido

- En `lab/` hay un experimento de investigación con Python 3.12 y OR-Tools 9.14.6206. Lee los once CSV logísticos originales, programa toda la cohorte, simula E01–E04 y calcula dos pruebas de inviabilidad para E05–E06. El registro clínico de ejemplo pertenece a la vía complementaria.
- `lab/audit.py` verifica las agendas completas desde los datos, sin importar el solver. Comparte con la búsqueda la lectura de CSV y tipos básicos. Comprueba el conjunto de actividades, los tiempos, los recursos, la disponibilidad y los compromisos aplicables. R10 requiere además la aprobación de coordinación en el producto. Las salidas actuales son propuestas.
- `results/comparador.html` permite explorar cada participante y cambiar los minutos de viaje por día. `results/report.json` contiene métricas, huellas y certificados. Cada CSV de salida contiene participante, visita, actividad, fecha, inicio, fin y recursos. Las fechas y horas son locales de Madrid.
- El laboratorio es material asistido por IA para comprobar hipótesis. Las bases publicadas permiten asistencia de IA y reservan al equipo la generación directa del código final de competición. Mantener el experimento identificado al preparar la entrega. [Bases](https://bitsxlamarato.fib.upc.edu/mybits/terms_and_conditions/)

## Reproducir la prueba

Desde la raíz del worktree, con los once CSV de la [carpeta oficial](https://drive.google.com/drive/folders/1Svs0Y9E7ZqKNHK9g8aBSoVZFJ_8ztoH2) en `data/`. Las entradas y propuestas quedan locales. Una discrepancia en la huella indica que hay que revisar la versión de la instancia antes de comparar.

```bash
sha256sum -c data.sha256
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/experiment.py
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/check_experiment.py -v
python3 lab/audit.py results/E03.csv --scenario E03 --base results/compact.csv
python3 lab/compare.py
```

La referencia temporal es 31/01/2027 00:00. AP001 y AP002 son las únicas confirmaciones de origen. Se generan el resto de citas antes de inyectar incidencias. Cada escenario nace de la misma copia de `compact.csv`. Para la simulación se consideran ejecutadas según agenda las actividades que ya terminaron al ocurrir el evento. También se fija cualquier actividad iniciada. En un piloto hará falta un estado explícito de ejecución.

### Resultados reproducidos en CPU local y Colab

| Método | Días-persona | Espera libre (min) | Traslado interno (min) | Estancia (min) |
|---|---:|---:|---:|---:|
| Primer hueco por prioridad de procedimiento | 189 | 3.170 | 1.755 | 28.725 |
| Mismos días, recursos y orden, horas reajustadas | 189 | 775 | 1.755 | 26.330 |
| Primera solución CP-SAT por visita | 173 | 6.342 | 1.955 | 32.337 |
| CP-SAT compacto y ajuste horario conjunto | 148 | 410 | 2.270 | 26.580 |

En las cuatro agendas se comprueban 478 actividades, 80 visitas y 10 personas. La referencia de primer hueco es experimental. Sant Pau entregó dos citas confirmadas y ningún histórico de ejecución contra el que calcular el ahorro real. Los ocho CSV producidos en las dos máquinas coincidieron en sus métricas y los doce primeros caracteres de SHA-256. En una ejecución local el plan compacto tardó alrededor de 1,4 s y en Colab CPU, 4,0 s. El tiempo mide la búsqueda, sin importar dependencias, verificar ni exportar.

La estancia diaria va del inicio de la primera prueba al final de la última. La espera libre excluye el mayor entre el descanso y el traslado exigibles. Se asignan cinco minutos dentro del mismo edificio y quince entre edificios. Para actividades seguidas en la misma sala se usa conservadoramente el mismo mínimo de cinco, incluido dentro de los diez de preparación del recurso. El tiempo de viaje desde casa es una hipótesis editable.

Con el primer hueco reajustado, la diferencia a favor del plan compacto en minutos para las diez personas es **41 × viaje diario de ida y vuelta − 250**. A 30 minutos, el resultado hipotético es 16 h 20 min. El equilibrio agregado está en 6,10 minutos. P002 necesita más de 25 minutos para salir ganando por tiempo. Evaluar las alternativas por persona antes de adoptar una política común.

### Modelo ejecutado y límites

1. Reservar un profesional o equipo y un espacio compatibles dentro de intervalos FREE, incluyendo 10 minutos posteriores por recurso. Mantener BUSY y las reservas de origen. La disponibilidad del acompañante de NPS coincide con la del participante según LLEGEIX-ME.
2. Recorrer participantes por ID. Probar D0 dentro del rango, por proximidad a la fecha preferida. Construir basal, selección y seguimientos con el mismo D0. Reservar en el calendario compartido cuando se hayan encontrado todas las visitas de esa persona.
3. En cada visita, CP-SAT usa inicios enteros en minutos, dominios de disponibilidad, precedencias, latencias, límites de actividad diaria, traslados y separación de PET. Objetivos locales en orden de prioridad para reparación, cambios de hora, días de asistencia y extensión temporal de la visita. Se prefiere conservar el par de recursos si sigue disponible.
4. Una segunda optimización conjunta desplaza las horas manteniendo días, recursos y orden para reducir la estancia. Esta operación conserva las fechas de informes disponibles a las 08:00, primera hora posible en los datos.
5. Se limita la búsqueda por visita y se separan selección y basal en fechas distintas. Esto puede descartar soluciones válidas. Hay evidencia de factibilidad de la cohorte y queda abierta la optimalidad global. Si falla la búsqueda local se conserva el estado desconocido.

### Pruebas que deben seguir pasando

| Caso | Resultado verificado sobre el escenario sintético | Regresión que detectar |
|---|---|---|
| E01 | RM de P001 el 02/02 a las 13:00, un cambio | Una cita a las 13:01 excede el calendario por el margen posterior |
| E02 | Un cambio para reprogramar el consentimiento | Impedir pruebas anteriores y conservar AP002 |
| E03 | Nueve cambios en P001, P002 y P005, 152 días-persona | La búsqueda acotada a los dos afectados se agota. Ampliar a P005 permite una solución. El mínimo global de cambios queda abierto |
| E04 | Se mueven validación y cierre de P001 al 08/02 | El informe retrasado impide validar el 05/02 |
| E05 | P003 solo puede elegir el martes 23/02 como D0. En ±2 días caben 240 min frente a 310 obligatorios | Un hueco de administración por sí solo resulta insuficiente |
| E06 | Cero PET antes de acabar la última ventana de selección el 19/03 | Faltan 10 PET amiloide y 4 tau activados. Las 30 h 20 min incluyen márgenes y son una cota inferior. Hay que ubicar cada franja antes de afirmar suficiencia |

## Plan de ejecución desde el laboratorio

### 1 · Confirmar la decisión con coordinación durante la hackathon

Pedir al mentor que reconstruya una avería reciente sin identificadores. Registrar quién detecta, consulta, negocia, valida y comunica. Medir por separado tiempo de trabajo y tiempo hasta respuesta de otro servicio. Recoger las respuestas junto a cada regla y su fuente.

- ¿Radiología comparte huecos libres, concede cupos o devuelve una cita cerrada? Para huecos visibles usar intervalos. Para solicitudes externas proponer un rango de fechas y una lista de comprobaciones, marcando la reserva como pendiente.
- ¿Qué pueden exportar de forma autorizada, qué campos llevan marcas temporales y qué documento evita volver a teclear? Elegir una entrada y una salida reales de la unidad.
- ¿Qué pesa más ante conflicto entre familias, la menor carga del participante, el número de llamadas, el margen antes del cierre o las citas conservadas? Mostrar P002 y E03 para que elijan en una situación concreta.
- ¿Qué cambios puede aprobar coordinación y cuáles requieren a otro profesional? Identificar al responsable del estudio que revisará el modelo y al interlocutor de sistemas.

Si la disponibilidad externa es desconocida, la primera versión para el piloto prioriza alertas de ventana y rangos para solicitar pruebas. Solo una disponibilidad confirmada admite propuestas con hora concreta.

### 2 · Modelo versionado y comparación reproducible

- Extraer las reglas particulares de NEURO-RUTA que ahora están en Python a tipos parametrizados. Cada regla lleva ID, versión efectiva, fuente, parámetros, estado de confirmación y responsable. Añadir un ejemplo válido y otro que viole exactamente esa regla.
- Usar las claves estudio, versión, participante, visita y actividad. Separar identidad de recurso de su pertenencia al estudio. Conservar instantáneas de agenda, fecha de corte y origen de las reservas.
- Implementar E11 con un segundo protocolo ficticio pequeño, ventanas distintas y el mismo equipo PET. Probar conflicto cruzado, recurso alternativo y una enmienda que invalide únicamente propuestas futuras. Aceptación al añadir el segundo estudio por configuración y detectar una colisión real entre estudios.
- Endurecer el evaluador contra duplicados, datos ausentes y cambios de esquema. Separar plan completo, plan parcial con pendientes enumerados, entrada incompleta, inviabilidad demostrada y búsqueda interrumpida. El validador bloquea toda propuesta con infracciones.

### 3 · Optimización, robustez y coste de capacidad

- Usar la solución verificada como punto de partida. Para cada incidencia, fijar completadas y recursos externos. Abrir la visita afectada y después visitas que ocupan el mismo recurso dentro de la ventana. Ampliar la vecindad de búsqueda en iteraciones hasta agotar el presupuesto. Conservar el mejor plan válido encontrado.
- Probar una formulación conjunta con D0 variable, calendario compartido y elección explícita del par de recursos. Comparar contra primer hueco, primer hueco reajustado y descomposición actual con iguales entradas y presupuesto. Registrar estado, cota y motivo de parada por objetivo. Validar después de cada mejora.
- Exigir reglas duras, maximizar cobertura de visitas completas si la cobertura total es imposible y escalar las excepciones. En el conjunto factible minimizar cambios confirmados, días, carga de la peor persona, espera y desviación de D0. Confirmar el orden con el hospital y producir alternativas no dominadas variando presupuestos de días y cambios.
- Para saturación, generar franjas extraordinarias hipotéticas de equipo y sala, minimizar aperturas y volver a validar. Para cada alternativa mostrar el recurso, fecha, duraciones, participantes recuperados y quién debe autorizar. Una cota de minutos no garantiza que las franjas encajen.
- Evaluar con incidencias independientes y simulaciones adicionales claramente etiquetadas. El benchmark posterior en MN5 paralelizará combinaciones de tamaño, semilla, método y presupuesto por CPU. Preservar datos, versión de OR-Tools, semilla, hash, número de hilos, tiempo y métricas por persona. Separar escalado con capacidad fija de escalado proporcional. Probar primero una sola réplica offline en nodo GPP cuando llegue el acceso.

### 4 · Demostración operativa y validación humana

Construir una vista de escritorio con agenda por persona y recurso, línea temporal, cambios resaltados y un panel de reglas. Flujo de cinco minutos propuesto.

| Minuto | Acción | Evidencia |
|---|---|---|
| 0–1 | Abrir datos, restricciones y cohorte | Dos citas de origen, 478 actividades planificadas, informe del validador |
| 1–2 | Comparar las dos estrategias y variar el viaje | Efecto agregado y por participante |
| 2–3:30 | Bloquear PET el 3 de febrero | Mostrar dos afectados, ampliación a un tercero y las citas que cambian |
| 3:30–4:30 | Restringir P003 o cerrar PET | Explicar la contradicción con fechas y cantidades |
| 4:30–5 | Revisar cambios y proponer piloto | Exportación revisable y petición de una sesión con coordinación |

Toda aprobación debe cotejar la versión de la agenda con la utilizada para calcular, revalidar y registrar actor, hora, motivo, antes, después e impacto. Si se ha modificado una reserva concurrentemente, invalidar la propuesta y recalcular. Una repetición de la misma confirmación debe ser idempotente. El piloto empieza en modo de lectura y comparación. Las reservas oficiales siguen el circuito autorizado de Sant Pau.

### 5 · Piloto propuesto de cuatro a seis semanas

- Semana 1. Conseguir referente de la unidad y de sistemas. Acordar un ensayo, escenario frecuente, indicador principal, circuito de validación y criterios de parada. Confirmar con el hospital alojamiento, protección de datos, permisos, conservación y requisitos de promotor y evaluación ética aplicables. Trabajar con datos sintéticos hasta disponer de una vía autorizada.
- Semana 2. Reconstruir casos pasados usando solo lo conocido en el momento de la incidencia. Medir minutos activos de coordinación, reintroducciones de datos, cambios, días, tiempos de espera y diferencias de criterio. Investigar cada contradicción antes de ajustar el modelo.
- Semanas 3–4. Comparar en paralelo con el proceso habitual. Medir qué propuestas aceptaría el coordinador, qué tuvo que corregir y por qué. Registrar también fallos de importación, trabajo de revisión y días con calendarios desactualizados. Revisar semanalmente con Nico.
- Semanas 5–6. Probar un segundo protocolo si el primero supera la revisión. Proponer como umbral inicial cero violaciones verificadas en propuestas aceptables, una reducción de al menos 30 % de la mediana de minutos activos por incidencia, ausencia de doble captura y revisión de toda persona cuya carga aumente. Acordar los umbrales y el tamaño de muestra con la unidad antes de medir. Con pocos casos, ampliar la observación.
- Decisión de continuidad. Documentar resultados observados, incertidumbre, incidencias abiertas, coste de mantenimiento y responsables. Acordar con IR Sant Pau y UPC el vehículo de colaboración, mantenimiento y licencia si procede. La integración con sistemas de producción necesita una decisión institucional posterior.

## Fuentes

- [Enunciado de la Unitat de Memòria](https://drive.google.com/file/d/1K2RxRrD9x-tqZdE3JYg5ZndiqqHy1f4o/view)
- [Protocolo NEURO-RUTA 02 v2.1](https://drive.google.com/file/d/1UbwHD50ZUnP9rl1_CD6Ui71-_oe76dgR/view)
- [Materiales de Sant Pau](https://drive.google.com/drive/folders/1rcjSztMDRBEVXzN4H_wGWOW-BqP_qmsU)
- [Innovación y transferencia del IR Sant Pau](https://www.recercasantpau.cat/es/innovacion-y-transferencia-tecnologica)
- [Digital Health Validation Center](https://ehealthvalidationcenter.santpau.cat/es/)
