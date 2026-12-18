import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { Avatar } from '../../components/Avatar';
import { ListenButton } from '../../components/ListenButton';
import { Icon } from '../../components/Icon';
import { useRenameCustomer } from '../../components/RenameCustomer';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Txt } from '../../components/Txt';
import { customerBalances, type CustomerBalance } from '../../db/repo';
import { balanceWords as words } from '../../domain/customers';
import { formatNumber, formatTaka } from '../../lib/bn';
import { speak } from '../../lib/speak';
import { colors, fontSize, radius, size, spacing } from '../../theme/tokens';
import { nav } from '../../lib/nav';
import { openVoice } from '../../lib/voice';
import { useDataVersion } from '../../sync/app';

const balanceWords = (c: CustomerBalance) => words(c.name, c.balance_poisha);

/**
 * বাকি খাতা (Baki.dc.html): who owes what, most first; total পাবো; tap a name for
 * their হিসাব; "বাকি / জমা বলুন". মহাজন stays hidden until Phase 3.
 */
export default function BakiScreen() {
  const db = useSQLiteContext();
  /** Rows from another phone came in: reload. */
  const synced = useDataVersion();
  const [list, setList] = useState<CustomerBalance[]>([]);
  const [reload, setReload] = useState(0);
  /** ✏️ on a row: নাম বদলান (type or say the new name, then হ্যাঁ). */
  const rename = useRenameCustomer(() => setReload((n) => n + 1));

  useFocusEffect(
    useCallback(() => {
      void (async () => setList(await customerBalances(db)))();
    }, [db, synced, reload]),
  );

  const total = list.reduce((t, c) => t + Math.max(0, c.balance_poisha), 0);
  const owing = list.filter((c) => c.balance_poisha > 0);

  const readScreen = () =>
    (
      `বাকি খাতা। মোট পাবো ${formatNumber(total / 100)} টাকা। ` +
        (owing.length ? owing.slice(0, 5).map(balanceWords).join(' ') : 'কারো কাছে বাকি নেই।') +
        (owing.length ? ' হোয়াটসঅ্যাপে বাকির মেসেজ পাঠাতে উপরের সবুজ বোতাম চাপুন।' : '') +
        ' নামে চাপলে শুনবেন আর হিসাব খুলবে। নাম বদলাতে পেনসিল চাপুন। বাকি বা জমা বলতে নিচের বোতাম চাপুন।'
    );

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <ScreenHeader title="বাকি" listen={readScreen} />
      <View style={styles.totalCard}>
        <Icon name="book" size={36} color={colors.onColor} />
        <Txt size={fontSize.body} weight="semibold" color={colors.onColor} style={styles.flex}>
          মোট পাবো
        </Txt>
        <Txt size={32} weight="bold" color={colors.onColor}>
          {formatTaka(total)}
        </Txt>
      </View>
      {owing.length > 0 && (
        <Pressable
          accessibilityRole="button"
          onPress={() => nav.push('/remind')}
          style={({ pressed }) => [styles.remind, pressed && styles.pressed]}
        >
          <Icon name="chat" size={28} color={colors.saleDark} />
          <Txt size={fontSize.label} weight="bold" color={colors.saleDark} style={styles.flex}>
            বাকির মেসেজ পাঠান (WhatsApp)
          </Txt>
          <Icon name="forward" size={24} color={colors.saleDark} />
        </Pressable>
      )}

      <FlatList
        data={list}
        keyExtractor={(c) => c.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Txt wrap size={fontSize.body} weight="medium" color={colors.muted} style={styles.center}>
            এখনো কোনো ক্রেতা নেই। নিচের বোতাম চেপে বলুন, যেমন “করিম ২০০ টাকা বাকি”।
          </Txt>
        }
        renderItem={({ item: c }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${c.name}, ${formatTaka(c.balance_poisha)}, হিসাব দেখুন`}
            onPress={() => {
              // tap = hear it, and open their হিসাব
              void speak(balanceWords(c));
              nav.push({ pathname: '/customer/[id]', params: { id: c.id } });
            }}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <Avatar name={c.name} />
            <View style={styles.flex}>
              <Txt wrap size={21} weight="bold">
                {c.name}
              </Txt>
              <Txt size={fontSize.listAmount} weight="bold" color={c.balance_poisha > 0 ? colors.bakiInk : c.balance_poisha < 0 ? colors.saleDark : colors.muted}>
                {c.balance_poisha < 0 ? `অগ্রিম ${formatTaka(-c.balance_poisha)}` : formatTaka(c.balance_poisha)}
              </Txt>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${c.name} এর নাম বদলান`}
              onPress={() => rename.open(c)}
              style={({ pressed }) => [styles.edit, pressed && styles.pressed]}
            >
              <Icon name="edit" size={22} color={colors.ink} strokeWidth={1.8} />
            </Pressable>
            <ListenButton name={`${c.name} এর হিসাব`} text={balanceWords(c)} size={24} color={colors.sale} style={styles.play} />
          </Pressable>
        )}
      />

      <View style={styles.bottom}>
        <Pressable
          accessibilityRole="button"
          onPress={() => openVoice('ledger')}
          style={({ pressed }) => [styles.say, pressed && styles.pressed]}
        >
          <Icon name="mic" size={32} color={colors.onColor} />
          <Txt size={fontSize.button} weight="bold" color={colors.onColor}>
            বাকি / জমা বলুন
          </Txt>
        </Pressable>
      </View>
      {rename.element}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  center: { textAlign: 'center', padding: spacing.lg },
  totalCard: {
    marginHorizontal: spacing.screen,
    marginBottom: spacing.sm,
    backgroundColor: colors.baki,
    borderRadius: radius.card,
    paddingHorizontal: spacing.screen,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  remind: {
    marginHorizontal: spacing.screen,
    marginBottom: spacing.sm,
    minHeight: size.iconButton,
    borderRadius: radius.button,
    backgroundColor: colors.saleTint,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  list: { paddingHorizontal: spacing.screen, gap: spacing.sm, paddingBottom: spacing.md },
  row: {
    backgroundColor: colors.surface,
    borderRadius: radius.button,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  edit: { width: size.iconButton, height: size.iconButton, borderRadius: radius.sm, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  play: {
    width: size.listTile,
    height: size.listTile,
    borderRadius: radius.pill,
    backgroundColor: colors.saleTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottom: { paddingHorizontal: spacing.screen, paddingVertical: spacing.sm },
  say: {
    height: 68,
    borderRadius: radius.button,
    backgroundColor: colors.baki,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  pressed: { opacity: 0.85 },
});
