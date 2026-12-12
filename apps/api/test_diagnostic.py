import re
from copy import deepcopy

import pytest

from apps.api import engine as e
from apps.api.diagnostic import deficits as capacity_findings


@pytest.fixture(scope="module")
def base():
    return e.initial()


def prepared(base, *requests):
    agenda = deepcopy(base)
    for req in requests:
        e.prepare(agenda, req)
    return agenda


def block(resource, day, length=1):
    return e.Request(revision=0, kind="block", resource=resource, day=day, length=length)


def diagnose(agenda):
    return " ".join(c["message"] for c in capacity_findings(agenda)) or None


def deficits(text):
    return [int(n) for n in re.findall(r"Falten almenys (\d+) min", text or "")]


@pytest.mark.parametrize("resource", ["PET01", "PET_SALA"])
@pytest.mark.parametrize("day", [1, 2, 3])
@pytest.mark.parametrize("length", [59, 60])
def test_long_pet_outage_explains_selection_deficit(base, resource, day, length):
    text = diagnose(prepared(base, block(resource, day, length)))
    assert text.startswith("PET01 i PET_SALA entre el 01/02 i el 19/03")
    assert "NEURO-RUTA-02 · Selecció (10 PET amiloide, 4 PET tau)" in text
    assert "10 min de preparació" in text and "Falten almenys 1820 min" in text
    assert "Demana almenys 14 franges conjuntes de 130 min de PET01 i PET_SALA" in text


def test_matches_the_published_e06_proof(base):
    from experiment import capacity_proofs

    proof = capacity_proofs()["E06"]
    text = diagnose(prepared(base, block("PET01", 1, 59)))
    assert deficits(text)[0] == proof["lower_bound_min"] == 1820
    assert f"{proof['amyloid']} PET amiloide, {proof['tau']} PET tau" in text
    assert e.db.when(e.db.day(proof["deadline"])).strftime("%d/%m") in text


def test_reinforcement_only_counts_for_the_second_trial(base):
    text = diagnose(prepared(base, block("PET01", 1, 59)))
    own, shared = deficits(text)
    assert own == 1820 and shared > own
    assert "IMAGEN-PILOTO · visita P (5 PET amiloide)" in text.split("Falten")[1]


@pytest.mark.parametrize(
    "requests",
    [
        [block("PET01", 3)],
        [block("PET_SALA", 11)],
        [block("RM01", 2)],
        [block("RM_SALA", 4, 7)],
        [block("PET01", 3, 7), block("RM01", 9, 7)],
    ],
)
def test_short_outages_are_not_reported(base, requests):
    assert diagnose(prepared(base, *requests)) is None


def test_untouched_calendar_and_other_requests_have_no_deficit(base):
    assert diagnose(deepcopy(base)) is None
    amend = e.Request(revision=0, kind="amend", visit="P", window=(2, 32))
    assert diagnose(prepared(base, amend)) is None


def test_partial_rm_deficit_names_the_visits(base):
    text = diagnose(prepared(base, block("RM_SALA", 1, 30)))
    assert text.startswith("RM01 i RM_SALA entre el")
    assert "RM cerebral" in text and "Selecció" in text
    assert deficits(text) == [300, 600]


def test_blocks_accumulate(base):
    first = diagnose(prepared(base, block("PET01", 2, 14)))
    second = diagnose(prepared(base, block("PET01", 2, 14), block("PET_SALA", 16, 7)))
    assert max(deficits(second)) > max(deficits(first))


def test_confirmed_appointment_keeps_its_reservation(base):
    # AP002 stays reserved unless its RM is blocked; then it competes for the free time.
    kept = diagnose(prepared(base, block("RM_SALA", 4, 30)))
    released = diagnose(prepared(base, block("RM_SALA", 2, 30)))
    assert max(deficits(released)) > max(deficits(kept))


def test_flagged_blocks_have_no_engine_option(base):
    for req in [block("PET01", 18, 21), block("RM_SALA", 30, 45)]:
        assert diagnose(prepared(base, req))
        result = e.propose(base, req)
        assert not result["options"]
        assert result["deficits"] == capacity_findings(prepared(base, req))
