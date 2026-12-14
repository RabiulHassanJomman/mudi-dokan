import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';

import { ConfirmSheet } from './ConfirmSheet';
import { Icon, type IconName } from './Icon';
import { NumberPadSheet } from './NumberPadSheet';
import { Txt } from './Txt';
import { daySavings, saveDayFix, setDaySavings } from '../db/repo';
import { writer } from '../device';
import { dayStart, savingsAt } from '../domain/cash';
import { dayFixAt, dayFixDraft, dayFixReadback, dayFixRows, dayFixSame, dayFixSaved, dayFixTitle, type DayFixRow, type DayTotalKey } from '../domain/dayFix';
import type { DaySummary } from '../domain/history';
import { dayLabel, formatNumber, formatTaka } from '../lib/bn';
import { speak, stopSpeaking } from '../lib/speak';
import { syncAfterSave } from '../sync/app';
import { colors, fontSize, radius, size, spacing } from '../theme/tokens';

/** Each total's colour and picture, as on the খাতা summary tiles. */
const LOOK: Readonly<Record<DayTotalKey, { icon: IconName; tint: string; ink: string }>> = {
  sales: { icon: 'cart', tint: colors.saleTint, ink: colors.saleDark },
  baki: { icon: 'book', tint: colors.bakiTint, ink: colors.bakiInk },
  joma: { icon: 'cash', tint: colors.saleTint, ink: colors.saleDark },
  expense: { icon: 'up', tint: colors.neutralTint, ink: colors.ink },
  savings: { icon: 'wallet', tint: colors.stockTint, ink: colors.stock },
};

const HINT = 'যে টাকাটা ভুল বা বাকি আছে, সেটায় চাপুন।';

type Step =
  | { kind: 'list' }
  | { kind: 'pad'; row: DayFixRow }
  | { kind: 'ask'; target: DayTotalKey; fromPoisha: number; toPoisha: number };

/**
 * খাতা › মোট হিসাব ঠিক করুন: the day's four totals (বিক্রি, বাকি দিল, জমা পেল, খরচ) and its
 * সঞ্চয় → tap one → big number pad → হ্যাঁ / না → a total_fixes row for that day, or for সঞ্চয়
 * the day's savings row (as ক্যাশ › সঞ্চয়; domain/dayFix).
 * Nothing is saved without হ্যাঁ. Render `sheets` once on the screen.
 */
