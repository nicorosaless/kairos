# KAIROS · Plan de implementación para la Unitat de Memòria de Sant Pau

12 de diciembre de 2026 · Porks in Paris · Estudio sintético NEURO-RUTA 02 v2.1

## Decisión y criterio de éxito

Coordinación debe poder contestar, al perder una franja de imagen, qué visitas peligran, qué cambios permitirían recuperarlas, cuánto cuestan a cada familia y qué debe confirmar el servicio externo. El prototipo de investigación mide si el núcleo de planificación es viable. El siguiente paso es validar la decisión con quien lleva la agenda.

El hospital gestiona alrededor de doce ensayos pequeños. El producto entra por las exportaciones actuales. Aspira a ser el espacio de coordinación de la unidad y, después, un motor reutilizable. El repositorio es independiente de Argmin. Adopta su separación entre evidencia, modelo, plan y evaluación. La prioridad es que coordinación pueda verificar una decisión, primero con datos del reto y luego en un piloto en paralelo con su proceso habitual.

## Actualización matemática del 12 de diciembre

La nueva búsqueda acopla selección y basal. Permite compartir día cuando se cumplen el orden de cierre, los descansos, los traslados y el máximo diario. Cada actividad elige explícitamente su par de recursos y ocupa ambos durante el margen posterior. Las citas de origen se conservan en el escenario base. La hipótesis de que las dos visitas pueden coincidir en un día se apoya en R02, R04 y R12 y requiere confirmación operativa al hablar con la unidad.

### Dos objetivos con cotas verificables

Para cada persona contamos fechas distintas de asistencia y la diferencia absoluta en días naturales entre la fecha de la administración basal y la preferida. Sumamos ambas métricas por separado. Un adelanto de una persona y un retraso de otra se acumulan. Cada participante debe completar su programa íntegro.

1. Los seguimientos tienen ventanas disjuntas relativas al mismo D0. Para cada uno se redondean hacia arriba los minutos activos divididos por el máximo diario personal. Las cotas sumadas de W4, W8, W12, W16, W20 y W24 son 11, 20, 20, 20, 11 y 15 días-persona. Total de 97.
2. Para selección y basal, por participante y presupuesto de días compartidos, una relajación de CP-SAT ignora la hora, los traslados y la competencia entre pacientes. Retiene la disponibilidad por fecha, los días con recursos, las reservas fijas, las duraciones, el límite diario, el orden por fecha, la separación de PET y la demora de informes. Toda agenda admitida por el verificador induce una asignación admisible en la relajación. Solo se usan resultados OPTIMAL o INFEASIBLE para establecer cotas. La relajación requiere al menos cinco días para P001, P005 y P006, y cuatro para los siete restantes. Total de 43.
3. La suma da un mínimo teórico de 140. De cada participante se conservan las combinaciones de días y desviación que mejoran la anterior. La programación dinámica suma las posibilidades de una persona a la vez y descarta pares dominados. El límite de desviación individual se alcanza en cuanto D0 coincide con el día admisible más próximo en la relajación.
4. Para cada punto calculamos una agenda al minuto con los recursos compartidos. Cada bloque minimiza la suma de estancias diarias con presupuesto de búsqueda acotado. Si una persona queda bloqueada, el motor puede reabrir el seguimiento del grupo y cambiar la prioridad. Un ajuste conjunto final reorganiza las horas manteniendo orden, días y recursos. Se verifica el CSV completo, incluidas las colisiones entre personas. Alcanzar los límites inferiores con soluciones válidas certifica la frontera exacta en los dos objetivos.

| Días-persona | Desviación mínima de D0, días | Estancia, min | Espera libre, min | Cambios E03 | Personas afectadas por E03 |
|---:|---:|---:|---:|---:|---:|
| 140 | 11 | 25.860 | 80 | 4 | 4 |
| 141 | 8 | 25.815 | 50 | 4 | 4 |
| 142 | 6 | 25.830 | 50 | 7 | 4 |
| 143 | 4 | 25.845 | 50 | 9 | 6 |
| 144 | 3 | 25.830 | 60 | 8 | 5 |
| 145 | 2 | 25.860 | 55 | 9 | 6 |

Para una primera conversación proponemos 141 días. Frente a 140, P001 asiste un día más y su fecha basal pasa del 18 al 15 de febrero, su preferencia. Su estancia acumulada aumenta cinco minutos. La estancia de la cohorte baja 45 minutos. La conveniencia de ese día adicional le corresponde decidirla a coordinación con la persona. A 145 días las fechas solo se apartan de las preferencias en P003 y P010, un día cada una por disponibilidad. Los días cuentan asistencia por persona, no días de apertura de hospital.

Como comprobación manual de la cota, la RM y el PET amiloide tienen calendarios disjuntos y requieren informes posteriores para la validación. Hacen falta al menos tres fechas de selección y otra para D0. P001 ya tiene fijos consentimiento y RM en dos días distintos sin PET, y requiere PET, revisión posterior y D0. P005 solo puede hacer sus dos PET los viernes. Para que la selección dure tres días, tendría que cerrarla el viernes del PET tau. Ningún D0 válido permite compartir ese viernes con la basal de 310 minutos. P006 dispone de 180 minutos activos diarios. En cuatro días la última jornada sería D0, con 140 minutos ocupados por administración y cierre. La evaluación de 75 minutos y la visita de 45 minutos deben quedar en la tercera jornada junto a la extracción previa de 30 minutos y los 40 minutos de validación y cierre de selección. Suman 190. Estos tres casos requieren una quinta fecha.

