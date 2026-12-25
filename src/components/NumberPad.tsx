import { Pressable, StyleSheet, View } from 'react-native';

import { PAD_KEYS, padKeyLabel, type PadKey } from '../domain/numpad';
import { toBnDigits } from '../lib/bn';
import { colors, fontSize, radius, spacing } from '../theme/tokens';
import { Icon } from './Icon';
import { Txt } from './Txt';

interface Props {
  onKey: (k: PadKey) => void;
  /** The decimal point is dimmed and inert when false. */
  allowDecimal?: boolean;
  keyHeight?: number;
}

/** PAD_KEYS in rows of three: ১ ২ ৩ / ৪ ৫ ৬ / ৭ ৮ ৯ / . ০ ⌫. */
const ROWS: readonly (readonly PadKey[])[] = [0, 3, 6, 9].map((i) => PAD_KEYS.slice(i, i + 3));

/**
 * ১–৯, ., ০, ⌫ — always 3 × 4, big keys (Pick.dc.html). The layout never changes with the
 * screen width, ⚙ › লেখার আকার or the phone's own font size: four explicit rows, each key an
 * equal flex share of its row with a fixed height, and the key labels are not scaled.
 */
export function NumberPad({ onKey, allowDecimal = true, keyHeight = 60 }: Props) {
  return (
    <View style={styles.pad}>
      {ROWS.map((row) => (
        <View key={row.join()} style={styles.row}>
          {row.map((k) => {
            const off = k === 'dot' && !allowDecimal;
            return (
              <Pressable
                key={k}
                accessibilityRole="button"
                accessibilityLabel={padKeyLabel(k)}
                accessibilityState={{ disabled: off }}
                disabled={off}
                onPress={() => onKey(k)}
                style={({ pressed }) => [styles.key, { height: keyHeight }, pressed && styles.pressed, off && styles.off]}
              >
                {k === 'back' ? (
                  <Icon name="back" size={30} color={colors.ink} strokeWidth={2.4} />
                ) : (
                  // fixed: not scaled by ⚙ › লেখার আকার; allowFontScaling off: nor by the phone's font size
                  <Txt size={fontSize.prompt} weight="bold" fixed allowFontScaling={false}>
                    {k === 'dot' ? '.' : toBnDigits(k)}
                  </Txt>
                )}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { gap: spacing.xs },
  row: { flexDirection: 'row', gap: spacing.xs },
  key: {
    flex: 1,
    minWidth: 0,
    borderRadius: radius.tab,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { backgroundColor: colors.saleTint },
  off: { opacity: 0.3 },
});
