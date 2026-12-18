import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import type { SplitStage } from '../domain/goodsSplit';
import { colors } from '../theme/tokens';

const DANGER = '#B3261E';
const SIZE = 24;
const STROKE = 4;
const R = (SIZE - STROKE) / 2;
const C = 2 * Math.PI * R;

const LOOK: Record<SplitStage, { part: number; color: string }> = {
  waiting: { part: 0.25, color: colors.muted },
  sending: { part: 0.5, color: colors.baki },
  review: { part: 0.75, color: colors.baki },
  approved: { part: 1, color: colors.sale },
  rejected: { part: 1, color: DANGER },
  failed: { part: 1, color: DANGER },
  done: { part: 1, color: colors.sale },
};

/**
 * The ring at the bottom of a বাকি's icon (Dec 18): how far its goods are on the way to
 * products. ¼ waiting, ½ with Gemini (spins), ¾ waiting for review, full green approved,
 * full red rejected or not split.
 */
export function SplitRing({ stage }: { stage: SplitStage }) {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (stage !== 'sending') return;
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 1000, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => {
      loop.stop();
      spin.setValue(0);
    };
  }, [stage, spin]);
  const { part, color } = LOOK[stage];
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return (
    <View style={styles.badge} pointerEvents="none">
      <Animated.View style={stage === 'sending' ? { transform: [{ rotate }] } : undefined}>
        <Svg width={SIZE} height={SIZE}>
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={colors.divider} strokeWidth={STROKE} fill="none" />
          <Circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={R}
            stroke={color}
            strokeWidth={STROKE}
            fill="none"
            strokeLinecap={part < 1 ? 'round' : 'butt'}
            strokeDasharray={`${C * part} ${C}`}
            // start at 12 o'clock
            transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    right: -6,
    bottom: -6,
    width: SIZE + 6,
    height: SIZE + 6,
    borderRadius: (SIZE + 6) / 2,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