El alcance de esta demostración es el escenario sintético base, con AP001 y AP002 fijas y la activación original de tau. La estancia, las esperas, la equidad y la resiliencia quedan como métricas observadas. Los óptimos de cada bloque se condicionan a las reservas previas. En el informe se conservan los estados y las cotas locales de la búsqueda. Un bloqueo de un orden de asignación concreto puede desaparecer al cambiar el orden.

### Reparación y siguiente decisión de producto

Cada incidencia E01–E04 parte de su agenda base. Se abren a la vez las selecciones de toda la cohorte, con basal y seguimientos fijos. Se conservan las actividades iniciadas y las reservas confirmadas salvo cancelación. Se minimizan primero las citas modificadas en hora, sala o profesional y después la suma de desplazamientos absolutos de inicio en minutos. La optimalidad de una reparación queda limitada a esa vecindad. Si la incidencia ya es compatible con el plan, se conserva íntegro.

Al liberar AP001 o AP002 se reúnen los tramos contiguos disponibles. Para E02 se ha supuesto que el participante no puede asistir durante la franja cancelada completa. Es una interpretación conservadora para validar con coordinación. El validador comprueba por separado la fecha de corte y los cierres.

La revisión de Neon 4 high prioriza confirmar la visibilidad de las agendas externas antes de escalar. La pregunta de campo es qué vio realmente coordinación en las últimas cinco solicitudes de PET y RM. Si recibe citas cerradas, el piloto las tratará como fijas y mostrará rangos de solicitud, alertas y repercusiones. Si ve huecos reservables, podrá seleccionar franjas. Probar E11 con dos protocolos y una sala compartida antes de gastar cómputo en barridos de rendimiento.

En E03, sobre la agenda de 140 días, se trasladan los PET de P001 y P002 del 3 al 5 de febrero. Los de P003 y P004 pasan del día 5 al 19 y al 17, respectivamente. Cambian cuatro citas, el total pasa a 141 días-persona y el cálculo local tardó 2,64 s. La misma avería sobre la agenda de 145 días obliga a revisar más compromisos. Para comparar algoritmos se debe congelar primero la misma agenda de origen.

### Capacidad inversa y cruce de ensayos · E09 y E11

La pregunta de coordinación es cuántos participantes nuevos caben con la agenda de hoy y qué habría que negociar para admitir al siguiente. En la agenda de 141 días-persona, respetando las 478 citas, **caben dos sin ampliar PET**. La tercera y cuarta alta cuestan 30 minutos adicionales cada una. La quinta exige otros 130. Un hueco de 100 minutos libres al final de la mañana se convierte en un PET completo con media hora más. Agotadas esas oportunidades, hay que abrir una sesión completa.

El segundo ensayo **IMAGEN-PILOTO** es una hipótesis del equipo, configurada en `protocols/imaging.json`. Cinco personas con igual disponibilidad de lunes a viernes de 08:00 a 15:00 deben completar consentimiento, RM, PET amiloide, revisión y evaluación neuropsicológica en días diferentes. La ventana PET v1.0 va del 3 al 26 de febrero de 2027. La v1.1 es un escenario separado con siete días más. Cada CSV conserva estudio y versión. Los códigos de persona se repiten entre ensayos deliberadamente. Suponemos personas distintas y recursos físicos comunes. La incorporación de pacientes que participen en varios estudios requiere resolver su identidad con el hospital.

| Política sobre la agenda de 141 días | Minutos extra para 1, 2, 3, 4 y 5 altas | Propuesta para 5 altas |
|---|---|---|
| Conservar todas las citas | 0 · 0 · 30 · 60 · 190 | Ampliar el 19 y 24 de febrero de 14:00 a 14:30 y abrir el 23 de 08:00 a 10:10 |
| Ajustar horas de PET el mismo día | 0 · 0 · 30 · 60 · 90 | Adelantar P004 el 5 de febrero de 11:50 a 10:10. Ampliar el 5, 19 y 24 de 14:00 a 14:30 |
| Reubicar PET amiloides aislados con horario ordinario | 0 · 0 · 0 · 0 · 0 | Cambiar P007 del 17/02 al 03/03, P008 del 26/02 al 05/03 y P010 del 26/02 al 12/03 |
| Conservar citas bajo la hipotética v1.1 | 0 · 0 · 0 · 0 · 30 | Ampliar el 24 de febrero de 14:00 a 14:30. Los dos últimos PET del segundo ensayo pasan a marzo |

Son ejemplos óptimos dentro de cada política. Puede haber empates. Las cuatro agendas tienen 503 actividades y mantienen los días de asistencia, las fechas basales y la estancia total de NEURO-RUTA. Cambiar fechas reduce el margen para imprevistos antes de la revisión. Para P007 quedan tres días naturales entre PET y revisión, frente a diecinueve antes. Confirmar con coordinación el margen mínimo operativo, la disponibilidad de las familias y quién puede autorizar las ampliaciones de equipo, personal y sala. La versión de protocolo se elige explícitamente antes de resolver.

