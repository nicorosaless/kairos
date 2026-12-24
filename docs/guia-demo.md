# Kairos · Guia de la demo i de les dades

Detall operatiu en català. La presentació del projecte és al [README](../README.md).

Demostració de coordinació d'assajos de la Unitat de Memòria. Només s'hi fan servir dades sintètiques de 2027. El rellotge de la demo comença el dilluns 1 de febrer a les 08.00. Cap acció envia notificacions ni modifica sistemes de Sant Pau. La revisió descriu decisions de prova sense autenticació. No hi introduïu dades personals.

## Inici

Calen Node 22.12 o posterior, npm, uv i els fitxers locals de l'experiment. Des de l'arrel executeu `./scripts/demo` i obriu http://127.0.0.1:8766/. El mode presentació és a http://127.0.0.1:8766/#demo i la portada a http://127.0.0.1:8766/#presentacio. El servidor només escolta a la interfície local. Atureu-lo amb Ctrl+C.

La primera execució instal·la dependències. Per repetir la demo amb els fitxers compilats i sense xarxa executeu `.venv/bin/python -m uvicorn apps.api.main:app --host 127.0.0.1 --port 8766`. La base de dades és `demo.sqlite` per defecte. El botó de reinici esborra l'historial local i recupera les 503 cites inicials. `KAIROS_DB` permet una altra URL SQLAlchemy. Les proves utilitzen SQLite.

### Assaig aïllat

Per assajar sense afectar les propostes de la sessió habitual, feu servir `KAIROS_DB=sqlite:// KAIROS_PORT=8767 ./scripts/demo` i obriu http://127.0.0.1:8767/. Cada instància en memòria conserva les decisions en recarregar el navegador i les perd en aturar el procés. Si ja està activa la unitat temporal `kairos-assaig.service` de la màquina de desenvolupament, obriu directament l’enllaç. Per aturar només aquesta instància, executeu `systemctl --user stop kairos-assaig.service`.

## Preparació de dades en un altre checkout

El repositori exclou les entrades i els CSV/JSON generats. Al worktree de desenvolupament ja hi són. Copieu els onze CSV de la versió del repte a `data/` i comproveu `sha256sum -c data.sha256`. Per reconstruir les sortides en una màquina nova executeu per ordre les comandes següents amb un sol treballador de càlcul.

```bash
uv sync --frozen --python 3.12
.venv/bin/python lab/experiment.py
.venv/bin/python lab/verify_frontier.py
.venv/bin/python lab/robustness.py
.venv/bin/python lab/verify_compound.py
```

El [pla de recerca](prd/P-2612-sant-pau.md) inclou fonts, hipòtesis i els experiments complets. Aquest laboratori assistit per IA serveix per explorar i verificar l'enfocament. Les [bases](https://bitsxlamarato.fib.upc.edu/mybits/terms_and_conditions/) reserven a l'equip la generació directa del codi final de competició.

## Mode presentació · DemoFair

