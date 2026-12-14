import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { ListenButton } from '../components/ListenButton';
import { Icon, productIcon, type IconName } from '../components/Icon';
import { ClipIcon } from '../components/ClipIcon';
import { Txt } from '../components/Txt';
import { historyRows, phoneNames } from '../db/repo';
import { getDevice } from '../device';
import { useDeleteEntry, useRestoreEntry } from '../components/DeleteEntry';
import { useDayTotalsFix } from '../components/DayTotalsFix';
import { emptyDayText, entryDeleteText, entryRestoreText, visibleHistory, voidedCount } from '../domain/delete';
import { addDays, dayStart, today } from '../domain/cash';
import { MonthView } from '../components/MonthView';
import { dateMonthsAgo, monthLabel, monthOf, monthWords, type MonthSummary } from '../domain/month';
import { openVoice } from '../lib/voice';
import { HISTORY_FILTERS, buildHistory, daySummary, daySummaryWords, historyLine, historyWords, matchesFilter, voidedByText, type HistoryFilter, type HistoryItem } from '../domain/history';
import { dayLabel, formatNumber, formatTaka } from '../lib/bn';
import { signedTaka } from '../domain/adjust';
import { speak, stopSpeaking } from '../lib/speak';
import { useClipPlayer } from '../lib/useClipPlayer';
import { colors, fontSize, productTiles, radius, size, spacing } from '../theme/tokens';
import { nav } from '../lib/nav';
import { useDataVersion } from '../sync/app';

const FILTER_LOOK: Record<HistoryFilter, { bg: string; ink: string }> = {
  all: { bg: colors.neutralTint, ink: colors.ink2 },
  sale: { bg: colors.saleTint, ink: colors.saleDark },
  baki: { bg: colors.bakiTint, ink: colors.bakiInk },
  expense: { bg: colors.neutralTint, ink: colors.ink2 },
};

function look(i: HistoryItem): { icon: IconName; tile: string; ink: string } {
  switch (i.kind) {
    case 'sale':
      return {
        icon: i.lines === 1 ? productIcon(i.title) : 'box',
        tile: (i.lines === 1 && productTiles[i.title]) || colors.neutralTint,
        ink: i.credit ? colors.bakiInk : colors.ink,
      };
    case 'baki':
      return { icon: 'book', tile: colors.bakiTint, ink: colors.bakiInk };
    case 'joma':
      return { icon: 'book', tile: colors.saleTint, ink: colors.saleDark };
    case 'expense':
      return { icon: 'up', tile: colors.neutralTint, ink: colors.bakiInk };
    case 'owner_withdrawal':
      return { icon: 'person', tile: colors.stockTint, ink: colors.stock };
    case 'purchase':
      return { icon: productIcon(i.title), tile: colors.stockTint, ink: colors.stock };
    case 'cash_adjust':
    case 'sales_adjust':
    case 'sales_fix':
    case 'baki_fix':
    case 'joma_fix':
    case 'expense_fix':
      return { icon: 'edit', tile: colors.neutralTint, ink: colors.ink };
  }
}

const isOut = (i: HistoryItem) => i.kind === 'expense' || i.kind === 'owner_withdrawal' || i.kind === 'purchase';

/**
 * আজকের খাতা (History.dc.html): every entry of a day, ▶️ its clip, ✏️ fix it (a correction,
 * never an edit). Filters সব / বিক্রি / বাকি / খরচ; ◀ ▶ for past days. Opens from the Cash
 * screen. (The home "আজ বিক্রি" tile opens the sales screen, app/sales.tsx.)
 */
