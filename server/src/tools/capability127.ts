// loop127 capability batch: music_calc — deterministic music theory /
// tempo math （乐理 音高频率 MIDI 音程 BPM 节拍 音阶调式 和弦 移调） —
// zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 157-tool catalog has convert_units (unit
// conversion), math_calc (bare arithmetic), pace_calc (running) and
// audio_edit/compose_video (media files), but nothing knows equal
// temperament f = A4 * 2^((midi-69)/12), note-name spelling, interval
// quality （大三度 vs 减四度）, BPM note-value/delay times, scale
// degrees or chord construction: "A4 多少赫兹 / 440Hz 是什么音偏多少
// 音分" / "120 BPM 八分音符延迟多少毫秒" / "C 大调音阶有哪些音" /
// "Cmaj7 由哪些音组成" / "从 C 到 G 是什么音程" / "把 E4 升高纯五度"
// all fall back to the model recalling tables and exponents.
// Rules (stated in results): twelve-tone equal temperament unless a
// result says otherwise; A4 reference defaults to 440 Hz and is
// stated (give referenceA4 for 442/415 etc.); a bare note letter
// means octave 4 and is stated; BPM counts the beatUnit note value
// (default quarter note 四分音符， stated; a time signature like
// "6/8" sets both); melodic minor is the ascending form, stated;
// chord default is major in root position with root at octave 4,
// stated; semitone-only interval/transpose naming uses the common
// enharmonic name / sharp spelling and says spelling decides
// augmented/diminished. Unknown/credential-shaped/unrelated fields
// are refused by name, values never echoed for credential fields,
// parameter errors never echo the raw string. Pick-not-type: no
// system-known candidate set (the user names the note/tempo/chord),
// nothing auto-filled or auto-run; a missing op is only inferred
// from an unambiguous field set and the inference is stated.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolNumSuffix, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut. */
export function fmt127(n: number): string { return toolFmtNum(n); }

interface OpDef127 { zh: string; fields: string[] }
const OPS127: Record<string, OpDef127> = {
  note: {
    zh: "音高/频率",
    fields: ["note", "midi", "frequencyHz", "referenceA4"],
  },
  interval: {
    zh: "音程",
    fields: ["fromNote", "toNote", "semitones"],
  },
  tempo: {
    zh: "节拍/BPM",
    fields: ["bpm", "beatsPerBar", "bars", "beats", "durationSeconds", "beatUnit"],
  },
  scale: {
    zh: "音阶/调式",
    fields: ["root", "mode", "octave"],
  },
  chord: {
    zh: "和弦",
    fields: ["root", "quality", "chord", "inversion", "octave", "referenceA4"],
  },
  transpose: {
    zh: "移调",
    fields: ["note", "notes", "semitones", "intervalName", "direction", "referenceA4"],
  },
};
const OP_ALIAS127: Record<string, string> = {
  note: "note", pitch: "note", "音高": "note", "频率": "note", midi: "note",
  interval: "interval", "音程": "interval",
  tempo: "tempo", bpm: "tempo", "节拍": "tempo", "速度": "tempo",
  "延迟": "tempo", delay: "tempo",
  scale: "scale", mode: "scale", "音阶": "scale", "调式": "scale",
  chord: "chord", "和弦": "chord",
  transpose: "transpose", "移调": "transpose", "升调": "transpose",
  "降调": "transpose",
};

const SPEC127: Record<string, string[]> = {
  op: ["op", "操作", "类型", "mode_op"],
  note: ["note", "音名", "音", "音高名"],
  midi: ["midi", "midi编号", "MIDI编号", "midiNote"],
  frequencyHz: ["frequencyHz", "频率", "frequency", "hz"],
  referenceA4: ["referenceA4", "标准音", "参考音", "a4", "A4"],
  fromNote: ["fromNote", "起始音", "从", "from"],
  toNote: ["toNote", "目标音", "到", "to"],
  semitones: ["semitones", "半音数", "半音"],
  bpm: ["bpm", "BPM", "拍速", "每分钟拍数", "tempoBpm"],
  beatsPerBar: ["beatsPerBar", "每小节拍数", "拍号", "timeSignature"],
  bars: ["bars", "小节数", "小节"],
  beats: ["beats", "总拍数", "拍数"],
  durationSeconds: ["durationSeconds", "总时长秒", "时长秒", "duration"],
  beatUnit: ["beatUnit", "拍单位", "以几分音符为一拍"],
  root: ["root", "根音", "主音"],
  mode: ["mode", "调式", "音阶类型", "scaleType"],
  octave: ["octave", "八度"],
  quality: ["quality", "和弦性质", "性质", "chordQuality"],
  chord: ["chord", "和弦符号", "和弦"],
  inversion: ["inversion", "转位"],
  notes: ["notes", "音列", "多个音"],
  intervalName: ["intervalName", "音程名", "音程"],
  direction: ["direction", "方向"],
};

const LETTERS127 = ["C", "D", "E", "F", "G", "A", "B"];
const NATURAL_PC127: Record<string, number> = {
  C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11,
};
const SHARP_NAMES127 = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

