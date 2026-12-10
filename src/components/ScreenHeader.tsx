import { Pressable, StyleSheet, View } from 'react-native';

import { colors, fontSize, radius, size, spacing } from '../theme/tokens';
import { useSyncStatus } from '../sync/app';
import { unsentWords } from '../sync/words';
import { Icon } from './Icon';
import { ListenButton } from './ListenButton';
import { SyncBadge, useShownBadge } from './SyncBadge';
import type { ReadText } from '../lib/useReadAloud';
import { Txt } from './Txt';
import { useTextSize } from '../lib/textScale';

interface Props {
  title: string;
  /** "শুনুন" reads this aloud; ⏸ / ▶️ while it reads (ListenButton). */
  listen?: ReadText;
  /** ⚙ (home only): সেটিংস. */
  onSettings?: () => void;
  /** 🕘 (মাল only): past days. */
  onHistory?: () => void;
}

/**
 * Title + dark "শুনুন" pill, as on every tab screen in the design. The title may take two
 * lines; at বড় / অনেক বড় লেখা (⚙ › লেখার আকার) it gets a line of its own, buttons below,
 * so a long shop name is never cut short.
 */
export function ScreenHeader({ title, listen, onSettings, onHistory }: Props) {
  const stacked = useTextSize().scale > 1;
  const sync = useSyncStatus();
  const badge = useShownBadge(sync);
  /** Home with the cloud showing: 🔊 without its word, so the shop name still fits. */
  const compact = !stacked && !!onSettings && badge !== null;
  /** The screen's own words, plus what is still unsent. */
  const read =
    listen &&
    (async () => {
      const text = typeof listen === 'function' ? await listen() : listen;
      return text && [text, unsentWords(sync)].filter(Boolean).join(' ');
    });
  const heading = (
    <Txt accessibilityRole="header" numberOfLines={2} size={fontSize.headingLg} weight="bold" style={stacked ? undefined : styles.title}>
      {title}
    </Txt>
  );
  return (
    <View style={stacked ? styles.stacked : styles.row}>
      {stacked && heading}
      <View style={[styles.buttons, !stacked && styles.flex]}>
        {!stacked && heading}
        <SyncBadge status={sync} shown={badge} />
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
        <ListenButton page text={read} style={[styles.listen, compact && styles.listenCompact, !listen && { opacity: 0.55 }]}>
          {(label) =>
            !compact && (
              <Txt size={fontSize.body} weight="semibold" color={colors.onColor}>
                {label}
              </Txt>
            )
          }
        </ListenButton>
      </View>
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
  /** বড় লেখা: title line, then the buttons on the right. */
  stacked: {
    gap: spacing.xs,
    paddingHorizontal: spacing.screen,
    paddingTop: spacing.screenTop,
    paddingBottom: spacing.sm,
  },
  buttons: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.xs },
  flex: { flex: 1 },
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
  listenCompact: { width: size.iconButton, paddingHorizontal: 0, justifyContent: 'center' },
});
