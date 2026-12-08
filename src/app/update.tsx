import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { openInstallSettings } from '../../modules/app-update';
import { ConfirmSheet } from '../components/ConfirmSheet';
import { Icon } from '../components/Icon';
import { Txt } from '../components/Txt';
import { deviceEvents } from '../db/devices';
import { getDevice } from '../device';
import { adminIds } from '../domain/devices';
import { BUILD } from '../lib/buildInfo';
import { toBnDigits } from '../lib/bn';
import { nav } from '../lib/nav';
import { speak, stopSpeaking } from '../lib/speak';
import { useDataVersion } from '../sync/app';
import { cancelInstall, installNow, publishNow, useAppUpdate } from '../update/app';
import { PUBLISH_BLOCKED_BN, UPDATE_WORDS, canPublish } from '../update/notice';
import { colors, fontSize, radius, size, spacing } from '../theme/tokens';

const versionBn = (v: string) => toBnDigits(v);

/**
 * ⚙ › অ্যাপ আপডেট. Every phone: "নতুন আপডেট আছে" → আপডেট করুন (Drive download → Android's
 * install screen, one tap; the first time Android asks to allow installs from this app).
 * অ্যাডমিন: "সব ফোনে আপডেট পাঠান" sends this phone's own version to every phone.
 */
export default function UpdateScreen() {
  const db = useSQLiteContext();
  const version = useDataVersion();
  const u = useAppUpdate();
  const [admin, setAdmin] = useState(false);
  const [ask, setAsk] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void deviceEvents(db).then((e) => alive && setAdmin(adminIds(e).has(getDevice().id)));
      return () => {
        alive = false;
        stopSpeaking();
      };
    }, [db, version]),
  );

  const check = canPublish({ isAdmin: admin, signedIn: !!u.account, myCode: u.myCode, notice: u.notice });
  const busy = u.phase === 'downloading' || u.phase === 'sending';

  const update = async () => {
    void speak(UPDATE_WORDS.downloading);
    const r = await installNow();
    if (r.ok) void speak(UPDATE_WORDS.installTap);
    else if (r.reason === 'needs_permission') void speak(UPDATE_WORDS.needsPermission);
    else if (r.reason === 'no_access') void speak(u.account ? UPDATE_WORDS.noDrive : PUBLISH_BLOCKED_BN.not_signed_in);
    else if (r.reason === 'offline' || r.reason === 'download') void speak(UPDATE_WORDS.download);
    else if (r.reason === 'bad_file') void speak(UPDATE_WORDS.badFile);
    else if (r.reason === 'installer') void speak(UPDATE_WORDS.installer);
  };

  const send = async () => {
    setAsk(false);
    void speak(UPDATE_WORDS.sending);
    const r = await publishNow();
    void speak(r.ok ? UPDATE_WORDS.published : r.reason === 'no_access' ? UPDATE_WORDS.noDrive : UPDATE_WORDS.publishFailed);
  };

  const readScreen = () => {
    void speak(
      [
        `অ্যাপ আপডেট। এই ফোনে ভার্সন ${versionBn(BUILD.version)}।`,
        u.available ? UPDATE_WORDS.available : UPDATE_WORDS.upToDate,
        u.phase === 'needs_permission' ? UPDATE_WORDS.needsPermission : '',
        admin ? (check === 'ok' ? 'আপনি অ্যাডমিন: এই ফোনের ভার্সন সব ফোনে পাঠাতে নিচের বোতাম চাপুন।' : PUBLISH_BLOCKED_BN[check]) : '',
      ].join(' '),
    );
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="ফিরে যান" onPress={() => nav.back()} style={styles.back}>
          <Icon name="back" size={26} color={colors.ink} strokeWidth={2.2} />
        </Pressable>
        <Txt accessibilityRole="header" size={fontSize.headingLg} weight="bold" style={styles.flex}>
          অ্যাপ আপডেট
        </Txt>
        <Pressable accessibilityRole="button" accessibilityLabel="শুনুন" onPress={readScreen} style={styles.listen}>
          <Icon name="speaker" size={26} color={colors.onColor} strokeWidth={2} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.card}>
          <Txt size={fontSize.captionLg} weight="semibold" color={colors.muted}>
            এই ফোনে
          </Txt>
          <Txt size={fontSize.label} weight="bold">
            ভার্সন {versionBn(BUILD.version)}
          </Txt>
        </View>

        {!u.supported ? null : u.available && u.notice ? (
          <View style={[styles.card, styles.newCard]}>
            <Txt size={fontSize.label} weight="bold" color={colors.bakiInk}>
              নতুন আপডেট আছে: {versionBn(u.notice.version_name)}
            </Txt>
            <Txt wrap size={fontSize.body} weight="semibold" color={colors.bakiInk}>
              {`হিসাব সব থাকবে। আকার ${toBnDigits(Math.round(u.notice.size / 1_000_000))} MB, Wi-Fi থাকলে ভালো।`}
            </Txt>

            {u.phase === 'needs_permission' ? (
              <>
                <Txt wrap size={fontSize.body} weight="bold" color={colors.ink}>
                  একবার অনুমতি দিতে হবে: পরের পাতায় &quot;এই উৎস থেকে অনুমতি দিন&quot; চালু করে ফিরে আসুন।
                </Txt>
                <BigButton text="অনুমতি দিন" icon="check" onPress={() => openInstallSettings()} />
                <SmallButton text="এখন না" onPress={cancelInstall} />
              </>
            ) : (
              <BigButton
                text={u.phase === 'downloading' ? 'নামানো হচ্ছে…' : 'আপডেট করুন'}
                icon="up"
                busy={u.phase === 'downloading'}
                disabled={busy}
                onPress={() => void update()}
              />
            )}
          </View>
        ) : (
          <View style={styles.card}>
            <View style={styles.okRow}>
              <Icon name="check" size={28} color={colors.saleDark} strokeWidth={2.4} />
              <Txt wrap size={fontSize.label} weight="bold" color={colors.saleDark} style={styles.flex}>
                সবচেয়ে নতুন অ্যাপ আছে
              </Txt>
            </View>
          </View>
        )}

        {admin && u.supported && (
          <View style={styles.card}>
            <Txt size={fontSize.captionLg} weight="bold" color={colors.muted}>
              অ্যাডমিন
            </Txt>
            <Txt wrap size={fontSize.body} weight="semibold" color={colors.ink2}>
              এই ফোনের ভার্সন সব ফোনে পাঠান। প্রত্যেক ফোনে &quot;নতুন আপডেট আছে&quot; দেখাবে, তারা একবার ইনস্টল চাপবে।
            </Txt>
            {check === 'ok' ? (
              <BigButton
                text={u.phase === 'sending' ? 'পাঠানো হচ্ছে…' : 'সব ফোনে আপডেট পাঠান'}
                icon="phone"
                busy={u.phase === 'sending'}
                disabled={busy}
                tone="sale"
                onPress={() => setAsk(true)}
              />
            ) : (
              <Txt wrap size={fontSize.body} weight="bold" color={colors.saleDark}>
                {PUBLISH_BLOCKED_BN[check]}
              </Txt>
            )}
            {u.notice && (
              <Txt wrap size={fontSize.captionLg} weight="medium" color={colors.muted}>
                শেষ পাঠানো: ভার্সন {versionBn(u.notice.version_name)}
              </Txt>
            )}
          </View>
        )}
      </ScrollView>

      <ConfirmSheet
        visible={ask}
        text={`এই ফোনের ভার্সন ${versionBn(BUILD.version)} সব ফোনে পাঠাবো? ঠিক আছে?`}
        onYes={() => void send()}
        onNo={() => setAsk(false)}
      />
    </SafeAreaView>
  );
}

