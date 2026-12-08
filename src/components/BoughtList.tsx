import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { historyRows } from '../db/repo';
import { boughtLine, boughtRows, boughtTotal } from '../domain/bought';
import { addDays, dayStart } from '../domain/cash';
import { buildHistory, type HistoryItem } from '../domain/history';
import { formatTaka } from '../lib/bn';
import { speak, stopSpeaking } from '../lib/speak';
import { useDataVersion } from '../sync/app';
import { colors, fontSize, productTiles, radius, size, spacing } from '../theme/tokens';
import { Icon, productIcon } from './Icon';
import { Txt } from './Txt';

/** The purchases (কেনা) of one business day, reloaded on focus and when another phone's rows come in. */
export function useBoughtDay(date: string): HistoryItem[] {
  const db = useSQLiteContext();
  const synced = useDataVersion();
  const [rows, setRows] = useState<HistoryItem[]>([]);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void (async () => {
        const raw = await historyRows(db, dayStart(date), dayStart(addDays(date, 1)));
        if (alive) setRows(boughtRows(buildHistory(raw)));
      })();
      return () => {
        alive = false;
        stopSpeaking();
      };
    }, [db, date, synced]),
  );
  return rows;
}

/** One row per purchase (name | taka paid), newest first; the day's total stays under the list. */
export function BoughtList({ rows, empty }: { rows: readonly HistoryItem[]; empty: string }) {
  return (
    <View style={styles.flex}>
      <View style={styles.head}>
        <Txt size={fontSize.caption} weight="bold" color={colors.muted} style={styles.flex}>
          মাল
        </Txt>
        <Txt size={fontSize.caption} weight="bold" color={colors.muted}>
          দাম
        </Txt>
      </View>
      <FlatList
        data={rows}
        keyExtractor={(i) => i.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Txt wrap size={fontSize.body} weight="medium" color={colors.muted} style={styles.empty}>
            {empty}
          </Txt>
        }
        renderItem={({ item }) => <Row i={item} />}
      />
      <View style={styles.total}>
        <Txt size={fontSize.label} weight="bold" style={styles.flex}>
          মোট কেনা
        </Txt>
        <Txt size={fontSize.heading} weight="bold" color={colors.stock}>
          {formatTaka(boughtTotal(rows))}
        </Txt>
      </View>
    </View>
  );
}

function Row({ i }: { i: HistoryItem }) {
  const line = boughtLine(i);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${line.words} শুনুন`}
      onPress={() => void speak(line.words)}
      style={({ pressed }) => [styles.row, i.fixed && styles.rowFixed, pressed && styles.pressed]}
    >
      <View style={[styles.tile, { backgroundColor: productTiles[i.title] ?? colors.stockTint }]}>
        <Icon name={productIcon(i.title)} size={26} color={colors.ink} strokeWidth={1.6} />
      </View>
      <View style={styles.flex}>
        <Txt size={fontSize.bodyLg} weight="bold">
          {line.title}
        </Txt>
        <Txt size={fontSize.captionLg} weight="medium" color={colors.ink2}>
          {line.detail}
        </Txt>
      </View>
      <Txt size={fontSize.label} weight="bold">
        {line.amount}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: 'row', paddingHorizontal: spacing.screen + spacing.sm, paddingBottom: spacing.xxs },
  list: { paddingHorizontal: spacing.screen, gap: spacing.xs, paddingBottom: spacing.sm },
  empty: { textAlign: 'center', padding: spacing.lg },
  row: {
    minHeight: 64,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 3,
    borderColor: 'transparent',
  },
  rowFixed: { borderColor: colors.stock },
  tile: { width: 44, height: 44, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  total: {
    minHeight: size.iconButton,
    marginHorizontal: spacing.screen,
    marginTop: spacing.xxs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.card,
    backgroundColor: colors.stockTint,
    flexDirection: 'row',
    alignItems: 'center',
  },
  pressed: { opacity: 0.85 },
});
