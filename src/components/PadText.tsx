import { useEffect, useState } from 'react';
import { StyleSheet, Text, type StyleProp, type TextStyle } from 'react-native';

import { colors } from '../theme/tokens';
import { Num } from './Num';
import { Txt } from './Txt';

interface Props {
  /** What is typed so far, as shown ("২.৫"); '' = nothing yet. */
  typed: string;
  /** Shown grey after the cursor while nothing is typed. */
  placeholder: string;
  /** Before the number, e.g. "৳". */
  prefix?: string;
  size: number;
  /** The pad types here now: the cursor shows. */
  active?: boolean;
  /** The old number, which the next digit replaces: marked like selected text. */
  replacing?: boolean;
  style?: StyleProp<TextStyle>;
}

/** The number typed on the in-app NumberPad, with a blinking cursor where the next key goes. */
export function PadText({ typed, placeholder, prefix, size, active = true, replacing = false, style }: Props) {
  const before = prefix ? `${prefix} ` : '';
  return (
    <Txt size={size} weight="bold" color={typed ? colors.ink : colors.muted} style={style} accessibilityLabel={`${before}${typed || placeholder}`}>
      {replacing ? before : `${before}${typed}`}
      {replacing ? (
        <Text style={styles.old}>
          <Num weight="bold">{typed}</Num>
        </Text>
      ) : null}
      {/* key: every press shows the cursor at once, then it blinks again */}
      {active ? <Cursor key={typed} /> : null}
      {typed ? '' : placeholder}
    </Txt>
  );
}

const styles = StyleSheet.create({ old: { backgroundColor: colors.saleTint } });

const BLINK_MS = 530;
/** Not 'transparent': Android reads colour 0 inside a text as "not set" and draws the number's own colour. */
const HIDDEN = '#ffffff01';

/** Always takes its space (only its colour changes), so the number never moves. */
function Cursor() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const t = setInterval(() => setOn((v) => !v), BLINK_MS);
    return () => clearInterval(t);
  }, []);
  return <Text style={{ color: on ? colors.sale : HIDDEN }}>|</Text>;
}
