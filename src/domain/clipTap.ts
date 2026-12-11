/**
 * What a tap on a clip's ▶️ / ⏸ does. `current` = the clip loaded in the player (null after it ends);
 * `starting` = it was tapped but has not started playing yet (Drive download, player loading).
 */
export type ClipTap = 'start' | 'pause' | 'resume' | 'wait';

export function clipTap(current: string | null, playing: boolean, ref: string, starting = false): ClipTap {
  if (current !== ref) return 'start';
  if (starting && !playing) return 'wait';
  return playing ? 'pause' : 'resume';
}

export type ClipIcon = 'play' | 'pause' | 'loading';

/** The row's icon: a loader until the tapped clip plays, ⏸ only on the clip that is playing now. */
export function clipIcon(current: string | null, playing: boolean, ref: string | null, starting = false): ClipIcon {
  if (ref === null || current !== ref) return 'play';
  if (playing) return 'pause';
  return starting ? 'loading' : 'play';
}
