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
