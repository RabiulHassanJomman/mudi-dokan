import { ActivityIndicator } from 'react-native';

import type { ClipIcon as ClipState } from '../domain/clipTap';
import { Icon } from './Icon';

/** A saved clip's ▶️ / ⏸, or a loader while the tapped clip gets ready (useClipPlayer.icon). */
export function ClipIcon({ state, size, color }: { state: ClipState; size: number; color: string }) {
  if (state === 'loading') return <ActivityIndicator color={color} style={{ width: size, height: size }} />;
  return <Icon name={state} size={size} color={color} />;
}
