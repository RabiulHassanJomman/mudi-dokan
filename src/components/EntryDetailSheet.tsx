import { Modal, Pressable, StyleSheet, View } from 'react-native';

import type { RecentEntry } from '../domain/recent';
import { recentLine } from '../domain/recent';
import { dayLabel, formatQty, formatTaka, toBnDigits } from '../lib/bn';
import { colors, fontSize, radius, spacing } from '../theme/tokens';
import { ListenButton } from './ListenButton';
import { Txt } from './Txt';

const KIND_LABEL: Record<RecentEntry['kind'], string> = {
  sale: 'বিক্রি',
  baki: 'বাকি',
  joma: 'জমা',
  expense: 'খরচ',
  owner_withdrawal: 'মালিক নিল',
  purchase: 'কেনা',
  cash_adjust: 'হাতে ক্যাশ ঠিক করা',
  sales_adjust: 'আজ বিক্রি ঠিক করা',
  sales_fix: 'বিক্রি ঠিক করা',
  baki_fix: 'বাকি ঠিক করা',
  joma_fix: 'জমা ঠিক করা',
  expense_fix: 'খরচ ঠিক করা',
};

/** Label/value rows shown when an entry row is tapped. */
function detailRows(e: RecentEntry): [string, string][] {
  const d = new Date(e.created_at);
  const time = `${toBnDigits(String(d.getHours()).padStart(2, '0'))}:${toBnDigits(String(d.getMinutes()).padStart(2, '0'))}`;
  const rows: [string, string][] = [['ধরন', KIND_LABEL[e.kind]]];
  const nameLabel = e.kind === 'baki' || e.kind === 'joma' ? 'কার' : e.kind === 'owner_withdrawal' ? 'কে' : 'জিনিস';
  rows.push([nameLabel, e.title]);
  if (e.kind === 'sale' && e.lines > 1) rows.push(['কয়টি জিনিস', toBnDigits(e.lines)]);
  if (e.quantity !== null && e.unit) rows.push(['পরিমাণ', formatQty(e.quantity, e.unit)]);
  if (e.kind === 'sale' && e.customer) rows.push(['ক্রেতা', e.customer]);
  rows.push(['টাকা', formatTaka(e.amount_poisha)]);
  if (e.kind === 'sale') rows.push(['কীভাবে', e.credit ? 'বাকিতে' : 'নগদ']);
  rows.push(['সময়', `${dayLabel(e.created_at)}, ${time}`]);
  return rows;
}

/** Bottom sheet with one entry's summary (home recent rows, আজকের বিক্রি rows). */
export function EntryDetailSheet({ entry, onClose }: { entry: RecentEntry | null; onClose: () => void }) {
  return (
    <Modal visible={!!entry} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="বন্ধ করুন">
        <Pressable style={styles.sheet} onPress={() => {}}>
          {entry &&
            detailRows(entry).map(([k, v]) => (
              <View key={k} style={styles.detailRow}>
                <Txt size={fontSize.bodyLg} weight="medium" color={colors.ink2}>
                  {k}
                </Txt>
                <Txt size={fontSize.button} weight="bold" style={styles.detailValue}>
                  {v}
                </Txt>
              </View>
            ))}
          <View style={styles.sheetButtons}>
            <ListenButton
              text={() => entry && recentLine(entry).words}
              size={24}
              color={colors.sale}
              strokeWidth={1.8}
              style={[styles.sheetButton, { backgroundColor: colors.saleTint }]}
            >
              {(label) => (
                <Txt size={fontSize.button} weight="bold" color={colors.sale}>
                  {label}
                </Txt>
              )}
            </ListenButton>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="বন্ধ করুন"
              onPress={onClose}
              style={[styles.sheetButton, { backgroundColor: colors.sale }]}
            >
              <Txt size={fontSize.button} weight="bold" color={colors.onColor}>
                ঠিক আছে
              </Txt>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, padding: spacing.screen, gap: spacing.sm },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md, minHeight: 44 },
  detailValue: { flexShrink: 1, textAlign: 'right' },
  sheetButtons: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  sheetButton: { flex: 1, height: 56, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
});
