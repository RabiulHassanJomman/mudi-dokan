import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { speak, stopSpeaking } from '../lib/speak';
import { useVoiceOnce } from '../lib/useVoiceOnce';
import { colors, fonts, fontSize, radius, size, spacing } from '../theme/tokens';
import { Icon } from './Icon';
import { Txt } from './Txt';

interface Props {
  visible: boolean;
  /** "মালের নাম" */
  title: string;
  initial: string;
  /** Known names closest to what is typed (best first). */
  suggest: (text: string) => string[];
  onDone: (name: string) => void;
  onClose: () => void;
  /** Several lines and an empty answer allowed: the বাকি / নগদ goods text ("২ কেজি আটা, ৫ কেজি চাল"). */
  long?: boolean;
  placeholder?: string;
  /** What a chip shows (default: the suggestion itself), e.g. only the goods item it finishes. */
  chipLabel?: (suggestion: string) => string;
}

/**
 * A name typed or said (🎤), not only picked from chips: the confirm card's product name
 * (a new product, or a known one by another spelling). Closest known names as chips.
 */
export function NameSheet({ visible, title, initial, suggest, onDone, onClose, long = false, placeholder = 'নাম লিখুন', chipLabel }: Props) {
  const [text, setText] = useState(initial);
  const voice = useVoiceOnce();
  useEffect(() => {
    if (visible) setText(initial);
  }, [visible, initial]);
  useEffect(() => {
    if (!visible) voice.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const say = async () => {
    stopSpeaking();
    const heard = await voice.listen();
    if (heard?.[0]) setText(heard[0]);
    else void speak('শুনতে পাইনি। আবার বলুন বা লিখুন।');
  };
  const chips = text.trim() ? suggest(text).filter((n) => n !== text.trim()).slice(0, 4) : [];
  const done = (n: string) => {
    voice.stop();
    if (n.trim() || long) onDone(n.trim());
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="height" style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.top}>
            <Txt size={fontSize.label} weight="bold" style={styles.flex}>
              {title}
            </Txt>
            <Pressable accessibilityRole="button" accessibilityLabel="বন্ধ" onPress={onClose} style={styles.close}>
              <Icon name="close" size={26} color={colors.ink} strokeWidth={2.4} />
            </Pressable>
          </View>
          <View style={styles.row}>
            <TextInput
              value={text}
              onChangeText={setText}
              onSubmitEditing={long ? undefined : () => done(text)}
              returnKeyType={long ? 'default' : 'done'}
              multiline={long}
              autoFocus={false}
              accessibilityLabel={title}
              placeholder={placeholder}
              placeholderTextColor={colors.muted}
              style={[styles.input, long && styles.inputLong]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="নাম বলুন"
              onPress={() => (voice.listening ? voice.stop() : void say())}
              style={[styles.mic, voice.listening && styles.micOn]}
            >
              <Icon name="mic" size={28} color={colors.onColor} />
            </Pressable>
          </View>
          {voice.listening && (
            <Txt size={fontSize.body} weight="bold" color={colors.saleDark}>
              শুনছি… নাম বলুন
            </Txt>
          )}
          {chips.length > 0 && (
            <View style={styles.chips}>
              {chips.map((n) => (
                // goods text (long): a chip finishes the item being typed and the box stays open for the next
                <Pressable
                  key={n}
                  accessibilityRole="button"
                  onPress={() => (long ? setText(`${n}, `) : done(n))}
                  style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
                >
                  <Txt size={fontSize.body} weight="bold">
                    {chipLabel ? chipLabel(n) : n}
                  </Txt>
                </Pressable>
              ))}
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !text.trim() && !long }}
            onPress={() => done(text)}
            style={({ pressed }) => [styles.ok, !text.trim() && !long && styles.off, pressed && styles.pressed]}
          >
            <Icon name="check" size={30} color={colors.onColor} strokeWidth={2.6} />
            <Txt size={fontSize.button} weight="bold" color={colors.onColor}>
              {long ? (text.trim() ? 'রাখুন' : 'মাল খালি রাখুন') : text.trim() ? `“${text.trim()}” রাখুন` : 'ঠিক আছে'}
            </Txt>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  inputLong: { height: undefined, minHeight: 60, maxHeight: 220, paddingVertical: 10 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.hero,
    borderTopRightRadius: radius.hero,
    padding: spacing.screen,
    paddingBottom: spacing.xl,
    gap: spacing.md,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  close: {
    width: size.iconButton,
    height: size.iconButton,
    borderRadius: radius.icon,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  input: {
    flex: 1,
    height: 60,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.icon,
    paddingHorizontal: spacing.lg,
    paddingVertical: 0,
    backgroundColor: colors.surface,
    fontFamily: fonts.bold,
    fontSize: fontSize.button,
    color: colors.ink,
  },
  mic: {
    width: 60,
    height: 60,
    borderRadius: radius.pill,
    backgroundColor: colors.sale,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micOn: { backgroundColor: colors.saleDark, borderWidth: 4, borderColor: colors.micRing },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: {
    minHeight: 52,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.stock,
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  ok: {
    height: 72,
    borderRadius: radius.button,
    backgroundColor: colors.sale,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  off: { opacity: 0.5 },
  pressed: { opacity: 0.85 },
});
