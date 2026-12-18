import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { ListenButton } from '../components/ListenButton';
import { Txt } from '../components/Txt';
import { customerBalances, getSetup, type CustomerBalance } from '../db/repo';
import { getDevice } from '../device';
import { reminderList, reminderText, waNumber, whatsappLinks } from '../domain/reminder';
import { shareToWhatsapp } from '../../modules/phone-call';
import { formatNumber, formatTaka } from '../lib/bn';
import { nav } from '../lib/nav';
import { speak } from '../lib/speak';
import { colors, fontSize, radius, size, spacing } from '../theme/tokens';

const WA_GREEN = '#1F8F4E';

/**
 * বাকির মেসেজ: one customer who owes at a time. "WhatsApp এ পাঠান" opens WhatsApp at their number
 * with the message typed in; the shopkeeper taps Send there and comes back, and the next one shows.
 * Nothing is sent by the app itself and nothing is saved.
 */
export default function RemindScreen() {
  const db = useSQLiteContext();
  const [ready, setReady] = useState<CustomerBalance[] | null>(null);
  const [noPhone, setNoPhone] = useState<CustomerBalance[]>([]);
  const [shop, setShop] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [sent, setSent] = useState(0);
  /** WhatsApp was opened for the current one: coming back to the app moves on. */
  const opened = useRef(false);

  useFocusEffect(
    useCallback(() => {
      void (async () => {
        const [all, setup] = await Promise.all([customerBalances(db), getSetup(db, getDevice().id)]);
        const r = reminderList(all);
        setShop(setup.shopName);
        setNoPhone(r.noPhone);
        // keep the place when coming back from a customer's screen; a number just given joins the end
        setReady((prev) => (prev ? [...prev, ...r.ready.filter((x) => !prev.some((p) => p.id === x.id))] : r.ready));
      })();
    }, [db]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active' || !opened.current) return;
      opened.current = false;
      setSent((n) => n + 1);
      setAt((i) => i + 1);
    });
    return () => sub.remove();
  }, []);

  const list = ready ?? [];
  const c = list[at];
  const text = c ? reminderText(c.balance_poisha, shop) : '';
  const done = ready !== null && !c;

  const send = async () => {
    if (!c?.phone) return;
    const n = waNumber(c.phone);
    const links = whatsappLinks(c.phone, text);
    if (!n || !links) return;
    // share screen first: WhatsApp comes back here by itself after Send
    opened.current = true;
    if (shareToWhatsapp(n, text)) return;
    opened.current = false;
    for (const url of links) {
      try {
        opened.current = true;
        await Linking.openURL(url);
        return;
      } catch {
        opened.current = false;
      }
    }
    void speak('এই ফোনে হোয়াটসঅ্যাপ পাওয়া গেল না।');
  };

  const words = () => {
    if (ready === null) return '';
    if (!list.length) return 'নম্বর আছে এমন কারো কাছে বাকি নেই।' + noPhoneWords();
    if (done) return `শেষ। ${formatNumber(sent)} জনকে হোয়াটসঅ্যাপ খোলা হয়েছে।` + noPhoneWords();
    return (
      `বাকির মেসেজ। ${formatNumber(list.length)} জনের মধ্যে ${formatNumber(at + 1)} নম্বর: ${c!.name}, বাকি ${formatNumber(c!.balance_poisha / 100)} টাকা। ` +
      'সবুজ বোতাম চাপলে হোয়াটসঅ্যাপ খুলবে, মেসেজ লেখা থাকবে। সেখানে পাঠান চাপলে অ্যাপে ফিরে আসবে, পরের জন আসবে। পাঠাতে না চাইলে বাদ দিন চাপুন।'
    );
  };
  const noPhoneWords = () => (noPhone.length ? ` ${formatNumber(noPhone.length)} জনের নম্বর নেই।` : '');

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

        {c && (
          <View style={styles.card}>
            <Txt size={fontSize.label} weight="semibold" color={colors.muted}>
              {formatNumber(list.length)} জনের মধ্যে {formatNumber(at + 1)}
            </Txt>
            <View style={styles.who}>
              <Avatar name={c.name} />
              <View style={styles.flex}>
                <Txt wrap size={fontSize.heading} weight="bold">
                  {c.name}
                </Txt>
                <Txt size={fontSize.amount} weight="bold" color={colors.bakiInk}>
                  {formatTaka(c.balance_poisha)}
                </Txt>
              </View>
            </View>
            <View style={styles.bubble}>
              <Txt wrap size={fontSize.body} weight="medium">
                {text}
              </Txt>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${c.name} কে হোয়াটসঅ্যাপে পাঠান`}
              onPress={() => void send()}
              style={({ pressed }) => [styles.wa, pressed && styles.pressed]}
            >
              <Icon name="chat" size={32} color={colors.onColor} />
              <Txt size={fontSize.button} weight="bold" color={colors.onColor}>
                WhatsApp এ পাঠান
              </Txt>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => setAt((i) => i + 1)}
              style={({ pressed }) => [styles.skip, pressed && styles.pressed]}
            >
              <Txt size={fontSize.label} weight="bold">
                বাদ দিন, পরের জন
              </Txt>
              <Icon name="forward" size={24} color={colors.ink} />
            </Pressable>
          </View>
        )}

        {done && list.length > 0 && (
          <View style={styles.card}>
            <Icon name="check" size={48} color={colors.sale} strokeWidth={2.6} />
            <Txt wrap size={fontSize.heading} weight="bold">
              শেষ! {formatNumber(sent)} জনকে WhatsApp খোলা হয়েছে
            </Txt>
            <Pressable accessibilityRole="button" onPress={() => nav.back()} style={({ pressed }) => [styles.skip, pressed && styles.pressed]}>
              <Txt size={fontSize.label} weight="bold">
                ফিরে যান
              </Txt>
            </Pressable>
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
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.screen, gap: spacing.md, alignItems: 'stretch' },
  who: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  bubble: { backgroundColor: colors.saleTint, borderRadius: radius.sm, padding: spacing.md },
  wa: {
    height: 68,
    borderRadius: radius.button,
    backgroundColor: WA_GREEN,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  skip: {
    minHeight: size.iconButton,
    borderRadius: radius.button,
    backgroundColor: colors.bg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  missing: { backgroundColor: colors.bakiTint, borderRadius: radius.card, padding: spacing.screen, gap: spacing.sm },
  row: { minHeight: size.iconButton, backgroundColor: colors.surface, borderRadius: radius.sm, paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  pressed: { opacity: 0.85 },
});
