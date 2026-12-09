import { Pressable, StyleSheet, View } from 'react-native';

import { colors, fontSize, radius, size, spacing } from '../theme/tokens';
import { Icon } from './Icon';
import { ListenButton } from './ListenButton';
import type { ReadText } from '../lib/useReadAloud';
import { Txt } from './Txt';

interface Props {
  title: string;
  /** "শুনুন" reads this aloud; ⏸ / ▶️ while it reads (ListenButton). */
  listen?: ReadText;
  /** ⚙ (home only): সেটিংস. */
  onSettings?: () => void;
  /** 🕘 (মাল only): past days. */
  onHistory?: () => void;
}

/** Title + dark "শুনুন" pill, as on every tab screen in the design. */
export function ScreenHeader({ title, listen, onSettings, onHistory }: Props) {
  return (
    <View style={styles.row}>
      <Txt accessibilityRole="header" size={fontSize.headingLg} weight="bold" style={styles.title}>
        {title}
      </Txt>
      {onSettings && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="সেটিংস"
          onPress={onSettings}
          style={({ pressed }) => [styles.settings, pressed && { opacity: 0.85 }]}
        >
          <Icon name="settings" size={26} color={colors.ink2} strokeWidth={2} />
        </Pressable>
      )}
      {onHistory && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="আগের দিনের কেনা"
          onPress={onHistory}
          style={({ pressed }) => [styles.settings, pressed && { opacity: 0.85 }]}
        >
          <Icon name="clock" size={26} color={colors.ink2} strokeWidth={2} />
        </Pressable>
      )}
      <ListenButton page text={listen} style={[styles.listen, !listen && { opacity: 0.55 }]}>
        {(label) => (
          <Txt size={fontSize.body} weight="semibold" color={colors.onColor}>
            {label}
          </Txt>
        )}
      </ListenButton>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.screen,
    paddingTop: spacing.screenTop,
    paddingBottom: spacing.sm,
  },
  title: { flex: 1 },
  settings: {
    width: size.iconButton,
    height: size.iconButton,
    borderRadius: radius.icon,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listen: {
    height: size.iconButton,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    backgroundColor: colors.dark,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
});