export default function HistoryScreen() {
  const db = useSQLiteContext();
  /** Rows from another phone came in: reload. */
  const synced = useDataVersion();
  const clip = useClipPlayer();
  const params = useLocalSearchParams<{ filter?: string; date?: string; view?: string }>();
  const [date, setDate] = useState(params.date ?? today());
  const [filter, setFilter] = useState<HistoryFilter>(HISTORY_FILTERS.some((f) => f.key === params.filter) ? (params.filter as HistoryFilter) : 'all');
  const [items, setItems] = useState<HistoryItem[]>([]);
  /** Phone names by device id: a cancelled row says which phone cancelled it. */
  const [phones, setPhones] = useState<Awaited<ReturnType<typeof phoneNames>>>(new Map());
  const [showVoided, setShowVoided] = useState(false);
  const [reload, setReload] = useState(0);
  const del = useDeleteEntry(() => setReload((n) => n + 1));
  const restore = useRestoreEntry(() => setReload((n) => n + 1));
  /** মোট হিসাব ঠিক করুন: the day's totals set by hand. */
  const totalsFix = useDayTotalsFix(() => setReload((n) => n + 1));
  /** দিনের খাতা = one day's entries; মাসের হিসাব = the month with the chart (moved here from আজকের বিক্রি). */
  const [view, setView] = useState<'day' | 'month'>(params.view === 'month' ? 'month' : 'day');
  const [month, setMonth] = useState<{ summary: MonthSummary; label: string } | null>(null);
  const isToday = date === today();
  const title = view === 'month' ? 'মাসের হিসাব' : isToday ? 'আজকের খাতা' : `${dayLabel(dayStart(date))}-এর খাতা`;

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void (async () => {
        const [rows, names] = await Promise.all([historyRows(db, dayStart(date), dayStart(addDays(date, 1))), phoneNames(db)]);
        if (!alive) return;
        setItems(buildHistory(rows));
        setPhones(names);
      })();
      return () => {
        alive = false;
        stopSpeaking();
      };
    }, [db, date, synced, reload]),
  );

  const matching = items.filter((i) => matchesFilter(i, filter));
  const sum = daySummary(items);
  const SUM_TILES: { key: HistoryFilter; label: string; poisha: number; bg: string; ink: string }[] = [
    { key: 'sale', label: 'বিক্রি', poisha: sum.salesPoisha, bg: colors.saleTint, ink: colors.saleDark },
    { key: 'baki', label: 'বাকি দিল', poisha: sum.bakiPoisha, bg: colors.bakiTint, ink: colors.bakiInk },
    { key: 'baki', label: 'জমা পেল', poisha: sum.jomaPoisha, bg: colors.saleTint, ink: colors.saleDark },
    { key: 'expense', label: 'খরচ', poisha: sum.outPoisha, bg: colors.neutralTint, ink: colors.ink },
  ];
  const shown = visibleHistory(matching, showVoided);
  const nVoided = voidedCount(matching);
  const goDay = (n: number) => {
    const next = addDays(date, n);
    if (next > today()) return;
    setDate(next);
    void speak(next === today() ? 'আজ' : dayLabel(dayStart(next)));
  };
  /** ⏪ ⏩: a month back or on, to enter older days. */
  const goMonth = (n: number) => {
    const next = dateMonthsAgo(date, n, today());
    if (next === date) return;
    setDate(next);
    void speak(next === today() ? 'আজ' : `${dayLabel(dayStart(next))}, ${monthLabel(monthOf(next))}`);
  };
  /** An earlier day: what is said now is saved on that day. */
  const addOnDay = (tab: 'sale' | 'expense') => {
    stopSpeaking();
    openVoice(tab, { date });
  };
  const fix = (i: HistoryItem) => {
    stopSpeaking();
    nav.push({ pathname: '/confirm', params: { fix: `${i.table}:${i.id}` } });
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="ফিরে যান" onPress={() => nav.back()} style={styles.square}>
          <Icon name="back" size={26} color={colors.ink} strokeWidth={2.2} />
        </Pressable>
        <Txt accessibilityRole="header" size={fontSize.heading} weight="bold" style={styles.flex}>
          {title}
        </Txt>
        <ListenButton
          page
          name="খাতা"
          text={() => (view === 'month' ? (month ? monthWords(month.summary, month.label) : null) : historyWords(shown, title))}
          style={styles.listen}
        />
      </View>

      <View style={styles.switch} accessibilityRole="tablist">
        {(
          [
            ['day', 'book', 'দিনের খাতা'],
            ['month', 'chart', 'মাসের হিসাব'],
          ] as const
        ).map(([k, icon, label]) => (
          <Pressable
            key={k}
            accessibilityRole="tab"
            accessibilityState={{ selected: view === k }}
            onPress={() => {
              stopSpeaking();
              setView(k);
              void speak(label);
            }}
            style={[styles.switchBtn, view === k && styles.switchOn]}
          >
            <Icon name={icon} size={22} color={view === k ? colors.onColor : colors.ink} />
            <Txt size={fontSize.body} weight="bold" color={view === k ? colors.onColor : colors.ink}>
              {label}
            </Txt>
          </Pressable>
        ))}
      </View>

      {view === 'month' ? (
        <MonthView
          summaryRef={setMonth}
          startDate={date}
          onOpenDay={(d) => {
            // the picked day's খাতা, here
            stopSpeaking();
            setDate(d);
            setView('day');
            void speak(d === today() ? 'আজকের খাতা' : `${dayLabel(dayStart(d))}-এর খাতা`);
          }}
        />
      ) : (
        <>
        <View style={styles.dayRow}>
          <Pressable accessibilityRole="button" accessibilityLabel="আগের দিন" onPress={() => goDay(-1)} style={styles.dayButton}>
            <Icon name="back" size={26} color={colors.ink} strokeWidth={2.4} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="আজকে ফিরুন" onPress={() => setDate(today())} style={styles.dayLabel}>
            <Txt size={fontSize.label} weight="bold">
              {dayLabel(dayStart(date))}
            </Txt>
          </Pressable>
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

        <View style={styles.dayRow}>
          <Pressable accessibilityRole="button" accessibilityLabel="এক মাস আগে" onPress={() => goMonth(-1)} style={[styles.dayLabel, styles.monthButton]}>
            <Txt size={fontSize.body} weight="bold">
              ⏪ এক মাস আগে
            </Txt>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="এক মাস পরে"
            accessibilityState={{ disabled: isToday }}
            onPress={() => goMonth(1)}
            style={[styles.dayLabel, styles.monthButton, isToday && styles.disabled]}
          >
            <Txt size={fontSize.body} weight="bold">
              এক মাস পরে ⏩
            </Txt>
          </Pressable>
        </View>

        <View accessibilityRole="radiogroup" accessibilityLabel="কোনগুলো দেখবেন" style={styles.filters}>
          {HISTORY_FILTERS.map((f) => {
            const on = filter === f.key;
            const l = FILTER_LOOK[f.key];
            return (
              <Pressable
                key={f.key}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => setFilter(f.key)}
                style={[styles.filter, { backgroundColor: on ? colors.dark : l.bg, borderColor: on ? colors.dark : l.bg }]}
              >
                <Txt size={fontSize.body} weight="bold" color={on ? colors.onColor : l.ink}>
                  {f.label}
                </Txt>
              </Pressable>
            );
          })}
        </View>

        <ScrollView contentContainerStyle={styles.list}>
          {/* the day at a glance (cancelled ones left out); a tile shows its entries */}
          <View accessibilityLabel={`সারাংশ: ${daySummaryWords(sum)}`} style={styles.summary}>
            {SUM_TILES.map((t) => (
              <Pressable
                key={t.label}
                accessibilityRole="button"
                accessibilityLabel={`${t.label} ${formatTaka(t.poisha)}, দেখুন`}
                onPress={() => {
                  setFilter(t.key);
                  void speak(`${t.label} ${formatNumber(Math.round(t.poisha / 100))} টাকা`);
                }}
                style={({ pressed }) => [styles.sumTile, { backgroundColor: t.bg }, pressed && styles.pressed]}
              >
                <Txt size={fontSize.caption} weight="medium" color={t.ink}>
                  {t.label}
                </Txt>
                <Txt size={fontSize.label} weight="bold" color={t.ink}>
                  {formatTaka(t.poisha)}
                </Txt>
              </Pressable>
            ))}
          </View>
          {/* the day's totals set by hand (not each entry): any day, earlier months too */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${dayLabel(dayStart(date))}: মোট হিসাব ঠিক করুন`}
            onPress={() => {
              stopSpeaking();
              totalsFix.start(date, sum);
            }}
            style={({ pressed }) => [styles.fixTotals, pressed && styles.pressed]}
          >
            <Icon name="edit" size={22} color={colors.stock} strokeWidth={2} />
            <Txt wrap size={fontSize.body} weight="bold" color={colors.stock} style={styles.flexShrink}>
              মোট হিসাব ঠিক করুন
            </Txt>
          </Pressable>
          {!shown.length && (
            <Txt wrap size={fontSize.body} weight="medium" color={colors.muted} style={styles.empty}>
              {emptyDayText(nVoided, showVoided)}
            </Txt>
          )}
          {shown.map((i) => {
            const line = historyLine(i);
            const lk = look(i);
            return (
              <Pressable
                key={`${i.table}-${i.id}`}
                accessibilityRole="button"
                accessibilityLabel={`${line.words} শুনুন`}
                onPress={() => void speak(line.words)}
                style={({ pressed }) => [styles.row, i.fixed && styles.rowFixed, i.voided && styles.rowVoided, pressed && styles.pressed]}
              >
                {i.audio_path ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${line.title}, রেকর্ড শুনুন`}
                    onPress={() => clip.toggle(i.audio_path)}
                    style={styles.play}
                  >
                    <ClipIcon state={clip.icon(i.audio_path)} size={22} color={colors.sale} />
                  </Pressable>
                ) : (
                  // no clip (typed, Android < 13, or past 30 days): ▶️ hidden, the row keeps its shape
                  <View style={[styles.play, styles.noClip]} />
                )}
                <View style={[styles.tile, { backgroundColor: lk.tile }]}>
                  <Icon name={lk.icon} size={26} color={i.kind === 'sale' || i.kind === 'purchase' ? colors.ink : lk.ink} strokeWidth={1.6} />
                </View>
                {/* title on its own (up to 2 lines), ৳ under it, then old → new or the detail: nothing is cut short */}
                <View style={styles.flex}>
                  <Txt size={fontSize.bodyLg} weight="bold" style={i.voided && styles.struck}>
                    {line.title}
                  </Txt>
                  <Txt size={fontSize.label} weight="bold" color={i.voided ? colors.muted : lk.ink} style={i.voided && styles.struck}>
                    {i.table === 'adjustments' || i.table === 'total_fixes' ? signedTaka(i.amount_poisha) : `${isOut(i) ? '− ' : ''}${formatTaka(i.amount_poisha)}`}
                  </Txt>
                  {line.old && line.now ? (
                    <Txt size={fontSize.caption} weight="medium" color={colors.muted}>
                      <Txt size={fontSize.caption} weight="medium" color={colors.muted} style={styles.struck}>
                        {line.old}
                      </Txt>
                      {` → ${line.now}`}
                    </Txt>
                  ) : (i.voided || line.detail !== '') && (
                    <Txt size={fontSize.captionLg} weight="medium" color={colors.ink2}>
                      {i.voided ? voidedByText(i.voidedBy, phones, getDevice().id, i.created_at) : line.detail}
                    </Txt>
                  )}
                </View>
                {/* set by hand in ⚙ › হিসাব ঠিক করা: no ✏️ here (set it again there, or মুছুন), so the long title has room */}
                {i.voided ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${line.title} ফেরত আনুন`}
                    onPress={() => restore.ask({ table: i.table, id: i.id, text: entryRestoreText(i) })}
                    style={({ pressed }) => [styles.restore, pressed && styles.pressed]}
                  >
                    <Icon name="undo" size={22} color={colors.saleDark} strokeWidth={2} />
                    <Txt size={fontSize.caption} weight="bold" color={colors.saleDark}>
                      ফেরত আনুন
                    </Txt>
                  </Pressable>
                ) : (
                  i.table !== 'adjustments' && i.table !== 'total_fixes' && (
                    <Pressable accessibilityRole="button" accessibilityLabel={`${line.title} ঠিক করুন`} onPress={() => fix(i)} style={styles.edit}>
                      <Icon name="edit" size={22} color={colors.ink} strokeWidth={1.8} />
                    </Pressable>
                  )
                )}
                {!i.voided && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${line.title} মুছুন`}
                    onPress={() => del.ask({ table: i.table, id: i.id, text: entryDeleteText(i) })}
                    style={styles.edit}
                  >
                    <Icon name="trash" size={22} color={colors.bakiInk} strokeWidth={1.8} />
                  </Pressable>
                )}
              </Pressable>
            );
          })}
        </ScrollView>

        {nVoided > 0 && (
          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: showVoided }}
            onPress={() => {
              setShowVoided((v) => !v);
              void speak(showVoided ? 'মোছা গুলো লুকানো হলো।' : `${formatNumber(nVoided)}টা মোছা লেখা দেখানো হচ্ছে।`);
            }}
            style={({ pressed }) => [styles.voidedToggle, showVoided && styles.voidedToggleOn, pressed && styles.pressed]}
          >
            <Icon name="trash" size={22} color={colors.bakiInk} />
            <Txt size={fontSize.body} weight="bold" color={colors.bakiInk} style={styles.flex}>
              {showVoided ? 'মোছা গুলো লুকান' : 'মোছা গুলো দেখুন'}
            </Txt>
            <Txt size={fontSize.body} weight="bold" color={colors.bakiInk}>
              {formatNumber(nVoided)}
            </Txt>
          </Pressable>
        )}

        <View style={styles.legend}>
          <View style={styles.legendBox} />
          <Txt size={fontSize.captionLg} weight="medium" color={colors.ink2}>
            নীল দাগ = শুনে ঠিক করা হয়েছে
          </Txt>
        </View>
        {!isToday && (
          <View style={styles.addRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${dayLabel(dayStart(date))} এই দিনে যোগ করুন`}
              onPress={() => addOnDay('sale')}
              style={({ pressed }) => [styles.addDay, pressed && styles.pressed]}
            >
              <Icon name="mic" size={28} color={colors.onColor} />
              <Txt wrap size={fontSize.bodyLg} weight="bold" color={colors.onColor} style={styles.flexShrink}>
                {`${dayLabel(dayStart(date))} এই দিনে যোগ করুন`}
              </Txt>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="এই দিনের খরচ"
              onPress={() => addOnDay('expense')}
              style={({ pressed }) => [styles.addExpense, pressed && styles.pressed]}
            >
              <Txt size={fontSize.bodyLg} weight="bold" color={colors.onColor}>
                খরচ
              </Txt>
            </Pressable>
          </View>
        )}
        </>
      )}
      {del.sheet}
      {restore.sheet}
      {totalsFix.sheets}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.screen, paddingTop: spacing.screenTop, paddingBottom: spacing.screen, gap: spacing.sm },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  square: { width: size.iconButton, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  listen: { width: size.iconButton, height: size.iconButton, borderRadius: radius.pill, backgroundColor: colors.dark, alignItems: 'center', justifyContent: 'center' },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  monthButton: { minHeight: size.iconButton, height: undefined, paddingVertical: 4 },
  addRow: { flexDirection: 'row', gap: spacing.sm },
  addDay: { flex: 1, minHeight: 64, borderRadius: radius.button, backgroundColor: colors.sale, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.md },
  addExpense: { width: 96, minHeight: 64, borderRadius: radius.button, backgroundColor: colors.baki, alignItems: 'center', justifyContent: 'center' },
  flexShrink: { flexShrink: 1 },
  dayButton: { width: 64, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  dayLabel: { flex: 1, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  filters: { flexDirection: 'row', gap: spacing.xxs },
  switch: { flexDirection: 'row', gap: spacing.xs, backgroundColor: colors.surface, borderRadius: radius.pill, padding: 4 },
  switchBtn: { flex: 1, minHeight: 52, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  switchOn: { backgroundColor: colors.sale },
  filter: { flex: 1, height: size.iconButton, borderRadius: radius.icon, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  list: { gap: spacing.xs, paddingBottom: spacing.md },
  summary: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  fixTotals: {
    minHeight: size.iconButton,
    borderRadius: radius.icon,
    borderWidth: 2,
    borderColor: colors.stock,
    backgroundColor: colors.stockTint,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xxs,
  },
  sumTile: { flexGrow: 1, flexBasis: '45%', minHeight: 64, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, justifyContent: 'center' },
  empty: { textAlign: 'center', padding: spacing.xl },
  row: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderWidth: 3,
    borderColor: 'transparent',
  },
  rowFixed: { borderColor: colors.stock },
  rowVoided: { backgroundColor: colors.neutralTint },
  struck: { textDecorationLine: 'line-through' },
  play: { width: size.iconButton, height: size.iconButton, borderRadius: radius.pill, backgroundColor: colors.saleTint, alignItems: 'center', justifyContent: 'center' },
  tile: { width: 44, height: 44, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  restore: { minWidth: size.iconButton, minHeight: size.iconButton, paddingHorizontal: spacing.xs, borderRadius: radius.sm, backgroundColor: colors.saleTint, alignItems: 'center', justifyContent: 'center' },
  edit: { width: size.iconButton, height: size.iconButton, borderRadius: radius.sm, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  voidedToggle: { minHeight: 52, borderRadius: radius.icon, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md },
  voidedToggleOn: { backgroundColor: colors.bakiTint },
  legend: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: 4 },
  legendBox: { width: 18, height: 18, borderRadius: 6, borderWidth: 3, borderColor: colors.stock },
  disabled: { opacity: 0.35 },
  noClip: { opacity: 0 },
  pressed: { opacity: 0.85 },
});
