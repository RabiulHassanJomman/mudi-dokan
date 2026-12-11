import * as Speech from 'expo-speech';
import NetInfo from '@react-native-community/netinfo';

import { pickVoice } from '../domain/voice';
import { IDLE, pauseAt, resumeReading, startReading, stepDone, voiceStarted, type Reading } from '../domain/readAloud';

/** The phone's voice identifiers; asked once (Android may answer [] before TTS is ready, then again). */
let voices: string[] | null = null;
let loading: Promise<string[]> | null = null;
function loadVoices(): Promise<string[]> {
  if (voices) return Promise.resolve(voices);
  loading ??= Speech.getAvailableVoicesAsync()
    .then((vs) => {
      const ids = vs.map((v) => v.identifier);
      if (ids.length) voices = ids;
      return ids;
    })
    .catch(() => [])
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** Each speak / pause / resume / stop takes a turn; a reader whose turn is past says nothing more. */
let turn = 0;

let online = true;
let watching = false;
function watchNetwork() {
  if (watching) return;
  watching = true;
  NetInfo.addEventListener((s) => {
    online = !!s.isConnected && s.isInternetReachable !== false;
  });
}

/** What is being read now (domain/readAloud); screens follow it with useReadAloud. */
let reading: Reading = IDLE;
const listeners = new Set<() => void>();
function setReading(r: Reading) {
  reading = r;
  listeners.forEach((l) => l());
}
export const getReading = () => reading;
export function subscribeReading(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

function sayOne(text: string, voice: string | undefined, onStart: () => void): Promise<boolean> {
  return new Promise((resolve) => {
    Speech.speak(text, {
      language: 'bn-BD',
      rate: 0.95,
      ...(voice ? { voice } : {}),
      onStart,
      onDone: () => resolve(true),
      onStopped: () => resolve(false),
      onError: () => resolve(false),
    });
  });
}

/** Reads from reading.index on, one sentence at a time, while `mine` is the turn. */
async function run(mine: number): Promise<void> {
  watchNetwork();
  const voice = pickVoice(await loadVoices(), online);
  while (mine === turn && reading.status === 'playing') {
    const ok = await sayOne(reading.sentences[reading.index]!, voice, () => {
      if (mine === turn) setReading(voiceStarted(reading));
    });
    if (mine !== turn) return; // paused, stopped or a newer speak
    setReading(ok ? stepDone(voiceStarted(reading)) : IDLE);
  }
}

/**
 * Read Bangla aloud (male Bangladeshi voice, domain/voice.ts). Resolves when speech ends,
 * is paused or stopped. `owner`: the 🔊 button that asked (useReadAloud); none = the screen.
 */
export function speak(text: string, owner: string | null = null): Promise<void> {
  const mine = ++turn;
  Speech.stop();
  setReading(startReading(text, owner));
  return run(mine);
}

/** ⏸: stop after remembering the sentence; `owner` is the button that paused. */
export function pauseSpeaking(owner: string) {
  if (reading.status !== 'playing') return;
  turn++;
  Speech.stop();
  setReading(pauseAt(reading, owner));
}

/** ▶️: say the paused sentence again from its start, then the rest. */
export function resumeSpeaking(): Promise<void> {
  if (reading.status !== 'paused') return Promise.resolve();
  const mine = ++turn;
  setReading(resumeReading(reading));
  return run(mine);
}

export const stopSpeaking = () => {
  turn++;
  Speech.stop();
  if (reading.status !== 'idle') setReading(IDLE);
};
