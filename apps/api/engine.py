"""Synthetic, local recourse on the current calendar. All times are wall-clock minutes."""

import json
import sys
from collections import defaultdict
from copy import deepcopy
from itertools import combinations
from pathlib import Path
from time import monotonic
from typing import Literal

from ortools.sat.python import cp_model as cp
from pydantic import BaseModel, ConfigDict, Field

# The lab modules also run as standalone scripts.
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "lab"))
import instance as db
from audit import audit, check
from cohort import building_of, select_pair
from disruptions import additional
from experiment import capacity_proofs
from multistudy import CONFIG, PRIMARY, audit_secondary, load_study, read_calendar
from search import Calendar

NEURO = PRIMARY[0]
IMAGE = load_study()["study"]
DAY = db.DAY
NOW = DAY + 480
OFFER = {11: (480, 740), 15: (480, 740), 16: (480, 610), 26: (840, 870)}
LABELS = {"block": "Bloqueig", "move": "Canvi de cita", "amend": "Esmena", "absence": "Absència"}


class Request(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int
    kind: Literal["block", "move", "amend", "absence"]
    day: int = Field(default=1, ge=1, le=240)
    resource: str = ""
    slot: str = ""
    start: int = Field(default=0, ge=0, lt=241 * DAY)
    length: int = Field(default=1, ge=1, le=60)
    visit: str = "P"
    window: tuple[int, int] = (2, 25)


def identity(s):
    return ":".join([NEURO if s.visit in db.visits else IMAGE, *s.key])


def encode(s):
    return {
        "id": identity(s),
        "study": identity(s).split(":")[0],
        "pid": s.pid,
        "visit": s.visit,
        "activity": s.activity,
        "start": s.start,
        "duration": s.end - s.start,
        "resources": list(s.resources),
        "confirmed": s in db.fixed.values(),
    }


def unpack(agenda):
    return [
        db.Slot(r["pid"], r["visit"], r["activity"], r["start"], tuple(r["resources"]))
        for r in agenda["slots"]
    ]


def protocol(agenda):
    study = load_study()
    for v in study["visits"]:
        v["window"] = [d + 1 for d in agenda["windows"][v["id"]]]
    return study


def blocked(s, agenda):
    for b in agenda["blocks"]:
        if b["day"] <= s.date < b["day"] + b["length"] and (
            b["resource"] in s.resources or b["person"] == identity(s).rsplit(":", 2)[0]
        ):
            return True
    return False


def verify(agenda):
    slots = unpack(agenda)
    check([encode(s) for s in slots] == agenda["slots"], "Cites inconsistents", "")
    primary = [s for s in slots if s.visit in db.visits]
    secondary = [s for s in slots if s.visit not in db.visits]
    check(not any(blocked(s, agenda) for s in slots), "Recurs o participant no disponible", "")
    released = [ref for ref, s in db.fixed.items() if blocked(s, agenda)]
    audit(primary, released=released)
    study = protocol(agenda)
    openings = additional(study, secondary)
    check(
        all(d in OFFER and l == OFFER[d][0] and h <= OFFER[d][1] for d, (l, h) in openings.items()),
        "PET fora del reforç",
        "",
    )
    audit_secondary(primary, secondary, study, openings)


def initial():
    a, b = read_calendar(db.RESULTS / "paired_5_robust.csv", load_study())
    windows = {v["id"]: v["window"] for v in json.loads(CONFIG.read_text())["visits"]}
    agenda = {
        "slots": [encode(s) for s in a + b],
        "blocks": [],
        "windows": windows,
        "version": "1.0",
    }
    verify(agenda)
    return agenda


def catalog():
    fields = {
        "people": "participants",
        "resources": "recursos",
        "availability": "disponibilitat_participants",
        "visits": "visites",
        "activities": "activitats",
        "rules": "regles",
        "soa": "schedule_of_activities",
    }
    measures = []
    for name in ["greedy", "joint_140", "joint_141", "joint_143R"]:
        result = audit(list(db.read_plan(db.RESULTS / (name + ".csv"))))
        measures.append({"name": name, **result})
    curves = json.loads((db.RESULTS / "paired.json").read_text())["demand"]
    return {
        **{k: db.read(v) for k, v in fields.items()},
        "imaging": json.loads(CONFIG.read_text()),
        "measures": measures,
        "capacity": [
            {
                "n": int(n),
                "nominal": r["nominal"]["minutes"],
                "robust": r["robust"]["minutes"],
                "cases": r["robust"]["covered"],
            }
            for n, r in curves.items()
        ],
    }


def prepare(agenda, req):
    slots = unpack(agenda)
    target = next((s for s in slots if identity(s) == req.slot), None)
    title = LABELS[req.kind]
    if req.kind in ("block", "absence"):
        if req.kind == "block":
            check(req.resource in db.rooms, "Recurs desconegut", req.resource)
            person = ""
        else:
            check(target is not None, "Participant desconegut", "")
            person = identity(target).rsplit(":", 2)[0]
        block = {
            "day": req.day,
            "length": req.length,
            "resource": req.resource if not person else "",
            "person": person,
        }
        check(block not in agenda["blocks"], "Aquest bloqueig ja està registrat", "")
        agenda["blocks"].append(block)
        affected = [s for s in slots if blocked(s, agenda)]
        title += f" · {person or req.resource} · {db.when(req.day):%d/%m} · {req.length} d"
    elif req.kind == "move":
        check(
            target is not None and req.start >= NOW and target.start != req.start,
            "Tria una altra hora vàlida",
            "",
        )
        check(
            target not in db.fixed.values(),
            "R10 · Cita confirmada. Registra la incidència abans de moure-la.",
            "",
        )
        affected = [target]
        title += f" · {target.pid} · {target.activity} · {db.when(req.start // DAY):%d/%m} {db.clock(req.start)}"
    else:
        lo, hi = req.window
        check(req.visit in agenda["windows"] and 0 <= lo <= hi <= 90, "Finestra invàlida", "")
        check([lo, hi] != agenda["windows"][req.visit], "La finestra no ha canviat", "")
        agenda["windows"][req.visit] = [lo, hi]
        agenda["version"] = "1." + str(int(agenda["version"].split(".")[1]) + 1)
        title += f" · {IMAGE} v{agenda['version']} · {req.visit} · D+{lo} a D+{hi}"
        affected = [s for s in slots if s.visit == req.visit and not lo <= s.date - 1 <= hi]
    return title, affected


def visit_constraints(m, block, starts, days):
    """Fixed D0, result delays, active minutes and transfers, including unmoved neighbors."""
    keys = {(s.visit, s.activity): s for s in block}
    m.add_cumulative(
        [m.new_fixed_size_interval_var(days[s], 1, "day") for s in block],
        [db.duration[s.activity] for s in block],
        int(db.people[block[0].pid]["max_min_actius_dia"]),
    )
    for s in block:
        v, k = s.visit, s.activity
        if k != "A10":
            m.add(starts[s] < starts[keys[v, "A10"]])
        if v == "S" and k != "A01":
            m.add(starts[s] > starts[keys[v, "A01"]])
        if v == "B" and ("S", "A10") in keys:
            m.add(starts[s] > starts[keys["S", "A10"]])
        if k in ("A02", "A08", "A09"):
            before = {"A02": "A03", "A08": "A02", "A09": "A08"}[k]
            m.add(starts[s] > starts[keys[v, before]])
        if k == "A08" and v in ("S", "W8", "W16"):
            for pred, delay in ({"A03": 2, "A05": 1, "A06": 1} if v == "S" else {"A05": 1}).items():
                m.add(days[s] >= days[keys[v, pred]] + delay)
        if v == "S" and k == "A07":
            m.add(days[s] != days[keys[v, "A06"]])
    for a, b in combinations(block, 2):
        gap = 5 if building_of(a.activity) == building_of(b.activity) else 15
        flag = m.new_bool_var("before")
        for x, y, f in [(a, b, flag), (b, a, ~flag)]:
            rest = 15 if x.activity == "A04" else gap
            m.add(starts[x] + db.duration[x.activity] + rest <= starts[y]).only_enforce_if(f)


def solve(agenda, req, free, limit):
    slots = unpack(agenda)
    study = protocol(agenda)
    guest = {
        ("guest/" + pid, d): [tuple(map(db.minute, study["hours"]))]
        for pid in study["participants"]
        for d in study["weekdays"]
    }
    cal = Calendar("base", availability=db.availability | guest)
    cal.trigger = NOW
    # Cancelled source reservations remain unavailable for re-use in this demo.
    cal.locks = {k: s for k, s in cal.locks.items() if not blocked(s, agenda)}
    for s in slots:
        if s not in free:
            cal.reserve(s)
    m = cp.CpModel()
    starts = {s: s.start for s in slots}
    days = {s: s.date for s in slots}
    anchors = {s.pid: s.date for s in slots if s.visit == "B" and s.activity == "A09"}
    occupancy = defaultdict(list)
    choices = {}
    moves = []
    shifts = []
    bound = 0
    for guest_trial in (False, True):
        if guest_trial:
            for d, (l, h) in OFFER.items():
                for rid in ("PET01", "PET_SALA"):
                    windows = cal.free[rid, d]
                    if windows and windows[-1][1] == l:
                        windows[-1] = (windows[-1][0], h)
                    else:
                        windows.append((l, h))
            for s in slots:
                if s not in free and s.date in OFFER and "PET01" in s.resources:
                    cal.reserve(s)
        for b in agenda["blocks"]:
            for d in range(b["day"], b["day"] + b["length"]):
                if b["resource"]:
                    cal.free[b["resource"], d] = []
        for s in slots:
            if s not in free or (s.visit not in db.visits) != guest_trial:
                continue
            if guest_trial:
                lo, hi = [x + 1 for x in agenda["windows"][s.visit]]
            else:
                lo, hi = [anchors[s.pid] + x for x in db.visits[s.visit]]
                if s.visit == "B" and s.activity == "A09":
                    lo = hi = anchors[s.pid]
            dates = [
                d
                for d in range(max(1, lo), hi + 1)
                if not any(
                    b["person"] == identity(s).rsplit(":", 2)[0]
                    and b["day"] <= d < b["day"] + b["length"]
                    for b in agenda["blocks"]
                )
            ]
            pid = "guest/" + s.pid if guest_trial else s.pid
            t, pairs = select_pair(m, cal, pid, (s.visit, s.activity), dates, occupancy)
            if t is None:
                return (
                    [],
                    f"{s.pid} · {s.visit} · {s.activity} sense cap franja compatible del {db.when(lo):%d/%m} al {db.when(hi):%d/%m} (disponibilitat i preparació).",
                )
            if req.kind == "move" and identity(s) == req.slot:
                m.add(t == req.start)
            starts[s] = t
            days[s] = m.new_int_var(max(0, lo), hi, "date")
            m.add_division_equality(days[s], t, DAY)
            choices[s] = pairs
            move = m.new_bool_var("change")
            m.add(t == s.start).only_enforce_if(~move)
            m.add(pairs.get(s.resources, 0) == 1).only_enforce_if(~move)
            moves.append(move)
            span = (hi - lo + 1) * DAY + abs(s.start - lo * DAY)
            diff = m.new_int_var(0, span, "shift")
            m.add_abs_equality(diff, t - s.start)
            shifts.append(diff)
            bound += span
    for intervals in occupancy.values():
        m.add_no_overlap(intervals)
    for pid in db.people:
        own = [s for s in slots if s.visit in db.visits and s.pid == pid]
        for group in [("S", "B"), *((v,) for v in list(db.visits)[2:])]:
            block = [s for s in own if s.visit in group]
            if any(s in free for s in block):
                visit_constraints(m, block, starts, days)
    for pid in study["participants"]:
        own = {s.visit: s for s in slots if s.visit not in db.visits and s.pid == pid}
        prev = None
        for v in study["visits"]:
            s = own[v["id"]]
            if prev:
                m.add(days[s] >= days[prev] + v["after_days"])
            prev = s
    results = []
    for number in range(2):
        remaining = limit - monotonic()
        if remaining <= 0:
            break
        solver = cp.CpSolver()
        solver.parameters.num_search_workers = 1
        solver.parameters.max_time_in_seconds = min(remaining, 1.8 if not number else 1)
        solver.parameters.max_deterministic_time = 1.5
        m.minimize(sum(moves) * (bound + 1) + sum(shifts))
        status = solver.solve(m)
        if status not in (cp.OPTIMAL, cp.FEASIBLE):
            break
        plan = [
            s._replace(
                start=solver.value(starts[s]),
                resources=next(pair for pair, use in choices[s].items() if solver.value(use)),
            )
            if s in choices
            else s
            for s in slots
        ]
        results.append((plan, solver.status_name(status)))
        if req.kind == "move":
            break
        # A one-minute variation isn't useful to a family comparing alternatives.
        changed = []
        for s in choices:
            if blocked(s, agenda) or (req.kind == "amend" and s.visit == req.visit):
                for direction in [-1, 1]:
                    flag = m.new_bool_var("alternative")
                    m.add(direction * (starts[s] - solver.value(starts[s])) >= 30).only_enforce_if(
                        flag
                    )
                    changed.append(flag)
        if not changed:
            break
        m.add_bool_or(changed)
    return (
        results,
        "No s’ha trobat cap alternativa en el temps i les finestres disponibles. Revisa l’horari, la capacitat i les cites protegides.",
    )


def impact(before, after):
    changes = []
    old = defaultdict(set)
    new = defaultdict(set)
    for a, b in zip(before, after, strict=True):
        check(a.key == b.key, "Identitat", "")
        key = identity(a).rsplit(":", 2)[0]
        old[key].add(a.date)
        new[key].add(b.date)
        if a != b:
            changes.append({"before": encode(a), "after": encode(b)})
    return {
        "changes": changes,
        "days": {key: len(new[key]) - len(d) for key, d in old.items() if new[key] != d},
        "shift": sum(abs(x["before"]["start"] - x["after"]["start"]) for x in changes),
    }


def propose(source, req):
    begin = monotonic()
    agenda = deepcopy(source)
    slots = unpack(agenda)
    title, affected = prepare(agenda, req)
    data = {
        "title": title,
        "request": req.model_dump(mode="json"),
        "affected": [identity(s) for s in affected],
    }
    if (
        req.kind == "block"
        and req.resource in {"PET01", "PET_SALA"}
        and req.day == 1
        and req.length >= 59
    ):
        proof = capacity_proofs()["E06"]
        return {
            **data,
            "options": [],
            "issue": (
                f"NEURO-RUTA queda sense cap franja de PET abans del {proof['deadline']}. "
                f"Calen {proof['amyloid']} PET amiloide i {proof['tau']} PET tau. "
                f"Falten almenys {proof['lower_bound_min']} min d’equip i sala, inclosa la preparació. "
                "Demana franges alternatives abans de moure les cites."
            ),
        }
    if not affected:
        results = [(slots, "UNCHANGED")]
    else:
        affected_visits = {(s.pid, s.visit) for s in affected}
        families = {db.groups[s.activity][0] for s in affected}

        def eligible(s):
            return s.start >= NOW and (s not in db.fixed.values() or blocked(s, agenda))

        direct = set(affected)
        same_visit = {s for s in slots if (s.pid, s.visit) in affected_visits}
        competition = {
            s
            for s in slots
            if s.visit in {x.visit for x in affected}
            or (s.visit in ("M", "P", "S") and families & {"PET", "RM"})
        }
        competitors = {
            s
            for s in competition
            if db.groups[s.activity][0] in families
            or (s.visit == "S" and s.activity in ("A08", "A10"))
        }
        neighborhoods = [direct, same_visit | competitors, competition]
        tried = set()
        for candidates in neighborhoods:
            free = frozenset(s for s in candidates if eligible(s))
            if free in tried:
                continue
            tried.add(free)
            results, reason = solve(agenda, req, free, begin + 5)
            if results or monotonic() > begin + 5:
                break
        if not results:
            if req.kind == "move":
                reason = "L’hora demanada no encaixa amb les finestres, recursos o dependències de la visita. Prova un altre horari."
            return {**data, "options": [], "issue": reason}
    options = []
    for plan, status in results:
        candidate = {**agenda, "slots": [encode(s) for s in plan]}
        verify(candidate)
        options.append(dict(agenda=candidate, status=status, **impact(slots, plan)))
    return {**data, "options": options, "seconds": round(monotonic() - begin, 3)}
