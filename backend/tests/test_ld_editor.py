"""Исполнение схем из нового LD-редактора: параллельные выходы и блоки."""
import pytest

from app.iec.graphical import ModelError, ld_to_st, LD_BLOCKS
from .test_iec import run


def test_parallel_coils_share_the_same_incoming_signal():
    source, _ = ld_to_st({
        "variables": [{"name": "A", "type": "BOOL", "init": "TRUE"}, {"name": "Lamp", "type": "BOOL"}],
        "rungs": [{"blocks": [[[{"kind": "no", "var": "A"}]]], "coil": {"kind": "neg", "var": "A"}, "coils": [{"kind": "out", "var": "Lamp"}]}],
    })
    rows = run(source, cycles=2)
    assert [(row["A"], row["Lamp"]) for row in rows] == [(False, True), (True, False)]


@pytest.mark.parametrize("kind", sorted(LD_BLOCKS))
def test_all_standard_blocks_work_as_ld_outputs(kind):
    source, _ = ld_to_st({"variables": [{"name": "Run", "type": "BOOL", "init": "TRUE"}], "rungs": [
        {"blocks": [[[{"kind": "no", "var": "Run"}]]], "coil": {"kind": kind, "var": "FB1"}},
    ]})
    rows = run(source, cycles=3)
    assert len(rows) == 3
    assert any(name.startswith("FB1.") for name in rows[0])


def test_parallel_timer_and_counter_receive_inputs_and_keep_state():
    source, _ = ld_to_st({"variables": [{"name": "Run", "type": "BOOL", "init": "TRUE"}], "rungs": [
        {"blocks": [[[{"kind": "no", "var": "Run"}]]], "coil": {"kind": "ton", "var": "T1", "inputs": {"pt": "T#200ms"}},
         "coils": [{"kind": "ctu", "var": "C1", "inputs": {"r": "FALSE", "pv": "1"}}]},
    ]})
    rows = run(source, cycles=3)
    assert [row["T1.Q"] for row in rows] == [False, False, True]
    assert [row["C1.CV"] for row in rows] == [1, 1, 1]


def test_block_output_cannot_be_overwritten_as_an_input():
    with pytest.raises(ModelError):
        ld_to_st({"variables": [], "rungs": [{"blocks": [], "coil": {"kind": "ton", "var": "T1", "inputs": {"q": "TRUE"}}}]})
