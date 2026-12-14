import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { historyRows } from '../db/repo';
import { entryDeleteText } from '../domain/delete';
import { useClipPlayer } from '../lib/useClipPlayer';
import { useDeleteEntry } from './DeleteEntry';
import { boughtLine, boughtRows, boughtTotal } from '../domain/bought';
import { addDays, dayStart } from '../domain/cash';
import { buildHistory, type HistoryItem } from '../domain/history';
import { formatTaka } from '../lib/bn';
import { nav } from '../lib/nav';
import { speak, stopSpeaking } from '../lib/speak';
import { useDataVersion } from '../sync/app';
import { colors, fontSize, productTiles, radius, size, spacing } from '../theme/tokens';
import { Icon, productIcon } from './Icon';
import { ClipIcon } from './ClipIcon';
import { RowLines } from './RowLines';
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

function Row({ i, clip, onDelete }: { i: HistoryItem; clip: ReturnType<typeof useClipPlayer>; onDelete: () => void }) {
  const line = boughtLine(i);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${line.words} শুনুন`}
      onPress={() => void speak(line.words)}
      style={({ pressed }) => [styles.row, i.fixed && styles.rowFixed, pressed && styles.pressed]}
    >
      <RowLines
        leadWidth={size.listTile}
        lead={
          <View style={[styles.tile, { backgroundColor: productTiles[i.title] ?? colors.stockTint }]}>
            <Icon name={productIcon(i.title)} size={30} color={colors.ink} strokeWidth={1.6} />
          </View>
        }
        text={
          <>
            <Txt size={21} weight="bold">
              {line.title}
            </Txt>
            <Txt size={fontSize.bodyLg} weight="medium" color={colors.ink2}>
              {line.detail}
            </Txt>
          </>
        }
        money={
          <Txt size={fontSize.button} weight="bold">
            {line.amount}
          </Txt>
        }
        buttons={
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${line.title}, ঠিক করুন`}
              onPress={() => {
                stopSpeaking();
                nav.push({ pathname: '/confirm', params: { fix: `${i.table}:${i.id}` } });
              }}
              style={styles.edit}
            >
              <Icon name="edit" size={22} color={colors.ink} strokeWidth={1.8} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`${line.title}, মুছুন`} onPress={onDelete} style={styles.trash}>
              <Icon name="trash" size={22} color={colors.bakiInk} />
            </Pressable>
            {i.audio_path ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${line.title}, রেকর্ড শুনুন`}
                onPress={() => clip.toggle(i.audio_path)}
                style={styles.play}
              >
                <ClipIcon state={clip.icon(i.audio_path)} size={22} color={colors.stock} />
              </Pressable>
            ) : (
              // no clip (typed, Pick, or past 30 days): ▶️ hidden, the row keeps its shape
              <View style={[styles.play, styles.noClip]} />
            )}
          </>
        }
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: 'row', paddingHorizontal: spacing.screen + spacing.sm, paddingBottom: spacing.xxs },
  list: { paddingHorizontal: spacing.screen, gap: spacing.xs, paddingBottom: spacing.sm },
  empty: { textAlign: 'center', padding: spacing.lg },
  row: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.sm,
    gap: spacing.xxs,
    borderWidth: 3,
    borderColor: 'transparent',
  },
  rowFixed: { borderColor: colors.stock },
  tile: { width: size.listTile, height: size.listTile, borderRadius: radius.icon, alignItems: 'center', justifyContent: 'center' },
  play: {
    width: size.iconButton,
    height: size.iconButton,
    borderRadius: radius.pill,
    backgroundColor: colors.stockTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noClip: { opacity: 0 },
  edit: { width: size.iconButton, height: size.iconButton, alignItems: 'center', justifyContent: 'center' },
  trash: { width: 44, height: 52, alignItems: 'center', justifyContent: 'center' },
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
