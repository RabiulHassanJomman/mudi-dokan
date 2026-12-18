import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { Avatar } from '../components/Avatar';
import { ClipIcon } from '../components/ClipIcon';
import { Icon } from '../components/Icon';
import { ListenButton } from '../components/ListenButton';
import { Txt } from '../components/Txt';
import { dayLedger, daySent, getCustomer, getSetup, markDaySent, setGoodsList } from '../db/repo';
import { getDevice, writer } from '../device';
import { addDays, dayStart, today } from '../domain/cash';
import {
  allSent,
  dayCustomers,
  dayText,
  inputToItem,
  itemToInput,
  needsCheck,
  rowItems,
  toCheck,
  UNIT_CHOICES,
  type DayCustomer,
  type DayLedgerRow,
  type ItemInput,
} from '../domain/dayReview';
import { splitLine, splitWarning, splitWords } from '../domain/goodsSplit';
import { waNumber } from '../domain/reminder';
import { clock12, dayLabel, formatNumber, formatTaka, toBnDigits } from '../lib/bn';
import { nav } from '../lib/nav';
import { speak, stopSpeaking } from '../lib/speak';
import { useClipPlayer, type ClipPlayer } from '../lib/useClipPlayer';
import { openWhatsapp } from '../lib/whatsapp';
import { dataChanged, syncAfterSave, useDataVersion } from '../sync/app';
import { colors, fonts, fontSize, radius, size, spacing } from '../theme/tokens';

const WA_GREEN = '#1F8F4E';
const BLANK: ItemInput = { product: '', quantity: '', unit: null, total: '' };
const PROBLEM: Record<'name' | 'quantity' | 'total', string> = {
  name: 'জিনিসের নাম লিখুন।',
  quantity: 'পরিমাণ সংখ্যায় লিখুন।',
  total: 'দাম সংখ্যায় লিখুন।',
};

/**
 * দিনের বাকি যাচাই (আজকের ক্যাশ › বাকির যাচাই ও মেসেজ): each customer who took বাকি or paid জমা
 * that day. Tap one → check each বাকি's products (✅ / ✏️ / লেখাই থাক) → the WhatsApp message
 * with every entry and its time → "WhatsApp এ পাঠান" (the shopkeeper taps Send in WhatsApp).
 * Any phone can do it; the "sent" mark is kept on this phone.
 */
