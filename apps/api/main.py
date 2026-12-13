"""Local Kairos demo. No real patient records, notifications or external writes."""

import csv
import hashlib
import io
import json
import os
from concurrent.futures import ProcessPoolExecutor
from contextlib import asynccontextmanager
from copy import deepcopy
from multiprocessing import get_context
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Response
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import engine as e
from .store import Conflict, Store

ROOT = Path(__file__).resolve().parents[2]


class Decision(BaseModel):
    choice: int | None
    reason: str = Field(min_length=1, max_length=500)


class Import(BaseModel):
    revision: int
    csv: str = Field(max_length=180000)


def spreadsheet(agenda):
    stream = io.StringIO()
    writer = csv.writer(stream)
    writer.writerow(
        [
            "study",
            "version",
            "participant",
            "visit",
            "activity",
            "date",
            "start",
            "end",
            "reserved_until",
            "resources",
        ]
    )
    for s in e.unpack(agenda):
        primary = s.visit in e.db.visits
        writer.writerow(
            [
                e.NEURO if primary else e.IMAGE,
                "2.1" if primary else agenda["version"],
                *s.key,
                e.db.when(s.date),
                e.db.clock(s.start),
                e.db.clock(s.end),
                e.db.clock(s.end + 10),
                ";".join(s.resources),
            ]
        )
    return stream.getvalue()


def import_changes(agenda, text):
    candidate = deepcopy(agenda)
    by_id = {s["id"]: s for s in candidate["slots"]}
    seen = set()
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    if reader.fieldnames != spreadsheet(agenda).splitlines()[0].split(","):
        raise ValueError("Format invàlid. Descarrega la plantilla CSV de l’agenda.")
    for row in reader:
        key = ":".join(row[k] or "" for k in ("study", "participant", "visit", "activity"))
        if key in seen or key not in by_id:
            raise ValueError("Identificador duplicat o desconegut")
        seen.add(key)
        s = by_id[key]
        try:
            t = e.db.day(row["date"]) * e.DAY + e.db.minute(row["start"])
            pair = row["resources"].split(";")
        except (TypeError, AttributeError, ValueError) as err:
            raise ValueError("Data o hora incorrecta") from err
        if (
            row["version"] != ("2.1" if s["study"] == e.NEURO else agenda["version"])
            or None in row
            or not (
                0 < t < 241 * e.DAY
                and row["start"] == e.db.clock(t)
                and row["end"] == e.db.clock(t + s["duration"])
                and row["reserved_until"] == e.db.clock(t + s["duration"] + 10)
                and all(r in e.db.rooms for r in pair)
            )
        ):
            raise ValueError("Versió, durada o recursos incorrectes")
        s.update(start=t, resources=pair)
    if seen != by_id.keys():
        raise ValueError("Falten activitats")
    e.verify(candidate)
    metrics = e.impact(e.unpack(agenda), e.unpack(candidate))
    return {
        "title": "Importació CSV",
        "affected": [x["before"]["id"] for x in metrics["changes"]],
        "options": [dict(agenda=candidate, status="VALIDATED", **metrics)],
        "seconds": 0,
    }


@asynccontextmanager
async def lifespan(app):
    app.state.store = Store(os.getenv("KAIROS_DB", f"sqlite:///{ROOT}/demo.sqlite"), e.initial())
    app.state.catalog = e.catalog()
    try:
        with ProcessPoolExecutor(max_workers=1, mp_context=get_context("spawn")) as workers:
            app.state.workers = workers
            yield
    finally:
        app.state.store.close()


app = FastAPI(lifespan=lifespan, title="Kairos · laboratori")


@app.exception_handler(Conflict)
def stale(_, exc):
    return JSONResponse(
        {"detail": "La versió ja no és vigent. Torna a calcular la proposta."}, status_code=409
    )


@app.exception_handler(ValueError)
def invalid(_, exc):
    return JSONResponse({"detail": str(exc)[:280]}, status_code=422)


def current(revision):
    state = app.state.store.get()
    if state["revision"] != revision:
        raise Conflict("revision")
    return state["agenda"]


@app.get("/api/state")
def state():
    return app.state.store.get()


@app.get("/api/catalog")
def catalog():
    return app.state.catalog


@app.post("/api/presentation")
def presentation(extended: bool = False):
    """Rehearse from the original synthetic schedule, independent of the working copy."""
    source = e.initial()
    case = e.Request(
        revision=0,
        kind="block",
        resource="PET01",
        day=1 if extended else 3,
        length=59 if extended else 1,
    )
    result = app.state.workers.submit(e.propose, source, case).result()
    affected = set(result["affected"])
    return {**result, "originals": [s for s in source["slots"] if s["id"] in affected]}


