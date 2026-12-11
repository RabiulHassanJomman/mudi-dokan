/**
 * 🔊 / ⏸ / ▶️ for read-aloud. Android TTS cannot pause mid-word, so text is read one
 * sentence at a time: ⏸ stops and remembers the sentence, ▶️ says it again from its start.
 *
 * `owner` = the button that started (or paused) the speech; null = speech the screen started
 * itself (auto-read on open, "রাখা হয়েছে"). A page button (`catchAll`) can pause that too;
 * a row button only controls its own.
 */
export type ReadStatus = 'idle' | 'playing' | 'paused';

export interface Reading {
  status: ReadStatus;
  owner: string | null;
  sentences: string[];
  index: number;
  /** Tapped, but the phone's voice has not started yet (TTS warming up): show a loader. */
  waiting: boolean;
}

export const IDLE: Reading = { status: 'idle', owner: null, sentences: [], index: 0, waiting: false };

/** Sentences end at । ? ! or a full stop, followed by a space (so ১.৫ stays whole). */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[।?!.])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function startReading(text: string, owner: string | null): Reading {
  const sentences = splitSentences(text);
  return sentences.length ? { status: 'playing', owner, sentences, index: 0, waiting: true } : IDLE;
}

/** The phone started saying a sentence: the loader goes. */
export function voiceStarted(r: Reading): Reading {
  return r.waiting ? { ...r, waiting: false } : r;
}

/** ▶️: play from the paused sentence, waiting for the voice again. */
export function resumeReading(r: Reading): Reading {
  return r.status === 'paused' ? { ...r, status: 'playing', waiting: true } : r;
}

/** A sentence was said: on to the next, or idle after the last. */
export function stepDone(r: Reading): Reading {
  const index = r.index + 1;
  return index < r.sentences.length ? { ...r, index } : IDLE;
}

/** ⏸: the pausing button becomes the owner, so only it shows ▶️. */
export function pauseAt(r: Reading, owner: string): Reading {
  return r.status === 'playing' ? { ...r, status: 'paused', owner } : r;
}

const plays = (r: Reading, key: string, catchAll: boolean) =>
  r.status === 'playing' && (r.owner === key || (catchAll && r.owner === null));

export type ReadTap = 'start' | 'pause' | 'resume';

export function readTap(r: Reading, key: string, catchAll: boolean): ReadTap {
  if (plays(r, key, catchAll)) return 'pause';
  if (r.status === 'paused' && r.owner === key) return 'resume';
  return 'start';
}

/** This button should show a loader instead of ⏸: it plays, but no sound yet. */
export function readWaiting(r: Reading, key: string, catchAll: boolean): boolean {
  return plays(r, key, catchAll) && r.waiting;
}

export type ReadIcon = 'speaker' | 'pause' | 'play';

export function readIcon(r: Reading, key: string, catchAll: boolean): ReadIcon {
  if (plays(r, key, catchAll)) return 'pause';
  if (r.status === 'paused' && r.owner === key) return 'play';
  return 'speaker';
}

const LABEL: Record<ReadIcon, string> = { speaker: 'শুনুন', pause: 'থামান', play: 'চালান' };
export const readLabel = (icon: ReadIcon) => LABEL[icon];
