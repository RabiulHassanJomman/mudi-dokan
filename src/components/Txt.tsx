import { Children } from 'react';
import { StyleSheet, Text, type TextProps } from 'react-native';

import { colors, fonts, fontSize } from '../theme/tokens';
import { Num } from './Num';
import { scaledSize } from '../domain/textSize';
import { useTextSize } from '../lib/textScale';

type Weight = keyof typeof fonts;

interface Props extends TextProps {
  size?: number;
  weight?: Weight;
  color?: string;
  /** Kept for older call sites: every <Txt> wraps now (nothing is cut off at any text size). */
  wrap?: boolean;
  /** Not scaled by ⚙ › লেখার আকার (the bottom tabs: a fixed-size bar with four labels). */
  fixed?: boolean;
  /** Line height ÷ size (default 1.35); lower = lines closer together. */
  leading?: number;
}

/**
 * Text in Hind Siliguri, numbers in Noto Sans Bengali (<Num>). Android needs one font family
 * per weight, so weight picks the family instead of fontWeight. `size` is scaled by ⚙ › লেখার আকার.
 */
export function Txt({ size: base = fontSize.body, weight = 'semibold', color = colors.ink, wrap: _wrap, fixed = false, leading = 1.35, style, children, ...rest }: Props) {
  // ⚙ › লেখার আকার
  const scale = useTextSize().scale;
  const size = fixed ? base : scaledSize(base, scale);
  return (
    <Text
      // Text wraps onto as many lines as it needs, so no size (⚙ › লেখার আকার or the phone's
      // own font size) cuts anything off. Only the fixed-size tab labels stay on one line.
      numberOfLines={fixed ? 1 : undefined}
      textBreakStrategy="simple"
      {...rest}
      style={[styles.base, { fontFamily: fonts[weight], fontSize: size, color, lineHeight: Math.round(size * leading) }, style]}
    >
      {/* {a} text {b} in JSX is several string children: each one gets its numbers */}
      {Children.map(children, (c) => (typeof c === 'string' ? <Num weight={weight}>{c}</Num> : c))}
      {/* Android lays Bangla out about a pixel narrower than React Native measured it, so a last
          word that only just fit drops onto a hidden line ("লিখুন" → "লিখু", "অনেক বড়" → "অনেক").
          SLACK = no-break space (measured, sticks to the last word, so a word that only just fits
          wraps already when measured) + thin space (measured, but hangs past the edge when drawn). */}
      {fixed ? null : SLACK}
    </Text>
  );
}

const SLACK = '\u00A0\u2009';

const styles = StyleSheet.create({
  // Bangla glyphs sit lower than Latin; keep Android's extra font padding off for even boxes
  base: { includeFontPadding: false },
});