Si la agenda sigue en borrador, incorporar el segundo ensayo a la decisión inicial. Con las cinco altas de v1.0 y las citas propias de cada borrador protegidas, los mínimos de PET extra para las agendas de 140 a 145 días-persona son **30, 190, 60, 540, 420 y 565 minutos**. La de 140 permite pedir solo media hora el 26 de febrero, de 14:00 a 14:30. El D0 de P001 se aleja tres días de su preferencia. Estos costes corresponden a seis agendas concretas. Pueden existir otras con los mismos días y desviación que dejen más huecos. Cambiar de borrador tras confirmar citas requeriría evaluar todos los cambios entre agendas.

#### Cómo se demuestra cada mínimo

1. En cada fecha y para cada número posible de PET nuevos, CP-SAT calcula el horario de menor ampliación simultánea de PET01 y PET_SALA. Cada uso ocupa 120 minutos más 10 de preparación. Solo se permite prolongar desde las 14:00 hasta las 15:00 una sesión libre hasta las 14:00, o proponer una sesión desde las 08:00 hasta como máximo las 14:00 en lunes, martes o jueves sin agenda previa. Se excluyen cierres y ocupaciones. Son supuestos de negociación. Los minutos se cuentan una vez para el par y no representan coste económico.
2. Si se permite retocar horas, el PET de selección original sigue dentro del horario ordinario y conserva fecha, recursos y orden respecto a otras actividades de esa persona. El resto de sus citas queda fijo. Para el segundo estudio las demás visitas dependen del día del PET y no de la hora, por lo que basta conservar el mejor patrón por fecha y cantidad.
3. La programación dinámica combina patrones ignorando las otras visitas para obtener una cota inferior. El modelo conjunto selecciona a lo sumo un patrón por fecha y asigna las demás pruebas con recursos compartidos y precedencias. Minimiza por orden minutos adicionales, citas modificadas, fechas de apertura y desplazamiento absoluto en minutos. Los 90 casos con aperturas permitidas alcanzan la cota. Elegir arbitrariamente un empate en el primer paso puede impedir la RM previa.
4. En la variante sin aperturas, se resuelven conjuntamente todos los PET nuevos y los amiloides de selección que eran la única cita de la persona en ese día. Solo se pueden trasladar a otro día vacío permitido entre consentimiento y revisión. Se minimizan citas trasladadas y luego días totales de desplazamiento. Para la agenda de 141, febrero ofrece como máximo 14 PET ordinarios, de los que 12 ya están ocupados. Con cinco altas hay que liberar al menos tres. El plan alcanza ese límite.
5. Se resolvieron 120 casos en CPU local con un hilo. Hubo 109 óptimos y 11 inviables, todos estos últimos bajo la política de reubicación sin aperturas. Un límite de cálculo interrumpe el experimento sin etiquetarlo como inviabilidad. El auditor vuelve a leer los CSV, comprueba los protocolos por separado y cruza todas las ocupaciones con preparación incluida. El modelo actual cubre un calendario PET continuo por día, un par de recursos y una secuencia lineal por participante nuevo. Las reglas de NEURO-RUTA todavía tienen lógica específica en Python.

#### Cierre total E06

El bloqueo original sigue siendo inviable. Los 10 PET amiloides y 4 tau de selección requieren 1.820 minutos. `results/capacity_E06_substitute.csv` recoge las 14 franjas disjuntas de la agenda de 141 días que habría que solicitar a otro equipo con sala propia. Mantener el resto de citas depende de disponer de ese par equivalente en el mismo edificio, con idénticos tiempos de traslado y de informe. Ningún recurso sustituto está confirmado. Este supuesto es independiente de las altas de E11.

### Robustez de la selección ante una incidencia

Para NEURO-RUTA con la basal y los seguimientos protegidos, proponemos **143R** como punto de partida. Es una agenda distinta de la anterior de 143 días-persona. Ambas tienen 478 actividades y 25.845 minutos de estancia. La original deja el PET tau de P008 para el 10 de marzo, día en que comienza su basal. Si PET cierra a las 08:00, la selección queda bloqueada. En 143R ese PET se programa el 24 de febrero. La desviación acumulada de las fechas basales preferidas aumenta de cuatro a cinco días.

#### Experimento local

Se enumeran las incidencias de una en una sobre las agendas originales. El periodo llega hasta el último día posible de selección, 19 de marzo de 2027. Se incluyen 14 días operativos de PET y 14 de RM con pérdida de equipo todo el día, 10 ausencias de jornada completa en la fecha del PET amiloide y 30 retrasos del informe de RM, de uno, tres o cinco días por persona. Las fechas de avería son idénticas para todas las agendas. Las ausencias e informes siguen la cita de cada participante.