interface Note127 {
  letter: string; accidental: number; octave: number;
  octaveGiven: boolean; midi: number; spelled: string;
}
interface ScaleDef127 { zh: string; semis: number[]; letterSteps: number[]; note?: string }
const SCALES127: Record<string, ScaleDef127> = {
  major: { zh: "大调（自然大调/Ionian）", semis: [0, 2, 4, 5, 7, 9, 11], letterSteps: [0, 1, 2, 3, 4, 5, 6] },
  natural_minor: { zh: "自然小调（Aeolian）", semis: [0, 2, 3, 5, 7, 8, 10], letterSteps: [0, 1, 2, 3, 4, 5, 6] },
  harmonic_minor: { zh: "和声小调", semis: [0, 2, 3, 5, 7, 8, 11], letterSteps: [0, 1, 2, 3, 4, 5, 6] },
  melodic_minor: {
    zh: "旋律小调（上行形式）", semis: [0, 2, 3, 5, 7, 9, 11], letterSteps: [0, 1, 2, 3, 4, 5, 6],
    note: "旋律小调下行通常用自然小调音列，本表是上行形式",
  },
  dorian: { zh: "Dorian（多利亚）", semis: [0, 2, 3, 5, 7, 9, 10], letterSteps: [0, 1, 2, 3, 4, 5, 6] },
  phrygian: { zh: "Phrygian（弗里几亚）", semis: [0, 1, 3, 5, 7, 8, 10], letterSteps: [0, 1, 2, 3, 4, 5, 6] },
  lydian: { zh: "Lydian（利底亚）", semis: [0, 2, 4, 6, 7, 9, 11], letterSteps: [0, 1, 2, 3, 4, 5, 6] },
  mixolydian: { zh: "Mixolydian（混合利底亚）", semis: [0, 2, 4, 5, 7, 9, 10], letterSteps: [0, 1, 2, 3, 4, 5, 6] },
  locrian: { zh: "Locrian（洛克里亚）", semis: [0, 1, 3, 5, 6, 8, 10], letterSteps: [0, 1, 2, 3, 4, 5, 6] },
  major_pentatonic: { zh: "大调五声音阶", semis: [0, 2, 4, 7, 9], letterSteps: [0, 1, 2, 4, 5] },
  minor_pentatonic: { zh: "小调五声音阶", semis: [0, 3, 5, 7, 10], letterSteps: [0, 2, 3, 4, 6] },
  blues: { zh: "蓝调音阶（小调蓝调）", semis: [0, 3, 5, 6, 7, 10], letterSteps: [0, 2, 3, 4, 4, 6] },
  whole_tone: {
    zh: "全音阶", semis: [0, 2, 4, 6, 8, 10], letterSteps: [0, 1, 2, 3, 4, 5],
    note: "全音阶拼写不唯一，本表按字母顺序拼写",
  },
  chromatic: {
    zh: "半音阶", semis: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    letterSteps: [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6],
    note: "半音阶拼写按升号（上行常用）",
  },
};
const SCALE_ALIAS127: Record<string, string> = {
  major: "major", "大调": "major", "自然大调": "major", ionian: "major",
  "伊奥尼亚": "major", "宫调式": "major_pentatonic",
  natural_minor: "natural_minor", minor: "natural_minor", "自然小调": "natural_minor",
  "小调": "natural_minor", aeolian: "natural_minor", "爱奥利亚": "natural_minor",
  harmonic_minor: "harmonic_minor", "和声小调": "harmonic_minor",
  melodic_minor: "melodic_minor", "旋律小调": "melodic_minor",
  dorian: "dorian", "多利亚": "dorian", phrygian: "phrygian", "弗里几亚": "phrygian",
  lydian: "lydian", "利底亚": "lydian", mixolydian: "mixolydian",
  "混合利底亚": "mixolydian", locrian: "locrian", "洛克里亚": "locrian",
  major_pentatonic: "major_pentatonic", "大调五声音阶": "major_pentatonic",
  "五声音阶": "major_pentatonic", pentatonic: "major_pentatonic",
  minor_pentatonic: "minor_pentatonic", "小调五声音阶": "minor_pentatonic",
  blues: "blues", "蓝调音阶": "blues", "蓝调": "blues",
  whole_tone: "whole_tone", "全音阶": "whole_tone",
  chromatic: "chromatic", "半音阶": "chromatic",
};

interface ChordDef127 { zh: string; semis: number[]; letterSteps: number[] }
const CHORDS127: Record<string, ChordDef127> = {
  major: { zh: "大三和弦", semis: [0, 4, 7], letterSteps: [0, 2, 4] },
  minor: { zh: "小三和弦", semis: [0, 3, 7], letterSteps: [0, 2, 4] },
  dim: { zh: "减三和弦", semis: [0, 3, 6], letterSteps: [0, 2, 4] },
  aug: { zh: "增三和弦", semis: [0, 4, 8], letterSteps: [0, 2, 4] },
  sus2: { zh: "挂二和弦 sus2", semis: [0, 2, 7], letterSteps: [0, 1, 4] },
  sus4: { zh: "挂四和弦 sus4", semis: [0, 5, 7], letterSteps: [0, 3, 4] },
  power5: { zh: "强力和弦（五和弦）", semis: [0, 7], letterSteps: [0, 4] },
  six: { zh: "六和弦 6", semis: [0, 4, 7, 9], letterSteps: [0, 2, 4, 5] },
  minor6: { zh: "小六和弦 m6", semis: [0, 3, 7, 9], letterSteps: [0, 2, 4, 5] },
  maj7: { zh: "大七和弦 maj7", semis: [0, 4, 7, 11], letterSteps: [0, 2, 4, 6] },
  dom7: { zh: "属七和弦 7", semis: [0, 4, 7, 10], letterSteps: [0, 2, 4, 6] },
  minor7: { zh: "小七和弦 m7", semis: [0, 3, 7, 10], letterSteps: [0, 2, 4, 6] },
  minor_maj7: { zh: "小大七和弦 mMaj7", semis: [0, 3, 7, 11], letterSteps: [0, 2, 4, 6] },
  dim7: { zh: "减七和弦 dim7", semis: [0, 3, 6, 9], letterSteps: [0, 2, 4, 6] },
  half_dim7: { zh: "半减七和弦 m7b5", semis: [0, 3, 6, 10], letterSteps: [0, 2, 4, 6] },
  add9: { zh: "加九和弦 add9", semis: [0, 4, 7, 14], letterSteps: [0, 2, 4, 8] },
  dom9: { zh: "属九和弦 9", semis: [0, 4, 7, 10, 14], letterSteps: [0, 2, 4, 6, 8] },
  maj9: { zh: "大九和弦 maj9", semis: [0, 4, 7, 11, 14], letterSteps: [0, 2, 4, 6, 8] },
  minor9: { zh: "小九和弦 m9", semis: [0, 3, 7, 10, 14], letterSteps: [0, 2, 4, 6, 8] },
};
const CHORD_ALIAS127: Record<string, string> = {
  major: "major", "大三和弦": "major", "大三": "major", maj: "major", "": "major",
  minor: "minor", "小三和弦": "minor", "小三": "minor", m: "minor", min: "minor",
  dim: "dim", "减三和弦": "dim", "减三": "dim", "°": "dim",
  aug: "aug", "增三和弦": "aug", "增三": "aug", "+": "aug",
  sus2: "sus2", "挂二": "sus2", sus4: "sus4", "挂四": "sus4", sus: "sus4",
  "5": "power5", power5: "power5", "强力和弦": "power5", "五和弦": "power5",
  "6": "six", six: "six", "六和弦": "six",
  m6: "minor6", minor6: "minor6", "小六和弦": "minor6", "小六": "minor6",
  maj7: "maj7", M7: "maj7", "大七和弦": "maj7", "大七": "maj7",
  "7": "dom7", dom7: "dom7", "属七和弦": "dom7", "属七": "dom7",
  m7: "minor7", minor7: "minor7", "小七和弦": "minor7", "小七": "minor7",
  mmaj7: "minor_maj7", mMaj7: "minor_maj7", "小大七和弦": "minor_maj7",
  dim7: "dim7", "减七和弦": "dim7", "减七": "dim7", "°7": "dim7",
  m7b5: "half_dim7", half_dim7: "half_dim7", "半减七和弦": "half_dim7",
  "半减七": "half_dim7", "ø7": "half_dim7",
  add9: "add9", "加九和弦": "add9", "加九": "add9",
  "9": "dom9", dom9: "dom9", "属九和弦": "dom9", "属九": "dom9",
  maj9: "maj9", "大九和弦": "maj9", "大九": "maj9",
  m9: "minor9", minor9: "minor9", "小九和弦": "minor9", "小九": "minor9",
};
// common enharmonic name by simple semitone count (spelling caveat stated)
const SIMPLE_INTERVAL127: [string, string][] = [
  ["纯一度", "同音"], ["小二度", "增一度等音"], ["大二度", "减三度等音"],
  ["小三度", "增二度等音"], ["大三度", "减四度等音"], ["纯四度", "增三度等音"],
  ["增四度/减五度", "三全音"], ["纯五度", "减六度等音"], ["小六度", "增五度等音"],
  ["大六度", "减七度等音"], ["小七度", "增六度等音"], ["大七度", "减八度等音"],
];
const INTERVAL_NAME127: Record<string, [number, number]> = {
  // name -> [diatonic number, semitones]
  "纯一度": [1, 0], "小二度": [2, 1], "大二度": [2, 2], "增二度": [2, 3],
  "小三度": [3, 3], "大三度": [3, 4], "减四度": [4, 4], "纯四度": [4, 5],
  "增四度": [4, 6], "减五度": [5, 6], "纯五度": [5, 7], "增五度": [5, 8],
  "小六度": [6, 8], "大六度": [6, 9], "小七度": [7, 10], "大七度": [7, 11],
  "纯八度": [8, 12], "小九度": [9, 13], "大九度": [9, 14],
  "纯十一度": [11, 17], "纯十二度": [12, 19],
};

