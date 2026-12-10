import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet } from 'react-native';

import { formatNumber } from '../lib/bn';
import { nav } from '../lib/nav';
import type { SyncStatus } from '../sync/controller';
import { PHASE_BN, syncBadge, unsentWords, type SyncBadge as Badge } from '../sync/words';
import { colors, fontSize, radius, size } from '../theme/tokens';
import { Icon } from './Icon';
import { Txt } from './Txt';

/** A quick sync still shows this long, so it doesn't just flicker. */
const SENDING_MIN_MS = 1_000;
const DONE_MS = 3_000;

export type Shown = Badge | { kind: 'done' } | null;

/** Badge with the two timings: sending holds a moment, then ✓ for a few seconds. */
export function useShownBadge(status: SyncStatus | null): Shown {
  const badge = syncBadge(status);
  const kind = badge?.kind ?? null;
  const count = badge?.kind === 'unsent' ? badge.count : 0;
  const [shown, setShown] = useState<Shown>(badge);
  const sendingSince = useRef(kind === 'sending' ? Date.now() : 0);

  useEffect(() => {
    if (kind === 'sending') {
      sendingSince.current ||= Date.now();
      setShown({ kind });
      return;
    }
    const sent = sendingSince.current !== 0;
    const wait = sent ? Math.max(0, SENDING_MIN_MS - (Date.now() - sendingSince.current)) : 0;
    const timers = [
      setTimeout(() => {
        sendingSince.current = 0;
        if (kind === 'unsent') setShown({ kind, count });
        else if (kind === 'problem') setShown({ kind });
        else if (sent && status?.phase === 'idle') {
          setShown({ kind: 'done' });
          timers.push(setTimeout(() => setShown(null), DONE_MS));
        } else setShown(null);
      }, wait),
    ];
    return () => timers.forEach(clearTimeout);
  }, [kind, count, status?.phase]);

  return shown;
}

/** Sending: the cloud bobs up and down. ✓: it pops in. Everything else stays still. */
function useBadgeMotion(kind: NonNullable<Shown>['kind'] | null) {
  const lift = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (kind === 'sending') {
      const step = (toValue: number) =>
        Animated.timing(lift, { toValue, duration: 350, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
      const bob = Animated.loop(Animated.sequence([step(-4), step(0)]));
      bob.start();
      return () => {
        bob.stop();
        lift.setValue(0);
      };
    }
    if (kind === 'done') {
      scale.setValue(0.5);
      const pop = Animated.spring(scale, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true });
      pop.start();
      return () => {
        pop.stop();
        scale.setValue(1);
      };
    }
    return undefined;
  }, [kind, lift, scale]);

  return { transform: [{ translateY: lift }, { scale }] };
}

/** The small cloud beside 🔊: never pops up or speaks by itself; tap → সিঙ্ক screen. */
export function SyncBadge({ status, shown }: { status: SyncStatus | null; shown: Shown }) {
  const motion = useBadgeMotion(shown?.kind ?? null);
  if (!shown || !status) return null;
  const look = {
    sending: { icon: 'cloudSync', color: colors.ink2, label: PHASE_BN.syncing },
    done: { icon: 'cloudCheck', color: colors.sale, label: PHASE_BN.idle },
    unsent: { icon: 'cloud', color: colors.baki, label: unsentWords(status) },
    problem: { icon: 'cloudAlert', color: colors.baki, label: PHASE_BN[status.phase] },
  } as const;
  const { icon, color, label } = look[shown.kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => nav.push('/sync')}
      style={({ pressed }) => [styles.button, pressed && { opacity: 0.85 }]}
    >
      <Animated.View style={motion}>
        <Icon name={icon} size={28} color={color} strokeWidth={2} />
      </Animated.View>
      {shown.kind === 'unsent' && (
        <Txt size={fontSize.captionLg} weight="bold" color={color}>
          {formatNumber(shown.count)}
        </Txt>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minWidth: size.iconButton,
    height: size.iconButton,
    paddingHorizontal: 6,
    borderRadius: radius.icon,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
});
