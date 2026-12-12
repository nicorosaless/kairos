# Kairos · Laboratori local

Demostració de coordinació d'assajos de la Unitat de Memòria. Només s'hi fan servir dades sintètiques de 2027. El rellotge de la demo comença el dilluns 1 de febrer a les 08.00. Cap acció envia notificacions ni modifica sistemes de Sant Pau. La revisió descriu decisions de prova sense autenticació. No hi introduïu dades personals.

## Inici

Calen Node 22.12 o posterior, npm, uv i els fitxers locals de l'experiment. Des de l'arrel executeu `./scripts/demo` i obriu http://127.0.0.1:8766/. La presentació és a http://127.0.0.1:8766/#presentacio. El servidor només escolta a la interfície local. Atureu-lo amb Ctrl+C.

La primera execució instal·la dependències. Per repetir la demo amb els fitxers compilats i sense xarxa executeu `.venv/bin/python -m uvicorn apps.api.main:app --host 127.0.0.1 --port 8766`. La base de dades és `demo.sqlite` per defecte. El botó de reinici esborra l'historial local i recupera les 503 cites inicials. `KAIROS_DB` permet una altra URL SQLAlchemy. Les proves utilitzen SQLite.

## Preparació de dades en un altre checkout

El repositori exclou les entrades i els CSV/JSON generats. Al worktree de desenvolupament ja hi són. Copieu els onze CSV de la versió del repte a `data/` i comproveu `sha256sum -c data.sha256`. Per reconstruir les sortides en una màquina nova executeu per ordre les comandes següents amb un sol treballador de càlcul.

```bash
uv sync --frozen --python 3.12
.venv/bin/python lab/experiment.py
.venv/bin/python lab/verify_frontier.py
.venv/bin/python lab/robustness.py
.venv/bin/python lab/verify_compound.py
```

El [pla de recerca](docs/prd/P-2612-sant-pau.md) inclou fonts, hipòtesis i els experiments complets. Aquest laboratori assistit per IA serveix per explorar i verificar l'enfocament. Les [bases](https://bitsxlamarato.fib.upc.edu/mybits/terms_and_conditions/) reserven a l'equip la generació directa del codi final de competició.

## Guió de cinc minuts

1. **Planificador**. Compareu els 189 dies-persona del primer buit amb els 140 del mínim d'assistència per a les 478 activitats de NEURO. Identifiqueu el compromís de 143R, la base real de la demo.
2. **Avui**. Obriu la simulació del PET del 3 de febrer. Mostreu les dues cites directament afectades i les repercussions de moure-les. Alterneu les opcions i mireu qui ha de tornar més dies. Per provar un altre cas, registreu una nova incidència a RM01 el 2 de febrer.
3. **Capacitat**. Afegiu altes del segon estudi amb el control de sensibilitat. Expliqueu què cal demanar al servei d'imatge. El càlcul de capacitat i les agendes de referència provenen dels experiments verificats. Les reparacions es calculen en directe.
4. **Safata**. Trieu la proposta pendent, indiqueu el motiu, aproveu i consulteu l'historial. Una aprovació invalida altres propostes de la mateixa revisió. Les simulacions de la sessió es mantenen separades. Convertir-les a proposta requereix tornar-les a calcular.
5. **Cas límit**. Després de reiniciar, bloquegeu PET01 des de l'1 de febrer durant 59 dies. Mostreu el dèficit mínim i deixeu la decisió al servei. Proposeu un pilot en paral·lel amb el procés de coordinació.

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