export function registerCapability127Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const musicCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC127, "music_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC127, name, "music_calc", "json");
    const present = Object.keys(SPEC127).filter((n) => field(n) !== undefined);
    const has = (n: string) => present.includes(n);
    const safeEcho = (v: unknown): string => toolSafeEcho(v, "°ø");

    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS127[key] ?? OP_ALIAS127[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS127).map(([k, v]) => `${v.zh} ${k}`).join(", ")} (nothing was done)`);
    } else {
      if (has("bpm") || has("beatsPerBar") || has("bars") || has("beats")
        || has("durationSeconds") || has("beatUnit")) op = "tempo";
      else if (has("fromNote") || has("toNote")) op = "interval";
      else if (has("notes") || has("intervalName") || has("direction")) op = "transpose";
      else if (has("chord") || has("quality") || has("inversion")) op = "chord";
      else if (has("mode")) op = "scale";
      else if (has("note") && has("semitones")) op = "transpose";
      else if (has("note") || has("midi") || has("frequencyHz")) op = "note";
      if (!op)
        bad(`music_calc needs op （操作，如 音高/音程/节拍/音阶/和弦/移调） — the given fields (${present.join(", ") || "none"}) do not name one op unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS127[op!]!.zh}）`;
    }
    const def = OPS127[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op");

    /* ---- parsers; raw strings never echoed ---- */
    const num = toolNumSuffix(field);
    const referenceA4 = (): { hz: number; given: boolean } => {
      const v = num("referenceA4", {
        min: 380, max: 480, unit: "Hz",
        suffix: { hz: 1, "赫兹": 1 },
      });
      return { hz: v ?? 440, given: v !== undefined };
    };
    const freqOfMidi = (midi: number, ref: number): number =>
      ref * Math.pow(2, (midi - 69) / 12);
    const spelledName = (letter: string, accidental: number, octave: number): string =>
      letter + (accidental > 0 ? "#".repeat(accidental)
        : accidental < 0 ? "b".repeat(-accidental) : "") + octave;
    const parseNote = (name: string, raw: unknown): Note127 => {
      if (typeof raw !== "string")
        bad(`${name} must be a note name string like "A4"/"C#4"/"Db3" （裸字母按 4 八度）, got ${showVal(raw)}; nothing was done`);
      let s = (raw as string).trim();
      if (s === "中央C" || s === "中央c") s = "C4";
      if (/##|bb|𝄪|𝄫/.test(s))
        bad(`${name}: double accidentals （重升/重降） are not accepted as input — give the enharmonic single-accidental spelling; nothing was done`);
      const m = /^([A-Ga-g])\s*(#|♯|升|b|♭|降)?\s*(-?\d{1,2})?$/.exec(s);
      if (!m)
        bad(`${name} must be a note name like "A4"/"C#4"/"Db3" （裸字母按 4 八度，中央C=C4), got ${showVal(raw)}; nothing was done`);
      const letter = m![1]!.toUpperCase();
      const accidental = m![2] === undefined ? 0
        : ["#", "♯", "升"].includes(m![2]!) ? 1 : -1;
      const octaveGiven = m![3] !== undefined;
      const octave = octaveGiven ? Number(m![3]) : 4;
      const midi = (octave + 1) * 12 + NATURAL_PC127[letter]! + accidental;
      if (midi < 0 || midi > 127)
        bad(`${name} is outside the MIDI note range 0-127 (C-1 to G9); nothing was done`);
      return {
        letter, accidental, octave, octaveGiven, midi,
        spelled: spelledName(letter, accidental, octave),
      };
    };
    const noteField = (name: string): Note127 | undefined => {
      const v = field(name);
      return v === undefined ? undefined : parseNote(name, v);
    };
    /** Spell a midi pitch on a given letter (accidental may be double). */
    const spellOnLetter = (midi: number, letter: string): string => {
      const natural = NATURAL_PC127[letter]!;
      let acc = ((midi - natural) % 12 + 12) % 12;
      if (acc > 6) acc -= 12;
      const octave = (midi - natural - acc) / 12 - 1;
      return spelledName(letter, acc, octave);
    };
    const sharpName = (midi: number): string =>
      SHARP_NAMES127[((midi % 12) + 12) % 12]! + (Math.floor(midi / 12) - 1);

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };

    switch (op) {
      case "note": {
        const ref = referenceA4();
        const note = noteField("note");
        const midiGiven = num("midi", { min: 0, max: 127, unit: "(MIDI 0-127)", integer: true });
        const freqGiven = num("frequencyHz", {
          min: 1, max: 100000, unit: "Hz", suffix: { hz: 1, "赫兹": 1 },
        });
        if (note === undefined && midiGiven === undefined && freqGiven === undefined)
          bad("op=note （音高/频率） needs note （音名，如 A4), midi (0-127) or frequencyHz （频率）; nothing was done");
        let midi: number;
        let cents: number | undefined;
        if (freqGiven !== undefined) {
          const exact = 69 + 12 * Math.log2(freqGiven / ref.hz);
          const nearest = Math.round(exact);
          if (nearest < 0 || nearest > 127)
            bad(`frequencyHz is outside the MIDI note range 0-127 at A4=${fmt127(ref.hz)} Hz; nothing was done`);
          cents = (exact - nearest) * 100;
          midi = nearest;
          if (note !== undefined && note.midi !== nearest)
            bad(`note and frequencyHz disagree: the frequency is nearest to MIDI ${nearest}, not the given note — send one, or only frequencyHz to see the cents deviation; nothing was done`);
          if (midiGiven !== undefined && midiGiven !== nearest)
            bad(`midi and frequencyHz disagree: the frequency is nearest to MIDI ${nearest} — send one; nothing was done`);
          if ((note !== undefined || midiGiven !== undefined) && Math.abs(cents) > 5)
            bad(`frequencyHz is ${fmt127(Math.abs(cents))} cents ${cents > 0 ? "sharp" : "flat"} of the given note — send only frequencyHz to measure deviation, or the exact note; nothing was done`);
        } else {
          midi = note?.midi ?? midiGiven!;
          if (note !== undefined && midiGiven !== undefined && note.midi !== midiGiven)
            bad(`note and midi disagree: the note is MIDI ${note.midi} — send one; nothing was done`);
        }
        const freq = freqOfMidi(midi, ref.hz);
        details.midi = midi;
        details.note = note?.spelled ?? sharpName(midi);
        details.frequencyHz = freqGiven ?? freq;
        details.referenceA4 = ref.hz;
        if (cents !== undefined) details.centsDeviation = cents;
        lines.push(`音名：${note?.spelled ?? sharpName(midi)}${note && !note.octaveGiven ? "（未给八度，按 4 八度计）" : ""}${note && note.spelled !== sharpName(midi) ? `（等音 ${sharpName(midi)}）` : ""}`);
        lines.push(`MIDI 编号：${midi}`);
        if (freqGiven !== undefined) {
          lines.push(`给定频率：${fmt127(freqGiven)} Hz；该音标准频率：${fmt127(freq)} Hz`);
          lines.push(`音分偏差：${cents! >= 0 ? "+" : ""}${fmt127(cents!)} 音分（${Math.abs(cents!) < 0.5 ? "基本准确" : cents! > 0 ? "偏高" : "偏低"}；100 音分 = 1 半音）`);
        } else {
          lines.push(`频率：${fmt127(freq)} Hz`);
        }
        lines.push(`周期：${fmt127(1000 / (freqGiven ?? freq))} ms`);
        lines.push(`（十二平均律，A4=${fmt127(ref.hz)} Hz${ref.given ? "（你给的）" : "（默认）"}；MIDI 69=A4、60=中央C）`);
        break;
      }
      case "interval": {
        const from = noteField("fromNote");
        const to = noteField("toNote");
        const semisGiven = num("semitones", { min: -48, max: 48, unit: "半音", integer: true });
        let semis: number;
        let properName: string | undefined;
        if (from !== undefined || to !== undefined) {
          if (from === undefined || to === undefined)
            bad("op=interval （音程） needs both fromNote and toNote, or semitones alone; nothing was done");
          semis = to!.midi - from!.midi;
          if (semisGiven !== undefined && semisGiven !== semis)
            bad(`semitones and fromNote/toNote disagree: the notes are ${semis} semitones apart — send one; nothing was done`);
          // diatonic number from letter positions (spelling decides quality)
          const pos = (n: Note127) => n.octave * 7 + LETTERS127.indexOf(n.letter);
          const number = Math.abs(pos(to!) - pos(from!)) + 1;
          const absSemi = Math.abs(semis);
          const simpleNumber = ((number - 1) % 7) + 1;
          const octaves = Math.floor((number - 1) / 7);
          const baseSemi: Record<number, number> = { 1: 0, 2: 2, 3: 4, 4: 5, 5: 7, 6: 9, 7: 11 };
          const diff = (absSemi - octaves * 12) - baseSemi[simpleNumber]!;
          const perfectClass = [1, 4, 5].includes(simpleNumber);
          const quality = perfectClass
            ? (diff === 0 ? "纯" : diff === 1 ? "增" : diff === -1 ? "减"
              : diff === 2 ? "重增" : diff === -2 ? "重减" : undefined)
            : (diff === 0 ? "大" : diff === -1 ? "小" : diff === 1 ? "增"
              : diff === -2 ? "减" : diff === 2 ? "重增" : undefined);
          if (quality === undefined)
            bad("fromNote/toNote spelling makes an interval beyond double augmented/diminished — check the note spellings; nothing was done");
          const numberZh = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二", "十三", "十四", "十五"];
          properName = `${quality}${numberZh[number] ?? number}度`;
          lines.push(`${from!.spelled} → ${to!.spelled}${!from!.octaveGiven || !to!.octaveGiven ? "（裸字母按 4 八度计）" : ""}：${semis > 0 ? "上行" : semis < 0 ? "下行" : "同音"}`);
        } else if (semisGiven !== undefined) {
          semis = semisGiven;
          lines.push("（只给半音数：按常用等音程命名，实际增/减由音名拼写决定，如 6 半音可拼增四度或减五度）");
        } else {
          bad("op=interval （音程） needs fromNote+toNote or semitones （半音数）; nothing was done");
        }
        const absSemi = Math.abs(semis!);
        const oct = Math.floor(absSemi / 12);
        const rem = absSemi % 12;
        const common = absSemi === 0 ? "纯一度（同音）"
          : rem === 0 ? `纯${["", "八", "十五", "二十二", "二十九"][oct] ?? oct * 7 + 1}度`
          : `${oct > 0 ? `复音程（${oct} 个八度 + ` : ""}${SIMPLE_INTERVAL127[rem]![0]}${oct > 0 ? "）" : ""}（${SIMPLE_INTERVAL127[rem]![1]}）`;
        details.semitones = semis!;
        details.intervalName = properName ?? common;
        details.cents = absSemi * 100;
        details.frequencyRatio = Math.pow(2, absSemi / 12);
        lines.push(`音程：${properName ?? common}${properName && properName !== common ? `（等音常用名 ${common}）` : ""}`);
        lines.push(`半音数：${semis!}（绝对值 ${absSemi}）`);
        lines.push(`音分：${absSemi * 100} 音分（十二平均律，1 半音 = 100 音分）`);
        lines.push(`频率比：${fmt127(Math.pow(2, absSemi / 12))}（高音频率 ÷ 低音频率）`);
        break;
      }
      case "tempo": {
        const bpmGiven = num("bpm", {
          min: 10, max: 400, unit: "BPM",
          suffix: { bpm: 1, "拍/分钟": 1, "拍每分钟": 1 },
        });
        let beatsPerBar: number | undefined;
        let beatUnitFromSig: number | undefined;
        const bpbRaw = field("beatsPerBar");
        if (bpbRaw !== undefined) {
          if (typeof bpbRaw === "string" && /^\s*\d{1,2}\s*\/\s*\d{1,2}\s*$/.test(bpbRaw)) {
            const [n, d] = bpbRaw.split("/").map((x) => Number(x.trim()));
            beatsPerBar = n;
            beatUnitFromSig = d;
          } else {
            beatsPerBar = num("beatsPerBar", { min: 1, max: 32, unit: "拍/小节", integer: true });
          }
          if (beatsPerBar === undefined || beatsPerBar < 1 || beatsPerBar > 32)
            bad("beatsPerBar must be 1-32 beats per bar or a time signature like \"4/4\"/\"6/8\"; nothing was done");
        }
        let beatUnit: number | undefined;
        const buRaw = field("beatUnit");
        if (buRaw !== undefined) {
          const buMap: Record<string, number> = {
            "2": 2, "4": 4, "8": 8, "16": 16,
            "二分音符": 2, "四分音符": 4, "八分音符": 8, "十六分音符": 16,
            "二分": 2, "四分": 4, "八分": 8, "十六分": 16,
          };
          beatUnit = typeof buRaw === "number" ? buRaw
            : typeof buRaw === "string" ? buMap[buRaw.trim()] : undefined;
          if (beatUnit === undefined || ![2, 4, 8, 16].includes(beatUnit))
            bad(`beatUnit must be 2/4/8/16 （二分/四分/八分/十六分音符为一拍）, got ${showVal(buRaw)}; nothing was done`);
        }
        if (beatUnit !== undefined && beatUnitFromSig !== undefined && beatUnit !== beatUnitFromSig)
          bad(`beatUnit and the time-signature denominator disagree (${beatUnit} vs ${beatUnitFromSig}) — send one; nothing was done`);
        const unit = beatUnit ?? beatUnitFromSig ?? 4;
        const barsGiven = num("bars", { min: 1, max: 100000, unit: "小节", integer: true });
        const beatsGiven = num("beats", { min: 1, max: 10000000, unit: "拍" });
        const durGiven = num("durationSeconds", {
          min: 0.001, max: 864000, unit: "秒", suffix: { s: 1, "秒": 1, "分钟": 60 },
        });
        let totalBeats: number | undefined = beatsGiven;
        if (barsGiven !== undefined) {
          if (beatsPerBar === undefined)
            bad("bars needs beatsPerBar （每小节拍数或拍号如 \"4/4\") to count total beats; nothing was done");
          const fromBars = barsGiven * beatsPerBar!;
          if (totalBeats !== undefined && Math.abs(totalBeats - fromBars) > 1e-9)
            bad(`beats and bars×beatsPerBar disagree (${fmt127(totalBeats)} vs ${fmt127(fromBars)}) — send one; nothing was done`);
          totalBeats = totalBeats ?? fromBars;
        }
        let bpm = bpmGiven;
        if (bpm === undefined && totalBeats !== undefined && durGiven !== undefined)
          bpm = totalBeats * 60 / durGiven;
        if (bpm === undefined)
          bad("op=tempo （节拍/BPM） needs bpm, or total beats/bars plus durationSeconds to derive it; nothing was done");
        if (bpm! < 10 || bpm! > 400)
          bad(`derived bpm ${fmt127(bpm!)} is outside 10-400; nothing was done`);
        const secPerBeat = 60 / bpm!;
        let duration = durGiven;
        if (totalBeats !== undefined) {
          const derived = totalBeats * secPerBeat;
          if (duration !== undefined && Math.abs(duration - derived) > 1e-6 * Math.max(duration, derived))
            bad(`durationSeconds and beats/bpm disagree (${fmt127(duration)}s vs ${fmt127(derived)}s) — send any two; nothing was done`);
          duration = duration ?? derived;
        } else if (duration !== undefined) {
          totalBeats = duration / secPerBeat;
        }
        const unitZh: Record<number, string> = { 2: "二分音符", 4: "四分音符", 8: "八分音符", 16: "十六分音符" };
        details.bpm = bpm;
        details.beatUnit = unit;
        details.msPerBeat = secPerBeat * 1000;
        if (beatsPerBar !== undefined) details.beatsPerBar = beatsPerBar;
        if (totalBeats !== undefined) details.totalBeats = totalBeats;
        if (duration !== undefined) details.durationSeconds = duration;
        lines.push(`速度：${fmt127(bpm!)} BPM（以${unitZh[unit]}为一拍${beatUnit === undefined && beatUnitFromSig === undefined ? "，默认" : beatUnitFromSig !== undefined && beatUnit === undefined ? "，按拍号" : ""}）`);
        lines.push(`每拍：${fmt127(secPerBeat * 1000)} ms（${fmt127(secPerBeat)} 秒）`);
        if (beatsPerBar !== undefined)
          lines.push(`每小节（${beatsPerBar} 拍）：${fmt127(beatsPerBar * secPerBeat * 1000)} ms（${fmt127(beatsPerBar * secPerBeat)} 秒）`);
        if (totalBeats !== undefined)
          lines.push(`总拍数：${fmt127(totalBeats)} 拍${barsGiven !== undefined ? `（${barsGiven} 小节）` : ""}`);
        if (duration !== undefined)
          lines.push(`总时长：${fmt127(duration)} 秒（${fmt127(duration / 60)} 分钟）`);
        const table: Record<string, number> = {};
        const denomZh: Record<number, string> = {
          1: "全音符", 2: "二分音符", 4: "四分音符", 8: "八分音符",
          16: "十六分音符", 32: "三十二分音符",
        };
        lines.push("音符时值 / 延迟同步（ms）：");
        for (const denom of [1, 2, 4, 8, 16, 32]) {
          const ms = secPerBeat * 1000 * (unit / denom);
          table[`1/${denom}`] = ms;
          lines.push(`1/${denom} ${denomZh[denom]}：${fmt127(ms)} ms，附点 ${fmt127(ms * 1.5)} ms，三连音 ${fmt127(ms * 2 / 3)} ms`);
        }
        details.noteMs = table;
        details.lfoHz = bpm! / 60;
        lines.push(`LFO 同步频率（每拍一次）：${fmt127(bpm! / 60)} Hz`);
        break;
      }
      case "scale": {
        const rootRaw = field("root");
        if (rootRaw === undefined)
          bad("op=scale （音阶/调式） needs root （根音/主音，如 C/F#/Bb）; nothing was done");
        const root = parseNote("root", rootRaw);
        const octaveGiven = num("octave", { min: -1, max: 9, unit: "八度", integer: true });
        if (octaveGiven !== undefined && root.octaveGiven && octaveGiven !== root.octave)
          bad(`octave and the root note octave disagree (${octaveGiven} vs ${root.octave}) — send one; nothing was done`);
        const startMidi = (octaveGiven ?? root.octave) * 12 + 12
          + NATURAL_PC127[root.letter]! + root.accidental;
        const modeRaw = field("mode");
        let modeKey = "major";
        if (modeRaw !== undefined) {
          const key = typeof modeRaw === "string" ? modeRaw.trim() : "";
          modeKey = SCALE_ALIAS127[key]
            ?? SCALE_ALIAS127[key.toLowerCase().replace(/[\s-]+/g, "_")] ?? "";
          if (!modeKey)
            bad(`unknown mode ${safeEcho(modeRaw)} — supported: 大调/自然小调/和声小调/旋律小调/Dorian/Phrygian/Lydian/Mixolydian/Locrian/大调五声音阶/小调五声音阶/蓝调音阶/全音阶/半音阶 (nothing was done)`);
        }
        const scaleDef = SCALES127[modeKey]!;
        const rootLetterIdx = LETTERS127.indexOf(root.letter);
        const notes: string[] = [];
        const midis: number[] = [];
        for (let i = 0; i < scaleDef.semis.length; i++) {
          const midi = startMidi + scaleDef.semis[i]!;
          if (midi < 0 || midi > 127)
            bad("scale notes go outside the MIDI range 0-127 at this octave — pick a lower octave; nothing was done");
          const letter = LETTERS127[(rootLetterIdx + scaleDef.letterSteps[i]!) % 7]!;
          notes.push(spellOnLetter(midi, letter));
          midis.push(midi);
        }
        const topMidi = startMidi + 12;
        const topName = topMidi <= 127
          ? spellOnLetter(topMidi, root.letter) : undefined;
        details.root = notes[0];
        details.mode = modeKey;
        details.notes = notes;
        details.midis = midis;
        lines.push(`${notes[0]} ${scaleDef.zh}${modeRaw === undefined ? "（未给调式，按大调计）" : ""}：${notes.join(" ")}${topName ? ` ${topName}（高八度主音）` : ""}`);
        lines.push(`半音间隔：${scaleDef.semis.map((s, i) =>
          i === 0 ? "0" : String(s - scaleDef.semis[i - 1]!)).join("-")}（相对主音半音：${scaleDef.semis.join(", ")}）`);
        lines.push(`MIDI：${midis.join(", ")}`);
        if (scaleDef.note) lines.push(`（${scaleDef.note}）`);
        lines.push("（十二平均律拼写；同名大小调的调号升降不在本表内）");
        break;
      }
      case "chord": {
        const ref = referenceA4();
        const chordRaw = field("chord");
        let symbolRoot: Note127 | undefined;
        let symbolQuality: string | undefined;
        let bassRaw: string | undefined;
        if (chordRaw !== undefined) {
          if (typeof chordRaw !== "string")
            bad(`chord must be a chord symbol string like "Cmaj7"/"Am"/"G7"/"F#m7b5", got ${showVal(chordRaw)}; nothing was done`);
          const s = (chordRaw as string).trim();
          const slash = s.split("/");
          if (slash.length > 2)
            bad("chord symbol has more than one \"/\" — give one bass note like \"C/E\"; nothing was done");
          const m = /^([A-Ga-g])(#|♯|b|♭)?(.*)$/.exec(slash[0]!);
          if (!m)
            bad(`chord must be a chord symbol like "Cmaj7"/"Am"/"G7"/"F#m7b5", got ${showVal(chordRaw)}; nothing was done`);
          symbolRoot = parseNote("chord", m![1]! + (m![2] ?? ""));
          const suffix = (m![3] ?? "").trim();
          symbolQuality = CHORD_ALIAS127[suffix] ?? CHORD_ALIAS127[suffix.toLowerCase()];
          if (symbolQuality === undefined)
            bad(`unknown chord suffix ${safeEcho(suffix)} — supported: (major) m dim aug sus2 sus4 5 6 m6 maj7 7 m7 mMaj7 dim7 m7b5 add9 9 maj9 m9 (nothing was done)`);
          bassRaw = slash[1]?.trim();
        }
        const rootField = noteField("root");
        if (symbolRoot !== undefined && rootField !== undefined
          && symbolRoot.midi % 12 !== rootField.midi % 12)
          bad("root and the chord symbol root disagree — send one; nothing was done");
        const root = rootField ?? symbolRoot;
        if (root === undefined)
          bad("op=chord （和弦） needs root （根音） or chord （和弦符号，如 Cmaj7）; nothing was done");
        const qualityRaw = field("quality");
        let qualityKey: string | undefined;
        if (qualityRaw !== undefined) {
          const key = typeof qualityRaw === "string" ? qualityRaw.trim() : "";
          qualityKey = CHORD_ALIAS127[key] ?? CHORD_ALIAS127[key.toLowerCase()];
          if (qualityKey === undefined)
            bad(`unknown quality ${safeEcho(qualityRaw)} — supported: 大三/小三/减三/增三/sus2/sus4/强力/6/m6/大七/属七/小七/小大七/减七/半减七/add9/属九/大九/小九 (nothing was done)`);
        }
        if (qualityKey !== undefined && symbolQuality !== undefined && qualityKey !== symbolQuality)
          bad("quality and the chord symbol quality disagree — send one; nothing was done");
        const quality = qualityKey ?? symbolQuality ?? "major";
        const chordDef = CHORDS127[quality]!;
        const octaveGiven = num("octave", { min: -1, max: 9, unit: "八度", integer: true });
        if (octaveGiven !== undefined && root!.octaveGiven && octaveGiven !== root!.octave)
          bad(`octave and the root note octave disagree (${octaveGiven} vs ${root!.octave}) — send one; nothing was done`);
        const rootMidi = (octaveGiven ?? root!.octave) * 12 + 12
          + NATURAL_PC127[root!.letter]! + root!.accidental;
        const rootLetterIdx = LETTERS127.indexOf(root!.letter);
        let tones = chordDef.semis.map((semi, i) => {
          const midi = rootMidi + semi;
          const letter = LETTERS127[(rootLetterIdx + chordDef.letterSteps[i]!) % 7]!;
          return { midi, name: spellOnLetter(midi, letter) };
        });
        let inversion = num("inversion", {
          min: 0, max: 8, unit: "转位", integer: true,
        });
        if (bassRaw !== undefined) {
          const bass = parseNote("chord bass", bassRaw);
          const idx = tones.findIndex((t) => t.midi % 12 === bass.midi % 12);
          if (idx < 0)
            bad("the slash bass note is not a chord tone — this tool only voices inversions of chord tones; nothing was done");
          if (inversion !== undefined && inversion !== idx)
            bad(`inversion and the slash bass note disagree (bass implies inversion ${idx}) — send one; nothing was done`);
          inversion = idx;
        }
        const inv = inversion ?? 0;
        if (inv >= tones.length)
          bad(`inversion must be 0-${tones.length - 1} for this ${tones.length}-note chord, got ${inv}; nothing was done`);
        tones = tones.map((t, i) => i < inv
          ? { midi: t.midi + 12, name: spellOnLetter(t.midi + 12,
              LETTERS127[(rootLetterIdx + chordDef.letterSteps[i]!) % 7]!) }
          : t).sort((x, y) => x.midi - y.midi);
        if (tones.some((t) => t.midi < 0 || t.midi > 127))
          bad("chord notes go outside the MIDI range 0-127 at this octave — pick a lower octave; nothing was done");
        details.root = spellOnLetter(rootMidi, root!.letter);
        details.quality = quality;
        details.inversion = inv;
        details.notes = tones.map((t) => t.name);
        details.midis = tones.map((t) => t.midi);
        details.frequenciesHz = tones.map((t) => freqOfMidi(t.midi, ref.hz));
        const invZh = ["原位", "第一转位", "第二转位", "第三转位", "第四转位"];
        lines.push(`${details.root} ${chordDef.zh}${qualityKey === undefined && symbolQuality === undefined ? "（未给性质，按大三和弦计）" : ""}，${invZh[inv] ?? `转位 ${inv}`}${inversion === undefined ? "（默认原位）" : ""}：${tones.map((t) => t.name).join(" ")}`);
        lines.push(`低音：${tones[0]!.name}；MIDI：${tones.map((t) => t.midi).join(", ")}`);
        lines.push(`频率：${tones.map((t) => `${t.name} ${fmt127(freqOfMidi(t.midi, ref.hz))} Hz`).join("，")}`);
        lines.push(`（根音按 ${octaveGiven ?? root!.octave} 八度、密集排列；十二平均律 A4=${fmt127(ref.hz)} Hz${ref.given ? "（你给的）" : "（默认）"}）`);
        break;
      }
      case "transpose": {
        const ref = referenceA4();
        const single = noteField("note");
        const notesRaw = field("notes");
        let list: Note127[] = [];
        if (notesRaw !== undefined) {
          const parts = Array.isArray(notesRaw)
            ? notesRaw
            : typeof notesRaw === "string"
              ? notesRaw.split(/[\s,，、]+/).filter(Boolean)
              : undefined;
          if (parts === undefined || parts.length === 0 || parts.length > 32)
            bad(`notes must be 1-32 note names separated by spaces/commas (or an array), got ${showVal(notesRaw)}; nothing was done`);
          list = parts!.map((p, i) => parseNote(`notes[${i}]`, p));
        }
        if (single !== undefined && list.length)
          bad("note and notes both given — send one; nothing was done");
        if (single !== undefined) list = [single];
        if (!list.length)
          bad("op=transpose （移调） needs note or notes （音名/音列）; nothing was done");
        const semisGiven = num("semitones", { min: -48, max: 48, unit: "半音", integer: true });
        const intervalRaw = field("intervalName");
        const directionRaw = field("direction");
        let direction = 1;
        let directionGiven = false;
        if (directionRaw !== undefined) {
          const d = typeof directionRaw === "string" ? directionRaw.trim().toLowerCase() : "";
          if (["up", "上", "上行", "升", "+"].includes(d)) direction = 1;
          else if (["down", "下", "下行", "降", "-"].includes(d)) direction = -1;
          else bad(`direction must be up/down （上行/下行）, got ${showVal(directionRaw)}; nothing was done`);
          directionGiven = true;
        }
        let semis: number;
        let letterShift: number | undefined;
        if (intervalRaw !== undefined) {
          if (typeof intervalRaw !== "string")
            bad(`intervalName must be an interval name like "纯五度"/"大三度"/"小二度", got ${showVal(intervalRaw)}; nothing was done`);
          let name = (intervalRaw as string).trim();
          if (/^(上行|升高|升)/.test(name)) { direction = 1; directionGiven = true; name = name.replace(/^(上行|升高|升)/, ""); }
          if (/^(下行|降低|降)/.test(name)) { direction = -1; directionGiven = true; name = name.replace(/^(下行|降低|降)/, ""); }
          const hit = INTERVAL_NAME127[name];
          if (!hit)
            bad(`unknown intervalName ${safeEcho(name)} — supported: 纯一度/小二度/大二度/增二度/小三度/大三度/减四度/纯四度/增四度/减五度/纯五度/增五度/小六度/大六度/小七度/大七度/纯八度/小九度/大九度/纯十一度/纯十二度 (nothing was done)`);
          semis = direction * hit![1];
          letterShift = direction * (hit![0] - 1);
          if (semisGiven !== undefined && semisGiven !== semis)
            bad(`semitones and intervalName disagree (${semisGiven} vs ${semis}) — send one; nothing was done`);
        } else if (semisGiven !== undefined) {
          semis = semisGiven;
          if (directionGiven && semis !== 0 && Math.sign(semis) !== direction)
            bad("direction and the sign of semitones disagree — send one; nothing was done");
        } else {
          bad("op=transpose （移调） needs semitones （半音数，可负） or intervalName （音程名，如 纯五度）; nothing was done");
        }
        const out = list.map((n) => {
          const midi = n.midi + semis!;
          if (midi < 0 || midi > 127)
            bad("transposed note goes outside the MIDI range 0-127; nothing was done");
          const name = letterShift !== undefined
            ? spellOnLetter(midi,
                LETTERS127[((LETTERS127.indexOf(n.letter) + letterShift) % 7 + 7) % 7]!)
            : sharpName(midi);
          return { from: n.spelled, name, midi, hz: freqOfMidi(midi, ref.hz) };
        });
        details.semitones = semis!;
        details.notes = out.map((o) => o.name);
        details.midis = out.map((o) => o.midi);
        lines.push(`${list.map((n) => n.spelled).join(" ")} ${semis! > 0 ? "升高" : semis! < 0 ? "降低" : "不变"} ${Math.abs(semis!)} 半音 → ${out.map((o) => o.name).join(" ")}`);
        lines.push(`MIDI：${out.map((o) => o.midi).join(", ")}；频率：${out.map((o) => `${o.name} ${fmt127(o.hz)} Hz`).join("，")}`);
        lines.push(letterShift !== undefined
          ? `（按音程名拼写${directionGiven ? "" : "，默认上行"}；十二平均律 A4=${fmt127(ref.hz)} Hz${ref.given ? "（你给的）" : "（默认）"}）`
          : `（只给半音数：拼写按升号等音，如降号调请用 intervalName 定拼写；十二平均律 A4=${fmt127(ref.hz)} Hz${ref.given ? "（你给的）" : "（默认）"}）`);
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（纯单位换算用 convert_units，纯算式用 math_calc；"
      + "本工具不生成/播放音频）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "music_calc",
    description: "Deterministic music theory and tempo math — never recall equal-temperament exponents, note tables or delay times in your head （乐理 音高 频率 MIDI 音程 BPM 节拍 音阶 调式 和弦 移调）. op=note 音高/频率： note 音名 (\"A4\"/\"C#4\"/\"Db3\", bare letter = octave 4 stated, 中央C=C4), midi 0-127, or frequencyHz 频率 -> the others plus cents deviation 音分 from the nearest note; referenceA4 标准音 default 440 Hz stated (442/415 ok). op=interval 音程： fromNote+toNote （拼写决定大/小/纯/增/减，如 C到G纯五度） or semitones 半音数 alone (common enharmonic name, caveat stated) -> interval name, semitones, cents, frequency ratio. op=tempo 节拍/BPM: bpm (beatUnit 拍单位 default quarter note 四分音符 stated, or beatsPerBar 拍号 \"4/4\"/\"6/8\") plus optional bars 小节数/beats 总拍数/durationSeconds 总时长 any two -> ms per beat/bar, total duration, note-value and dotted/triplet delay-sync table 延迟同步， LFO Hz. op=scale 音阶/调式： root 根音 + mode 调式 （大调 default stated/自然小调/和声小调/旋律小调上行/Dorian/Phrygian/Lydian/Mixolydian/Locrian/五声音阶/蓝调/全音阶/半音阶） -> correctly spelled notes, semitone pattern, MIDI. op=chord 和弦： root+quality 性质 or chord symbol 和弦符号 (\"Cmaj7\"/\"Am\"/\"G7\"/\"F#m7b5\"/\"C/E\") + inversion 转位 -> chord tones, bass, MIDI, frequencies (major/root position/octave 4 defaults stated). op=transpose 移调： note/notes 音列 (max 32) + semitones 半音数 (signed) or intervalName 音程名 （纯五度/大三度， direction 上行 default stated) -> transposed notes with spelling, MIDI, frequencies. Missing op is inferred only from an unambiguous field set, stated. For unit conversion alone use convert_units; this tool never generates or plays audio.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC127).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "note 音高/频率， interval 音程， tempo 节拍/BPM, scale 音阶/调式， chord 和弦， transpose 移调 (inferred from fields only when unambiguous)",
            note: "note name \"A4\"/\"C#4\"/\"Db3\", bare letter = octave 4 stated, 中央C=C4 （音名）",
            midi: "MIDI note number 0-127, 69=A4, 60=中央C",
            frequencyHz: "frequency in Hz, plain number or \"440Hz\" （频率）",
            referenceA4: "A4 reference pitch Hz, default 440 stated, 380-480 （标准音）",
            fromNote: "interval start note name （起始音）",
            toNote: "interval end note name （目标音）",
            semitones: "semitone count, signed for transpose, -48..48 （半音数）",
            bpm: "tempo beats per minute 10-400 （拍速）",
            beatsPerBar: "beats per bar 1-32 or time signature \"4/4\"/\"6/8\" （拍号）",
            bars: "bar count, needs beatsPerBar （小节数）",
            beats: "total beat count （总拍数）",
            durationSeconds: "total duration seconds, suffix 分钟 ok （总时长）",
            beatUnit: "note value counted as one beat: 2/4/8/16, default 4 stated （拍单位）",
            root: "scale/chord root note name, bare letter = octave 4 （根音）",
            mode: "scale mode: 大调/自然小调/和声小调/旋律小调/dorian/phrygian/lydian/mixolydian/locrian/五声音阶/蓝调/全音阶/半音阶， default 大调 stated （调式）",
            octave: "octave for scale/chord root, -1..9 （八度）",
            quality: "chord quality: 大三/小三/减三/增三/sus2/sus4/强力/6/m6/大七/属七/小七/小大七/减七/半减七/add9/属九/大九/小九， default 大三 stated （和弦性质）",
            chord: "chord symbol \"Cmaj7\"/\"Am\"/\"G7\"/\"F#m7b5\"/\"C/E\" （和弦符号）",
            inversion: "chord inversion 0=root position default stated （转位）",
            notes: "1-32 note names space/comma separated or array （音列）",
            intervalName: "interval name 纯五度/大三度/小二度 etc for transpose （音程名）",
            direction: "up/down 上行/下行 for intervalName transpose, default up stated （方向）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, musicCalc);
}
