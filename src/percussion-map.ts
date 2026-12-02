import type { NoteheadValue } from "./articulation-commands.ts";

export interface PercussionEntry {
  midi: number;
  name: string;
  notehead: NoteheadValue | "normal";
  displayStep: string;
  displayOctave: number;
}

export const GM_PERCUSSION_MAP: readonly PercussionEntry[] = [
  {
    midi: 35,
    name: "Acoustic Bass Drum",
    notehead: "normal",
    displayStep: "F",
    displayOctave: 4,
  },
  {
    midi: 36,
    name: "Bass Drum 1",
    notehead: "normal",
    displayStep: "F",
    displayOctave: 4,
  },
  {
    midi: 38,
    name: "Acoustic Snare",
    notehead: "normal",
    displayStep: "C",
    displayOctave: 5,
  },
  {
    midi: 40,
    name: "Electric Snare",
    notehead: "normal",
    displayStep: "C",
    displayOctave: 5,
  },
  {
    midi: 42,
    name: "Closed Hi-Hat",
    notehead: "x",
    displayStep: "G",
    displayOctave: 5,
  },
  {
    midi: 44,
    name: "Pedal Hi-Hat",
    notehead: "x",
    displayStep: "G",
    displayOctave: 5,
  },
  {
    midi: 46,
    name: "Open Hi-Hat",
    notehead: "x",
    displayStep: "G",
    displayOctave: 5,
  },
  {
    midi: 45,
    name: "Low Tom",
    notehead: "normal",
    displayStep: "E",
    displayOctave: 4,
  },
  {
    midi: 47,
    name: "Low-Mid Tom",
    notehead: "normal",
    displayStep: "D",
    displayOctave: 4,
  },
  {
    midi: 48,
    name: "Hi-Mid Tom",
    notehead: "normal",
    displayStep: "C",
    displayOctave: 4,
  },
  {
    midi: 50,
    name: "High Tom",
    notehead: "normal",
    displayStep: "B",
    displayOctave: 3,
  },
  {
    midi: 51,
    name: "Ride Cymbal 1",
    notehead: "x",
    displayStep: "F",
    displayOctave: 5,
  },
  {
    midi: 49,
    name: "Crash Cymbal 1",
    notehead: "x",
    displayStep: "A",
    displayOctave: 5,
  },
  {
    midi: 56,
    name: "Cowbell",
    notehead: "diamond",
    displayStep: "B",
    displayOctave: 4,
  },
  {
    midi: 70,
    name: "Maracas",
    notehead: "normal",
    displayStep: "A",
    displayOctave: 4,
  },
  {
    midi: 71,
    name: "Short Whistle",
    notehead: "diamond",
    displayStep: "C",
    displayOctave: 6,
  },
];

export function percussionEntryForMidi(
  midi: number,
): PercussionEntry | undefined {
  return GM_PERCUSSION_MAP.find((entry) => entry.midi === midi);
}

export function noteheadForPercussion(
  midi: number,
): NoteheadValue | "normal" | undefined {
  return percussionEntryForMidi(midi)?.notehead;
}