function BigButton({
  text,
  icon,
  onPress,
  busy,
  disabled,
  tone = 'baki',
}: {
  text: string;
  icon: 'up' | 'check' | 'phone';
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  tone?: 'baki' | 'sale';
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.big, { backgroundColor: tone === 'sale' ? colors.sale : colors.baki }, (pressed || disabled) && styles.pressed]}
    >
      {busy ? <ActivityIndicator color={colors.onColor} /> : <Icon name={icon} size={28} color={colors.onColor} strokeWidth={2.2} />}
      <Txt size={fontSize.label} weight="bold" color={colors.onColor}>
        {text}
      </Txt>
    </Pressable>
  );
}

function SmallButton({ text, onPress }: { text: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.small, pressed && styles.pressed]}>
      <Txt size={fontSize.body} weight="bold" color={colors.ink2}>
        {text}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.screen, gap: spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xl },
  flex: { flex: 1 },
  back: { width: size.iconButton, height: size.iconButton, borderRadius: radius.icon, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  listen: { width: size.iconButton, height: size.iconButton, borderRadius: radius.pill, backgroundColor: colors.dark, alignItems: 'center', justifyContent: 'center' },
  body: { gap: spacing.md, paddingBottom: spacing.xl },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg, gap: spacing.sm },
  newCard: { backgroundColor: colors.bakiTint, borderWidth: 2, borderColor: colors.bakiBorder },
  okRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  big: { minHeight: 64, borderRadius: radius.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.md },
  small: { minHeight: 56, borderRadius: radius.icon, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.8 },
});
