import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { ConfirmSheet } from '../components/ConfirmSheet';
import { Icon } from '../components/Icon';
import { ListenButton } from '../components/ListenButton';
import { Txt } from '../components/Txt';
import { deviceEvents } from '../db/devices';
import { getCustomer, getSetup, reviewGoodsSplit, splitsToReview, type SplitToReview } from '../db/repo';
import { getDevice, writer } from '../device';
import { adminIds } from '../domain/devices';
import { splitItems, splitLine, splitWarning, splitWords } from '../domain/goodsSplit';
import { goodsText, waNumber } from '../domain/reminder';
import { openWhatsapp } from '../lib/whatsapp';
import { dayLabel, formatNumber, formatTaka, toBnDigits } from '../lib/bn';
import { nav } from '../lib/nav';
import { speak, stopSpeaking } from '../lib/speak';
import { dataChanged, syncAfterSave, useDataVersion } from '../sync/app';
import { colors, fontSize, radius, size, spacing } from '../theme/tokens';

const DANGER_INK = '#B3261E';
const DANGER_TINT = '#FBE9E7';

const cardWords = (r: SplitToReview) => {
  const items = splitItems(r.items_json) ?? [];
  const warn = splitWarning(items, r.amount_poisha);
  return `${r.customer}, ${formatNumber(r.amount_poisha / 100)} টাকা বাকি। জেমিনি বলছে: ${splitWords(items)}।${warn ? ` খেয়াল করুন: ${warn}।` : ''}`;
};

/**
 * যাচাই (v22): Gemini's product lists for বাকি, waiting for an admin. ✅ = the customer's
 * হিসাব shows the products; ❌ = the বাকি keeps the text the app wrote. Only admins act;
 * the বাকি amount and stock never change.
 */