Obriu [la demo guiada](http://127.0.0.1:8766/#demo) o premeu la icona del projector al costat del botó de reinici. El recorregut es calcula sobre una còpia de les 503 cites inicials. No llegeix ni modifica les propostes, les aprovacions o l’historial de la sessió. *Torna a començar* recalcula la simulació sense esborrar res.

Useu les fletxes esquerra i dreta, Re Pàg i Av Pàg o els botons de la barra superior. Inici i Fi salten als extrems. Amb el focus al selector d’altes, les fletxes ajusten la quantitat. Esc tanca el detall o la pantalla completa abans de sortir del recorregut. Podeu activar la pantalla completa a la dreta de la barra superior.

Les [bases, apartat Demos](https://bitsxlamarato.fib.upc.edu/mybits/terms_and_conditions/) recomanen mostrar el prototip i desaconsellen les presentacions. El [programa de la FIB](https://www.fib.upc.edu/ca/la-marato) situa la DemoFair el diumenge 13 de desembre a les 13.30. Els cinc minuts són una pauta d’assaig pròpia. Per a una visita curta, premeu *Compara les alternatives* directament des de l’inici.

1. **0:00–0:30 · El repte.** El 3 de febrer s’avaria el PET. Dues cites queden afectades directament. Qui haurà de tornar a l’hospital?
2. **0:30–1:15 · Planificació.** Amb 478 activitats de 10 persones, el primer buit vàlid suma 189 dies-persona. El mínim és 140, però deixa 14 casos sense resposta amb la basal i els seguiments fixos. L’agenda 143R cobreix els 106 casos simulats, inclosos els que no necessiten canvis. Són 46 dies-persona menys que amb el primer buit. Cal mesurar l’estalvi real a Sant Pau.
3. **1:15–3:30 · Avaria del PET.** Deixeu triar al jurat entre *Menys canvis* (7 cites, 1 dia afegit) i *Sense dies extra* (8 cites, 0 dies afegits). Per a P001, mantenim Neuropsicologia el dimecres o l’agrupem amb el PET el divendres? Premeu l’hora nova per obrir l’agenda proposada. Reviseu el marge de P005 i previsualitzeu les quatre trucades. La decisió continua pendent de coordinació. Per provar el procés d’aprovació i l’historial cal sortir al mode de treball.
4. **3:30–4:30 · Capacitat.** Moveu el selector de cinc a tres altes del segon assaig. Amb cinc altes, caldrien 7 h addicionals de PET en condicions normals i 11 h 20 min per cobrir les 274 combinacions simulades d’incidències dobles. Són experiments sobre l’agenda inicial. Copiar l’esborrany de franges no envia cap sol·licitud.
5. **4:30–5:00 · Pilot.** Proposeu quatre setmanes en paral·lel amb coordinació, subjectes a autorització de Sant Pau. Pregunteu si Imatge ofereix franges o retorna cites tancades. Mesureu el temps de coordinació, els dies afegits per persona i les infraccions de protocol.

Si us pregunten pels casos impossibles, al darrer pas obriu *I si el PET falla durant 59 dies?*. Falten almenys 1.820 minuts útils per a la selecció de NEURO i 2.470 per al conjunt dels dos assajos. El segon valor ja inclou el primer.

## Com es calcula la proposta

La reparació es calcula en directe. El primer criteri ordena les solucions per cites modificades i després per dies afegits. El segon inverteix les prioritats. Es compten els increments de dies de cada persona sense compensar-los amb l’estalvi d’una altra. En cas d’empat es limita el desplaçament horari, amb una penalització equivalent a un dia si s’avança una cita futura al mateix dia de l’avís. Amb dates i recursos fixats, s’intenta escurçar l’estada diària sense moure cites intactes. Es mostra una sola alternativa quan no s’ha trobat una millora de dies que requereixi més canvis. La cerca és acotada i no acredita l’òptim global.

La simulació es torna a calcular en crear la proposta. Es compara l’empremta de l’agenda seleccionada i la revisió. Si no coincideixen, cal revisar-la de nou. Aprovar invalida les altres propostes d’aquella revisió. Les trucades són un resum de l’última aprovació vigent i no es registra si s’han fet.

El diagnòstic de capacitat compta les proves que han de cabre dins de cada període i compara aquesta càrrega amb el temps aprofitable conjunt d’equip i sala. És una cota conservadora que ignora part de les restriccions personals i d’ordre. Un dèficit positiu és suficient per demostrar la falta de capacitat. Un resultat sense dèficit no garanteix una agenda possible.

## Límits i proves

La cerca local fixa D0 i prioritza les cites directament afectades. Si cal, obre altres cites de la visita i competidores. Cada alternativa es comprova sobre les dues agendes i els recursos compartits. Una cerca limitada que no troba alternativa no demostra inviabilitat global. Les franges extraordinàries de PET de la segona cohort són hipotètiques. Els canvis de disponibilitat són per dies complets i el temps de preparació és de deu minuts. El CSV admet canvis sobre el conjunt complet de cites exportades. L'editor permet canviar finestres d'IMAGEN-PILOTO i conservar la versió. NEURO-RUTA segueix la versió 2.1.

```bash
.venv/bin/python -m pytest -q
.venv/bin/python -m unittest discover -s lab -p 'check_*.py'
cd apps/web
npm ci
npm run build
npx playwright install chromium
npm test
```

Playwright aixeca la seva pròpia instància local amb una base en memòria al port 18766. Es pot passar la ruta a un Chromium instal·lat amb `KAIROS_CHROMIUM`. Els tests no toquen la base de la demo.
