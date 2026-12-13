import pytest
from fastapi.testclient import TestClient

from apps.api.engine import verify
from apps.api.main import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("KAIROS_DB", f"sqlite:///{tmp_path}/trial.sqlite")
    with TestClient(app) as c:
        yield c


def test_incident_to_review(client):
    initial = client.get("/api/state").json()
    assert len(initial["agenda"]["slots"]) == 503
    body = {"revision": 0, "kind": "block", "day": 3, "resource": "PET01"}
    simulation = client.post("/api/simulate", json=body).json()
    assert len(simulation["affected"]) == 2 and simulation["options"]
    assert client.get("/api/state").json() == initial
    result = client.post("/api/proposals", json=body).json()
    assert result["options"][0]["changes"]
    assert client.get("/api/state").json()["agenda"] == initial["agenda"]
    url = f"/api/proposals/{result['id']}/decision"
    decision = {"reason": "Revisat", "choice": 0}
    state = client.post(url, json=decision).json()
    assert state["revision"] == 1 and not state["pending"]
    assert state["history"][0]["proposal"] == result
    verify(state["agenda"])
    assert not any(
        "PET01" in s["resources"] and s["start"] // 1440 == 3 for s in state["agenda"]["slots"]
    )
    assert client.post(url, json=decision).status_code == 409
    assert client.post("/api/proposals", json=body).status_code == 409
    assert client.post("/api/reset").json()["agenda"] == initial["agenda"]


def test_presentation_is_independent_of_approved_and_pending_changes(client):
    body = {"revision": 0, "kind": "block", "day": 3, "resource": "PET01"}
    draft = client.post("/api/proposals", json=body).json()
    client.post(
        f"/api/proposals/{draft['id']}/decision", json={"reason": "Revisat", "choice": 0}
    ).raise_for_status()
    client.post(
        "/api/proposals", json={"revision": 1, "kind": "amend", "visit": "P", "window": [2, 32]}
    ).raise_for_status()
    before = client.get("/api/state").json()
    result = client.post("/api/presentation").json()
    assert len(result["originals"]) == 2
    assert {s["id"] for s in result["originals"]} == set(result["affected"])
    assert result["options"] and "id" not in result
    for option in result["options"]:
        verify(option["agenda"])
    extended = client.post("/api/presentation?extended=true").json()
    assert not extended["options"]
    assert [f["deficit"] for f in extended["deficits"]] == [1820, 2470]
    assert client.get("/api/state").json() == before


def test_csv_and_version(client):
    text = client.get("/api/calendar.csv").text
    assert len(text.splitlines()) == 504
    assert client.post("/api/import", json={"revision": 0, "csv": text[:-200]}).status_code == 422
    draft = client.post("/api/import", json={"revision": 0, "csv": text}).json()
    assert draft["options"][0]["changes"] == []
    assert (
        client.post(
            f"/api/proposals/{draft['id']}/decision", json={"reason": "Prova", "choice": None}
        ).json()["revision"]
        == 0
    )
    draft = client.post(
        "/api/proposals", json={"revision": 0, "kind": "amend", "visit": "P", "window": [2, 32]}
    ).json()
    assert draft["options"][0]["agenda"]["version"] == "1.1"
    assert client.get("/api/state").json()["agenda"]["version"] == "1.0"


def test_repeated_outages_and_drag(client):
    first = client.post(
        "/api/proposals", json={"revision": 0, "kind": "block", "day": 2, "resource": "RM01"}
    ).json()
    new = client.post(
        f"/api/proposals/{first['id']}/decision", json={"reason": "Revisat", "choice": 0}
    ).json()
    slots = new["agenda"]["slots"]
    locked = next(s for s in slots if s["confirmed"])
    assert (
        client.post(
            "/api/proposals",
            json={
                "revision": 1,
                "kind": "move",
                "slot": locked["id"],
                "start": locked["start"] + 10,
            },
        ).status_code
        == 422
    )
    second = client.post(
        "/api/simulate", json={"revision": 1, "kind": "block", "day": 11, "resource": "PET01"}
    ).json()
    for opt in second["options"]:
        verify(opt["agenda"])
        assert len(opt["agenda"]["blocks"]) == 2
    assert second["options"]
    pet = next(s for s in slots if s["study"] == "IMAGEN-PILOTO" and s["visit"] == "P")
    res = client.post(
        "/api/simulate",
        json={"revision": 1, "kind": "move", "slot": pet["id"], "start": 26 * 1440 + 740},
    ).json()
    assert res["options"]
    assert any(
        s["id"] == pet["id"] and s["start"] == 26 * 1440 + 740
        for s in res["options"][0]["agenda"]["slots"]
    )


def test_large_outage_never_silently_relaxes_rules(client):
    res = client.post(
        "/api/simulate",
        json={"revision": 0, "kind": "block", "day": 1, "resource": "PET01", "length": 59},
    ).json()
    assert not res["options"] and res["issue"]
    assert client.get("/api/state").json()["pending"] == []


def test_every_occupied_february_imaging_day():
    from apps.api.engine import Request, initial, propose, unpack

    base = initial()
    cases = sorted(
        {
            (s.resources[0], s.date)
            for s in unpack(base)
            if s.date <= 28 and s.activity in ("A05", "A06", "A07")
        }
    )
    assert len(cases) == 17
    for rid, d in cases:
        r = propose(base, Request(revision=0, kind="block", resource=rid, day=d))
        assert r["options"], (rid, d)
        for o in r["options"]:
            verify(o["agenda"])
        if len(r["options"]) > 1:
            a, b = map(burden, r["options"])
            assert a[0] < b[0] and a[1] > b[1], (rid, d, a, b)