Las 38 averías y ausencias se prueban con aviso a las 08:00 del día afectado y siete días antes, limitado al inicio de la simulación. El retraso solo se conoce cuando vence el plazo de entrega del informe, a las 08:00 del día siguiente a la RM. Así se obtienen 106 casos por agenda. Las actividades iniciadas antes del aviso quedan fijas. Se intenta reparar primero la selección de los afectados y, si hace falta, la selección de toda la cohorte. Se minimizan cambios y luego desplazamiento temporal dentro del alcance elegido. Las soluciones conservan la basal completa y todos los seguimientos. Se mantienen los requisitos de validación humana.

El escenario de referencia condiciona a que se produzca una incidencia y asigna un 25 % a cada familia, repartido uniformemente entre sus casos. El riesgo de no poder reparar es la suma de las probabilidades de los casos inviables. Cuatro perfiles adicionales asignan el 70 % a una familia y el 10 % a cada una de las otras tres. La enumeración da el valor exacto para estas distribuciones hipotéticas. La probabilidad de que ocurra una incidencia en Sant Pau sigue sin medir. El umbral de tres cambios ilustra la carga de coordinación y queda por validar.

| Agenda | Desviación de D0 | Sin solución con aviso el mismo día | Con aviso anticipado | Resuelto con ≤3 cambios el mismo día |
|---|---:|---:|---:|---:|
| 140 | 11 | 20,83 % | 6,90 % | 68,10 % |
| 141 | 8 | 9,64 % | 0 % | 78,21 % |
| 142 | 6 | 3,57 % | 0 % | 81,79 % |
| 143 | 4 | 1,79 % | 0 % | 78,93 % |
| 143R | 5 | 0 % | 0 % | 87,86 % |
| 144 | 3 | 0 % | 0 % | 86,07 % |
| 145 | 2 | 0 % | 0 % | 82,50 % |

En total, 742 evaluaciones produjeron 378 agendas intactas, 342 reparaciones óptimas dentro del alcance elegido y 22 inviabilidades con la basal fija. En 143R se conservó todo en 56 casos, se ajustó únicamente a los afectados directos en 34 y se reabrió la selección del grupo en 16. El peor caso por número de cambios fue la avería del PET del 3 de febrero. Hubo que cambiar siete citas de cuatro personas y la asistencia subió a 145 días-persona. La garantía de 143 días se refiere a la agenda inicial.

#### Por qué 143 es el mínimo robusto de esta instancia

Una avería de PET al inicio de la jornada en que está programado el tau obliga a buscar una fecha posterior. Si ya hay actividad basal ese día, la cita fija impide cerrar la selección a tiempo. Toda agenda robusta ante esos cierres cumple que el tau de selección se realiza en una fecha estrictamente anterior a cualquier actividad basal. Esta condición necesaria se añade a la relajación por fechas. El mínimo conjunto de selección y basal aumenta en un día para P001, P003 y P008, hasta 46 días-persona. Con los 97 de seguimiento, la frontera inferior de asistencia y desviación es **(143, 5), (144, 3), (145, 2)**.

Para construir 143R se ensayaron órdenes de asignación y márgenes de cinco días entre PET amiloide y basal, y seis u ocho para la RM según la disponibilidad semanal. Al planificar a las personas con tau se buscó otra fecha candidata de PET. Esas heurísticas solo guían la construcción. La prueba de suficiencia consiste en reproducir las 106 incidencias y validar cada respuesta al minuto. Las agendas 143R, 144 y 145 alcanzan los tres puntos de la cota, lo que certifica la frontera para estos dos objetivos y este conjunto de incidencias.

**Límites de la decisión.** Se ha diseñado y verificado sobre el mismo conjunto finito de casos sintéticos. Falta validar incidencias simultáneas, averías de varios días, restricciones adicionales de acompañantes y aceptación de las alternativas. En una prueba separada de capacidad, incorporar a las cinco personas de IMAGEN-PILOTO v1.0 con las citas de 143R protegidas exige 420 minutos extra de PET. La garantía de robustez de NEURO-RUTA no se extiende automáticamente al calendario combinado.

### Dos ensayos con dos incidencias comunicadas a la vez

**Decisión de admisión con 143R.** Si el servicio puede ofrecer siete horas adicionales de equipo y sala PET en las fechas propuestas, caben tres altas con una respuesta válida ante cada aviso doble ensayado. Esas mismas siete horas, distribuidas de otra forma, permiten cinco altas en condiciones normales. Proteger las cinco exige 11 h 20 min bajo la política descrita aquí. El incremento de 4 h 20 min se divide entre 3 h 50 min para adelantar citas y 30 min de reserva. No se ha solicitado ninguna apertura real.

| Altas | Mínimo sin incidencias | Plan reorganizado | Con reserva | Casos cubiertos por cada opción, en ese orden |
|---:|---:|---:|---:|---|
| 1 | 0 min | 130 min | 160 min | 93 · 168 · 170 de 170 |
| 2 | 30 min | 260 min | 290 min | 106 · 182 · 196 de 196 |
| 3 | 160 min | 390 min | 420 min | 101 · 207 · 222 de 222 |
| 4 | 290 min | 520 min | 550 min | 115 · 218 · 248 de 248 |
| 5 | 420 min | 650 min | 680 min | 108 · 240 · 274 de 274 |

