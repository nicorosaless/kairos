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
        if len(r["options"]) > 1:
            starts = [{s["id"]: s["start"] for s in opt["agenda"]["slots"]} for opt in r["options"]]
            assert any(abs(starts[0][key] - starts[1][key]) >= 30 for key in r["affected"])
