import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { ConfirmSheet } from '../components/ConfirmSheet';
import { ListenButton } from '../components/ListenButton';
import { NumberPadSheet } from '../components/NumberPadSheet';
import { Icon, type IconName } from '../components/Icon';
import { ClipIcon } from '../components/ClipIcon';
import { Txt } from '../components/Txt';
import { cashDay, dayLedger, daySavings, daySent, historyRows, savingsBalance, setDaySavings, type CashDay } from '../db/repo';
import { allSent, dayCustomers, toCheck } from '../domain/dayReview';
import { writer } from '../device';
import { addDays, cashRows, type CashRowKey, cashWords, dayStart, gapOf, savingsAsk, savingsAt, savingsCardWords, savingsDayLine, savingsOut, savingsWords, today } from '../domain/cash';
import { buildHistory, historyLine, matchesFilter, type HistoryItem } from '../domain/history';
import { dayLabel, formatTaka, toBnDigits } from '../lib/bn';
import { speak, stopSpeaking } from '../lib/speak';
import { useClipPlayer } from '../lib/useClipPlayer';
import { colors, fontSize, radius, size, spacing } from '../theme/tokens';
import { nav } from '../lib/nav';
import { openVoice } from '../lib/voice';
import { syncAfterSave, useDataVersion } from '../sync/app';

const ROW_LOOK: Record<CashRowKey, { icon: IconName; tile: string; ink: string }> = {
  opening: { icon: 'wallet', tile: colors.neutralTint, ink: colors.ink },
  cashSales: { icon: 'cart', tile: colors.saleTint, ink: colors.saleDark },
  joma: { icon: 'book', tile: colors.saleTint, ink: colors.saleDark },
  expenses: { icon: 'up', tile: colors.bakiTint, ink: colors.bakiInk },
  cashPurchases: { icon: 'box', tile: colors.bakiTint, ink: colors.bakiInk },
  withdrawals: { icon: 'person', tile: colors.bakiTint, ink: colors.bakiInk },
  // হাতে ক্যাশ set by hand on home (domain/adjust)
  cashAdjust: { icon: 'edit', tile: colors.neutralTint, ink: colors.ink },
  savings: { icon: 'wallet', tile: colors.stockTint, ink: colors.stock },
};

/**
 * আজকের ক্যাশ (Cash.dc.html): গতকালের ক্যাশ + নগদ বিক্রি + বাকি জমা − খরচ − নগদ কেনা −
 * মালিক নিল = হাতে থাকার কথা. Today's cash-out list with ▶️, খরচ বলুন / গুনে মিলান, and
 * আজকের খাতা. Opens from the home "হাতে ক্যাশ" card.
 */
