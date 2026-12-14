import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Linking, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { Avatar } from '../../components/Avatar';
import { ListenButton } from '../../components/ListenButton';
import { Icon } from '../../components/Icon';
import { ClipIcon } from '../../components/ClipIcon';
import { PhoneSheet } from '../../components/PhoneSheet';
import { useRenameCustomer } from '../../components/RenameCustomer';
import { Txt } from '../../components/Txt';
import { useDeleteEntry, usePartyDelete } from '../../components/DeleteEntry';
import { deleteWords } from '../../domain/delete';
import { customerHistory, getCustomer, setCustomerPhone, type CustomerBalance, type LedgerLine } from '../../db/repo';
import { writer } from '../../device';
import { bakiSummary, bakiSummaryWords, balanceWords } from '../../domain/customers';
import { dayLabel, formatNumber, formatTaka, toBnDigits } from '../../lib/bn';
import { speak, stopSpeaking } from '../../lib/speak';
import { useClipPlayer } from '../../lib/useClipPlayer';
import { useReadAloud } from '../../lib/useReadAloud';
import { colors, fontSize, radius, size, spacing } from '../../theme/tokens';
import { nav } from '../../lib/nav';
import { openVoice } from '../../lib/voice';
import { useDataVersion } from '../../sync/app';

const what = (l: LedgerLine) => (l.kind === 'joma' ? 'জমা দিল' : l.products ?? l.note ?? 'বাকি');

/**
 * ক্রেতার হিসাব (Customer.dc.html): balance, জমা নিন / বাকি দিন (voice, with this
 * customer pre-filled), call, and every বাকি/জমা newest first with its clip.
 */
