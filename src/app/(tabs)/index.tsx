import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { Icon, productIcon, type IconName } from '../../components/Icon';
import { EntryDetailSheet } from '../../components/EntryDetailSheet';
import { EntryRow } from '../../components/EntryRow';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Txt } from '../../components/Txt';
import { buildLabel } from '../../lib/buildInfo';
import { useDeleteEntry } from '../../components/DeleteEntry';
import { TABLE_OF } from '../../db/repo';
import { entryDeleteText } from '../../domain/delete';
import { cashDay, getSetup, recentEntries, splitsToReview, todayTotals } from '../../db/repo';
import { deviceEvents } from '../../db/devices';
import { adminIds } from '../../domain/devices';
import { today as todayDate } from '../../domain/cash';
import { canFixRecent, recentLine, type RecentEntry } from '../../domain/recent';
import { getDevice } from '../../device';
import { formatTaka, toBnDigits } from '../../lib/bn';
import { speak, stopSpeaking } from '../../lib/speak';
import { useClipPlayer } from '../../lib/useClipPlayer';
import { colors, fontSize, productTiles, radius, size, spacing } from '../../theme/tokens';
import { nav } from '../../lib/nav';
import { openVoice } from '../../lib/voice';
import { useDataVersion } from '../../sync/app';
import { openNextQueued, useQueueCounts } from '../../lib/understand';
import { waitingNote, waitingSpeech, waitingTitle } from '../../domain/offline';
import { useAppUpdate } from '../../update/app';
import { useTextSize } from '../../lib/textScale';
import { useSplitStage } from '../../lib/splitGoods';

