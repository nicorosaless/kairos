"""E12 is independent of the appointment state and does not import clinical notes."""

from apps.api import engine


def test_screening_is_independent_and_limited_to_the_synthetic_participant(monkeypatch):
    def item(identifier, kind, status, pid="P001", visit="S"):
        return {
            "participant_id": pid,
            "visit_id": visit,
            "record_id": identifier,
            "tipus": kind,
            "valor_sintetic": "Prova",
            "estat": status,
            "unused": "ignored",
        }

    sample = [
        item("AE01", "AE", "ACTIU"),
        item("AE02", "AE", "TANCAT"),
        item("CM01", "CONMED", "VIGENT"),
        item("NPS01", "NPS", "REGISTRAT"),
        item("EX01", "AE", "ACTIU", pid="P002"),
        item("EX02", "AE", "ACTIU", visit="W4"),
    ]
    original = engine.db.read
    monkeypatch.setattr(
        engine.db, "read", lambda name: sample if name == "registre_clinic_demo" else original(name)
    )
    before = engine.initial()
    history = engine.catalog()["screeningP001"]
    assert [(row["id"], row["status"]) for row in history] == [
        ("AE01", "ACTIU"),
        ("AE02", "TANCAT"),
        ("CM01", "VIGENT"),
        ("NPS01", "REGISTRAT"),
    ]
    assert all(set(row) == {"kind", "value", "id", "status"} for row in history)
    assert engine.initial() == before
    assert "screeningP001" not in before


def test_scheduling_still_works_without_the_optional_clinical_fixture(monkeypatch):
    original = engine.db.read

    def missing_history(name):
        if name == "registre_clinic_demo":
            raise FileNotFoundError(name)
        return original(name)

    monkeypatch.setattr(engine.db, "read", missing_history)
    catalog = engine.catalog()
    assert catalog["screeningP001"] == []
    assert catalog["soa"] and catalog["visits"]