export default function CustomerScreen() {
  const db = useSQLiteContext();
  /** Rows from another phone came in: reload. */
  const synced = useDataVersion();
  const clip = useClipPlayer();
  const sumRead = useReadAloud();
  /**
   * summary=1: opened by saying the name in the বাকি tab: read the summary once it loads.
   * rename=<name>: opened by "সাজুর নাম বদলে সাজ্জাদ" in বলুন: ask to rename once it loads.
   */
  const { id, summary, rename: renameTo } = useLocalSearchParams<{ id: string; summary?: string; rename?: string }>();
  const toRead = useRef(summary === '1');
  const toRename = useRef(renameTo ?? null);
  const [c, setC] = useState<CustomerBalance | null>(null);
  const [rows, setRows] = useState<LedgerLine[]>([]);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const del = useDeleteEntry(() => setReload((n) => n + 1));
  const delCustomer = usePartyDelete('customer', () => nav.back());
  const reloadNow = () => setReload((n) => n + 1);
  const rename = useRenameCustomer(reloadNow);

  const load = useCallback(async () => {
    // both together, so the summary read on open never sees the customer without their rows
    const [cust, hist] = await Promise.all([getCustomer(db, id), customerHistory(db, id)]);
    setRows(hist);
    setC(cust);
  }, [db, id]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load, synced, reload]),
  );

  useEffect(() => {
    if (!c || !toRename.current) return;
    const to = toRename.current;
    toRename.current = null;
    void rename.ask(c, to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c]);

  useEffect(() => {
    if (!c || !toRead.current) return;
    toRead.current = false;
    void speak(bakiSummaryWords(c.name, bakiSummary(rows)));
  }, [c, rows]);

  if (!c) return <SafeAreaView style={styles.screen} />;
  const owed = c.balance_poisha;
  const sum = bakiSummary(rows);

  const readScreen = () =>
    (
      `${bakiSummaryWords(c.name, sum)}${c.note ? ` ${c.note}।` : ''} ` +
        rows
          .slice(0, 3)
          .map((r) => `${dayLabel(r.created_at)}, ${what(r)}, ${formatNumber(r.amount_poisha / 100)} টাকা।`)
          .join(' ')
    );

  const say = (kind: 'joma' | 'baki') =>
    openVoice('ledger', { customer: c.name, kind });

  const call = () => {
    if (c.phone) void Linking.openURL(`tel:${c.phone}`);
    else {
      void speak(`${c.name} এর ফোন নম্বর দিন।`);
      setPhoneOpen(true);
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="ফিরে যান" onPress={() => nav.back()} style={styles.back}>
          <Icon name="back" size={26} color={colors.ink} strokeWidth={2.2} />
        </Pressable>
        <View style={styles.flex} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${c.name} এর নাম বদলান`}
          onPress={() => rename.open(c)}
          style={[styles.round, { backgroundColor: colors.surface }]}
        >
          <Icon name="edit" size={24} color={colors.ink} strokeWidth={1.8} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${c.name} মুছুন`}
          onPress={() => void delCustomer.ask(c.id, c.name)}
          style={[styles.round, { backgroundColor: colors.bakiTint }]}
        >
          <Icon name="trash" size={24} color={colors.bakiInk} strokeWidth={2} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={c.phone ? `${c.name}কে ফোন করুন` : 'ফোন নম্বর দিন'}
          onPress={call}
          onLongPress={() => setPhoneOpen(true)}
          style={[styles.round, { backgroundColor: colors.saleTint }]}
        >
          <Icon name="phone" size={24} color={colors.saleDark} strokeWidth={2} />
        </Pressable>
        <ListenButton page name="হিসাব" text={readScreen} style={[styles.round, { backgroundColor: colors.dark }]} />
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${balanceWords(c.name, owed)} শুনুন`}
        onPress={() => void speak(balanceWords(c.name, owed))}
        style={({ pressed }) => [styles.hero, pressed && styles.pressed]}
      >
        <Avatar name={c.name} size={72} />
        <View style={styles.flex}>
          <Txt accessibilityRole="header" size={fontSize.headingLg} weight="bold">
            {c.name}
          </Txt>
          {!!c.note && (
            <Txt wrap size={fontSize.caption} weight="medium" color={colors.muted}>
              {c.note}
            </Txt>
          )}
          <Txt size={fontSize.captionLg} weight="medium" color={colors.muted}>
            {owed < 0 ? 'অগ্রিম' : 'পাবো'}
            {c.phone ? ` · ${toBnDigits(c.phone)}` : ''}
          </Txt>
          <Txt size={38} weight="bold" color={owed < 0 ? colors.saleDark : colors.bakiInk}>
            {formatTaka(Math.abs(owed))}
          </Txt>
        </View>
      </Pressable>

      {rows.length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${c.name} এর হিসাবের সারাংশ, ${sumRead.label}`}
          onPress={() => void sumRead.tap(bakiSummaryWords(c.name, sum))}
          style={({ pressed }) => [styles.summary, pressed && styles.pressed]}
        >
          <View style={styles.sumRow}>
            <View style={styles.sumCell}>
              <Txt size={fontSize.caption} weight="medium" color={colors.muted}>
                {`মোট বাকি নিয়েছে · ${formatNumber(sum.bakiCount)} বার`}
              </Txt>
              <Txt size={fontSize.label} weight="bold" color={colors.bakiInk}>
                {formatTaka(sum.bakiPoisha)}
              </Txt>
            </View>
            <View style={styles.sumCell}>
              <Txt size={fontSize.caption} weight="medium" color={colors.muted}>
                {`জমা দিয়েছে · ${formatNumber(sum.jomaCount)} বার`}
              </Txt>
              <Txt size={fontSize.label} weight="bold" color={colors.saleDark}>
                {formatTaka(sum.jomaPoisha)}
              </Txt>
            </View>
          </View>
          <View style={styles.sumRow}>
            <View style={styles.sumCell}>
              <Txt size={fontSize.caption} weight="medium" color={colors.muted}>
                বাকি কত দিন
              </Txt>
              <Txt size={fontSize.label} weight="bold" color={sum.owedDays !== null && sum.owedDays >= 30 ? colors.bakiInk : colors.ink}>
                {sum.owedDays === null ? '—' : sum.owedDays === 0 ? 'আজ থেকে' : `${formatNumber(sum.owedDays)} দিন`}
              </Txt>
            </View>
            <View style={styles.sumCell}>
              <Txt size={fontSize.caption} weight="medium" color={colors.muted}>
                শেষ জমা
              </Txt>
              <Txt wrap size={fontSize.label} weight="bold">
                {sum.lastJoma ? `${dayLabel(sum.lastJoma.at)} · ${formatTaka(sum.lastJoma.poisha)}` : 'এখনো নেই'}
              </Txt>
            </View>
            {sumRead.loading ? (
              <ActivityIndicator color={colors.sale} style={{ width: 22, height: 22 }} />
            ) : (
              <Icon name={sumRead.icon} size={22} color={colors.sale} strokeWidth={2} />
            )}
          </View>
        </Pressable>
      )}

      <View style={styles.actions}>
        <Pressable accessibilityRole="button" onPress={() => say('joma')} style={({ pressed }) => [styles.action, { backgroundColor: colors.sale }, pressed && styles.pressed]}>
          <Icon name="cash" size={32} color={colors.onColor} />
          <Txt size={fontSize.label} weight="bold" color={colors.onColor}>
            জমা নিন
          </Txt>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => say('baki')} style={({ pressed }) => [styles.action, { backgroundColor: colors.baki }, pressed && styles.pressed]}>
          <Icon name="book" size={32} color={colors.onColor} />
          <Txt size={fontSize.label} weight="bold" color={colors.onColor}>
            বাকি দিন
          </Txt>
        </Pressable>
      </View>

      <Txt size={fontSize.label} weight="bold" style={styles.h2}>
        হিসাব
      </Txt>
      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Txt size={fontSize.body} weight="medium" color={colors.muted} style={styles.center}>
            এখনো কিছু নেই
          </Txt>
        }
        renderItem={({ item: r }) => {
          const baki = r.kind === 'baki';
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${dayLabel(r.created_at)}, ${what(r)}, ${formatTaka(r.amount_poisha)}, শুনুন`}
              onPress={() => void speak(`${dayLabel(r.created_at)}, ${what(r)}, ${formatNumber(r.amount_poisha / 100)} টাকা।`)}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
              {/* line 1: what was taken gets the card's full width, wrapping only as far as it needs: never cut short */}
              <View style={styles.rowTop}>
                <View style={[styles.sign, { backgroundColor: baki ? colors.baki : colors.sale }]}>
                  <Icon name={baki ? 'plus' : 'minus'} size={20} color={colors.onColor} strokeWidth={3} />
                </View>
                <Txt wrap size={fontSize.body} weight="bold" style={styles.what}>
                  {what(r)}
                </Txt>
              </View>
              {/* line 2: day, amount and the buttons */}
              <View style={styles.rowBottom}>
                <Txt size={fontSize.caption} weight="medium" color={colors.muted} style={styles.flex}>
                  {dayLabel(r.created_at)}
                </Txt>
                <Txt size={fontSize.label} weight="bold" color={baki ? colors.bakiInk : colors.saleDark}>
                  {formatTaka(r.amount_poisha)}
                </Txt>
                {baki && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${what(r)} ঠিক করুন`}
                    onPress={() => {
                      stopSpeaking();
                      nav.push({ pathname: '/confirm', params: { fix: r.basket_id ? `sales:${r.basket_id}` : `ledger:${r.id}` } });
                    }}
                    style={styles.edit}
                  >
                    <Icon name="edit" size={20} color={colors.ink} strokeWidth={1.8} />
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${what(r)} মুছুন`}
                  onPress={() =>
                    del.ask({
                      table: r.basket_id ? 'sales' : 'ledger',
                      id: r.basket_id ?? r.id,
                      text: deleteWords(`${c.name}, ${what(r)}, ${formatNumber(r.amount_poisha / 100)} টাকা।`),
                    })
                  }
                  style={styles.trash}
                >
                  <Icon name="trash" size={20} color={colors.bakiInk} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${what(r)} শুনুন`}
                  accessibilityState={{ disabled: !r.audio_path }}
                  onPress={() => (r.audio_path ? clip.toggle(r.audio_path) : void speak(`${what(r)}, ${formatNumber(r.amount_poisha / 100)} টাকা`))}
                  style={[styles.play, !r.audio_path && styles.dim]}
                >
                  <ClipIcon state={clip.icon(r.audio_path)} size={20} color={colors.sale} />
                </Pressable>
              </View>
            </Pressable>
          );
        }}
      />

      {del.sheet}
      {delCustomer.sheet}
      {rename.element}
      <PhoneSheet
        visible={phoneOpen}
        title={`${c.name} এর ফোন নম্বর`}
        initial={c.phone}
        onClose={() => setPhoneOpen(false)}
        onDone={(phone) => {
          setPhoneOpen(false);
          void (async () => {
            await setCustomerPhone(db, writer(), c.id, phone);
            await load();
          })();
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.screen, paddingTop: spacing.screenTop, gap: spacing.md },
  trash: { width: 40, height: 52, alignItems: 'center', justifyContent: 'center' },
  edit: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  center: { textAlign: 'center', padding: spacing.lg },
  back: {
    width: size.iconButton,
    height: size.iconButton,
    borderRadius: radius.icon,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  round: { width: size.iconButton, height: size.iconButton, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  hero: { backgroundColor: colors.surface, borderRadius: radius.hero, padding: spacing.screen, flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  summary: { backgroundColor: colors.surface, borderRadius: radius.card, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, gap: spacing.sm, minHeight: 52 },
  sumRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  sumCell: { flex: 1 },
  actions: { flexDirection: 'row', gap: spacing.sm },
  action: { flex: 1, height: size.bigAction, borderRadius: radius.button, alignItems: 'center', justifyContent: 'center', gap: 2 },
  h2: { marginHorizontal: 4 },
  list: { gap: spacing.xs, paddingBottom: spacing.xl },
  row: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    gap: spacing.xxs,
  },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  what: { flex: 1, paddingTop: 6 },
  // line 2 starts under the text, past the 40px sign
  rowBottom: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: 40 + spacing.sm },
  sign: { width: 40, height: 40, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  play: { width: 48, height: 48, borderRadius: radius.pill, backgroundColor: colors.saleTint, alignItems: 'center', justifyContent: 'center' },
  dim: { opacity: 0.5 },
  pressed: { opacity: 0.85 },
});
