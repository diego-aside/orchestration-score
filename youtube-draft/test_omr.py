"""OMR runtime + refine layer tests (no Homr execution)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from youtube_draft.omr import merge_musicxml_pages, inspect_musicxml
from youtube_draft.omr_refine import RefineOptions, refine_musicxml

PAGE = """<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions>
        <key><fifths>-1</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice></note>
    </measure>
  </part>
</score-partwise>"""


def test_merge_two_pages_renumbers():
    merged = merge_musicxml_pages([PAGE, PAGE])
    counts = inspect_musicxml(merged)
    assert counts["measure_count"] == 2
    assert counts["note_count"] == 2


def test_refine_flag_only_never_fixes():
    result = refine_musicxml(PAGE, RefineOptions(strength="flag_only"))
    assert result.fixes == []
    assert result.xml == PAGE or "Voice" in result.xml


def test_refine_conservative_keeps_notes():
    result = refine_musicxml(PAGE, RefineOptions(strength="conservative"))
    assert inspect_musicxml(result.xml)["note_count"] == 1


def _score(parts):
    """parts: list of list of measures; measure = list of (step, octave, dur)."""
    part_list = "".join(
        f'<score-part id="P{i + 1}"><part-name>Voice</part-name></score-part>'
        for i in range(len(parts))
    )
    body = ""
    for i, measures in enumerate(parts):
        body += f'<part id="P{i + 1}">'
        for j, notes in enumerate(measures):
            body += f'<measure number="{j + 1}">'
            if j == 0:
                body += (
                    "<attributes><divisions>1</divisions>"
                    "<key><fifths>0</fifths></key>"
                    "<time><beats>4</beats><beat-type>4</beat-type></time>"
                    "<clef><sign>G</sign><line>2</line></clef></attributes>"
                )
            for step, octave, dur in notes:
                body += (
                    f"<note><pitch><step>{step}</step><octave>{octave}</octave></pitch>"
                    f"<duration>{dur}</duration><voice>1</voice></note>"
                )
            body += "</measure>"
        body += "</part>"
    return (
        '<?xml version="1.0" encoding="UTF-8"?>'
        f"<score-partwise><part-list>{part_list}</part-list>{body}</score-partwise>"
    )


FULL = [("C", 5, 1), ("D", 5, 1), ("E", 5, 1), ("F", 5, 1)]
LOW = [("C", 4, 1), ("D", 4, 1), ("E", 4, 1), ("F", 4, 1)]


def _kinds(result):
    return [issue["kind"] for issue in result.issues]


def test_structure_measure_count_mismatch_and_expected():
    xml = _score([[FULL] * 4, [LOW] * 3])
    result = refine_musicxml(xml, RefineOptions(expected_measure_count=11))
    assert _kinds(result).count("structure_sanity") == 2
    assert result.fixes == [] or all(
        fix["kind"] not in {"structure_sanity"} for fix in result.fixes
    )


def test_ghost_part_flagged_but_tacet_and_solo_clean():
    ghost = _score([[FULL] * 6, [LOW] * 6, [[("C", 4, 4)]] + [[]] * 5])
    assert "ghost_part" in _kinds(refine_musicxml(ghost))
    tacet = _score([[FULL] * 6, [[]] * 6])
    assert "ghost_part" not in _kinds(refine_musicxml(tacet))
    solo = _score([[FULL] * 6, [[("C", 5, 4)]] * 5 + [[]]])
    assert "ghost_part" not in _kinds(refine_musicxml(solo))


def test_pickup_merge_flagged():
    merged = _score([[[("C", 5, 2)] + FULL] + [FULL] * 3])
    assert "pickup_merge" in _kinds(refine_musicxml(merged))
    pickup = _score([[[("C", 5, 1)]] + [FULL] * 3])
    assert "pickup_merge" not in _kinds(refine_musicxml(pickup))


def test_part_duplication_flagged_but_doubling_clean():
    copied = _score([[FULL] * 4, [FULL] * 4])
    assert "part_duplication" in _kinds(refine_musicxml(copied))
    doubling = _score([[FULL] * 4, [LOW] * 4])
    assert "part_duplication" not in _kinds(refine_musicxml(doubling))


def test_hairpin_candidates_from_secondary_only():
    primary = _score([[FULL] * 4])
    secondary = primary.replace(
        '<measure number="2">',
        '<measure number="2"><direction><direction-type>'
        '<wedge type="crescendo"/></direction-type></direction>'
        '<direction><direction-type><dynamics><ff/></dynamics>'
        "</direction-type></direction>",
        1,
    )
    result = refine_musicxml(
        primary, RefineOptions(secondary_xml=secondary)
    )
    hairpins = [i for i in result.issues if i["kind"] == "hairpin_candidates"]
    assert len(hairpins) == 1
    assert hairpins[0]["measure"] == "2"
    assert hairpins[0]["candidates"][0]["wedge_type"] == "crescendo"
    assert "<wedge" not in result.xml
    # No secondary result: no candidates, no error.
    assert "hairpin_candidates" not in _kinds(refine_musicxml(primary))
    # Wedge already in the primary score is not re-suggested.
    again = refine_musicxml(
        secondary, RefineOptions(secondary_xml=secondary)
    )
    assert "hairpin_candidates" not in _kinds(again)