export function useDayTotalsFix(onSaved: () => void) {
  const db = useSQLiteContext();
  const [day, setDay] = useState<{ date: string; label: string; sum: DaySummary; savings: number } | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [saving, setSaving] = useState(false);

  const rows = day ? dayFixRows(day.sum, day.savings) : [];
  const listWords = () =>
    day
      ? `${day.label}: মোট হিসাব ঠিক করুন। ${rows.map((r) => `${r.label} ${formatNumber(Math.round(r.poisha / 100))} টাকা`).join('। ')}। ${HINT}`
      : '';

  const start = async (date: string, sum: DaySummary) => {
    const label = dayLabel(dayStart(date));
    const savings = await daySavings(db, date);
    setDay({ date, label, sum, savings });
    setStep({ kind: 'list' });
    void speak(`${label}: মোট হিসাব ঠিক করুন। ${HINT}`);
  };

  const close = () => {
    stopSpeaking();
    setStep(null);
  };

  const pick = (row: DayFixRow) => {
    if (!day) return;
    setStep({ kind: 'pad', row });
    void speak(`${dayFixTitle(row.target, day.label)} নতুন টাকা লিখে ঠিক আছে চাপুন।`);
  };

  const typed = (taka: number | null) => {
    if (!day || step?.kind !== 'pad') return;
    const { row } = step;
    const d = dayFixDraft(row.target, row.poisha, taka === null ? null : taka * 100);
    if (!d) {
      // back to the four totals
      setStep({ kind: 'list' });
      if (taka !== null) void speak(dayFixSame(row.target));
      return;
    }
    setStep({ kind: 'ask', target: d.target, fromPoisha: d.fromPoisha, toPoisha: d.toPoisha });
  };

  const save = async () => {
    if (!day || step?.kind !== 'ask' || saving) return;
    setSaving(true);
    try {
      if (step.target === 'savings') await setDaySavings(db, writer(), day.date, step.toPoisha, savingsAt(day.date));
      else await saveDayFix(db, writer(), step.target, step.fromPoisha, step.toPoisha, dayFixAt(day.date));
      syncAfterSave();
      void speak(dayFixSaved(step.target, day.label, step.toPoisha));
      onSaved();
    } finally {
      setSaving(false);
      setStep(null);
    }
  };

  const sheets = (
    <>
      <Modal visible={step?.kind === 'list'} transparent animationType="slide" onRequestClose={close}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.top}>
              <View style={styles.flex}>
                <Txt size={fontSize.caption} weight="medium" color={colors.muted}>
                  {day?.label ?? ''}
                </Txt>
                <Txt accessibilityRole="header" size={fontSize.label} weight="bold">
                  মোট হিসাব ঠিক করুন
                </Txt>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="শুনুন" onPress={() => void speak(listWords())} style={styles.listen}>
                <Icon name="speaker" size={24} color={colors.onColor} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="বন্ধ" onPress={close} style={styles.close}>
                <Icon name="close" size={26} color={colors.ink} strokeWidth={2.4} />
              </Pressable>
            </View>
            <Txt size={fontSize.body} weight="medium" color={colors.ink2}>
              {HINT}
            </Txt>
            {rows.map((r) => {
              const l = LOOK[r.target];
              return (
                <Pressable
                  key={r.target}
                  accessibilityRole="button"
                  accessibilityLabel={`${r.label} ${formatTaka(r.poisha)}, ঠিক করুন`}
                  onPress={() => pick(r)}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                >
                  <View style={[styles.tile, { backgroundColor: l.tint }]}>
                    <Icon name={l.icon} size={28} color={l.ink} strokeWidth={1.8} />
                  </View>
                  <View style={styles.flex}>
                    <Txt size={fontSize.body} weight="medium" color={colors.ink2}>
                      {r.label}
                    </Txt>
                    <Txt size={fontSize.listAmount} weight="bold" color={l.ink}>
                      {formatTaka(r.poisha)}
                    </Txt>
                  </View>
                  <View style={[styles.pen, { backgroundColor: l.tint }]}>
                    <Icon name="edit" size={22} color={l.ink} strokeWidth={2} />
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      </Modal>
      <NumberPadSheet
        visible={step?.kind === 'pad'}
        title={step?.kind === 'pad' && day ? dayFixTitle(step.row.target, day.label) : ''}
        prefix="৳"
        initial={step?.kind === 'pad' ? Math.round(step.row.poisha / 100) : null}
        onDone={typed}
        onClose={() => setStep({ kind: 'list' })}
      />
      <ConfirmSheet
        visible={step?.kind === 'ask'}
        text={step?.kind === 'ask' && day ? dayFixReadback(step.target, day.label, step.fromPoisha, step.toPoisha) : ''}
        busy={saving}
        onYes={() => void save()}
        onNo={() => setStep({ kind: 'list' })}
      />
    </>
  );

  return { start, sheets };
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(24,32,28,0.55)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.hero,
    borderTopRightRadius: radius.hero,
    padding: spacing.screen,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  flex: { flex: 1 },
  listen: { width: size.iconButton, height: size.iconButton, borderRadius: radius.pill, backgroundColor: colors.dark, alignItems: 'center', justifyContent: 'center' },
  close: { width: size.iconButton, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  row: {
    minHeight: 76,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  tile: { width: size.iconButton, height: size.iconButton, borderRadius: radius.icon, alignItems: 'center', justifyContent: 'center' },
  pen: { width: size.iconButton, height: size.iconButton, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.85 },
});
