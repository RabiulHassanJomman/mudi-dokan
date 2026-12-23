import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { installedVersionCode } from '../../modules/app-update';
import { getWhatsNewSeen, markWhatsNewSeen } from '../device';
import { whatsNew, whatsNewWords } from '../domain/whatsNew';
import { speak, stopSpeaking } from '../lib/speak';
import { colors, fontSize, radius, spacing } from '../theme/tokens';
import { Icon } from './Icon';
import { ListenButton } from './ListenButton';
import { Txt } from './Txt';

/** On home, once after each app update: what is new (domain/whatsNew), read aloud; ঠিক আছে closes it for good. */
export function WhatsNewNotice() {
  const [things, setThings] = useState(() => {
    const code = installedVersionCode();
    return code > 0 ? whatsNew(getWhatsNewSeen(), code) : [];
  });
  const shown = things.length > 0;
  useEffect(() => {
    if (shown) void speak(whatsNewWords(things));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);
  const close = () => {
    stopSpeaking();
    markWhatsNewSeen(installedVersionCode());
    setThings([]);
  };
  return (
    <Modal visible={shown} transparent animationType="fade" onRequestClose={close}>
      <View style={styles.backdrop}>
        <View style={styles.box}>
          <View style={styles.head}>
            <Txt accessibilityRole="header" size={fontSize.button} weight="bold" style={styles.flex}>
              নতুন কী এসেছে
            </Txt>
            <ListenButton page text={whatsNewWords(things)} size={24} strokeWidth={1.8} style={styles.listen} />
          </View>
          <ScrollView style={styles.list} contentContainerStyle={styles.listBody}>
            {things.map((n) => (
              <View key={n.id} style={styles.row}>
                <View style={styles.tile}>
                  <Icon name={n.icon} size={26} color={colors.saleDark} strokeWidth={1.8} />
                </View>
                <View style={styles.flex}>
                  <Txt wrap size={fontSize.label} weight="bold">
                    {n.title}
                  </Txt>
                  <Txt wrap size={fontSize.body} weight="medium" color={colors.ink2}>
                    {n.text}
                  </Txt>
                </View>
              </View>
            ))}
          </ScrollView>
          <Pressable accessibilityRole="button" onPress={close} style={({ pressed }) => [styles.ok, pressed && styles.pressed]}>
            <Icon name="check" size={28} color={colors.onColor} strokeWidth={2.4} />
            <Txt size={fontSize.label} weight="bold" color={colors.onColor}>
              ঠিক আছে
            </Txt>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: spacing.screen },
  box: { maxHeight: '80%', backgroundColor: colors.surface, borderRadius: radius.section, padding: spacing.xl, gap: spacing.lg },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  listen: { width: 52, height: 52, borderRadius: radius.pill, backgroundColor: colors.dark, alignItems: 'center', justifyContent: 'center' },
  list: { flexGrow: 0, flexShrink: 1 },
  listBody: { gap: spacing.lg },
  row: { flexDirection: 'row', gap: spacing.md },
  tile: { width: 44, height: 44, borderRadius: radius.sm, backgroundColor: colors.saleTint, alignItems: 'center', justifyContent: 'center' },
  ok: { minHeight: 64, borderRadius: radius.section, backgroundColor: colors.sale, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  pressed: { opacity: 0.85 },
});