Cada fila parte de una agenda común para todos los casos de cada opción. La primera columna de costes minimiza los minutos necesarios en condiciones normales. La segunda reproduce las citas de la tercera sin reservar la media hora de contingencia. El número de casos resueltos por los dos planes de comparación corresponde a esas agendas concretas. Pueden existir otras con el mismo presupuesto que cubran más casos.

**Qué comunicar al servicio de imagen para cinco altas.** Se necesitaría PET01 con PET_SALA el 11 y el 15 de febrero de 08:00 a 12:20, el 16 de 08:00 a 10:10 y la posibilidad de prolongar el 26 de 14:00 a 14:30. Para tres altas bastan la sesión del 11, el 15 de 08:00 a 10:10 y la misma reserva del 26. Los minutos se cuentan una vez para el par, incluidos los diez minutos de preparación por cita. La disponibilidad de personal y equipos en esas franjas requiere confirmación.

#### Qué significa simultáneo

Ambas incidencias se conocen a las 08:00 del primer día afectado. Se cruzan las 18 fechas de PET posibles entre el 3 y el 26 de febrero, incluidas las extraordinarias, con las ocho jornadas de RM de febrero. Son 144 pares de cierres, siete de ellos con la misma fecha. Se añade cada uno de los 26 cierres en combinación con la ausencia de una persona de IMAGEN-PILOTO durante siete días naturales, empezando el día del cierre. Los identificadores se interpretan dentro de cada ensayo.

Para cinco altas hay **137 casos en que las dos incidencias empiezan el mismo día**. Se cubren 66, 118 y 137 respectivamente. En los otros 137 se anuncian dos cierres de fechas diferentes en el mismo aviso. Hay fechas en que el recurso perdido no tenía citas y casos sin cambios. En total, 45 de los 274 avisos dejan el plan robusto intacto, 76 obligan a modificar los dos estudios y el caso de mayor impacto requiere cambiar 15 citas de nueve personas. Estos recuentos describen una prueba de estrés. No estiman frecuencias hospitalarias.

El caso 150 ilustra una colisión entre ensayos. El 10 de febrero se pierde PET y P001 de IMAGEN-PILOTO falta una semana. NEURO-RUTA reubica cuatro citas de P001 y P005. El PET tau de P005 pasa al 26 a las 10:10 y deja libre la sala a las 12:20. En ese momento puede comenzar el PET de la persona ausente del segundo estudio. Termina a las 14:20 y la sala se libera a las 14:30. La reserva de media hora permite completar toda la cadena.

#### Optimización en dos etapas y alcance del certificado

1. Se mantienen 143R y su política de respuesta por recurso. Ante un cierre doble se combinan los cambios de PET y RM ya calculados y se vuelve a validar el resultado completo. La basal y los seguimientos permanecen protegidos. Para IMAGEN-PILOTO v1.0 se fijan consentimiento el 1 de febrero, revisión el 5 de marzo y seguimiento el 12 de marzo en huecos comunes a las respuestas de 143R. Se pueden mover las RM y los PET de las personas del segundo ensayo.
2. Antes de recibir avisos, CP-SAT elige una única agenda y un presupuesto por fecha. El objetivo ordena los planes por minutos totales de apertura autorizable, minutos programados en condiciones normales, número de fechas y suma de inicios de imagen. Los huecos se generan desde el comienzo de cada intervalo libre para cada par de recursos. La duración es idéntica por tipo de prueba y las ventanas y ausencias se expresan en días enteros. Los huecos de dos escenarios alternativos pueden utilizar la misma reserva.
3. Ante cada aviso se fijan las citas iniciadas y se prohíbe insertar otras en el pasado. Dentro del presupuesto de cada día se minimizan los cambios del segundo ensayo y después los minutos desplazados. El auditor comprueba ambos cierres, la ausencia cuando procede, los protocolos, el orden, la disponibilidad y los solapamientos, incluidos los tiempos de preparación.
4. El problema inicial exige capacidad PET suficiente tras cada cierre. Al resolver las respuestas se añaden hasta cinco casos que no cabían y se vuelve a calcular la agenda inicial. Para cinco altas se obtuvieron cotas de 650, 650, 680 y 680 minutos, con 56, 12, 3 y 0 fallos respectivamente. El último problema reducido prueba la cota inferior y las 274 respuestas verificadas prueban que se alcanza. El certificado se limita a este catálogo de franjas, reglas, escenarios y política de prioridad para 143R. Permitir otras reparaciones del primer ensayo podría cambiar el mínimo.

Quedan fuera los avisos escalonados con información incompleta, los cierres de varios días, dos ausencias simultáneas y las negativas de participantes a cambiar de hora. Para un piloto conviene contrastar la política de prioridad y el plazo para activar el refuerzo del 26 con ambos servicios.

### Negociar huecos y revisar la equidad entre ensayos

**Decisión propuesta para coordinación.** Mantener disponible la media hora de contingencia del 26 de febrero si el servicio puede ofrecerla. Con las mismas 503 citas iniciales, negociar las RM y los PET de los dos estudios permite prescindir de la reserva en los 274 avisos. Retirarla aumenta en 37 los cambios de cita sumados sobre las simulaciones, 34 en NEURO y tres en IMAGEN. En 33 avisos afecta a una persona más y en otros cuatro cambia una cita adicional. La media hora es una opción por escenario, sin compromiso real del hospital.

