import threading

import pytest

from apps.api.store import MAX_REASON, Conflict, Store

INITIAL = {"slots": [{"room": "R1", "patient": "A"}], "meta": {"day": "2026-12-12"}}


def agenda(tag):
    return {"slots": [{"room": tag, "patient": "B"}], "meta": {"day": "2026-12-12"}}


def payload(title="Mover a B", tags=("R2", "R3"), **extra):
    return {
        "title": title,
        "options": [{"agenda": agenda(tag), "label": tag, "cost": i} for i, tag in enumerate(tags)],
        **extra,
    }


@pytest.fixture
def url(tmp_path):
    return f"sqlite:///{tmp_path / 'kairos.db'}"


@pytest.fixture
def store(url):
    s = Store(url, INITIAL)
    yield s
    s.close()


def test_new_store_loads_initial(store):
    assert store.get() == {"revision": 0, "agenda": INITIAL, "pending": [], "history": []}


def test_existing_agenda_is_not_overwritten(url, store):
    p = store.propose(0, payload())
    store.decide(p["id"], 0, "ok")
    other = Store(url, {"slots": []})
    try:
        state = other.get()
        assert state["revision"] == 1
        assert state["agenda"] == agenda("R2")
        assert len(state["history"]) == 1
    finally:
        other.close()


def test_in_memory_url_works():
    s = Store("sqlite://", INITIAL)
    try:
        p = s.propose(0, payload())
        assert s.decide(p["id"], 1, "ok")["agenda"] == agenda("R3")
    finally:
        s.close()


def test_propose_returns_and_lists_full_proposal(store):
    body = payload(extra_field={"why": "x"})
    p = store.propose(0, body)
    assert isinstance(p["id"], str) and p["id"]
    assert p["revision"] == 0
    assert isinstance(p["at"], str) and p["at"].endswith("Z")
    assert {k: v for k, v in p.items() if k not in ("id", "revision", "at")} == body
    assert store.get()["pending"] == [p]


def test_pending_is_oldest_first(store):
    first = store.propose(0, payload("uno"))
    second = store.propose(0, payload("dos"))
    assert [x["id"] for x in store.get()["pending"]] == [first["id"], second["id"]]


def test_propose_with_stale_revision_conflicts(store):
    with pytest.raises(Conflict):
        store.propose(1, payload())
    p = store.propose(0, payload())
    store.decide(p["id"], 0, "ok")
    with pytest.raises(Conflict):
        store.propose(0, payload())
    assert store.get()["pending"] == []


@pytest.mark.parametrize(
    "bad",
    [
        None,
        [],
        {"options": [{"agenda": {}}]},
        {"title": "  ", "options": [{"agenda": {}}]},
        {"title": 3, "options": [{"agenda": {}}]},
        {"title": "t"},
        {"title": "t", "options": []},
        {"title": "t", "options": "x"},
        {"title": "t", "options": [{"label": "sin agenda"}]},
        {"title": "t", "options": [{"agenda": []}]},
        {"title": "t", "options": ["x"]},
        {"title": "t", "options": [{"agenda": {"x": object()}}]},
        {"title": "t", "options": [{"agenda": {"x": float("nan")}}]},
        {"title": "t", "options": [{"agenda": {}}], "id": "mío"},
        {"title": "t", "options": [{"agenda": {}}], "revision": 9},
        {"title": "t", "options": [{"agenda": {}}], "at": "ayer"},
    ],
)
def test_propose_rejects_invalid_payload(store, bad):
    with pytest.raises((ValueError, TypeError)):
        store.propose(0, bad)
    assert store.get()["pending"] == []


@pytest.mark.parametrize("bad", ["0", 0.0, True, None])
def test_propose_rejects_non_int_revision(store, bad):
    with pytest.raises(ValueError):
        store.propose(bad, payload())


def test_approve_applies_whole_option_and_invalidates_siblings(store):
    chosen = store.propose(0, payload("elegida", tags=("R2", "R3")))
    sibling = store.propose(0, payload("hermana", tags=("R4",)))

    state = store.decide(chosen["id"], 1, "  mejor sala  ")

    assert state["revision"] == 1
    assert state["agenda"] == agenda("R3")
    assert state["pending"] == []
    assert state["history"] == [
        {
            "id": chosen["id"],
            "at": state["history"][0]["at"],
            "title": "elegida",
            "choice": 1,
            "reason": "mejor sala",
            "revision": 1,
            "proposal": chosen,
        }
    ]
    assert state == store.get()
    with pytest.raises(Conflict):
        store.decide(sibling["id"], 0, "tarde")


