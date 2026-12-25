import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { inputLine, stepInput, unitChoicesFor, type ItemInput } from '../domain/dayReview';
import { UNIT_BN } from '../lib/bn';
import { colors, fonts, fontSize, numFonts, productTiles, radius, size, spacing } from '../theme/tokens';
import { Icon, productIcon } from './Icon';
import { Txt } from './Txt';

export const BLANK_ITEM: ItemInput = { product: '', quantity: '', unit: null };

/**
 * A product list, one line per product (name, quantity, price); tapping a line opens its boxes:
 * name, ✕ to remove, − quantity +, the unit (one button that opens the choices) and দাম.
 * One is open at a time, the first at the start; ➕ adds one and opens it (Dec 25).
 * দাম is for the whole line and may be empty (Dec 23). Used by বাকির যাচাই and the ✏️ card.
 */
export function ItemsEditor({ rows, onRows }: { rows: ItemInput[]; onRows: (rows: ItemInput[]) => void }) {
  const [open, setOpen] = useState<number | null>(0);
  const [units, setUnits] = useState(false);
  const show = (k: number | null) => {
    setOpen(k);
    setUnits(false);
  };
  return (
    <>
      {rows.map((v, k) => {
        const put = (next: ItemInput) => onRows(rows.map((x, j) => (j === k ? next : x)));
        const line = inputLine(v);
        const isOpen = open === k;
        return (
          <View key={k} style={styles.item}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={[line.title, line.detail, line.price === '—' ? '' : line.price, line.problem].filter(Boolean).join(', ')}
              accessibilityState={{ expanded: isOpen }}
              onPress={() => show(isOpen ? null : k)}
              style={({ pressed }) => [styles.head, pressed && styles.pressed]}
            >
              <View style={[styles.tile, { backgroundColor: productTiles[v.product.trim()] ?? colors.neutralTint }]}>
                <Icon name={productIcon(v.product.trim())} size={26} color={colors.ink} strokeWidth={1.6} />
              </View>
              <View style={styles.flex}>
                <Txt size={fontSize.label} weight="bold">
                  {line.title}
                </Txt>
                {!!line.detail && (
                  <Txt size={fontSize.captionLg} weight="semibold" color={colors.muted}>
                    {line.detail}
                  </Txt>
                )}
                {line.problem && !isOpen && (
                  <Txt size={fontSize.captionLg} weight="bold" color={colors.bakiInk}>
                    {line.problem}
                  </Txt>
                )}
              </View>
              <Txt size={fontSize.button} weight="bold" color={line.price === '—' ? colors.muted : colors.ink}>
                {line.price}
              </Txt>
              <Arrow up={isOpen} color={colors.ink2} />
            </Pressable>
            {isOpen && (
              <View style={styles.boxes}>
                <View style={styles.line}>
                  <TextInput
                    value={v.product}
                    onChangeText={(t) => put({ ...v, product: t })}
                    accessibilityLabel="জিনিসের নাম"
                    placeholder="জিনিসের নাম"
                    placeholderTextColor={colors.muted}
                    style={[styles.input, styles.flex]}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="এই জিনিস বাদ দিন"
                    onPress={() => {
                      show(null);
                      onRows(rows.filter((_, j) => j !== k));
                    }}
                    style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
                  >
                    <Icon name="close" size={22} color={colors.bakiInk} strokeWidth={2.4} />
                  </Pressable>
                </View>
                <View style={[styles.line, styles.wrap]}>
                  <View style={styles.stepper}>
                    <Step icon="minus" label="পরিমাণ কমান" onPress={() => put(stepInput(v, -1))} />
                    <TextInput
                      value={v.quantity}
                      onChangeText={(t) => put({ ...v, quantity: t })}
                      accessibilityLabel="পরিমাণ"
                      placeholder="?"
                      placeholderTextColor={colors.muted}
                      keyboardType="decimal-pad"
                      style={styles.quantity}
                    />
                    <Step icon="plus" label="পরিমাণ বাড়ান" onPress={() => put(stepInput(v, 1))} />
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={v.unit ? `একক ${UNIT_BN[v.unit]}, বদলান` : 'একক বেছে নিন'}
                    accessibilityState={{ expanded: units }}
                    onPress={() => setUnits(!units)}
                    style={({ pressed }) => [styles.unitButton, pressed && styles.pressed]}
                  >
                    <Txt size={fontSize.body} weight="bold" color={colors.onColor}>
                      {v.unit ? UNIT_BN[v.unit] : 'একক'}
                    </Txt>
                    <Arrow up={units} color={colors.onColor} />
                  </Pressable>
                  <View style={styles.price}>
                    <Txt size={fontSize.body} weight="bold" color={colors.muted}>
                      ৳
                    </Txt>
                    <TextInput
                      value={v.price ?? ''}
                      onChangeText={(t) => put({ ...v, price: t })}
                      accessibilityLabel="দাম, না বললে খালি"
                      placeholder="দাম"
                      placeholderTextColor={colors.muted}
                      keyboardType="decimal-pad"
                      style={styles.priceInput}
                    />
                  </View>
                </View>
                {units && (
                  <View style={styles.units}>
                    {unitChoicesFor(v.unit).map((u) => {
                      const on = v.unit === u.unit;
                      return (
                        <Pressable
                          key={u.unit}
                          accessibilityRole="button"
                          accessibilityState={{ selected: on }}
                          onPress={() => {
                            put({ ...v, unit: on ? null : u.unit });
                            setUnits(false);
                          }}
                          style={({ pressed }) => [styles.unit, on && styles.unitOn, pressed && styles.pressed]}
                        >
                          <Txt size={fontSize.body} weight="bold" color={on ? colors.onColor : colors.ink}>
                            {u.label}
                          </Txt>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>
            )}
          </View>
        );
      })}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          show(rows.length);
          onRows([...rows, BLANK_ITEM]);
        }}
        style={({ pressed }) => [styles.add, pressed && styles.pressed]}
      >
        <Icon name="plus" size={22} color={colors.ink} strokeWidth={2.2} />
        <Txt size={fontSize.label} weight="bold">
          জিনিস যোগ করুন
        </Txt>
      </Pressable>
    </>
  );
}

function Arrow({ up, color }: { up: boolean; color: string }) {
  return (
    <View style={{ transform: [{ rotate: up ? '-90deg' : '90deg' }] }}>
      <Icon name="forward" size={20} color={color} strokeWidth={2.6} />
    </View>
  );
}

function Step({ icon, label, onPress }: { icon: 'plus' | 'minus'; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.step, pressed && styles.pressed]}>
      <Icon name={icon} size={22} color={colors.ink} strokeWidth={2.8} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  item: { borderBottomWidth: 1, borderBottomColor: colors.divider },
  head: { minHeight: 64, paddingVertical: spacing.xxs, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  tile: { width: 48, height: 48, borderRadius: radius.icon, alignItems: 'center', justifyContent: 'center' },
  boxes: { gap: spacing.xs, paddingBottom: spacing.md },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs },
  // a long unit ("প্যাকেট") or bigger text puts দাম on its own line
  wrap: { flexWrap: 'wrap' },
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
  remove: { width: size.iconButton, height: size.iconButton, borderRadius: radius.sm, backgroundColor: colors.bakiTint, alignItems: 'center', justifyContent: 'center' },
  stepper: { height: size.iconButton, flexDirection: 'row', borderRadius: radius.sm, backgroundColor: colors.bg, overflow: 'hidden' },
  step: { width: size.iconButton, height: size.iconButton, alignItems: 'center', justifyContent: 'center' },
  quantity: {
    width: 54,
    height: size.iconButton,
    padding: 0,
    borderTopWidth: 2,
    borderBottomWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    textAlign: 'center',
    fontFamily: numFonts.bold,
    fontSize: fontSize.body,
    color: colors.ink,
  },
  unitButton: {
    minHeight: size.iconButton,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.stock,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  price: {
    flexGrow: 1,
    flexBasis: 88,
    height: size.iconButton,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xs,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
  },
  priceInput: { flex: 1, height: 48, padding: 0, fontFamily: numFonts.bold, fontSize: fontSize.body, color: colors.ink },
  units: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  unit: { minHeight: 52, minWidth: 64, flexGrow: 1, borderRadius: radius.icon, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm },
  unitOn: { backgroundColor: colors.stock, borderColor: colors.stock },
  add: {
    minHeight: size.iconButton,
    marginTop: spacing.xs,
    borderRadius: radius.tab,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
  },
  pressed: { opacity: 0.85 },
});
