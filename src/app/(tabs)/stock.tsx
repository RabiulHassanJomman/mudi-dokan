import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BoughtList, useBoughtDay } from '../../components/BoughtList';
import { Icon } from '../../components/Icon';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Txt } from '../../components/Txt';
import { boughtDayWords } from '../../domain/bought';
import { today } from '../../domain/cash';
import { EXAMPLE_BN } from '../../domain/keyboard';
import { nav } from '../../lib/nav';
import { stopSpeaking } from '../../lib/speak';
import { openVoice } from '../../lib/voice';
import { colors, fontSize, radius, spacing } from '../../theme/tokens';

/**
 * মাল: what was bought (কেনা) today — one row per purchase, name and taka paid, the day's
 * total below. Not a stock count. 🕘 opens past days (stock-history); "নতুন মাল বলুন" opens
 * the বলুন screen on the purchase tab.
 */
export default function StockScreen() {
  const { rows, reload } = useBoughtDay(today());

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <ScreenHeader
        title="আজ কেনা মাল"
        listen={() => boughtDayWords(rows, 'আজ')}
        onHistory={() => {
          stopSpeaking();
          nav.push('/stock-history');
        }}
      />
      <BoughtList rows={rows} onDeleted={reload} empty={`আজ এখনো কোনো মাল কেনা হয়নি। নিচের বোতাম চেপে বলুন, যেমন “${EXAMPLE_BN.purchase[0]}”।`} />
      <View style={styles.bottom}>
        <Pressable
          accessibilityRole="button"
          onPress={() => openVoice('purchase')}
          style={({ pressed }) => [styles.say, pressed && styles.pressed]}
        >
          <Icon name="mic" size={32} color={colors.onColor} />
          <Txt size={fontSize.button} weight="bold" color={colors.onColor}>
            নতুন মাল বলুন
          </Txt>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  bottom: { paddingHorizontal: spacing.screen, paddingVertical: 10 },
  say: {
    height: 68,
    borderRadius: radius.button,
    backgroundColor: colors.stock,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  pressed: { opacity: 0.85 },
});