export default function ReviewScreen() {
  const db = useSQLiteContext();
  const version = useDataVersion();
  const [rows, setRows] = useState<SplitToReview[]>([]);
  const [admin, setAdmin] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  /** After ✅ for a customer with a number: "WhatsApp এ জিনিসের হিসাব পাঠাবো?" */
  const [tell, setTell] = useState<{ name: string; phone: string; text: string } | null>(null);

  /** The approved list, as the customer will read it; only when they have a usable number. */
  const offerTell = async (r: SplitToReview) => {
    try {
      const c = await getCustomer(db, r.customer_id);
      const items = splitItems(r.items_json);
      if (!c?.phone || !waNumber(c.phone) || !items) return;
      const { shopName } = await getSetup(db, getDevice().id);
      setTell({ name: c.name, phone: c.phone, text: goodsText(dayLabel(r.at), r.amount_poisha, items.map(splitLine), c.balance_poisha, shopName) });
    } catch (e) {
      console.warn('offerTell failed', e);
    }
  };

  const answerTell = async (yes: boolean) => {
    const t = tell;
    setTell(null);
    if (yes && t && !(await openWhatsapp(t.phone, t.text))) void speak('এই ফোনে হোয়াটসঅ্যাপ পাওয়া গেল না।');
  };

  const load = useCallback(async () => {
    setAdmin(adminIds(await deviceEvents(db)).has(getDevice().id));
    setRows(await splitsToReview(db));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      void load();
      return () => stopSpeaking();
    }, [load, version]),
  );

  const decide = async (r: SplitToReview, review: 'ok' | 'no') => {
    if (busy) return;
    setBusy(r.id);
    try {
      // checked again: sync may have taken admin away or another admin may have reviewed it
      if (!adminIds(await deviceEvents(db)).has(getDevice().id)) throw new Error('not admin');
      const done = await reviewGoodsSplit(db, writer(), r.id, review);
      void speak(done ? (review === 'ok' ? `ঠিক আছে। ${r.customer}ের হিসাবে জিনিসগুলো দেখাবে।` : 'বাতিল। লেখাটা যেমন ছিল তেমন থাকবে।') : 'এটা আগেই দেখা হয়েছে।');
      dataChanged();
      void syncAfterSave();
      if (done && review === 'ok') await offerTell(r);
    } catch (e) {
      console.warn('split review failed', e);
      void speak('করা গেল না। আবার দেখুন।');
    } finally {
      setBusy(null);
      await load();
    }
  };

  const readScreen = () =>
    !admin
      ? 'শুধু অ্যাডমিন যাচাই করতে পারেন।'
      : rows.length === 0
        ? 'যাচাই করার কিছু নেই।'
        : `${toBnDigits(rows.length)}টা বাকির জিনিস যাচাই বাকি। ${cardWords(rows[0]!)}`;

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="ফিরে যান" onPress={() => nav.back()} style={styles.back}>
          <Icon name="back" size={26} color={colors.ink} strokeWidth={2.2} />
        </Pressable>
        <Txt accessibilityRole="header" size={fontSize.headingLg} weight="bold" style={styles.flex}>
          যাচাই
        </Txt>
        <ListenButton page text={readScreen} style={styles.listen} />
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        <Txt wrap size={fontSize.captionLg} weight="semibold" color={colors.muted} style={styles.hint}>
          বাকির জিনিসগুলো জেমিনি আলাদা করেছে। ঠিক থাকলে ✅, ভুল হলে ❌। টাকা আর মাল বদলাবে না।
        </Txt>
        {!admin && (
          <View style={[styles.note, { backgroundColor: colors.bakiTint }]}>
            <Txt wrap size={fontSize.body} weight="semibold" color={colors.bakiInk}>
              শুধু অ্যাডমিন যাচাই করতে পারেন।
            </Txt>
          </View>
        )}
        {rows.length === 0 && (
          <View style={styles.card}>
            <Txt wrap size={fontSize.body} weight="semibold" color={colors.ink2}>
              যাচাই করার কিছু নেই।
            </Txt>
          </View>
        )}
        {rows.map((r) => {
          const items = splitItems(r.items_json) ?? [];
          const warn = splitWarning(items, r.amount_poisha);
          return (
            <View key={r.id} style={styles.card}>
              <Pressable accessibilityRole="button" accessibilityLabel={cardWords(r)} onPress={() => void speak(cardWords(r))} style={styles.cardHead}>
                <View style={styles.flex}>
                  <Txt wrap size={fontSize.label} weight="bold">
                    {r.customer}
                  </Txt>
                  <Txt size={fontSize.captionLg} weight="semibold" color={colors.muted}>
                    {dayLabel(r.at)}
                  </Txt>
                </View>
                <Txt size={fontSize.listAmount} weight="bold" color={colors.bakiInk}>
                  {formatTaka(r.amount_poisha)}
                </Txt>
              </Pressable>
              <Txt wrap size={fontSize.captionLg} weight="semibold" color={colors.muted}>
                অ্যাপ লিখেছে: {r.goods}
              </Txt>
              {r.said && r.said !== r.goods && (
                <Txt wrap size={fontSize.captionLg} weight="medium" color={colors.muted}>
                  বলেছিল: “{r.said}”
                </Txt>
              )}
              <View style={styles.items}>
                {items.map((i, n) => (
                  <Txt key={n} wrap size={fontSize.body} weight="semibold">
                    {splitLine(i)}
                  </Txt>
                ))}
              </View>
              {warn && (
                <View style={[styles.warn, { backgroundColor: DANGER_TINT }]}>
                  <Icon name="alert" size={22} color={DANGER_INK} />
                  <Txt wrap size={fontSize.body} weight="bold" color={DANGER_INK} style={styles.flex}>
                    {warn}
                  </Txt>
                </View>
              )}
              {admin && (
                <View style={styles.actions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="ঠিক আছে"
                    disabled={!!busy}
                    onPress={() => void decide(r, 'ok')}
                    style={({ pressed }) => [styles.action, { backgroundColor: colors.sale }, pressed && styles.pressed, busy && styles.disabled]}
                  >
                    <Icon name="check" size={26} color={colors.onColor} />
                    <Txt size={fontSize.label} weight="bold" color={colors.onColor}>
                      ঠিক আছে
                    </Txt>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="বাতিল"
                    disabled={!!busy}
                    onPress={() => void decide(r, 'no')}
                    style={({ pressed }) => [styles.action, { backgroundColor: DANGER_TINT }, pressed && styles.pressed, busy && styles.disabled]}
                  >
                    <Icon name="close" size={26} color={DANGER_INK} />
                    <Txt size={fontSize.label} weight="bold" color={DANGER_INK}>
                      বাতিল
                    </Txt>
                  </Pressable>
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>
      <ConfirmSheet
        visible={tell !== null}
        text={tell ? `${tell.name}কে হোয়াটসঅ্যাপে জিনিসের হিসাব পাঠাবো? ঠিক আছে?` : ''}
        onYes={() => void answerTell(true)}
        onNo={() => void answerTell(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.screen, gap: spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xl },
  flex: { flex: 1 },
  back: { width: size.iconButton, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  listen: { width: size.iconButton, height: size.iconButton, borderRadius: radius.pill, backgroundColor: colors.dark, alignItems: 'center', justifyContent: 'center' },
  body: { gap: spacing.md, paddingBottom: spacing.xl },
  hint: { paddingHorizontal: spacing.xs },
  note: { borderRadius: radius.card, padding: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg, gap: spacing.sm },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52 },
  items: { gap: spacing.xs, paddingVertical: spacing.xs, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.divider },
  warn: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radius.icon, padding: spacing.md },
  actions: { flexDirection: 'row', gap: spacing.sm },
  action: { flex: 1, minHeight: 60, borderRadius: radius.icon, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.5 },
});
