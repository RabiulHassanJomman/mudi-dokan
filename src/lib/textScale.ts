/**
 * ⚙ › লেখার আকার, kept on this phone (kv-store, not synced: each phone, each eyesight).
 * <Txt> reads the scale through useTextScale, so a change shows at once on every screen.
 */
import { useSyncExternalStore } from 'react';
import { Storage } from 'expo-sqlite/kv-store';

import { textSizeOf, type TextSize, type TextSizeKey } from '../domain/textSize';

const KEY = 'text_size';

let current: TextSize = textSizeOf(Storage.getItemSync(KEY));
const listeners = new Set<() => void>();

export const getTextSize = (): TextSize => current;

export function setTextSize(key: TextSizeKey): void {
  Storage.setItemSync(KEY, key);
  current = textSizeOf(key);
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The chosen size (re-renders when it changes). */
export const useTextSize = (): TextSize => useSyncExternalStore(subscribe, getTextSize);
