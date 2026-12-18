import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { ListenButton } from '../components/ListenButton';
import { Txt } from '../components/Txt';
import { customerBalances, getSetup, type CustomerBalance } from '../db/repo';
import { getDevice } from '../device';
import { reminderList, reminderText } from '../domain/reminder';
import { openWhatsapp } from '../lib/whatsapp';
import { formatNumber, formatTaka } from '../lib/bn';
import { nav } from '../lib/nav';
import { speak } from '../lib/speak';
import { colors, fontSize, radius, size, spacing } from '../theme/tokens';

const WA_GREEN = '#1F8F4E';

/**
 * বাকির মেসেজ: everyone who owes and has a WhatsApp number (most owed first), each with its own
 * green button that opens WhatsApp at their number with the message typed in; the shopkeeper taps
 * Send there. Coming back marks that row ✓ (only while this screen is open). Below: those who owe
 * but have no number; tapping one opens their screen to add it. Nothing is sent by the app itself
 * and nothing is saved.
 */
export default function RemindScreen() {
  const db = useSQLiteContext();
  const [ready, setReady] = useState<CustomerBalance[] | null>(null);
  const [noPhone, setNoPhone] = useState<CustomerBalance[]>([]);
  const [shop, setShop] = useState<string | null>(null);
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  /** WhatsApp was opened for this customer: coming back to the app marks them sent. */
  const opened = useRef<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      void (async () => {
        const [all, setup] = await Promise.all([customerBalances(db), getSetup(db, getDevice().id)]);
        const r = reminderList(all);
        setShop(setup.shopName);
        setNoPhone(r.noPhone);
        setReady(r.ready);
      })();
    }, [db]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      const id = opened.current;
      if (s !== 'active' || !id) return;
      opened.current = null;
      setSent((prev) => new Set(prev).add(id));
    });
    return () => sub.remove();
  }, []);

  const list = ready ?? [];

  const send = async (c: CustomerBalance) => {
    if (!c.phone) return;
    // set first: WhatsApp may cover the app before openWhatsapp returns
    opened.current = c.id;
    if (await openWhatsapp(c.phone, reminderText(c.balance_poisha, shop))) return;
    opened.current = null;
    void speak('এই ফোনে হোয়াটসঅ্যাপ পাওয়া গেল না।');
  };

  const words = () => {
    if (ready === null) return '';
    const missing = noPhone.length ? ` ${formatNumber(noPhone.length)} জনের নম্বর নেই, নিচে তাদের নাম চেপে নম্বর দিন।` : '';
    if (!list.length) return 'নম্বর আছে এমন কারো কাছে বাকি নেই।' + missing;
    const done = list.filter((c) => sent.has(c.id)).length;
    return (
      `বাকির মেসেজ। ${formatNumber(list.length)} জনের হোয়াটসঅ্যাপ নম্বর আছে` +
      (done ? `, ${formatNumber(done)} জনকে পাঠানো হয়েছে।` : '।') +
      ' নামের পাশে সবুজ বোতাম চাপলে হোয়াটসঅ্যাপ খুলবে, মেসেজ লেখা থাকবে। সেখানে পাঠান চাপুন, তারপর অ্যাপে ফিরে আসুন।' +
      missing
    );
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="ফিরে যান" onPress={() => nav.back()} style={styles.square}>
          <Icon name="back" size={26} color={colors.ink} strokeWidth={2.2} />
        </Pressable>
        <Txt accessibilityRole="header" size={fontSize.headingLg} weight="bold" style={styles.flex}>
          বাকির মেসেজ
        </Txt>
        <ListenButton page text={words} style={styles.listen} />
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        {ready !== null && !list.length && (
          <Txt wrap size={fontSize.body} weight="medium" color={colors.muted} style={styles.center}>
            নম্বর আছে এমন কারো কাছে বাকি নেই।
          </Txt>
        )}

        {list.length > 0 && (
          <View style={styles.card}>
            <Txt wrap size={fontSize.label} weight="bold" color={colors.sale}>
              WhatsApp নম্বর আছে ({formatNumber(list.length)} জন)
            </Txt>
            {list.map((c) => {
              const done = sent.has(c.id);
              return (
                <View key={c.id} style={styles.row}>
                  <Avatar name={c.name} />
                  <View style={styles.flex}>
                    <Txt wrap size={fontSize.body} weight="semibold">
                      {c.name}
                    </Txt>
                    <Txt size={fontSize.body} weight="bold" color={colors.bakiInk}>
                      {formatTaka(c.balance_poisha)}
                    </Txt>
                    {done && (
                      <View style={styles.sentRow}>
                        <Icon name="check" size={18} color={colors.sale} strokeWidth={2.6} />
                        <Txt size={fontSize.label} weight="bold" color={colors.sale}>
                          পাঠানো হয়েছে
                        </Txt>
                      </View>
                    )}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${c.name} কে হোয়াটসঅ্যাপে বাকির মেসেজ পাঠান`}
                    onPress={() => void send(c)}
                    style={({ pressed }) => [styles.wa, done && styles.waDone, pressed && styles.pressed]}
                  >
                    <Icon name="chat" size={24} color={done ? WA_GREEN : colors.onColor} />
                    <Txt size={fontSize.label} weight="bold" color={done ? WA_GREEN : colors.onColor}>
                      {done ? 'আবার' : 'পাঠান'}
                    </Txt>
                  </Pressable>
                </View>
              );
            })}
          </View>
        )}

        {noPhone.length > 0 && (
          <View style={styles.missing}>
            <Txt wrap size={fontSize.label} weight="bold" color={colors.bakiInk}>
              নম্বর নেই ({formatNumber(noPhone.length)} জন): নাম চেপে নম্বর দিন
            </Txt>
            {noPhone.map((p) => (
              <Pressable
                key={p.id}
                accessibilityRole="button"
                onPress={() => nav.push({ pathname: '/customer/[id]', params: { id: p.id } })}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                <Txt wrap size={fontSize.body} weight="semibold" style={styles.flex}>
                  {p.name}
                </Txt>
                <Txt size={fontSize.body} weight="bold" color={colors.bakiInk}>
                  {formatTaka(p.balance_poisha)}
                </Txt>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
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
  card: { backgroundColor: colors.bg, borderRadius: radius.card, gap: spacing.sm },
  sentRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  wa: {
    minHeight: 56,
    minWidth: 104,
    borderRadius: radius.button,
    backgroundColor: WA_GREEN,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  waDone: { backgroundColor: colors.surface, borderWidth: 2, borderColor: WA_GREEN },
  missing: { backgroundColor: colors.bakiTint, borderRadius: radius.card, padding: spacing.screen, gap: spacing.sm },
  row: { minHeight: size.iconButton, backgroundColor: colors.surface, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  pressed: { opacity: 0.85 },
});