@app.post("/api/simulate")
def simulate(body: e.Request):
    result = app.state.workers.submit(e.propose, current(body.revision), body).result()
    for option in result["options"]:
        # Bind the reviewed schedule to this revision, independent of option order.
        raw = json.dumps([body.revision, option["agenda"]], sort_keys=True).encode()
        option["fingerprint"] = hashlib.sha256(raw).hexdigest()
    return result


class Sequence(BaseModel):
    revision: int
    events: list[e.Request] = Field(min_length=1, max_length=5)
    choices: list[int] = []


@app.post("/api/sequence")
def sequence(body: Sequence):
    """What-if chain of incidents. Never changes the stored agenda."""
    return app.state.workers.submit(
        e.sequence, current(body.revision), body.events, body.choices
    ).result()


@app.post("/api/proposals")
def proposals(body: e.Request, selection: str | None = None):
    result = simulate(body)
    if not result["options"]:
        return JSONResponse(
            {"detail": result["issue"], "deficits": result.get("deficits")}, status_code=422
        )
    if selection is not None:
        for i, option in enumerate(result["options"]):
            if option["fingerprint"] == selection:
                result["selected"] = i
                break
        else:
            raise HTTPException(
                409, "La proposta ha canviat. Torna a simular i revisa les noves opcions."
            )
    return app.state.store.propose(body.revision, result)


@app.post("/api/proposals/{identifier}/decision")
def decide(identifier: str, body: Decision):
    if not body.reason.strip():
        raise ValueError("Indica el motiu")
    if body.choice is not None:
        item = next((x for x in state()["pending"] if x["id"] == identifier), None)
        if not item:
            raise Conflict("stale")
        if not 0 <= body.choice < len(item["options"]):
            raise ValueError("Opció desconeguda")
        e.verify(item["options"][body.choice]["agenda"])
    return app.state.store.decide(identifier, body.choice, body.reason.strip())


@app.post("/api/sequence/apply")
def apply_sequence(body: Sequence):
    """Approve a chain step by step, each on the schedule left by the previous one."""
    applied = 0
    for k, event in enumerate(body.events):
        event.revision = state()["revision"]
        result = simulate(event)
        if not result["options"]:
            break
        stored = app.state.store.propose(event.revision, result)
        choice = min(body.choices[k] if k < len(body.choices) else 0, len(result["options"]) - 1)
        decide(stored["id"], Decision(choice=choice, reason=f"Seqüència · pas {k + 1}"))
        applied += 1
    return {**state(), "applied": applied}


class Reply(BaseModel):
    decision: str
    person: str
    answer: Literal["confirm", "decline"]


def inbox():
    """The demo opens with one family asking to change a day, as coordination gets every week."""
    from datetime import UTC, datetime

    return [
        {
            "decision": "",
            "person": "NEURO-RUTA-02:P005",
            "answer": "decline",
            "at": datetime.now(UTC).isoformat(),
            "text": "Hola, sóc la filla de la Carme Roca. Divendres 5 no la podré acompanyar al PET de les 8. "
            "Ho podem canviar?",
            "slot": "NEURO-RUTA-02:P005:S:A06",
            "day": 5,
        }
    ]


# Families' messages and answers. In memory: a restart or a reset brings back the opening one.
REPLIES: list[dict] = inbox()


@app.get("/api/replies")
def replies():
    return REPLIES


@app.post("/api/replies")
def reply(body: Reply):
    from datetime import UTC, datetime

    item = {**body.model_dump(), "at": datetime.now(UTC).isoformat()}
    REPLIES[:] = [r for r in REPLIES if (r["decision"], r["person"]) != (body.decision, body.person)]
    REPLIES.append(item)
    return item


@app.post("/api/reset")
def reset():
    REPLIES[:] = inbox()
    return app.state.store.reset()


@app.get("/api/calendar.csv")
def export_csv():
    return Response(
        spreadsheet(state()["agenda"]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=kairos.csv"},
    )


@app.post("/api/import")
def import_csv(body: Import):
    return app.state.store.propose(body.revision, import_changes(current(body.revision), body.csv))


dist = ROOT / "apps/web/dist"
if dist.is_dir():
    app.mount("/", StaticFiles(directory=dist, html=True), name="web")
