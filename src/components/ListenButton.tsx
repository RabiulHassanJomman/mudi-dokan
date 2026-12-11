import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, type StyleProp, type ViewStyle } from 'react-native';

import type { ReadText } from '../lib/useReadAloud';
import { useReadAloud } from '../lib/useReadAloud';
import { colors } from '../theme/tokens';
import { Icon } from './Icon';

interface Props {
  /** What to read; a function is asked only when the tap starts reading. */
  text: ReadText;
  /** The screen's main 🔊: also pauses speech the screen started by itself. */
  page?: boolean;
  style?: StyleProp<ViewStyle>;
  size?: number;
  color?: string;
  strokeWidth?: number;
  /** a11y name in front of the state word, e.g. "খাতা" → "খাতা শুনুন" / "খাতা থামান". */
  name?: string;
  /** Extra content after the icon (the pill's "শুনুন" word); gets the state word. */
  children?: (label: string) => ReactNode;
}

/** 🔊 → loader until the voice starts → ⏸ while it reads → ▶️ when paused (useReadAloud). Every read-aloud button is this. */
export function ListenButton({ text, page, style, size = 26, color = colors.onColor, strokeWidth = 2, name, children }: Props) {
  const r = useReadAloud(page);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name ? `${name}, ${r.label}` : r.label}
      onPress={() => void r.tap(text)}
      style={({ pressed }) => [style, pressed && { opacity: 0.85 }]}
    >
      {r.loading ? (
        <ActivityIndicator color={color} style={{ width: size, height: size }} />
      ) : (
        <Icon name={r.icon} size={size} color={color} strokeWidth={strokeWidth} />
      )}
      {children?.(r.label)}
    </Pressable>
  );
}
