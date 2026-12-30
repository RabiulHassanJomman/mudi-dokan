import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { useClipPlayer } from '../lib/useClipPlayer';
import { colors, fontSize, radius, size, spacing } from '../theme/tokens';
import { ClipIcon } from './ClipIcon';
import { Icon, type IconName } from './Icon';
import { RowLines } from './RowLines';
import { SplitRing } from './SplitRing';
import { leftAfterLabel } from '../domain/customers';
import { STAGE_WORDS, type SplitStage } from '../domain/goodsSplit';
import { Txt } from './Txt';

/**
 * The one entry row used on every list (design "A", Mudi Dokan tiles › Entry row ideas):
 * a 56 picture tile + the text at full width; below it ৳ + badge, then ✏️ 🗑 ▶️.
 * Tap the row = hear it (and the screen's detail sheet, if it has one).
 */
export function EntryRow({
  tile,
  title,
  titleStruck,
  detail,
  amount,
  amountColor = colors.ink,
  amountStruck,
  badge,
  badgeColor = colors.ink,
  borderColor = 'transparent',
  dim,
  a11y,
  onPress,
  onFix,
  onDelete,
  extra,
  clip,
  audioPath,
  playTint = colors.saleTint,
  playColor = colors.sale,
  ring,
  when,
  left,
}: {
  tile: { icon: IconName; bg: string; color: string };
  title: string;
  titleStruck?: boolean;
  /** Line under the title: a string, or a node (e.g. old → new). */
  detail?: ReactNode;
  amount: string;
  amountColor?: string;
  amountStruck?: boolean;
  badge?: string | null;
  badgeColor?: string;
  borderColor?: string;
  /** Cancelled rows: faded. */
  dim?: boolean;
  /** Spoken name of the row, e.g. "চাল ৫ কেজি, ৩৫০ টাকা". */
  a11y: string;
  onPress: () => void;
  onFix?: () => void;
  onDelete?: () => void;
  /** Another button before ▶️ (e.g. ফেরত আনুন). */
  extra?: ReactNode;
  clip: ReturnType<typeof useClipPlayer>;
  audioPath: string | null;
  playTint?: string;
  playColor?: string;
  /** বাকি: the Gemini ring at the bottom of the icon (domain/goodsSplit splitStage). */
  ring?: SplitStage | null;
  /** When it was made (lib/bn entryWhen): shown after the detail, and said by TalkBack. */
  when?: { text: string; spoken: string };
  /** বাকি / জমা: what the customer still owed right after it, on its own line. */
  left?: number | null;
}) {
  const plain = typeof detail === 'string' ? (detail !== '' && detail !== title ? detail : '') : null;
  // a one-line detail takes the time after a "|"; none, a list, or a node gets it on its own line
  const inline = when && plain !== null && !plain.includes('\n');
  const shown = inline ? (plain ? `${plain} | ${when.text}` : when.text) : plain;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${a11y}${left == null ? '' : `, ${leftAfterLabel(left)}`}${when ? `, ${when.spoken}` : ''}${ring ? `, ${STAGE_WORDS[ring]}` : ''} শুনুন`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { borderColor }, dim && styles.dim, pressed && styles.pressed]}
    >
      <RowLines
        leadWidth={size.listTile}
        lead={
          <View style={[styles.tile, { backgroundColor: tile.bg }]}>
            <Icon name={tile.icon} size={30} color={tile.color} strokeWidth={1.6} />
            {ring && <SplitRing stage={ring} />}
          </View>
        }
        text={
          <>
            <Txt size={20} weight="bold" leading={1.25} style={titleStruck && styles.struck}>
              {title}
            </Txt>
            {plain === null
              ? detail
              : !!shown && (
                  <Txt size={17} weight="medium" color={colors.ink2} leading={1.25}>
                    {shown}
                  </Txt>
                )}
            {left != null && (
              <Txt size={17} weight="bold" color={left > 0 ? colors.bakiInk : colors.saleDark} leading={1.25}>
                {leftAfterLabel(left)}
              </Txt>
            )}
            {when && !inline && (
              <Txt size={fontSize.caption} weight="medium" color={colors.muted} leading={1.25}>
                {when.text}
              </Txt>
            )}
          </>
        }
        money={
          <>
            <Txt size={fontSize.button} weight="bold" color={amountColor} style={amountStruck && styles.struck}>
              {amount}
            </Txt>
            {!!badge && badge !== detail && (
              <Txt size={fontSize.caption} weight="bold" color={badgeColor}>
                {badge}
              </Txt>
            )}
          </>
        }
        buttons={
          <>
            {onFix && (
              <Pressable accessibilityRole="button" accessibilityLabel={`${title} ঠিক করুন`} onPress={onFix} style={styles.fix}>
                <Icon name="edit" size={22} color={colors.ink} strokeWidth={1.8} />
              </Pressable>
            )}
            {onDelete && (
              <Pressable accessibilityRole="button" accessibilityLabel={`${title}, মুছুন`} onPress={onDelete} style={styles.trash}>
                <Icon name="trash" size={22} color={colors.bakiInk} strokeWidth={2} />
              </Pressable>
            )}
            {extra}
            {audioPath ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${title}, রেকর্ড শুনুন`}
                onPress={() => clip.toggle(audioPath)}
                style={[styles.play, { backgroundColor: playTint }]}
              >
                <ClipIcon state={clip.icon(audioPath)} size={22} color={playColor} />
              </Pressable>
            ) : (
              // no clip (typed, or past 30 days): ▶️ hidden, the row keeps its shape
              <View style={[styles.play, styles.noClip]} />
            )}
          </>
        }
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.sm,
    gap: spacing.xxs,
    borderWidth: 2,
  },
  tile: { width: size.listTile, height: size.listTile, borderRadius: radius.icon, alignItems: 'center', justifyContent: 'center' },
  // tinted squares, as in the design (Mudi Dokan tiles › A)
  fix: { width: size.iconButton, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.neutralTint, alignItems: 'center', justifyContent: 'center' },
  trash: { width: size.iconButton, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.bakiTint, alignItems: 'center', justifyContent: 'center' },
  play: { width: size.iconButton, height: size.iconButton, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  noClip: { opacity: 0 },
  struck: { textDecorationLine: 'line-through' },
  dim: { opacity: 0.6 },
  pressed: { opacity: 0.85 },
});
