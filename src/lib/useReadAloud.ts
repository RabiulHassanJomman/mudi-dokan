import { useCallback, useEffect, useId, useSyncExternalStore } from 'react';

import { readIcon, readLabel, readTap, type ReadIcon } from '../domain/readAloud';
import { getReading, pauseSpeaking, resumeSpeaking, speak, stopSpeaking, subscribeReading } from './speak';

export type ReadText = string | null | undefined | (() => string | null | undefined | Promise<string | null | undefined>);

/**
 * One 🔊 button: tap reads `text`, ⏸ while it reads, ▶️ to go on from the paused sentence.
 * `page`: the screen's main 🔊 — it can also pause speech the screen started by itself.
 */
export function useReadAloud(page = false) {
  const key = useId();
  const r = useSyncExternalStore(subscribeReading, getReading);
  const icon: ReadIcon = readIcon(r, key, page);

  // a paused reading belongs to this button: forget it when the button goes away
  useEffect(
    () => () => {
      const now = getReading();
      if (now.status === 'paused' && now.owner === key) stopSpeaking();
    },
    [key],
  );

  const tap = useCallback(
    async (text: ReadText) => {
      const what = readTap(getReading(), key, page);
      if (what === 'pause') return pauseSpeaking(key);
      if (what === 'resume') return void resumeSpeaking();
      const t = typeof text === 'function' ? await text() : text;
      if (t) void speak(t, key);
    },
    [key, page],
  );

  return { icon, label: readLabel(icon), tap };
}
