import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';

import { ConfirmSheet } from './ConfirmSheet';
import { Icon } from './Icon';
import { Txt } from './Txt';
import { customerAliasMap, knownNames, renameCustomer } from '../db/repo';
import { writer } from '../device';
import { renameAsk, renameCheck, renameWords } from '../domain/rename';
import { speak, stopSpeaking } from '../lib/speak';
import { useVoiceOnce } from '../lib/useVoiceOnce';
import { syncAfterSave } from '../sync/app';
import { colors, fontSize, radius, size, spacing } from '../theme/tokens';

interface Who {
  id: string;
  name: string;
}

/**
 * নাম বদলান for a বাকি customer: a sheet with the name (type it, or 🎤 say it), রাখুন →
 * "সাজু এর নাম বদলে সাজ্জাদ রাখবো?" হ্যাঁ / না. `ask(c, to)` skips the sheet (a name already said
 * in বলুন): straight to the question. Nothing is saved without হ্যাঁ.
 */
export function useRenameCustomer(onDone: () => void) {
  const db = useSQLiteContext();
  const voice = useVoiceOnce();
  const [form, setForm] = useState<(Who & { input: string }) | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<(Who & { to: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;

  // leaving the screen stops the mic
  const stopVoice = useRef(voice.stop);
  stopVoice.current = voice.stop;
  useEffect(() => () => stopVoice.current(), []);

  /** Every other customer's name and alias: a new name may not be one of them. */
  const othersOf = async (name: string) => {
    const [names, aliases] = await Promise.all([knownNames(db), customerAliasMap(db)]);
    const otherAliases = Object.keys(aliases).filter((a) => aliases[a] !== name);
    return [...names.customers.filter((n) => n !== name), ...otherAliases];
  };

  const open = (c: Who) => {
    setProblem(null);
    setForm({ ...c, input: c.name });
    void speak(renameWords(c.name));
  };

  const close = () => {
    voice.stop();
    setForm(null);
  };

  /** 🎤: the name heard goes in the box (it can still be fixed by typing). */
  const sayName = async () => {
    if (voice.listening) return voice.stop();
    stopSpeaking();
    const heard = await voice.listen();
    const name = heard?.[0]?.trim();
    if (!name) return void speak('শুনতে পাইনি। আবার বলুন বা লিখুন।');
    setProblem(null);
    setForm((f) => (f ? { ...f, input: name } : f));
  };

  /** Check the name, then ask. Used by রাখুন and by a name said in বলুন. */
  const ask = async (c: Who, to: string): Promise<boolean> => {
    const check = renameCheck(to, c.name, await othersOf(c.name));
    if (!check.ok) {
      setProblem(check.problem);
      void speak(check.problem);
      return false;
    }
    setConfirm({ ...c, to: check.name });
    return true;
  };

  const submit = async () => {
    if (!form) return;
    voice.stop();
    if (await ask(form, form.input)) setForm(null);
  };

  const yes = async () => {
    if (!confirm || busy) return;
    setBusy(true);
    try {
      await renameCustomer(db, writer(), confirm.id, confirm.to);
      syncAfterSave();
      void speak(`নাম বদলে ${confirm.to} রাখা হয়েছে।`);
      done.current();
    } catch (e) {
      void speak('রাখা গেল না।');
      console.warn('rename failed', e);
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const element = (
    <>
      <Modal visible={form !== null} transparent animationType="slide" onRequestClose={close}>
        <KeyboardAvoidingView behavior="height" style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.top}>
              <Txt size={fontSize.label} weight="bold" style={styles.flex}>
                {form ? `${form.name} এর নাম বদলান` : ''}
              </Txt>
              <Pressable accessibilityRole="button" accessibilityLabel="বন্ধ" onPress={close} style={styles.close}>
                <Icon name="close" size={26} color={colors.ink} strokeWidth={2.4} />
              </Pressable>
            </View>
            <Txt size={fontSize.captionLg} weight="bold" color={colors.ink2}>
              নতুন নাম
            </Txt>
            <View style={styles.nameRow}>
              <TextInput
                accessibilityLabel="নতুন নাম"
                value={form?.input ?? ''}
                onChangeText={(input) => {
                  setProblem(null);
                  setForm((f) => (f ? { ...f, input } : f));
                }}
                selectTextOnFocus
                multiline
                placeholder="যেমন: সাজ্জাদ ভাই"
                placeholderTextColor={colors.muted}
                style={[styles.input, styles.flex]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={voice.listening ? 'শুনছি, থামাতে চাপুন' : 'নাম বলুন'}
                onPress={() => void sayName()}
                style={({ pressed }) => [styles.mic, voice.listening && styles.micOn, pressed && styles.pressed]}
              >
                <Icon name="mic" size={30} color={colors.onColor} />
              </Pressable>
            </View>
            {voice.listening && (
              <Txt size={fontSize.body} weight="bold" color={colors.saleDark}>
                শুনছি… নতুন নাম বলুন
              </Txt>
            )}
            {problem && (
              <Txt size={fontSize.body} weight="bold" color={colors.bakiInk}>
                {problem}
              </Txt>
            )}
            <Pressable accessibilityRole="button" onPress={() => void submit()} style={({ pressed }) => [styles.save, pressed && styles.pressed]}>
              <Icon name="check" size={28} color={colors.onColor} strokeWidth={2.6} />
              <Txt size={fontSize.button} weight="bold" color={colors.onColor}>
                রাখুন
              </Txt>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <ConfirmSheet
        visible={confirm !== null}
        text={confirm ? renameAsk(confirm.name, confirm.to) : ''}
        busy={busy}
        onYes={() => void yes()}
        onNo={() => setConfirm(null)}
      />
    </>
  );

  return { open, ask, element };
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  backdrop: { flex: 1, backgroundColor: 'rgba(24,32,28,0.55)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.hero,
    borderTopRightRadius: radius.hero,
    padding: spacing.screen,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  close: { width: size.iconButton, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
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
  mic: { width: 64, height: 64, borderRadius: radius.pill, backgroundColor: colors.sale, alignItems: 'center', justifyContent: 'center' },
  micOn: { backgroundColor: colors.saleDark, borderWidth: 4, borderColor: colors.micRing },
  save: {
    minHeight: 60,
    marginTop: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.sale,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
});