export default function CashScreen() {
  const db = useSQLiteContext();
  /** Rows from another phone came in: reload. */
  const synced = useDataVersion();
  const clip = useClipPlayer();
  /** date=YYYY-MM-DD opens an earlier day; ◀ ▶ move (never past today). */
  const params = useLocalSearchParams<{ date?: string }>();
  const [date, setDate] = useState(params.date && params.date < today() ? params.date : today());
  const [day, setDay] = useState<CashDay | null>(null);
  const [outs, setOuts] = useState<HistoryItem[]>([]);
  /** সঞ্চয়: the day's amount, the number pad, the হ্যাঁ / না (taka typed, as poisha). */
  const [saved, setSaved] = useState(0);
  /** সঞ্চয় left in all at the end of the day. */
  const [left, setLeft] = useState(0);
  const [pad, setPad] = useState(false);
  const [ask, setAsk] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  /** বাকির যাচাই ও মেসেজ: the day's customers, how many still to check / to message. */
  const [review, setReview] = useState({ customers: 0, check: 0, unsent: 0 });
  const isToday = date === today();
  const label = isToday ? 'আজ' : dayLabel(dayStart(date));

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void (async () => {
        const d = date;
        const c = await cashDay(db, d);
        const h = buildHistory(await historyRows(db, dayStart(d), dayStart(addDays(d, 1))));
        const sv = await daySavings(db, d);
        const bal = await savingsBalance(db, dayStart(addDays(d, 1)));
        const cs = dayCustomers(await dayLedger(db, dayStart(d), dayStart(addDays(d, 1))));
        const sentIds = await daySent(db, d);
        if (!alive) return;
        setReview({
          customers: cs.length,
          check: cs.reduce((n, c) => n + toCheck(c), 0),
          unsent: cs.filter((c) => !allSent(c, sentIds)).length,
        });
        setDay(c);
        setSaved(sv);
        setLeft(bal);
        // cash out only: a খরচ total set by hand in খাতা is not cash
        setOuts(h.filter((i) => !i.voided && i.kind !== 'expense_fix' && matchesFilter(i, 'expense')));
      })();
      return () => {
        alive = false;
        stopSpeaking();
      };
    }, [db, synced, date, reload]),
  );

  const goDay = (n: number) => {
    const next = addDays(date, n);
    if (next > today()) return;
    setDay(null);
    setDate(next);
    void speak(next === today() ? 'আজ' : dayLabel(dayStart(next)));
  };
  const saveSavings = async () => {
    if (ask === null || busy) return;
    setBusy(true);
    try {
      await setDaySavings(db, writer(), date, ask, savingsAt(date));
      syncAfterSave();
      void speak(ask > 0 ? `${label} সঞ্চয় ${formatTaka(ask).replace('৳ ', '')} টাকা রাখা হয়েছে।` : 'সঞ্চয় বাদ দেওয়া হয়েছে।');
      setReload((n) => n + 1);
    } catch (e) {
      void speak('রাখা গেল না।');
      console.warn('savings failed', e);
    } finally {
      setBusy(false);
      setAsk(null);
    }
  };

  /** খরচ and মাল কেনা paid from সঞ্চয় that day. */
  const paidOut = day ? savingsOut(day.flows) : 0;
  const rows = day ? cashRows(day.openingPoisha, day.source, day.flows) : [];
  // the count against the cash at that moment: sales after দিন শেষ are not a gap
  const gap = day?.close && day.closing ? gapOf(day.close.counted_cash_poisha, day.closing.expectedPoisha) : null;
  /** Something was sold, spent … after the count: the next day opens with this, not the counted cash. */
  const nextOpening = day?.close && day.closing && day.closing.nextOpeningPoisha !== day.close.counted_cash_poisha ? day.closing.nextOpeningPoisha : null;
  const readScreen = () => {
    if (!day) return null;
    let s = cashWords(day.openingPoisha, day.source, day.flows);
    if (day.close) s += ` দিন শেষ করা হয়েছে, গুনে পেলাম ${formatTaka(day.close.counted_cash_poisha).replace('৳ ', '')} টাকা।`;
    if (nextOpening !== null) s += ` এর পরে আরও হিসাব হয়েছে, পরের দিন শুরু হবে ${formatTaka(nextOpening).replace('৳ ', '')} টাকা দিয়ে।`;
    if (day.closedOnTwoPhones) s += ' দুইটা ফোন থেকে দিন শেষ করা হয়েছে।';
    return `${s} দোকান বন্ধের আগে বাকির যাচাই ও মেসেজ চাপুন। খরচ বলতে বা নোট গুনে মিলাতে নিচের বোতাম চাপুন।`;
  };
  const go = (to: () => void) => {
    stopSpeaking();
    to();
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="ফিরে যান" onPress={() => nav.back()} style={styles.square}>
          <Icon name="back" size={26} color={colors.ink} strokeWidth={2.2} />
        </Pressable>
        <Txt accessibilityRole="header" size={fontSize.heading} weight="bold" style={styles.flex}>
          {isToday ? 'আজকের ক্যাশ' : 'আগের দিনের ক্যাশ'}
        </Txt>
<ListenButton page name="হিসাব" text={readScreen} style={styles.listen} />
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

      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.card}>
          {rows.map((r, k) => {
            const l = ROW_LOOK[r.key];
            return (
              <Pressable
                key={r.key}
                accessibilityRole="button"
                accessibilityLabel={`${r.label} ${formatTaka(r.poisha)}`}
                onPress={() => void speak(`${r.label} ${formatTaka(r.poisha).replace('৳ ', '')} টাকা।`)}
                style={[styles.hisabRow, k < rows.length - 1 && styles.divider]}
              >
                <View style={[styles.sign, { backgroundColor: r.key === 'opening' ? colors.dark : r.sign > 0 ? colors.sale : colors.baki }]}>
                  <Icon name={r.sign > 0 ? 'plus' : 'minus'} size={20} color={colors.onColor} strokeWidth={3} />
                </View>
                <View style={[styles.tile, { backgroundColor: l.tile }]}>
                  <Icon name={l.icon} size={26} color={l.ink} strokeWidth={1.8} />
                </View>
                <Txt size={fontSize.body} weight="semibold" style={styles.flex}>
                  {r.label}
                </Txt>
                <Txt size={fontSize.button} weight="bold" color={l.ink}>
                  {formatTaka(r.poisha)}
                </Txt>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.expected}>
          <View style={[styles.sign, { backgroundColor: colors.surface }]}>
            <Icon name="equals" size={20} color={colors.dark} strokeWidth={3} />
          </View>
          <Txt size={fontSize.body} weight="semibold" color={colors.onDarkMuted} style={styles.flex}>
            হাতে থাকার কথা
          </Txt>
          <Txt size={fontSize.amount} weight="bold" color={colors.onColor}>
            {day ? formatTaka(day.expectedPoisha) : '…'}
          </Txt>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${savingsCardWords(label, left, saved, paidOut)} বদলাতে চাপুন`}
          onPress={() => {
            void speak(savingsCardWords(label, left, saved, paidOut));
            setPad(true);
          }}
          style={({ pressed }) => [styles.savings, pressed && styles.pressed]}
        >
          <View style={[styles.tile, { backgroundColor: colors.surface }]}>
            <Icon name="wallet" size={26} color={colors.stock} strokeWidth={1.8} />
          </View>
          <View style={styles.flex}>
            <Txt size={fontSize.label} weight="bold" color={colors.stock}>
              মোট সঞ্চয়
            </Txt>
            <Txt wrap size={fontSize.captionLg} weight="medium" color={colors.ink2}>
              {savingsDayLine(label, saved, paidOut)}
            </Txt>
          </View>
          <Txt size={fontSize.button} weight="bold" color={colors.stock}>
            {left < 0 ? `− ${formatTaka(-left)}` : left ? formatTaka(left) : '৳ ০'}
          </Txt>
          <Icon name="edit" size={22} color={colors.stock} strokeWidth={1.8} />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`বাকির যাচাই ও মেসেজ, ${toBnDigits(review.customers)} জন`}
          onPress={() => go(() => nav.push({ pathname: '/day-review', params: { date } }))}
          style={({ pressed }) => [styles.savings, styles.reviewCard, pressed && styles.pressed]}
        >
          <View style={[styles.tile, { backgroundColor: colors.surface }]}>
            <Icon name="chat" size={26} color={colors.bakiInk} strokeWidth={1.8} />
          </View>
          <View style={styles.flex}>
            <Txt size={fontSize.label} weight="bold" color={colors.bakiInk}>
              বাকির যাচাই ও মেসেজ
            </Txt>
            <Txt wrap size={fontSize.captionLg} weight="medium" color={colors.ink2}>
              {review.customers
                ? `${toBnDigits(review.customers)} জন | যাচাই বাকি ${toBnDigits(review.check)}টা | মেসেজ বাকি ${toBnDigits(review.unsent)} জন`
                : 'দোকান বন্ধের আগে: আজ কোনো বাকি বা জমা নেই'}
            </Txt>
          </View>
          <Icon name="forward" size={24} color={colors.bakiInk} strokeWidth={2.4} />
        </Pressable>

        {day?.close && gap && (
          <View style={[styles.closed, gap.kind !== 'ok' && styles.closedGap]}>
            <Icon name="check" size={24} color={gap.kind === 'ok' ? colors.saleDark : colors.bakiInk} strokeWidth={2.6} />
            <Txt wrap size={fontSize.body} weight="bold" color={gap.kind === 'ok' ? colors.saleDark : colors.bakiInk} style={styles.flex}>
              {`দিন শেষ: গুনে পেলাম ${formatTaka(day.close.counted_cash_poisha)} | ${gap.text}` +
                (nextOpening !== null ? `\nএর পরে আরও হিসাব হয়েছে। পরের দিন শুরু: ${formatTaka(nextOpening)}` : '')}
            </Txt>
          </View>
        )}
        {day?.closedOnTwoPhones && (
          <View style={[styles.closed, styles.closedGap]}>
            <Icon name="alert" size={24} color={colors.bakiInk} strokeWidth={2.6} />
            <Txt wrap size={fontSize.body} weight="bold" color={colors.bakiInk} style={styles.flex}>
              দুইটা ফোন থেকে দিন শেষ করা হয়েছে। শেষেরটা দেখানো হচ্ছে।
            </Txt>
          </View>
        )}

        <View style={styles.card}>
          <Txt size={fontSize.body} weight="bold" color={colors.bakiInk} style={styles.cardTitle}>
            {isToday ? 'আজকের খরচ' : `${label} এর খরচ`}
          </Txt>
          {!outs.length && (
            <Txt size={fontSize.body} weight="medium" color={colors.muted} style={styles.cardTitle}>
              এখনো কোনো খরচ নেই।
            </Txt>
          )}
          {outs.map((i) => {
            const line = historyLine(i);
            const what = i.kind === 'purchase' ? `মাল কেনা: ${i.title}` : i.kind === 'owner_withdrawal' ? `মালিক নিল: ${i.title}` : i.title;
            return (
              <Pressable
                key={`${i.table}-${i.id}`}
                accessibilityRole="button"
                accessibilityLabel={`${line.words} শুনুন`}
                onPress={() => void speak(line.words)}
                style={styles.outRow}
              >
                <Txt size={fontSize.body} weight="medium" style={styles.flex}>
                  {(i.kind === 'expense' || i.kind === 'purchase') && i.note ? `${what} | ${i.note}` : what}
                </Txt>
                <Txt size={fontSize.body} weight="bold">
                  {formatTaka(i.amount_poisha)}
                </Txt>
                {i.audio_path ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${what}, রেকর্ড শুনুন`}
                    onPress={() => clip.toggle(i.audio_path)}
                    style={styles.play}
                  >
                    <ClipIcon state={clip.icon(i.audio_path)} size={20} color={colors.sale} />
                  </Pressable>
                ) : (
                  // no clip (typed, Android < 13, or past 30 days): ▶️ hidden, the row keeps its shape
                  <View style={[styles.play, styles.noClip]} />
                )}
              </Pressable>
            );
          })}
        </View>

        <Pressable
          accessibilityRole="button"
          onPress={() => go(() => nav.push({ pathname: '/history', params: { date } }))}
          style={({ pressed }) => [styles.historyLink, pressed && styles.pressed]}
        >
          <Icon name="list" size={26} color={colors.stock} />
          <Txt size={fontSize.label} weight="bold" color={colors.stock} style={styles.flex}>
            {isToday ? 'আজকের খাতা' : `${label} এর খাতা`}
          </Txt>
          <Icon name="forward" size={24} color={colors.stock} strokeWidth={2.4} />
        </Pressable>
      </ScrollView>

      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          onPress={() => go(() => openVoice('expense', isToday ? {} : { date }))}
          style={({ pressed }) => [styles.action, { backgroundColor: colors.baki }, pressed && styles.pressed]}
        >
          <Icon name="mic" size={30} color={colors.onColor} />
          <Txt size={fontSize.bodyLg} weight="bold" color={colors.onColor}>
            খরচ বলুন
          </Txt>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => go(() => nav.push('/cash-count'))}
          style={({ pressed }) => [styles.action, { backgroundColor: colors.sale }, pressed && styles.pressed]}
        >
          <Icon name="check" size={30} color={colors.onColor} strokeWidth={2.4} />
          <Txt size={fontSize.bodyLg} weight="bold" color={colors.onColor}>
            গুনে মিলান
          </Txt>
        </Pressable>
      </View>
      <NumberPadSheet
        visible={pad}
        title={`${label} সঞ্চয় কত টাকা?`}
        prefix="৳"
        initial={saved ? Math.round(saved / 100) : null}
        onDone={(taka) => {
          setPad(false);
          const p = Math.round((taka ?? 0) * 100);
          if (p === saved) return void speak(savingsWords(label, saved));
          setAsk(p);
        }}
        onClose={() => setPad(false)}
      />
      <ConfirmSheet visible={ask !== null} text={ask !== null ? savingsAsk(label, ask) : ''} busy={busy} onYes={() => void saveSavings()} onNo={() => setAsk(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.screen, paddingTop: spacing.screenTop, paddingBottom: 18, gap: spacing.md },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  square: { width: size.iconButton, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  listen: { width: size.iconButton, height: size.iconButton, borderRadius: radius.pill, backgroundColor: colors.dark, alignItems: 'center', justifyContent: 'center' },
  body: { gap: spacing.md, paddingBottom: spacing.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.section, paddingVertical: 6, paddingHorizontal: spacing.lg },
  cardTitle: { paddingTop: spacing.xs, paddingBottom: 4 },
  hisabRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, minHeight: size.iconButton },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.dividerSoft },
  sign: { width: 36, height: 36, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  tile: { width: 44, height: 44, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  expected: {
    backgroundColor: colors.dark,
    borderRadius: radius.section,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.screen,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  savings: {
    backgroundColor: colors.stockTint,
    borderRadius: radius.section,
    padding: spacing.md,
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  dayButton: { width: 64, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  dayLabel: { flex: 1, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  closed: { backgroundColor: colors.saleTint, borderRadius: radius.card, padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  closedGap: { backgroundColor: colors.bakiTint },
  outRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: size.iconButton },
  play: { width: size.iconButton, height: size.iconButton, borderRadius: radius.pill, backgroundColor: colors.saleTint, alignItems: 'center', justifyContent: 'center' },
  reviewCard: { backgroundColor: colors.bakiTint },
  historyLink: {
    height: 64,
    borderRadius: radius.button,
    backgroundColor: colors.stockTint,
    paddingHorizontal: spacing.screen,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  actions: { flexDirection: 'row', gap: spacing.sm },
  action: { flex: 1, height: size.bigAction, borderRadius: radius.button, alignItems: 'center', justifyContent: 'center', gap: 2 },
  disabled: { opacity: 0.35 },
  noClip: { opacity: 0 },
  pressed: { opacity: 0.85 },
});