export default function DayReviewScreen() {
  const db = useSQLiteContext();
  const synced = useDataVersion();
  const params = useLocalSearchParams<{ date?: string }>();
  const date = params.date && params.date < today() ? params.date : today();
  const label = date === today() ? 'আজ' : dayLabel(dayStart(date));
  const dayWord = date === today() ? 'আজকের' : `${label} এর`;

  const [customers, setCustomers] = useState<DayCustomer[] | null>(null);
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [shop, setShop] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  /** ✏️ on one বাকি: its product boxes. */
  const [edit, setEdit] = useState<{ id: string; rows: ItemInput[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const clip = useClipPlayer();

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void (async () => {
        const rows = await dayLedger(db, dayStart(date), dayStart(addDays(date, 1)));
        const cs = dayCustomers(rows);
        const bal: Record<string, number> = {};
        for (const c of cs) bal[c.id] = (await getCustomer(db, c.id))?.balance_poisha ?? 0;
        const s = await daySent(db, date);
        const { shopName } = await getSetup(db, getDevice().id);
        if (!alive) return;
        setCustomers(cs);
        setBalances(bal);
        setSent(s);
        setShop(shopName);
      })();
      return () => {
        alive = false;
        stopSpeaking();
      };
    }, [db, date, synced, reload]),
  );

  // Android back on a customer: ✏️ closes first, then back to the day's list (not out of the screen)
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (edit) setEdit(null);
      else setOpen(null);
      return true;
    });
    return () => sub.remove();
  }, [open, edit]);

  const list = customers ?? [];
  const c = open ? (list.find((x) => x.id === open) ?? null) : null;
  const refresh = () => setReload((n) => n + 1);

  const saveList = async (r: DayLedgerRow, items: ReturnType<typeof rowItems>, words: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await setGoodsList(db, writer(), r.id, items);
      dataChanged();
      syncAfterSave();
      void speak(words);
      setEdit(null);
      refresh();
    } catch (e) {
      console.warn('day review save failed', e);
      void speak('রাখা গেল না।');
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = (r: DayLedgerRow) => {
    if (!edit) return;
    const before = rowItems(r) ?? [];
    const out = [];
    for (const [i, v] of edit.rows.entries()) {
      if (!v.product.trim() && !v.quantity.trim() && !v.total.trim()) continue;
      const item = inputToItem(v, before[i]);
      if (typeof item === 'string') return void speak(`${toBnDigits(i + 1)} নম্বর জিনিস: ${PROBLEM[item]}`);
      out.push(item);
    }
    if (!out.length) return void speak('অন্তত একটা জিনিস লিখুন, না হলে লেখাই থাক চাপুন।');
    void saveList(r, out, 'ঠিক করা হয়েছে।');
  };

  const send = async (cu: DayCustomer) => {
    if (!cu.phone || !waNumber(cu.phone)) return;
    const text = dayText(cu.entries, balances[cu.id] ?? 0, dayWord, shop);
    if (!(await openWhatsapp(cu.phone, text))) return void speak('এই ফোনে হোয়াটসঅ্যাপ পাওয়া গেল না।');
    await markDaySent(db, date, cu.entries.map((e) => e.id));
    setOpen(null);
    refresh();
  };

  const readScreen = () => {
    if (!customers) return null;
    if (c) {
      const n = toCheck(c);
      const play = c.entries.some((e) => e.audio_path) ? ' সবুজ প্লে বোতাম চাপলে যা বলেছিলেন তা শুনবেন।' : '';
      return `${c.name}। ${n ? `${toBnDigits(n)}টা বাকির জিনিস যাচাই বাকি। প্রতিটার নিচে ঠিক আছে, ঠিক করুন বা লেখাই থাক চাপুন।` : 'সব যাচাই হয়েছে। নিচে মেসেজ দেখে হোয়াটসঅ্যাপে পাঠান।'}${play}`;
    }
    if (!list.length) return `${label} কোনো বাকি বা জমা নেই।`;
    const left = list.filter((x) => !allSent(x, sent)).length;
    return `${label} ${toBnDigits(list.length)} জন বাকি বা জমা করেছেন। ${toBnDigits(left)} জনকে মেসেজ পাঠানো বাকি। নামে চাপুন।`;
  };

  // ── one customer ──────────────────────────────────────────────
  if (c) {
    const n = toCheck(c);
    const hasPhone = !!c.phone && !!waNumber(c.phone);
    const text = dayText(c.entries, balances[c.id] ?? 0, dayWord, shop);
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.top}>
          <Pressable accessibilityRole="button" accessibilityLabel="ফিরে যান" onPress={() => (setEdit(null), setOpen(null))} style={styles.square}>
            <Icon name="back" size={26} color={colors.ink} strokeWidth={2.2} />
          </Pressable>
          <Txt accessibilityRole="header" wrap size={fontSize.heading} weight="bold" style={styles.flex}>
            {c.name}
          </Txt>
          <ListenButton page text={readScreen} style={styles.listen} />
        </View>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {c.entries.map((r) => (
            <EntryCard
              key={r.id}
              r={r}
              clip={clip}
              edit={edit?.id === r.id ? edit.rows : null}
              busy={busy}
              onEdit={() => {
                setEdit({ id: r.id, rows: (rowItems(r) ?? []).map(itemToInput).concat(rowItems(r) ? [] : [BLANK]) });
                void speak(EDIT_HELP);
              }}
              onRows={(rows) => setEdit({ id: r.id, rows })}
              onCancel={() => setEdit(null)}
              onSaveEdit={() => saveEdit(r)}
              onOk={() => void saveList(r, rowItems(r), 'ঠিক আছে।')}
              onKeep={() => void saveList(r, null, 'লেখা যেমন ছিল তেমন থাকবে।')}
            />
          ))}

          {n > 0 ? (
            <View style={styles.notice}>
              <Icon name="alert" size={24} color={colors.bakiInk} strokeWidth={2.6} />
              <Txt wrap size={fontSize.body} weight="bold" color={colors.bakiInk} style={styles.flex}>
                আগে {toBnDigits(n)}টা বাকির জিনিস যাচাই করুন, তারপর মেসেজ পাঠানো যাবে।
              </Txt>
            </View>
          ) : (
            <View style={styles.card}>
              <Txt size={fontSize.label} weight="bold">
                মেসেজ
              </Txt>
              <View style={styles.bubble}>
                <Txt wrap size={fontSize.body} weight="medium">
                  {text}
                </Txt>
              </View>
              {hasPhone ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${c.name} কে হোয়াটসঅ্যাপে পাঠান`}
                  onPress={() => void send(c)}
                  style={({ pressed }) => [styles.wa, pressed && styles.pressed]}
                >
                  <Icon name="chat" size={30} color={colors.onColor} />
                  <Txt size={fontSize.button} weight="bold" color={colors.onColor}>
                    WhatsApp এ পাঠান
                  </Txt>
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => nav.push({ pathname: '/customer/[id]', params: { id: c.id } })}
                  style={({ pressed }) => [styles.plain, pressed && styles.pressed]}
                >
                  <Icon name="phone" size={24} color={colors.bakiInk} />
                  <Txt wrap size={fontSize.label} weight="bold" color={colors.bakiInk} style={styles.flex}>
                    নম্বর নেই: চাপুন, নম্বর দিন
                  </Txt>
                </Pressable>
              )}
              {allSent(c, sent) && (
                <Txt size={fontSize.body} weight="bold" color={colors.saleDark}>
                  ✓ পাঠানো হয়েছে
                </Txt>
              )}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── the day's customers ───────────────────────────────────────
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="ফিরে যান" onPress={() => nav.back()} style={styles.square}>
          <Icon name="back" size={26} color={colors.ink} strokeWidth={2.2} />
        </Pressable>
        <Txt accessibilityRole="header" wrap size={fontSize.heading} weight="bold" style={styles.flex}>
          {`${label} বাকির যাচাই`}
        </Txt>
        <ListenButton page text={readScreen} style={styles.listen} />
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        {customers && !list.length && (
          <Txt wrap size={fontSize.body} weight="medium" color={colors.muted} style={styles.center}>
            {label} কোনো বাকি বা জমা নেই।
          </Txt>
        )}
        {list.map((cu) => {
          const n = toCheck(cu);
          const done = allSent(cu, sent);
          const hasPhone = !!cu.phone && !!waNumber(cu.phone);
          const status = n ? `যাচাই বাকি: ${toBnDigits(n)}টা` : done ? '✓ পাঠানো হয়েছে' : hasPhone ? 'পাঠানোর জন্য তৈরি' : 'নম্বর নেই';
          return (
            <Pressable
              key={cu.id}
              accessibilityRole="button"
              accessibilityLabel={`${cu.name}, ${status}`}
              onPress={() => {
                void speak(`${cu.name}। ${status}`);
                setOpen(cu.id);
              }}
              style={({ pressed }) => [styles.row, done && styles.rowDone, pressed && styles.pressed]}
            >
              <Avatar name={cu.name} />
              <View style={styles.flex}>
                <Txt wrap size={21} weight="bold">
                  {cu.name}
                </Txt>
                <Txt wrap size={fontSize.captionLg} weight="semibold" color={colors.muted}>
                  {cu.entries.map((e) => `${e.kind === 'baki' ? 'বাকি' : 'জমা'} ${clock12(e.at)}`).join(' · ')}
                </Txt>
                <Txt size={fontSize.body} weight="bold" color={n ? colors.bakiInk : done ? colors.saleDark : colors.ink2}>
                  {status}
                </Txt>
              </View>
              <Icon name="forward" size={24} color={colors.ink} />
            </Pressable>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

interface CardProps {
  r: DayLedgerRow;
  clip: ClipPlayer;
  edit: ItemInput[] | null;
  busy: boolean;
  onEdit: () => void;
  onRows: (rows: ItemInput[]) => void;
  onCancel: () => void;
  onSaveEdit: () => void;
  onOk: () => void;
  onKeep: () => void;
}

/** One বাকি / জমা: time, amount, and for a বাকি with goods its products and the check buttons. */
const EDIT_HELP =
  'প্রতিটা জিনিসের নাম, পরিমাণ আর মোট দাম লিখুন, তারপর একক বেছে নিন। ভুল জিনিস পাশের লাল ক্রস চেপে বাদ দিন। শেষে রাখুন চাপুন।';

function EntryCard({ r, clip, edit, busy, onEdit, onRows, onCancel, onSaveEdit, onOk, onKeep }: CardProps) {
  const isBaki = r.kind === 'baki';
  const items = rowItems(r);
  const goods = isBaki && !r.products && !!r.note?.trim();
  const pending = needsCheck(r);
  const warn = items ? splitWarning(items, r.amount_poisha) : null;
  const head = `${isBaki ? 'বাকি' : 'জমা'} · ${clock12(r.at)}`;
  const words =
    `${head}, ${formatNumber(r.amount_poisha / 100)} টাকা। ` +
    (items ? `জেমিনি বলছে: ${splitWords(items)}।` : r.products ? r.products : goods ? `লেখা: ${r.note}` : '');

  return (
    <View style={[styles.card, pending && styles.cardPending]}>
      <View style={styles.cardHeadRow}>
        <Pressable accessibilityRole="button" accessibilityLabel={words} onPress={() => void speak(words)} style={[styles.cardHead, styles.flex]}>
          <Txt size={fontSize.label} weight="bold" color={isBaki ? colors.bakiInk : colors.saleDark} style={styles.flex}>
            {head}
          </Txt>
          <Txt size={fontSize.label} weight="bold">
            {formatTaka(r.amount_poisha)}
          </Txt>
        </Pressable>
        {r.audio_path && (
          // the shopkeeper's own words, to check Gemini's list against
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${head}, রেকর্ড শুনুন`}
            onPress={() => clip.toggle(r.audio_path)}
            style={({ pressed }) => [styles.play, pressed && styles.pressed]}
          >
            <ClipIcon state={clip.icon(r.audio_path)} size={24} color={colors.sale} />
          </Pressable>
        )}
      </View>

      {r.products && (
        <Txt wrap size={fontSize.body} weight="medium">
          {r.products}
        </Txt>
      )}

      {goods && !edit && (
        <>
          {items && r.review !== 'no' ? (
            items.map((i, k) => (
              <Txt key={k} wrap size={fontSize.body} weight="semibold">
                {`• ${splitLine(i)}`}
              </Txt>
            ))
          ) : (
            <Txt wrap size={fontSize.body} weight="medium" color={colors.ink2}>
              {`লেখা: ${r.note}`}
            </Txt>
          )}
          {pending && !items && (
            <Txt wrap size={fontSize.captionLg} weight="semibold" color={colors.muted}>
              জেমিনি এখনো জিনিস আলাদা করেনি। ঠিক করুন চেপে নিজে লিখতে পারেন।
            </Txt>
          )}
          {warn && r.review !== 'no' && (
            <Txt wrap size={fontSize.captionLg} weight="bold" color={colors.bakiInk}>
              {`খেয়াল করুন: ${warn}`}
            </Txt>
          )}
          <View style={styles.buttons}>
            {pending && items && (
              <Pressable accessibilityRole="button" disabled={busy} onPress={onOk} style={({ pressed }) => [styles.ok, pressed && styles.pressed]}>
                <Icon name="check" size={24} color={colors.onColor} strokeWidth={2.6} />
                <Txt size={fontSize.label} weight="bold" color={colors.onColor}>
                  ঠিক আছে
                </Txt>
              </Pressable>
            )}
            <Pressable accessibilityRole="button" disabled={busy} onPress={onEdit} style={({ pressed }) => [styles.btn, pressed && styles.pressed]}>
              <Icon name="edit" size={22} color={colors.ink} strokeWidth={1.8} />
              <Txt size={fontSize.label} weight="bold">
                ঠিক করুন
              </Txt>
            </Pressable>
            {pending && (
              <Pressable accessibilityRole="button" disabled={busy} onPress={onKeep} style={({ pressed }) => [styles.btn, pressed && styles.pressed]}>
                <Txt size={fontSize.label} weight="bold">
                  লেখাই থাক
                </Txt>
              </Pressable>
            )}
          </View>
        </>
      )}

      {goods && edit && (
        <>
          <Txt wrap size={fontSize.captionLg} weight="semibold" color={colors.muted}>
            {`লেখা: ${r.note}`}
          </Txt>
          <Pressable accessibilityRole="button" onPress={() => void speak(EDIT_HELP)} style={styles.help}>
            <Icon name="speaker" size={22} color={colors.ink} />
            <Txt wrap size={fontSize.captionLg} weight="semibold" style={styles.flex}>
              {EDIT_HELP}
            </Txt>
          </Pressable>
          {edit.map((v, k) => {
            const set = (p: Partial<ItemInput>) => onRows(edit.map((x, j) => (j === k ? { ...x, ...p } : x)));
            return (
              <View key={k} style={styles.editRow}>
                <Txt size={fontSize.label} weight="bold">
                  {`জিনিস ${toBnDigits(k + 1)}`}
                </Txt>
                <View style={styles.line}>
                  <View style={styles.field}>
                    <Txt size={fontSize.captionLg} weight="semibold" color={colors.ink2}>
                      জিনিসের নাম
                    </Txt>
                    <TextInput
                      value={v.product}
                      onChangeText={(t) => set({ product: t })}
                      accessibilityLabel="জিনিসের নাম"
                      placeholder="যেমন: চাল"
                      placeholderTextColor={colors.muted}
                      style={styles.input}
                    />
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="এই জিনিস বাদ দিন"
                    onPress={() => onRows(edit.filter((_, j) => j !== k))}
                    style={styles.remove}
                  >
                    <Icon name="close" size={22} color={colors.bakiInk} strokeWidth={2.4} />
                  </Pressable>
                </View>
                <View style={styles.line}>
                  <View style={[styles.field, styles.small]}>
                    <Txt size={fontSize.captionLg} weight="semibold" color={colors.ink2}>
                      পরিমাণ
                    </Txt>
                    <TextInput
                      value={v.quantity}
                      onChangeText={(t) => set({ quantity: t })}
                      accessibilityLabel="পরিমাণ"
                      placeholder="যেমন: ২"
                      placeholderTextColor={colors.muted}
                      keyboardType="decimal-pad"
                      style={styles.input}
                    />
                  </View>
                  <View style={styles.field}>
                    <Txt size={fontSize.captionLg} weight="semibold" color={colors.ink2}>
                      মোট দাম (৳)
                    </Txt>
                    <TextInput
                      value={v.total}
                      onChangeText={(t) => set({ total: t })}
                      accessibilityLabel="মোট দাম, টাকা"
                      placeholder="যেমন: ১২০"
                      placeholderTextColor={colors.muted}
                      keyboardType="decimal-pad"
                      style={styles.input}
                    />
                  </View>
                </View>
                <Txt size={fontSize.captionLg} weight="semibold" color={colors.ink2}>
                  একক (একটা বেছে নিন)
                </Txt>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.units} keyboardShouldPersistTaps="handled">
                  {UNIT_CHOICES.map((u) => (
                    <Pressable
                      key={u.unit}
                      accessibilityRole="button"
                      onPress={() => set({ unit: v.unit === u.unit ? null : u.unit })}
                      style={[styles.unit, v.unit === u.unit && styles.unitOn]}
                    >
                      <Txt size={fontSize.body} weight="bold" color={v.unit === u.unit ? colors.onColor : colors.ink}>
                        {u.label}
                      </Txt>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            );
          })}
          <Pressable accessibilityRole="button" onPress={() => onRows([...edit, BLANK])} style={({ pressed }) => [styles.btn, pressed && styles.pressed]}>
            <Icon name="plus" size={22} color={colors.ink} strokeWidth={2.2} />
            <Txt size={fontSize.label} weight="bold">
              জিনিস যোগ করুন
            </Txt>
          </Pressable>
          <View style={styles.buttons}>
            <Pressable accessibilityRole="button" onPress={onCancel} style={({ pressed }) => [styles.btn, styles.flex, pressed && styles.pressed]}>
              <Txt size={fontSize.label} weight="bold">
                বাতিল
              </Txt>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={onSaveEdit} style={({ pressed }) => [styles.ok, styles.flex, pressed && styles.pressed]}>
              <Icon name="check" size={24} color={colors.onColor} strokeWidth={2.6} />
              <Txt size={fontSize.label} weight="bold" color={colors.onColor}>
                রাখুন
              </Txt>
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  center: { textAlign: 'center', padding: spacing.lg },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.screen, paddingVertical: spacing.sm },
  square: { width: size.iconButton, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  listen: { width: size.iconButton, height: size.iconButton, borderRadius: radius.pill, backgroundColor: colors.dark, alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: spacing.screen, paddingBottom: spacing.xl, gap: spacing.md },
  row: { backgroundColor: colors.surface, borderRadius: radius.button, padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowDone: { backgroundColor: colors.saleTint },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.screen, gap: spacing.sm },
  cardPending: { borderWidth: 2, borderColor: colors.bakiBorder },
  cardHeadRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  play: { width: size.iconButton, height: size.iconButton, borderRadius: radius.pill, backgroundColor: colors.saleTint, alignItems: 'center', justifyContent: 'center' },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: size.minTouch },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  ok: { minHeight: size.iconButton, borderRadius: radius.button, backgroundColor: colors.sale, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.lg },
  btn: { minHeight: size.iconButton, borderRadius: radius.button, backgroundColor: colors.bg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.lg },
  plain: { minHeight: size.iconButton, borderRadius: radius.button, backgroundColor: colors.bakiTint, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md },
  notice: { backgroundColor: colors.bakiTint, borderRadius: radius.card, padding: spacing.screen, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  bubble: { backgroundColor: colors.saleTint, borderRadius: radius.sm, padding: spacing.md },
  wa: { height: 64, borderRadius: radius.button, backgroundColor: WA_GREEN, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  editRow: { gap: spacing.xs, paddingVertical: spacing.xs, borderTopWidth: 1, borderTopColor: colors.divider },
  line: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  field: { flex: 1, gap: spacing.xxs },
  help: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: size.iconButton, backgroundColor: colors.bg, borderRadius: radius.sm, padding: spacing.sm },
  input: {
    height: size.iconButton,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 0,
    backgroundColor: colors.surface,
    fontFamily: fonts.semibold,
    fontSize: fontSize.body,
    color: colors.ink,
  },
  small: { flex: 0, width: 120 },
  remove: { width: size.iconButton, height: size.iconButton, borderRadius: radius.sm, backgroundColor: colors.bakiTint, alignItems: 'center', justifyContent: 'center' },
  units: { gap: spacing.xs },
  unit: { minHeight: 44, minWidth: 56, borderRadius: radius.pill, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md },
  unitOn: { backgroundColor: colors.stock, borderColor: colors.stock },
  pressed: { opacity: 0.85 },
});