| PET adicional | Política | Avisos cubiertos | Personas afectadas por aviso, sumadas | Citas cambiadas, suma | Mayor proporción afectada en un ensayo |
|---|---|---:|---:|---:|---:|
| 680 min | Prioridad NEURO | 274/274 | 735 | 895 | 100 % |
| 680 min | Conjunta por personas o por equidad | 274/274 | 672 | 829 | 80 % |
| 650 min | Prioridad NEURO | 240/274 | 631 | 772 | 100 % |
| 650 min | Conjunta por personas o por equidad | 274/274 | 705 | 866 | 80 % |

Cada suma incluye únicamente respuestas viables. Una persona cuenta una vez por aviso dentro de su estudio aunque cambien varias citas. Para comparar a 650 minutos sobre los mismos 240 avisos, las propuestas conjuntas suman 572 personas afectadas y 712 cambios. Las otras 34 respuestas amplían la cobertura. Los avisos son contrafactuales independientes y tienen el mismo peso. Estos datos no permiten inferir cuántas veces al año se llamaría a una familia.

#### Qué aporta cada decisión

1. Reproducimos la prioridad original de 143R. Como control, mantenemos esa misma respuesta de NEURO y permitimos elegir cualquier minuto válido a IMAGEN. Se conservan cobertura y totales de personas y citas con ambos presupuestos.
2. Abrimos a negociación conjunta las pruebas de imagen de selección de NEURO y las M y P de IMAGEN, respetando los recursos comunes y los diez minutos de preparación. Solo IMAGEN utiliza las franjas extraordinarias. Para el resto de citas de NEURO se puede conservar la agenda original o usar el conjunto de ajustes ya validado para ese aviso. D0, basal, seguimientos e historial iniciado permanecen fijos. En esta instancia RM y PET ordinarios se realizan en días disjuntos. Los dos PET de una misma persona deben ocupar días distintos. La búsqueda minimiza personas, después cambios de cita y por último la suma de diferencias absolutas entre fechas y horas de inicio, en minutos.
3. En la variante de equidad, si N e I son personas afectadas por ensayo, se minimiza primero `max(N/10, I/5)`. Los desempates siguen el orden anterior. Ambas variantes limitan las personas afectadas al total de referencia cuando existe. Las dos alcanzan el mismo número de personas y citas, máxima proporción y desplazamiento total en cada uno de los 548 pares de aviso y presupuesto. Puede haber horarios distintos con igual puntuación. El criterio mide el alcance del cambio dentro de cada ensayo. Faltan preferencias familiares y prioridades acordadas con la unidad.

Con reserva, la negociación reduce la proporción máxima en 23 avisos. NEURO conserva 458 personas afectadas acumuladas y 607 cambios. IMAGEN baja de 277 a 214 y de 288 a 222, respectivamente. El desplazamiento total de fechas y horas se mantiene en cada aviso, pero en 45 aumenta la parte de NEURO. Esta medida no estima tiempo de viaje ni de espera. P005 de NEURO sigue acumulando 179 cambios de cita entre escenarios. La distribución por ensayo puede ocultar un perjuicio individual.

**Dos ejemplos para decidir con Sant Pau.** En el aviso 1, con cierres de RM el 2 y de PET el 3 de febrero, la negociación mantiene cuatro personas de NEURO afectadas y reduce las de IMAGEN de cinco a dos. En el aviso 150, sin reserva, P010 de NEURO cede su PET del 19 de febrero y pasa al 5 de marzo. P005 hace el tau el 19 y conserva el cierre el 26. P001 de IMAGEN cabe el 26 a las 10:10. P005 suma dos días de hospital frente a uno con reserva. Antes de proponer este intercambio hay que revisar quién tiene margen para mover su prueba y quién debe autorizar el cambio.

Los 650 minutos bastan para esta agenda conjunta. Ya están ocupados en el plan inicial. No se ha buscado el mínimo global entre otras agendas iniciales. La conclusión anterior de 680 minutos sigue restringida a la política original. Para el piloto conviene validar primero si se pueden intercambiar horas de imagen entre estudios y qué movimientos exigen consulta al servicio, al participante o al acompañante.

### Laboratorio inicial y referencias de comparación