def test_reject_keeps_agenda_and_other_pending(store):
    rejected = store.propose(0, payload("no"))
    kept = store.propose(0, payload("sí"))

    state = store.decide(rejected["id"], None, "no encaja")

    assert state["revision"] == 0
    assert state["agenda"] == INITIAL
    assert state["pending"] == [kept]
    entry = state["history"][0]
    assert (entry["id"], entry["choice"], entry["reason"], entry["revision"]) == (
        rejected["id"],
        None,
        "no encaja",
        0,
    )
    assert entry["proposal"] == rejected

    after = store.decide(kept["id"], 0, "ok")
    assert after["revision"] == 1
    assert after["agenda"] == agenda("R2")


def test_decide_unknown_or_decided_id_conflicts(store):
    with pytest.raises(Conflict):
        store.decide("no-existe", 0, "x")
    with pytest.raises(Conflict):
        store.decide(123, None, "x")
    p = store.propose(0, payload())
    store.decide(p["id"], None, "no")
    with pytest.raises(Conflict):
        store.decide(p["id"], 0, "otra vez")


@pytest.mark.parametrize("bad", [2, -1, True, "0", 0.0])
def test_decide_invalid_choice_changes_nothing(store, bad):
    p = store.propose(0, payload(tags=("R2", "R3")))
    before = store.get()
    with pytest.raises(ValueError):
        store.decide(p["id"], bad, "x")
    assert store.get() == before


@pytest.mark.parametrize("bad", ["", "   ", None, 5, "x" * (MAX_REASON + 1)])
def test_decide_invalid_reason_changes_nothing(store, bad):
    p = store.propose(0, payload())
    before = store.get()
    with pytest.raises(ValueError):
        store.decide(p["id"], 0, bad)
    with pytest.raises(ValueError):
        store.decide(p["id"], None, bad)
    assert store.get() == before


def test_history_is_newest_first(store):
    a = store.propose(0, payload("a"))
    store.decide(a["id"], None, "1")
    b = store.propose(0, payload("b"))
    store.decide(b["id"], 0, "2")
    c = store.propose(1, payload("c"))
    state = store.decide(c["id"], None, "3")
    assert [h["title"] for h in state["history"]] == ["c", "b", "a"]
    assert [h["revision"] for h in state["history"]] == [1, 1, 0]


def test_reset_restores_initial_and_bumps_revision(store):
    a = store.propose(0, payload("a"))
    store.decide(a["id"], 0, "ok")
    pending = store.propose(1, payload("b"))

    state = store.reset()

    assert state == {"revision": 2, "agenda": INITIAL, "pending": [], "history": []}
    assert store.get() == state
    with pytest.raises(Conflict):
        store.decide(pending["id"], 0, "tarde")
    with pytest.raises(Conflict):
        store.propose(1, payload())
    assert store.propose(2, payload())["revision"] == 2


def test_results_are_copies(url):
    initial = {"slots": [1, 2]}
    s = Store(url, initial)
    try:
        initial["slots"].append(3)
        body = payload()
        p = s.propose(0, body)
        body["options"][0]["agenda"]["slots"].clear()
        p["options"].clear()
        snapshot = s.get()
        snapshot["agenda"]["slots"].clear()
        snapshot["pending"][0]["title"] = "cambiado"

        fresh = s.get()
        assert fresh["agenda"] == {"slots": [1, 2]}
        assert fresh["pending"][0]["title"] == "Mover a B"
        assert fresh["pending"][0]["options"][0]["agenda"] == agenda("R2")
        assert s.reset()["agenda"] == {"slots": [1, 2]}
    finally:
        s.close()


def test_concurrent_approvals_of_same_revision_have_one_winner(url, store):
    first = store.propose(0, payload("a", tags=("R2",)))
    second = store.propose(0, payload("b", tags=("R3",)))
    stores = [Store(url, INITIAL), Store(url, INITIAL)]
    barrier = threading.Barrier(2)
    outcomes = []

    def run(s, proposal):
        barrier.wait()
        try:
            s.decide(proposal["id"], 0, "carrera")
            outcomes.append("ok")
        except Conflict:
            outcomes.append("conflict")

    threads = [
        threading.Thread(target=run, args=(stores[0], first)),
        threading.Thread(target=run, args=(stores[1], second)),
    ]
    try:
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=60)
    finally:
        for s in stores:
            s.close()

    assert sorted(outcomes) == ["conflict", "ok"]
    state = store.get()
    assert state["revision"] == 1
    assert state["pending"] == []
    assert len(state["history"]) == 1
    assert state["agenda"] == agenda("R2" if state["history"][0]["id"] == first["id"] else "R3")