/** Tile picture and colours per entry type (sale lines keep their product picture). */
function entryLook(e: RecentEntry): { icon: IconName; tile: string; ink: string; border: string } {
  switch (e.kind) {
    case 'sale':
      return {
        icon: e.lines === 1 ? productIcon(e.title) : 'box',
        tile: (e.lines === 1 && productTiles[e.title]) || colors.neutralTint,
        ink: colors.bakiInk,
        border: e.credit ? colors.bakiBorder : 'transparent',
      };
    case 'baki':
      return { icon: 'book', tile: colors.bakiTint, ink: colors.bakiInk, border: colors.bakiBorder };
    case 'joma':
      return { icon: 'cash', tile: colors.saleTint, ink: colors.saleDark, border: 'transparent' };
    case 'expense':
      return { icon: 'cash', tile: colors.bakiTint, ink: colors.bakiInk, border: 'transparent' };
    case 'owner_withdrawal':
      return { icon: 'person', tile: colors.stockTint, ink: colors.stock, border: 'transparent' };
    case 'purchase':
      return { icon: productIcon(e.title), tile: colors.stockTint, ink: colors.stock, border: 'transparent' };
    case 'cash_adjust':
    case 'sales_adjust':
    case 'sales_fix':
    case 'baki_fix':
    case 'joma_fix':
    case 'expense_fix':
      return { icon: 'edit', tile: colors.neutralTint, ink: colors.ink, border: 'transparent' };
  }
}

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** বিক্রি (home): big mic, today's numbers, last entries. */
export default function SaleScreen() {
  const db = useSQLiteContext();
  /** Rows from another phone came in: reload. */
  const synced = useDataVersion();
  const clip = useClipPlayer();
  const [reload, setReload] = useState(0);
  const del = useDeleteEntry(() => setReload((n) => n + 1));
  const [shopName, setShopName] = useState<string | null>(null);
  const [today, setToday] = useState({ sales: 0, baki: 0 });
  const [recent, setRecent] = useState<RecentEntry[]>([]);
  const [detail, setDetail] = useState<RecentEntry | null>(null);
  /** হাতে ক্যাশ = today's expected cash in hand. */
  const [cash, setCash] = useState<number | null>(null);
  /** v22: Gemini lists waiting for review; shown to admins only. */
  const [toReview, setToReview] = useState(0);
  /** Offline 🎤: sentences recorded with no internet (read later, confirmed here). */
  const queue = useQueueCounts(db);
  const queued = queue.ready + queue.waiting;
  const update = useAppUpdate();
  const textSize = useTextSize();
  const ringOf = useSplitStage();
  const openQueue = () => {
    void openNextQueued(db, 'push').then((opened) => {
      if (!opened) void speak(waitingSpeech(queue));
    });
  };

  useFocusEffect(
    useCallback(() => {
      void (async () => {
        setToday(await todayTotals(db, startOfToday()));
        setCash((await cashDay(db, todayDate())).expectedPoisha);
        setRecent(await recentEntries(db, 3));
        setShopName((await getSetup(db, getDevice().id)).shopName);
        const admin = adminIds(await deviceEvents(db)).has(getDevice().id);
        setToReview(admin ? (await splitsToReview(db)).length : 0);
      })();
    }, [db, synced, reload]),
  );

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <ScreenHeader
        title={shopName ?? 'আমার দোকান'}
        onSettings={() => nav.push('/settings')}
      />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`হাতে ক্যাশ ${cash !== null ? formatTaka(cash) : ''}, আজকের ক্যাশ দেখুন`}
          onPress={() => nav.push('/cash')}
          style={({ pressed }) => [styles.cashCard, pressed && styles.pressed]}
        >
          <View style={styles.cashTile}>
            <Icon name="wallet" size={32} color={colors.onColor} strokeWidth={1.8} />
          </View>
          <View style={styles.flex}>
            <Txt size={17} weight="medium" color={colors.onDarkMuted}>
              হাতে ক্যাশ
            </Txt>
            <Txt size={fontSize.amount} weight="bold" color={colors.onColor}>
              {cash !== null ? formatTaka(cash) : '৳ …'}
            </Txt>
          </View>
          <Icon name="forward" size={26} color={colors.onColor} strokeWidth={2.2} />
        </Pressable>
        {/* বড় / অনেক বড় লেখা: one tile per line, so the numbers are never cut short */}
        <View style={[styles.tiles, textSize.scale > 1 && styles.tilesStacked]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`আজ বিক্রি ${formatTaka(today.sales)}, আজকের সব বিক্রি দেখুন`}
            onPress={() => nav.push('/sales')}
            style={({ pressed }) => [styles.tile, textSize.scale > 1 && styles.tileStacked, { backgroundColor: colors.sale }, pressed && styles.pressed]}
          >
            <Icon name="cash" size={30} color={colors.onColor} />
            <View style={styles.flex}>
              <Txt size={fontSize.listAmount} weight="bold" color={colors.onColor}>
                {formatTaka(today.sales)}
              </Txt>
              <Txt size={fontSize.captionLg} weight="medium" color={colors.onColor}>
                আজ বিক্রি
              </Txt>
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`আজ বাকি ${formatTaka(today.baki)}, আজকের বাকির খাতা দেখুন`}
            onPress={() => nav.push({ pathname: '/history', params: { filter: 'baki' } })}
            style={({ pressed }) => [styles.tile, textSize.scale > 1 && styles.tileStacked, { backgroundColor: colors.bakiTint }, pressed && styles.pressed]}
          >
            <Icon name="book" size={30} color={colors.bakiInk} />
            <View style={styles.flex}>
              <Txt size={fontSize.listAmount} weight="bold" color={colors.bakiInk}>
                {formatTaka(today.baki)}
              </Txt>
              <Txt size={fontSize.captionLg} weight="medium" color={colors.bakiInk}>
                আজ বাকি
              </Txt>
            </View>
          </Pressable>
        </View>

        {update.available && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="নতুন আপডেট আছে। আপডেট করুন"
            onPress={() => nav.push('/update')}
            style={({ pressed }) => [styles.queueCard, pressed && styles.pressed]}
          >
            <View style={styles.queueIcon}>
              <Icon name="up" size={28} color={colors.onColor} />
            </View>
            <View style={styles.flex}>
              <Txt size={fontSize.label} weight="bold" color={colors.bakiInk}>
                নতুন আপডেট আছে
              </Txt>
              <Txt wrap size={fontSize.captionLg} weight="semibold" color={colors.bakiInk}>
                চাপুন, আপডেট করুন। হিসাব সব থাকবে।
              </Txt>
            </View>
            <Icon name="arrow" size={26} color={colors.bakiInk} />
          </Pressable>
        )}

        {toReview > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${toBnDigits(toReview)}টা বাকির জিনিস যাচাই করুন`}
            onPress={() => nav.push('/review')}
            style={({ pressed }) => [styles.queueCard, pressed && styles.pressed]}
          >
            <View style={styles.queueIcon}>
              <Icon name="list" size={28} color={colors.onColor} />
            </View>
            <View style={styles.flex}>
              <Txt size={fontSize.label} weight="bold" color={colors.bakiInk}>
                যাচাই করুন: {toBnDigits(toReview)}টা
              </Txt>
              <Txt wrap size={fontSize.captionLg} weight="semibold" color={colors.bakiInk}>
                বাকির জিনিস জেমিনি আলাদা করেছে
              </Txt>
            </View>
            <Icon name="arrow" size={26} color={colors.bakiInk} />
          </Pressable>
        )}

        {queued > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${waitingTitle(queued)}। ${waitingNote(queue)}`}
            onPress={openQueue}
            style={({ pressed }) => [styles.queueCard, pressed && styles.pressed]}
          >
            <View style={styles.queueIcon}>
              <Icon name="mic" size={28} color={colors.onColor} />
            </View>
            <View style={styles.flex}>
              <Txt size={fontSize.label} weight="bold" color={colors.bakiInk}>
                {waitingTitle(queued)}
              </Txt>
              <Txt wrap size={fontSize.captionLg} weight="semibold" color={colors.bakiInk}>
                {waitingNote(queue)}
              </Txt>
            </View>
            {queue.ready > 0 && <Icon name="arrow" size={26} color={colors.bakiInk} />}
          </Pressable>
        )}

        <View style={styles.micArea}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="বলতে চাপুন"
            onPress={() => openVoice('sale')}
            style={({ pressed }) => [styles.mic, pressed && { transform: [{ scale: 0.96 }] }]}
          >
            <Icon name="mic" size={84} color={colors.onColor} />
          </Pressable>
          <Txt size={fontSize.prompt} weight="bold">
            চাপুন, বলুন
          </Txt>
          {/* লিখুন = type or choose by picture (Pick) */}
          <Pressable accessibilityRole="button" onPress={() => nav.push('/pick')} style={styles.typeButton}>
            <Icon name="keyboard" size={24} color={colors.ink2} />
            <Txt size={17} weight="semibold" color={colors.ink2}>
              লিখুন
            </Txt>
          </Pressable>
        </View>


        {recent.map((r) => {
          const line = recentLine(r);
          const look = entryLook(r);
          return (
            <EntryRow
              key={`${r.kind}-${r.id}`}
              a11y={line.words}
              onPress={() => {
                setDetail(r);
                void speak(line.words);
              }}
              borderColor={look.border}
              tile={{ icon: look.icon, bg: look.tile, color: r.kind === 'sale' || r.kind === 'purchase' ? colors.ink : look.ink }}
              ring={ringOf({ id: r.id, kind: r.kind, note: r.note, split_state: r.split_state, at: r.created_at })}
              title={line.title}
              detail={line.detail}
              amount={formatTaka(r.amount_poisha)}
              badge={line.badge}
              badgeColor={look.ink}
              onFix={
                canFixRecent(r.kind)
                  ? () => {
                      stopSpeaking();
                      nav.push({ pathname: '/confirm', params: { fix: `${TABLE_OF[r.kind]}:${r.id}` } });
                    }
                  : undefined
              }
              onDelete={() => del.ask({ table: TABLE_OF[r.kind], id: r.id, text: entryDeleteText(r) })}
              clip={clip}
              audioPath={r.audio_path}
            />
          );
        })}

        {recent.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="আজকের খাতা: বিক্রি, বাকি, খরচ, আগের দিনও"
            onPress={() => nav.push('/history')}
            style={({ pressed }) => [styles.allSales, pressed && styles.pressed]}
          >
            <Icon name="book" size={26} color={colors.saleDark} />
            <Txt size={fontSize.label} weight="bold" color={colors.saleDark} style={styles.flex}>
              আজকের খাতা
            </Txt>
            <Icon name="forward" size={24} color={colors.saleDark} strokeWidth={2.2} />
          </Pressable>
        )}

        {__DEV__ && (
          <Txt size={fontSize.caption} weight="medium" color={colors.muted} style={styles.build}>
            {buildLabel()}
          </Txt>
        )}
      </ScrollView>
      {del.sheet}
      <EntryDetailSheet entry={detail} onClose={() => setDetail(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  body: { paddingHorizontal: spacing.screen, paddingBottom: spacing.xl, gap: spacing.sm },
  flex: { flex: 1 },
  tiles: { flexDirection: 'row', gap: spacing.sm },
  tilesStacked: { flexDirection: 'column' },
  /** in a column, flex: 1 would size from 0: size to the content instead */
  tileStacked: { flex: 0 },
  tile: {
    flex: 1,
    borderRadius: radius.card,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  micArea: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.lg },
  cashCard: {
    backgroundColor: colors.dark,
    borderRadius: radius.button,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.screen,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  cashTile: {
    width: size.iconButton,
    height: size.iconButton,
    borderRadius: radius.icon,
    backgroundColor: colors.darkTile,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mic: {
    width: size.mic,
    height: size.mic,
    borderRadius: radius.pill,
    borderWidth: size.micRing,
    borderColor: colors.micRing,
    backgroundColor: colors.sale,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeButton: {
    height: 48,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  pressed: { opacity: 0.85 },
  queueCard: {
    minHeight: 72,
    borderRadius: radius.card,
    borderWidth: 2,
    borderColor: colors.bakiBorder,
    backgroundColor: colors.bakiTint,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  queueIcon: { width: 48, height: 48, borderRadius: radius.pill, backgroundColor: colors.baki, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.35 },
  build: { textAlign: 'center' },
  allSales: { minHeight: 56, borderRadius: radius.card, backgroundColor: colors.saleTint, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md },
});
