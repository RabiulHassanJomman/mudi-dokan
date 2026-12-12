import { useCallback, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { Avatar } from '../../components/Avatar';
import { ConfirmSheet } from '../../components/ConfirmSheet';
import { Icon } from '../../components/Icon';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Txt } from '../../components/Txt';
import { removeSupplier, saveSupplier, supplierList, type Supplier } from '../../db/repo';
import { writer } from '../../device';
import { callAsk, notFoundWords, phoneShown, phoneWords, supplierCheck, supplierFromSaid, supplierSaveAsk, suppliersWords } from '../../domain/suppliers';
import { callNumber } from '../../lib/call';
import { speak, stopSpeaking } from '../../lib/speak';
import { useVoiceOnce } from '../../lib/useVoiceOnce';
import { syncAfterSave, useDataVersion } from '../../sync/app';
import { colors, fontSize, radius, size, spacing } from '../../theme/tokens';

type Ask =
  | { kind: 'call'; s: Supplier }
  | { kind: 'save'; id: string | null; name: string; phone: string }
  | { kind: 'remove'; s: Supplier };

/**
 * সাপ্লায়ার: suppliers' phone numbers. Add / ✏️ by typing or saying (🎤) the name + typing the number, হ্যাঁ to keep;
 * 📞 on a row calls at once; "নাম বলুন" → the name heard → "… ফোন করবো?" হ্যাঁ → the call.
 * Names wrap, never cut short. Stored as customers rows with party_type 'supplier' (synced).
 */
