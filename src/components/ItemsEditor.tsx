import { useEffect, useRef, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { unitChoicesFor, type ItemInput } from '../domain/dayReview';
import { toBnDigits } from '../lib/bn';
import { colors, fonts, fontSize, radius, size, spacing } from '../theme/tokens';
import { Icon } from './Icon';
import { Txt } from './Txt';

export const BLANK_ITEM: ItemInput = { product: '', quantity: '', unit: null };

/**
 * A product list, one block per product: name, পরিমাণ, একক chips, ✕ to remove; ➕ adds one.
 * দাম is for the whole line and may be empty (Dec 23). Used by বাকির যাচাই and the ✏️ card.
 */
export function ItemsEditor({ rows, onRows }: { rows: ItemInput[]; onRows: (rows: ItemInput[]) => void }) {
  return (
    <>
      {rows.map((v, k) => {
        const set = (p: Partial<ItemInput>) => onRows(rows.map((x, j) => (j === k ? { ...x, ...p } : x)));
        return (
          <View key={k} style={styles.editRow}>
            <Txt size={fontSize.label} weight="bold">
              {`জিনিস ${toBnDigits(k + 1)}`}
            </Txt>
            <View style={styles.line}>
              <View style={styles.field}>
                <Txt size={fontSize.captionLg} weight="semibold" color={colors.ink2}>
                  জিনিসের নাম
                </Txt>
                <TextInput
                  value={v.product}
                  onChangeText={(t) => set({ product: t })}
                  accessibilityLabel="জিনিসের নাম"
                  placeholder="যেমন: চাল"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="এই জিনিস বাদ দিন"
                onPress={() => onRows(rows.filter((_, j) => j !== k))}
                style={styles.remove}
              >
                <Icon name="close" size={22} color={colors.bakiInk} strokeWidth={2.4} />
              </Pressable>
            </View>
            <View style={styles.line}>
              <View style={[styles.field, styles.small]}>
                <Txt size={fontSize.captionLg} weight="semibold" color={colors.ink2}>
                  পরিমাণ
                </Txt>
                <TextInput
                  value={v.quantity}
                  onChangeText={(t) => set({ quantity: t })}
                  accessibilityLabel="পরিমাণ"
                  placeholder="যেমন: ২"
                  placeholderTextColor={colors.muted}
                  keyboardType="decimal-pad"
                  style={styles.input}
                />
              </View>
              <View style={styles.field}>
                <Txt size={fontSize.captionLg} weight="semibold" color={colors.ink2}>
                  দাম ৳ (না বললে খালি)
                </Txt>
                <TextInput
                  value={v.price ?? ''}
                  onChangeText={(t) => set({ price: t })}
                  accessibilityLabel="দাম"
                  placeholder="যেমন: ৫০"
                  placeholderTextColor={colors.muted}
                  keyboardType="decimal-pad"
                  style={styles.input}
                />
              </View>
            </View>
            <Txt size={fontSize.captionLg} weight="semibold" color={colors.ink2}>
              একক (একটা বেছে নিন)
            </Txt>
            <UnitChips unit={v.unit} onUnit={(unit) => set({ unit })} />
          </View>
        );
      })}
      <Pressable accessibilityRole="button" onPress={() => onRows([...rows, BLANK_ITEM])} style={({ pressed }) => [styles.add, pressed && styles.pressed]}>
        <Icon name="plus" size={22} color={colors.ink} strokeWidth={2.2} />
        <Txt size={fontSize.label} weight="bold">
          জিনিস যোগ করুন
        </Txt>
      </Pressable>
    </>
  );
}

/** Unit chips, the selected one first; picking another scrolls back so it stays in view. */
function UnitChips({ unit, onUnit }: { unit: ItemInput['unit']; onUnit: (unit: ItemInput['unit']) => void }) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    scroll.current?.scrollTo({ x: 0, animated: false });
  }, [unit]);
  return (
    <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.units} keyboardShouldPersistTaps="handled">
      {unitChoicesFor(unit).map((u) => (
        <Pressable
          key={u.unit}
          accessibilityRole="button"
          accessibilityState={{ selected: unit === u.unit }}
          onPress={() => onUnit(unit === u.unit ? null : u.unit)}
          style={[styles.unit, unit === u.unit && styles.unitOn]}
        >
          <Txt size={fontSize.body} weight="bold" color={unit === u.unit ? colors.onColor : colors.ink}>
            {u.label}
          </Txt>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  editRow: { gap: spacing.xs, paddingVertical: spacing.xs, borderTopWidth: 1, borderTopColor: colors.divider },
  line: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  field: { flex: 1, gap: spacing.xxs },
  input: {
    height: size.iconButton,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 0,
    backgroundColor: colors.surface,
    fontFamily: fonts.semibold,
    fontSize: fontSize.body,
    color: colors.ink,
  },
  small: { flex: 0, width: 120 },
  remove: { width: size.iconButton, height: size.iconButton, borderRadius: radius.sm, backgroundColor: colors.bakiTint, alignItems: 'center', justifyContent: 'center' },
  units: { gap: spacing.xs },
  unit: { minHeight: 52, minWidth: 56, borderRadius: radius.pill, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md },
  unitOn: { backgroundColor: colors.stock, borderColor: colors.stock },
  add: { minHeight: size.iconButton, borderRadius: radius.button, backgroundColor: colors.bg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.lg },
  pressed: { opacity: 0.85 },
});