- En `lab/` hay un experimento de investigación con Python 3.12 y OR-Tools 9.14.6206. Lee los once CSV logísticos originales, programa toda la cohorte, simula E01–E04 y calcula dos pruebas de inviabilidad para E05–E06. El registro clínico de ejemplo pertenece a la vía complementaria.
- `lab/audit.py` verifica las agendas completas desde los datos, sin importar el solver. Comparte con la búsqueda la lectura de CSV y tipos básicos. Comprueba el conjunto de actividades, los tiempos, los recursos, la disponibilidad y los compromisos aplicables. R10 requiere además la aprobación de coordinación en el producto. Las salidas actuales son propuestas.
- `results/comparador.html` permite explorar cada participante y cambiar los minutos de viaje por día. `results/report.json` contiene métricas, huellas y certificados. Cada CSV de salida contiene participante, visita, actividad, fecha, inicio, fin y recursos. Las fechas y horas son locales de Madrid.
- El laboratorio es material asistido por IA para comprobar hipótesis. Las bases publicadas permiten asistencia de IA y reservan al equipo la generación directa del código final de competición. Mantener el experimento identificado al preparar la entrega. [Bases](https://bitsxlamarato.fib.upc.edu/mybits/terms_and_conditions/)

## Reproducir la prueba

Desde la raíz del worktree, con los once CSV de la [carpeta oficial](https://drive.google.com/drive/folders/1Svs0Y9E7ZqKNHK9g8aBSoVZFJ_8ztoH2) en `data/`. Las entradas y propuestas quedan locales. Una discrepancia en la huella indica que hay que revisar la versión de la instancia antes de comparar.

```bash
sha256sum -c data.sha256
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/experiment.py
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/verify_frontier.py
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/verify_frontier.py --verify-only
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/check_experiment.py -v
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/verify_capacity.py
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/check_capacity.py -v
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/robustness.py
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/robustness.py --verify-only
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/check_robustness.py -v
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/verify_compound.py
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/verify_compound.py --verify-only
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/check_compound.py -v
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/verify_equity.py
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/verify_equity.py --verify-only
uv run --no-project --python 3.12 --with ortools==9.14.6206 python lab/check_equity.py -v
python3 lab/audit.py results/E03.csv --scenario E03 --base results/compact.csv
python3 lab/compare.py
```

La referencia temporal es 31/01/2027 00:00. AP001 y AP002 son las únicas confirmaciones de origen. La prueba inicial usa `compact.csv` y la ampliación usa `joint_140.csv` a `joint_145.csv`. Las agendas reparadas incluyen el sufijo de incidencia. `frontier.json` contiene las cotas y las huellas de las treinta agendas. El modo de verificación vuelve a calcular las cotas, comprueba los datos, las huellas y las agendas, y evita repetir la búsqueda al minuto. En el ejercicio se consideran ejecutadas según agenda las actividades que ya terminaron al ocurrir el evento. También se fija cualquier actividad iniciada. En un piloto hará falta un estado explícito de ejecución.

La prueba multiensayo produce `results/capacidad.html`, `results/capacity.json` y los CSV por agenda, política y altas. El JSON vincula cada propuesta a su huella, la agenda inicial y la configuración. Las aperturas y los cambios requieren revisión antes de cualquier gestión externa. Usar solo los CSV referenciados en el informe vigente.

La prueba de equidad parte de `paired.json`. Genera `results/equity.json` y `results/equidad.html`. La ejecución completa exige optimalidad o inviabilidad de CP-SAT dentro de las alternativas modeladas. El modo `--verify-only` reconstruye cada agenda, audita ambos protocolos, recalcula las métricas y repite las inviabilidades. Para reproducir la optimalidad hay que ejecutar de nuevo la búsqueda completa. La vista local permite explorar los 274 avisos, filtrar citas y ensayar una aceptación o rechazo por propuesta. El registro exportable de la sesión es una simulación con identidades ficticias. Para usarlo como flujo R10 real faltan autenticación, permisos, persistencia, comprobación de versiones concurrentes y revalidación al aprobar.

La prueba de robustez genera `results/joint_143R.csv`, `results/robustness.json`, `results/robustness.csv` y `results/robustez.html`. El JSON conserva huellas, momento del aviso, alcance de reparación y citas cambiadas por caso. El modo `--verify-only` recalcula la cota y reconstruye las soluciones guardadas. Las pruebas vuelven a resolver las 22 inviabilidades. Con `--design-only` se reconstruye 143R y se reevalúan sus casos reutilizando los seis experimentos anteriores.

La prueba de avisos dobles genera `results/paired.json`, las agendas `paired_{altas}_{política}.csv`, los cambios para cinco altas en `results/paired_changes.csv` y la comparación interactiva `results/doble.html`. Cada caso vuelve a la agenda inicial. El modo `--verify-only` reconstruye los cambios, valida los CSV y vuelve a resolver las cotas y las respuestas declaradas inviables. Los minutos internos se cuentan desde el 31 de enero a medianoche. En cada aviso del JSON se indican por orden el día de cierre PET, el día de cierre RM y el código de la persona ausente. Cero o una cadena vacía indican que ese elemento no interviene.

### Referencias iniciales reproducidas en CPU local y Colab

| Método | Días-persona | Espera libre (min) | Traslado interno (min) | Estancia (min) |
|---|---:|---:|---:|---:|
| Primer hueco por prioridad de procedimiento | 189 | 3.170 | 1.755 | 28.725 |
| Mismos días, recursos y orden, horas reajustadas | 189 | 775 | 1.755 | 26.330 |
| Primera solución CP-SAT por visita | 173 | 6.342 | 1.955 | 32.337 |
| CP-SAT compacto y ajuste horario conjunto | 148 | 410 | 2.270 | 26.580 |

En las cuatro agendas se comprueban 478 actividades, 80 visitas y 10 personas. La referencia de primer hueco es experimental. Sant Pau entregó dos citas confirmadas y ningún histórico de ejecución contra el que calcular el ahorro real. Los ocho CSV producidos en las dos máquinas coincidieron en sus métricas y los doce primeros caracteres de SHA-256. En una ejecución local el plan compacto tardó alrededor de 1,4 s y en Colab CPU, 4,0 s. El tiempo mide la búsqueda, sin importar dependencias, verificar ni exportar.

La estancia diaria va del inicio de la primera prueba al final de la última. La espera libre excluye el mayor entre el descanso y el traslado exigibles. Se asignan cinco minutos dentro del mismo edificio y quince entre edificios. Para actividades seguidas en la misma sala se usa conservadoramente el mismo mínimo de cinco, incluido dentro de los diez de preparación del recurso. El tiempo de viaje desde casa es una hipótesis editable.

Con el primer hueco reajustado, la diferencia a favor del plan compacto en minutos para las diez personas es **41 × viaje diario de ida y vuelta − 250**. A 30 minutos, el resultado hipotético es 16 h 20 min. El equilibrio agregado está en 6,10 minutos. P002 necesita más de 25 minutos para salir ganando por tiempo. Evaluar las alternativas por persona antes de adoptar una política común.

### Modelo inicial de referencia y límites

1. Reservar un profesional o equipo y un espacio compatibles dentro de intervalos FREE, incluyendo 10 minutos posteriores por recurso. Mantener BUSY y las reservas de origen. La disponibilidad del acompañante de NPS coincide con la del participante según LLEGEIX-ME.
2. Recorrer participantes por ID. Probar D0 dentro del rango, por proximidad a la fecha preferida. Construir basal, selección y seguimientos con el mismo D0. Reservar en el calendario compartido cuando se hayan encontrado todas las visitas de esa persona.
3. En cada visita, CP-SAT usa inicios enteros en minutos, dominios de disponibilidad, precedencias, latencias, límites de actividad diaria, traslados y separación de PET. Objetivos locales en orden de prioridad para reparación, cambios de hora, días de asistencia y extensión temporal de la visita. Se prefiere conservar el par de recursos si sigue disponible.
4. Una segunda optimización conjunta desplaza las horas manteniendo días, recursos y orden para reducir la estancia. Esta operación conserva las fechas de informes disponibles a las 08:00, primera hora posible en los datos.
5. Se limita la búsqueda por visita y se separan selección y basal en fechas distintas. Esto puede descartar soluciones válidas. Hay evidencia de factibilidad de la cohorte y queda abierta la optimalidad global. Si falla la búsqueda local se conserva el estado desconocido.

### Casos de referencia con la agenda inicial de 148 días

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
- Extender la prueba E11 ya realizada a protocolos ramificados, disponibilidades individuales, recursos alternativos y una enmienda con fecha de efecto que invalide únicamente propuestas futuras.
- Endurecer el evaluador contra duplicados, datos ausentes y cambios de esquema. Separar plan completo, plan parcial con pendientes enumerados, entrada incompleta, inviabilidad demostrada y búsqueda interrumpida. El validador bloquea toda propuesta con infracciones.

### 3 · Optimización, robustez y coste de capacidad

- Usar la solución verificada como punto de partida. Para cada incidencia, fijar completadas y recursos externos. Abrir la visita afectada y después visitas que ocupan el mismo recurso dentro de la ventana. Ampliar la vecindad de búsqueda en iteraciones hasta agotar el presupuesto. Conservar el mejor plan válido encontrado.
- Probar una formulación conjunta con D0 variable, calendario compartido y elección explícita del par de recursos. Comparar contra primer hueco, primer hueco reajustado y descomposición actual con iguales entradas y presupuesto. Registrar estado, cota y motivo de parada por objetivo. Validar después de cada mejora.
- Exigir reglas duras, maximizar cobertura de visitas completas si la cobertura total es imposible y escalar las excepciones. En el conjunto factible minimizar cambios confirmados, días, carga de la peor persona, espera y desviación de D0. Confirmar el orden con el hospital y producir alternativas no dominadas variando presupuestos de días y cambios.
- Para saturación, contrastar las franjas calculadas con las reglas de apertura del servicio. Incorporar el coste fijo por sesión, el margen mínimo antes de revisión y el responsable que debe autorizar.
- Evaluar con incidencias independientes y simulaciones adicionales claramente etiquetadas. El benchmark posterior en MN5 paralelizará combinaciones de tamaño, semilla, método y presupuesto por CPU. Preservar datos, versión de OR-Tools, semilla, hash, número de hilos, tiempo y métricas por persona. Separar escalado con capacidad fija de escalado proporcional. Probar primero una sola réplica offline en nodo GPP cuando llegue el acceso.

### 4 · Demostración operativa y validación humana

Construir una vista de escritorio con agenda por persona y recurso, línea temporal, cambios resaltados y un panel de reglas. Flujo de cinco minutos propuesto.

| Minuto | Acción | Evidencia |
|---|---|---|
| 0–1 | Abrir datos, restricciones y cohorte | Dos citas de origen, 478 actividades planificadas, informe del validador |
| 1–2 | Comparar las dos estrategias y variar el viaje | Efecto agregado y por participante |
| 2–3:30 | Bloquear PET el 3 de febrero en la agenda de 140 días | Mostrar dos afectados directos, otros dos participantes y las cuatro citas que cambian |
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