export default function SupplierScreen() {
  const db = useSQLiteContext();
  /** Rows from another phone came in: reload. */
  const synced = useDataVersion();
  const voice = useVoiceOnce();
  /** 🎤 by the name box in the add / ✏️ form. */
  const nameVoice = useVoiceOnce();
  const [list, setList] = useState<Supplier[]>([]);
  const [reload, setReload] = useState(0);
  /** The add / ✏️ form: null = closed; id null = new. */
  const [form, setForm] = useState<{ id: string | null; name: string; phone: string; was: string | null } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void (async () => {
        const rows = await supplierList(db);
        if (alive) setList([...rows].sort((a, b) => a.name.localeCompare(b.name, 'bn')));
      })();
      return () => {
        alive = false;
        voice.stop();
        nameVoice.stop();
        stopSpeaking();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [db, synced, reload]),
  );

  const callable = list.filter((s) => s.phone);

  /** নাম বলুন: listen once, find the supplier, ask before calling. */
  const sayName = async () => {
    if (voice.listening) return voice.stop();
    if (!callable.length) return void speak('এখনো কোনো সাপ্লায়ারের নম্বর নেই। নতুন সাপ্লায়ার চেপে লিখুন।');
    await speak('কাকে ফোন করবেন? নাম বলুন।');
    const heard = await voice.listen();
    const name = heard ? supplierFromSaid(heard, callable.map((s) => s.name)) : null;
    const s = name ? callable.find((x) => x.name === name) : undefined;
    if (!s) return void speak(notFoundWords(heard?.[0] ?? null));
    setAsk({ kind: 'call', s });
  };

  const openForm = (s: Supplier | null) => {
    setProblem(null);
    setForm(s ? { id: s.id, name: s.name, phone: s.phone ?? '', was: s.name } : { id: null, name: '', phone: '', was: null });
    void speak(s ? `${s.name} ঠিক করুন। নাম বা নম্বর বদলে রাখুন চাপুন।` : 'নতুন সাপ্লায়ার। মাইক চেপে নাম বলুন, ফোন নম্বর লিখে রাখুন চাপুন।');
  };

  const closeForm = () => {
    nameVoice.stop();
    setForm(null);
  };

  /** 🎤: the name heard goes in the name box (the shopkeeper can still fix it by typing). */
  const sayFormName = async () => {
    if (nameVoice.listening) return nameVoice.stop();
    stopSpeaking();
    const heard = await nameVoice.listen();
    const name = heard?.[0]?.trim();
    if (!name) return void speak('শুনতে পাইনি। আবার বলুন বা লিখুন।');
    setProblem(null);
    setForm((f) => (f ? { ...f, name } : f));
  };

  const submitForm = () => {
    if (!form) return;
    nameVoice.stop();
    const c = supplierCheck(form, list.map((s) => s.name), form.was ?? undefined);
    if (!c.ok) {
      setProblem(c.problem);
      return void speak(c.problem);
    }
    closeForm();
    setAsk({ kind: 'save', id: form.id, name: c.name, phone: c.phone });
  };

  const yes = async () => {
    if (!ask || busy) return;
    setBusy(true);
    try {
      if (ask.kind === 'call') {
        stopSpeaking();
        await callNumber(ask.s.phone!);
      } else if (ask.kind === 'save') {
        await saveSupplier(db, writer(), { id: ask.id, name: ask.name, phone: ask.phone });
        syncAfterSave();
        void speak('রাখা হয়েছে।');
      } else {
        await removeSupplier(db, writer(), ask.s.id);
        syncAfterSave();
        void speak('মুছে ফেলা হয়েছে।');
      }
      setReload((n) => n + 1);
    } catch (e) {
      void speak(ask.kind === 'call' ? 'ফোন করা গেল না।' : 'রাখা গেল না।');
      console.warn('supplier action failed', e);
    } finally {
      setBusy(false);
      setAsk(null);
    }
  };

  const askText = !ask
    ? ''
    : ask.kind === 'call'
      ? callAsk(ask.s.name, ask.s.phone!)
      : ask.kind === 'save'
        ? supplierSaveAsk(ask.name, ask.phone, ask.id !== null)
        : `${ask.s.name} মুছবেন? তালিকা থেকে সরে যাবে।`;

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <ScreenHeader title="সাপ্লায়ার" listen={() => suppliersWords(list)} />

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={voice.listening ? 'শুনছি, থামাতে চাপুন' : 'নাম বলুন, ফোন করুন'}
        onPress={() => void sayName()}
        style={({ pressed }) => [styles.sayName, voice.listening && styles.sayNameOn, pressed && styles.pressed]}
      >
        <Icon name="mic" size={34} color={colors.onColor} />
        <Txt wrap size={fontSize.button} weight="bold" color={colors.onColor} style={styles.flexText}>
          {voice.listening ? 'শুনছি… নাম বলুন' : 'নাম বলুন, ফোন করুন'}
        </Txt>
      </Pressable>

      <FlatList
        data={list}
        keyExtractor={(s) => s.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Txt wrap size={fontSize.body} weight="medium" color={colors.muted} style={styles.center}>
            এখনো কোনো সাপ্লায়ার নেই। নিচের বোতাম চেপে নাম আর ফোন নম্বর লিখুন।
          </Txt>
        }
        renderItem={({ item: s }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${s.name}, ${s.phone ? phoneShown(s.phone) : 'নম্বর নেই'}, শুনুন`}
            onPress={() => void speak(s.phone ? `${s.name}। নম্বর ${phoneWords(s.phone)}।` : `${s.name}। নম্বর নেই।`)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <Avatar name={s.name} size={52} />
            {/* the name wraps onto as many lines as it needs: never cut short */}
            <View style={styles.flex}>
              <Txt wrap size={21} weight="bold">
                {s.name}
              </Txt>
              {/* a phone number is never split across lines: it shrinks a little to fit instead */}
              <Txt numberOfLines={1} adjustsFontSizeToFit size={fontSize.bodyLg} weight="semibold" color={colors.ink2}>
                {s.phone ? phoneShown(s.phone) : 'নম্বর নেই'}
              </Txt>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${s.name} ঠিক করুন`}
              onPress={() => openForm(s)}
              style={({ pressed }) => [styles.edit, pressed && styles.pressed]}
            >
              <Icon name="edit" size={22} color={colors.ink} strokeWidth={1.8} />
            </Pressable>
            {s.phone && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${s.name}কে ফোন করুন`}
                onPress={() => void callNumber(s.phone!)}
                style={({ pressed }) => [styles.call, pressed && styles.pressed]}
              >
                <Icon name="phone" size={30} color={colors.onColor} strokeWidth={2} />
              </Pressable>
            )}
          </Pressable>
        )}
      />

      <View style={styles.bottom}>
        <Pressable accessibilityRole="button" onPress={() => openForm(null)} style={({ pressed }) => [styles.add, pressed && styles.pressed]}>
          <Icon name="plus" size={30} color={colors.onColor} strokeWidth={2.6} />
          <Txt size={fontSize.button} weight="bold" color={colors.onColor}>
            নতুন সাপ্লায়ার
          </Txt>
        </Pressable>
      </View>

      <Modal visible={form !== null} transparent animationType="slide" onRequestClose={closeForm}>
        <KeyboardAvoidingView behavior="height" style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.sheetTop}>
              <Txt wrap size={fontSize.label} weight="bold" style={styles.flex}>
                {form?.id ? 'সাপ্লায়ার ঠিক করুন' : 'নতুন সাপ্লায়ার'}
              </Txt>
              <Pressable accessibilityRole="button" accessibilityLabel="বন্ধ" onPress={closeForm} style={styles.close}>
                <Icon name="close" size={26} color={colors.ink} strokeWidth={2.4} />
              </Pressable>
            </View>
            <Txt size={fontSize.captionLg} weight="bold" color={colors.ink2}>
              নাম
            </Txt>
            <View style={styles.nameRow}>
              <TextInput
                accessibilityLabel="সাপ্লায়ারের নাম"
                value={form?.name ?? ''}
                onChangeText={(name) => form && setForm({ ...form, name })}
                placeholder="যেমন: রহিম ট্রেডার্স"
                placeholderTextColor={colors.muted}
                multiline
                style={[styles.input, styles.flex]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={nameVoice.listening ? 'শুনছি, থামাতে চাপুন' : 'নাম বলুন'}
                onPress={() => void sayFormName()}
                style={({ pressed }) => [styles.mic, nameVoice.listening && styles.micOn, pressed && styles.pressed]}
              >
                <Icon name="mic" size={30} color={colors.onColor} />
              </Pressable>
            </View>
            {nameVoice.listening && (
              <Txt size={fontSize.body} weight="bold" color={colors.saleDark}>
                শুনছি… নাম বলুন
              </Txt>
            )}
            <Txt size={fontSize.captionLg} weight="bold" color={colors.ink2}>
              ফোন নম্বর
            </Txt>
            <TextInput
              accessibilityLabel="ফোন নম্বর"
              value={form?.phone ?? ''}
              onChangeText={(phone) => form && setForm({ ...form, phone })}
              placeholder="যেমন: ০১৭১২৩৪৫৬৭৮"
              placeholderTextColor={colors.muted}
              keyboardType="phone-pad"
              style={styles.input}
            />
            {problem && (
              <Txt wrap size={fontSize.body} weight="bold" color={colors.bakiInk}>
                {problem}
              </Txt>
            )}
            <View style={styles.sheetButtons}>
              {form?.id && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    const s = list.find((x) => x.id === form.id);
                    closeForm();
                    if (s) setAsk({ kind: 'remove', s });
                  }}
                  style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
                >
                  <Icon name="trash" size={24} color={colors.bakiInk} />
                  <Txt size={fontSize.body} weight="bold" color={colors.bakiInk}>
                    মুছুন
                  </Txt>
                </Pressable>
              )}
              <Pressable accessibilityRole="button" onPress={submitForm} style={({ pressed }) => [styles.save, pressed && styles.pressed]}>
                <Icon name="check" size={28} color={colors.onColor} strokeWidth={2.6} />
                <Txt size={fontSize.button} weight="bold" color={colors.onColor}>
                  রাখুন
                </Txt>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <ConfirmSheet visible={ask !== null} text={askText} busy={busy} onYes={() => void yes()} onNo={() => setAsk(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  flexText: { flexShrink: 1 },
  center: { textAlign: 'center', padding: spacing.lg },
  pressed: { opacity: 0.85 },
  sayName: {
    marginHorizontal: spacing.screen,
    marginBottom: spacing.sm,
    minHeight: 72,
    borderRadius: radius.card,
    backgroundColor: colors.supplier,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  sayNameOn: { backgroundColor: colors.supplierInk },
  list: { paddingHorizontal: spacing.screen, gap: spacing.sm, paddingBottom: spacing.md },
  row: {
    backgroundColor: colors.surface,
    borderRadius: radius.button,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  edit: { width: size.iconButton, height: size.iconButton, borderRadius: radius.sm, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  call: { width: 60, height: 60, borderRadius: radius.pill, backgroundColor: colors.sale, alignItems: 'center', justifyContent: 'center' },
  bottom: { paddingHorizontal: spacing.screen, paddingBottom: spacing.sm },
  add: {
    minHeight: size.iconButton + 12,
    borderRadius: radius.pill,
    backgroundColor: colors.supplier,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(24,32,28,0.55)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.hero,
    borderTopRightRadius: radius.hero,
    padding: spacing.screen,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  sheetTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  close: { width: size.iconButton, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  input: {
    minHeight: 64,
    borderRadius: radius.card,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    fontSize: fontSize.label,
    color: colors.ink,
    fontFamily: 'HindSiliguri_600SemiBold',
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  mic: { width: 64, height: 64, borderRadius: radius.pill, backgroundColor: colors.sale, alignItems: 'center', justifyContent: 'center' },
  micOn: { backgroundColor: colors.saleDark, borderWidth: 4, borderColor: colors.micRing },
  sheetButtons: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  remove: {
    minHeight: 60,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.bakiTint,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  save: {
    flex: 1,
    minHeight: 60,
    borderRadius: radius.pill,
    backgroundColor: colors.sale,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
});
