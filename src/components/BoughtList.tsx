import { useCallback, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { historyRows } from '../db/repo';
import { entryDeleteText } from '../domain/delete';
import { useClipPlayer } from '../lib/useClipPlayer';
import { useDeleteEntry } from './DeleteEntry';
import { boughtLine, boughtRows, boughtTotal } from '../domain/bought';
import { addDays, dayStart } from '../domain/cash';
import { buildHistory, type HistoryItem } from '../domain/history';
import { entryWhen, formatTaka } from '../lib/bn';
import { nav } from '../lib/nav';
import { speak, stopSpeaking } from '../lib/speak';
import { useSplitStage } from '../lib/splitGoods';
import { useDataVersion } from '../sync/app';
import { colors, fontSize, productTiles, radius, size, spacing } from '../theme/tokens';
import { productIcon } from './Icon';
import { EntryRow } from './EntryRow';
import { Txt } from './Txt';

/** The purchases (কেনা) of one business day, reloaded on focus, after মুছুন and when another phone's rows come in. */
export function useBoughtDay(date: string): { rows: HistoryItem[]; reload: () => void } {
  const db = useSQLiteContext();
  const synced = useDataVersion();
  const [rows, setRows] = useState<HistoryItem[]>([]);
  const [reload, setReload] = useState(0);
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
    }, [db, date, synced, reload]),
  );
  return { rows, reload: () => setReload((n) => n + 1) };
}

/**
 * One row per purchase, newest first, like the home rows: tap = hear it, ▶️ = the spoken
 * clip (when there is one), ✏️ = ঠিক করুন (goods text, taka), 🗑 = মুছুন (হ্যাঁ / না first). The day's total stays under the list.
 */
export function BoughtList({ rows, empty, onDeleted }: { rows: readonly HistoryItem[]; empty: string; onDeleted: () => void }) {
  const clip = useClipPlayer();
  const del = useDeleteEntry(onDeleted);
  const ringOf = useSplitStage();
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
        renderItem={({ item }) => (
          <Row
            i={item}
            clip={clip}
            ring={ringOf({ id: item.id, kind: item.kind, note: item.note, split_state: item.split_state, at: item.created_at })}
            onDelete={() => del.ask({ table: item.table, id: item.id, text: entryDeleteText(item) })}
          />
        )}
      />
      <View style={styles.total}>
        <Txt size={fontSize.label} weight="bold" style={styles.flex}>
          মোট কেনা
        </Txt>
        <Txt size={fontSize.heading} weight="bold" color={colors.stock}>
          {formatTaka(boughtTotal(rows))}
        </Txt>
      </View>
      {del.sheet}
    </View>
  );
}

function Row({ i, clip, ring, onDelete }: { i: HistoryItem; clip: ReturnType<typeof useClipPlayer>; ring: ReturnType<ReturnType<typeof useSplitStage>>; onDelete: () => void }) {
  const line = boughtLine(i);
  // the day is in the header: time only
  const when = entryWhen(i.created_at, 'never');
  return (
    <EntryRow
      a11y={line.words}
      onPress={() => void speak(`${line.words} ${when.spoken}।`)}
      borderColor={i.fixed ? colors.stock : 'transparent'}
      tile={{ icon: productIcon(line.product), bg: productTiles[line.product] ?? colors.stockTint, color: colors.ink }}
      title={line.title}
      detail={line.detail}
      when={when}
      ring={ring}
      amount={line.amount}
      onFix={() => {
        stopSpeaking();
        nav.push({ pathname: '/confirm', params: { fix: `${i.table}:${i.id}` } });
      }}
      onDelete={onDelete}
      clip={clip}
      audioPath={i.audio_path}
      playTint={colors.stockTint}
      playColor={colors.stock}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: 'row', paddingHorizontal: spacing.screen + spacing.sm, paddingBottom: spacing.xxs },
  list: { paddingHorizontal: spacing.screen, gap: spacing.xs, paddingBottom: spacing.sm },
  empty: { textAlign: 'center', padding: spacing.lg },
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
});
