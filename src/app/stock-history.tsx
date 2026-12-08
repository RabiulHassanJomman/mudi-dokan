import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BoughtList, useBoughtDay } from '../components/BoughtList';
import { Icon } from '../components/Icon';
import { Txt } from '../components/Txt';
import { boughtDayWords } from '../domain/bought';
import { addDays, dayStart, today } from '../domain/cash';
import { dayLabel } from '../lib/bn';
import { nav } from '../lib/nav';
import { speak } from '../lib/speak';
import { colors, fontSize, radius, size, spacing } from '../theme/tokens';

/** আগের দিনের কেনা: the মাল tab's list for a past day, ◀ ▶ to move (opens on গতকাল). */
export default function StockHistoryScreen() {
  const [date, setDate] = useState(addDays(today(), -1));
  const rows = useBoughtDay(date);
  const label = dayLabel(dayStart(date));
  const isToday = date === today();

  const goDay = (n: number) => {
    const next = addDays(date, n);
    if (next > today()) return;
    setDate(next);
    void speak(dayLabel(dayStart(next)));
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="ফিরে যান" onPress={() => nav.back()} style={styles.square}>
          <Icon name="back" size={26} color={colors.ink} strokeWidth={2.2} />
        </Pressable>
        <Txt accessibilityRole="header" size={fontSize.heading} weight="bold" style={styles.flex}>
          আগের দিনের কেনা
        </Txt>
        <Pressable accessibilityRole="button" accessibilityLabel="শুনুন" onPress={() => void speak(boughtDayWords(rows, label))} style={styles.listen}>
          <Icon name="speaker" size={26} color={colors.onColor} strokeWidth={2} />
        </Pressable>
      </View>

      <View style={styles.dayRow}>
        <Pressable accessibilityRole="button" accessibilityLabel="আগের দিন" onPress={() => goDay(-1)} style={styles.dayButton}>
          <Icon name="back" size={26} color={colors.ink} strokeWidth={2.4} />
        </Pressable>
        <View style={styles.dayLabel}>
          <Txt size={fontSize.label} weight="bold">
            {label}
          </Txt>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="পরের দিন"
          accessibilityState={{ disabled: isToday }}
          onPress={() => goDay(1)}
          style={[styles.dayButton, isToday && styles.disabled]}
        >
          <Icon name="forward" size={26} color={colors.ink} strokeWidth={2.4} />
        </Pressable>
      </View>

      <BoughtList rows={rows} empty="এই দিনে কোনো মাল কেনা হয়নি।" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, paddingTop: spacing.screenTop, paddingBottom: spacing.screen, gap: spacing.sm },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.screen },
  flex: { flex: 1 },
  square: { width: size.iconButton, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  listen: { width: size.iconButton, height: size.iconButton, borderRadius: radius.pill, backgroundColor: colors.dark, alignItems: 'center', justifyContent: 'center' },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.screen },
  dayButton: { width: 64, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  dayLabel: { flex: 1, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.35 },
});