def burden(opt):
    return len(opt["changes"]), sum(max(0, d) for d in opt["days"].values())


def test_pet_tradeoff():
    from apps.api.engine import Request, initial, propose

    r = propose(initial(), Request(revision=0, kind="block", resource="PET01", day=3))
    assert [burden(o) for o in r["options"]] == [(7, 1), (8, 0)]
    for o in r["options"]:
        verify(o["agenda"])
        assert len({c["before"]["pid"] for c in o["changes"]}) == 4
        assert o["days"].get("NEURO-RUTA-02:P005", 0) == 0
    assert r["options"][0]["days"]["NEURO-RUTA-02:P001"] == 1
    by_activity = {
        s["activity"]: s
        for s in r["options"][1]["agenda"]["slots"]
        if s["pid"] == "P001" and s["visit"] == "S"
    }
    assert by_activity["A04"]["start"] // 1440 == by_activity["A06"]["start"] // 1440 == 5
    assert by_activity["A04"]["start"] < by_activity["A06"]["start"]


def test_capacity_data(client):
    c = client.get("/api/catalog").json()
    assert [(r["covered"], r["cases"]) for r in c["measures"][1:]] == [
        (92, 106),
        (101, 106),
        (106, 106),
    ]
    for row in c["capacity"]:
        assert sum(w["end"] - w["start"] for w in row["openings"]) == row["robust"]
        assert sum(w["end"] - w["start"] for w in row["openings"] if w["reserve"]) == 30
    assert c["capacity"][-1]["nominal"] == 420
    assert c["capacity"][-1]["robust"] == 680


def test_selection_is_bound_to_the_actual_schedule(client):
    body = {"revision": 0, "kind": "block", "day": 3, "resource": "PET01"}
    preview = client.post("/api/simulate", json=body).json()
    chosen = preview["options"][1]
    result = client.post(
        "/api/proposals", params={"selection": chosen["fingerprint"]}, json=body
    ).json()
    assert result["selected"] == 1
    assert result["options"][result["selected"]]["agenda"] == chosen["agenda"]
    assert client.get("/api/state").json()["pending"][0]["selected"] == 1
    changed = client.post(
        "/api/proposals", params={"selection": chosen["fingerprint"]}, json={**body, "day": 5}
    )
    assert changed.status_code == 409
    assert len(client.get("/api/state").json()["pending"]) == 1


@pytest.mark.parametrize(("resource", "day"), [("PET01", 3), ("RM01", 2), ("PET01", 10)])
def test_every_change_shows_the_protocol_window_it_lands_in(client, resource, day):
    body = {"revision": 0, "kind": "block", "day": day, "resource": resource}
    options = client.post("/api/simulate", json=body).json()["options"]
    assert options
    for option in options:
        for change in option["changes"]:
            lo, hi = change["window"]
            assert lo <= change["after"]["start"] // 1440 <= hi


def test_incidents_chain_on_the_chosen_schedule(client):
    events = [
        {"revision": 0, "kind": "block", "day": 3, "resource": "PET01"},
        {"revision": 0, "kind": "block", "day": 2, "resource": "RM01"},
    ]
    before = client.get("/api/state").json()
    steps = client.post("/api/sequence", json={"revision": 0, "events": events, "choices": [1]}).json()
    assert len(steps) == 2 and steps[0]["selected"] == 1
    assert all(s["options"] for s in steps)
    first = steps[0]["options"][1]["agenda"]["slots"]
    moved = {c["before"]["id"] for c in steps[1]["options"][0]["changes"]}
    # The second repair starts from the first one's chosen schedule.
    assert all(c["before"] in first for c in steps[1]["options"][0]["changes"])
    assert moved
    for option in steps[1]["options"]:
        assert len(option["agenda"]["blocks"]) == 2
        verify(option["agenda"])
    assert client.get("/api/state").json() == before


def test_family_replies_are_kept_until_reset(client):
    body = {"decision": "d1", "person": "NEURO-RUTA-02:P005", "answer": "confirm"}
    assert client.post("/api/replies", json=body).status_code == 200
    client.post("/api/replies", json={**body, "answer": "decline"})
    mine = [r for r in client.get("/api/replies").json() if r["decision"] == "d1"]
    assert [r["answer"] for r in mine] == ["decline"]
    client.post("/api/reset")
    assert [r["decision"] for r in client.get("/api/replies").json()] == [""]


def test_a_sequence_can_be_applied_step_by_step(client):
    rev = client.get("/api/state").json()["revision"]
    events = [
        {"revision": rev, "kind": "block", "day": 3, "resource": "PET01"},
        {"revision": rev, "kind": "block", "day": 2, "resource": "RM01"},
    ]
    after = client.post("/api/sequence/apply", json={"revision": rev, "events": events, "choices": [1, 0]}).json()
    assert after["applied"] == 2 and len(after["history"]) == 2
    assert after["history"][-1]["choice"] == 1 or after["history"][0]["choice"] == 1
    verify(after["agenda"])
    assert len(after["agenda"]["blocks"]) == 2
