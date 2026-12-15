import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { spacing } from '../theme/tokens';

/**
 * An entry row on two lines (design option A): line 1 = the icon and the text at the card's
 * full width, so goods never wrap word by word; line 2 = ৳ (left) and the buttons (right),
 * starting under the text. The row itself (a Pressable) stacks the two: give it no
 * flexDirection, gap spacing.xxs.
 */
export function RowLines({ lead, leadWidth, text, money, buttons }: { lead: ReactNode; leadWidth: number; text: ReactNode; money: ReactNode; buttons: ReactNode }) {
  return (
    <>
      <View style={styles.top}>
        {lead}
        <View style={styles.text}>{text}</View>
      </View>
      <View style={[styles.bottom, { paddingLeft: leadWidth + spacing.sm }]}>
        <View style={styles.money}>{money}</View>
        {buttons}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  text: { flex: 1, minHeight: 40, justifyContent: 'center', gap: 0 },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  money: { flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: spacing.sm },
});
