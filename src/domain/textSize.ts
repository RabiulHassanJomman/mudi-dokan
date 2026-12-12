/**
 * ⚙ › লেখার আকার: one scale for every <Txt> in the app, kept on this phone (kv-store,
 * lib/textScale). Pure TS. Icons and buttons keep their size (touch targets stay ≥ 52 px).
 */
export type TextSizeKey = 'xsmall' | 'small' | 'normal' | 'large' | 'xlarge';

export interface TextSize {
  key: TextSizeKey;
  label: string;
  scale: number;
}

export const TEXT_SIZES: readonly TextSize[] = [
  { key: 'xsmall', label: 'অনেক ছোট', scale: 0.8 },
  { key: 'small', label: 'ছোট', scale: 0.9 },
  { key: 'normal', label: 'স্বাভাবিক', scale: 1 },
  { key: 'large', label: 'বড়', scale: 1.15 },
  { key: 'xlarge', label: 'অনেক বড়', scale: 1.3 },
];

const NORMAL = TEXT_SIZES[2]!;

/** The stored key → its size; nothing stored (or unknown) = স্বাভাবিক. */
export const textSizeOf = (stored: string | null): TextSize => TEXT_SIZES.find((t) => t.key === stored) ?? NORMAL;

export const scaledSize = (size: number, scale: number): number => Math.round(size * scale);

export const textSizeWords = (t: TextSize): string => `লেখার আকার: ${t.label}।`;
