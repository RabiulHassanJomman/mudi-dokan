import { useCallback, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { useSQLiteContext } from "expo-sqlite";

import { Icon, productIcon } from "../components/Icon";
import { EntryRow } from "../components/EntryRow";
import { useDeleteEntry } from "../components/DeleteEntry";
import { entryDeleteText } from "../domain/delete";
import { EntryDetailSheet } from "../components/EntryDetailSheet";
import { ListenButton } from "../components/ListenButton";
import { Txt } from "../components/Txt";
import { historyRows } from "../db/repo";
import { addDays, dayStart, today } from "../domain/cash";
import { buildHistory, type HistoryItem } from "../domain/history";
import { leftSaid } from "../domain/customers";
import { EXAMPLE_BN } from "../domain/keyboard";
import {
  soldDayWords,
  soldLine,
  soldRows,
  soldTotal,
} from "../domain/sold";
import { formatTaka } from "../lib/bn";
import { nav } from "../lib/nav";
import { speak, stopSpeaking } from "../lib/speak";
import { useClipPlayer } from "../lib/useClipPlayer";
import { openVoice } from "../lib/voice";
import { useDataVersion } from "../sync/app";
import {
  colors,
  fontSize,
  productTiles,
  radius,
  size,
  spacing,
} from "../theme/tokens";

/**
 * আজকের বিক্রি: every sale of today (নগদ and বাকিতে) and every জমা (it counts in আজ বিক্রি), newest first. Tap a row = its summary sheet (as on home) and hear it;
 * ▶️ = hear the voice it was said with; ✏️ on a sale = ঠিক করুন (the card: goods text, amount, …). Day total below. Opens from the home "আজ বিক্রি" tile
 * and "আজকের সব বিক্রি" under the recent rows. (মাসের হিসাব moved to খাতা, Dec 14.)
 */
export default function SalesScreen() {
  const db = useSQLiteContext();
  const synced = useDataVersion();
  const clip = useClipPlayer();
  const [rows, setRows] = useState<HistoryItem[]>([]);
  const [detail, setDetail] = useState<HistoryItem | null>(null);
  const [reload, setReload] = useState(0);
  const del = useDeleteEntry(() => setReload((n) => n + 1));
  const date = today();

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void (async () => {
        const raw = await historyRows(
          db,
          dayStart(date),
          dayStart(addDays(date, 1)),
        );
        if (alive) setRows(soldRows(buildHistory(raw)));
      })();
      return () => {
        alive = false;
        stopSpeaking();
      };
    }, [db, date, synced, reload]),
  );

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="ফিরে যান"
          onPress={() => nav.back()}
          style={styles.square}
        >
          <Icon name="back" size={26} color={colors.ink} strokeWidth={2.2} />
        </Pressable>
        <Txt
          accessibilityRole="header"
          size={fontSize.heading}
          weight="bold"
          style={styles.flex}
        >
          আজকের বিক্রি
        </Txt>
        <ListenButton
          page
          text={() => soldDayWords(rows, "আজ")}
          style={styles.listen}
        />
      </View>

          <FlatList
            data={rows}
            keyExtractor={(i) => i.id}
            contentContainerStyle={styles.list}
            ListEmptyComponent={
              <Txt
                wrap
                size={fontSize.body}
                weight="medium"
                color={colors.muted}
                style={styles.empty}
              >
                {`আজ এখনো কোনো বিক্রি হয়নি। নিচের বোতাম চেপে বলুন, যেমন “${EXAMPLE_BN.sale[0]}”।`}
              </Txt>
            }
            renderItem={({ item: i }) => {
              const line = soldLine(i);
              const joma = i.kind === "joma";
              const hand = i.kind === "sales_adjust" || i.kind === "sales_fix" || i.kind === "joma_fix";
              return (
                <EntryRow
                  a11y={line.words}
                  onPress={() => {
                    setDetail(i);
                    void speak(`${line.words}${leftSaid(i.left_poisha)}`);
                  }}
                  borderColor={i.fixed ? colors.stock : "transparent"}
                  tile={{
                    icon: hand ? "edit" : joma ? "book" : i.lines === 1 ? productIcon(i.title) : "box",
                    bg: hand
                      ? colors.neutralTint
                      : joma
                        ? colors.saleTint
                        : (i.lines === 1 && productTiles[i.title]) || colors.saleTint,
                    color: colors.ink,
                  }}
                  title={line.title}
                  detail={line.detail}
                  left={i.left_poisha}
                  amount={line.amount}
                  amountColor={joma ? colors.saleDark : i.credit ? colors.bakiInk : colors.ink}
                  badge={line.badge}
                  badgeColor={joma ? colors.saleDark : colors.bakiInk}
                  onFix={
                    i.kind === "sale"
                      ? () => {
                          stopSpeaking();
                          nav.push({ pathname: "/confirm", params: { fix: `${i.table}:${i.id}` } });
                        }
                      : undefined
                  }
                  onDelete={() => del.ask({ table: i.table, id: i.id, text: entryDeleteText(i) })}
                  clip={clip}
                  audioPath={i.audio_path}
                />
              );
            }}
          />

          <View style={styles.total}>
            <Txt
              size={fontSize.label}
              weight="bold"
              color={colors.onColor}
              style={styles.flex}
            >
              মোট বিক্রি
            </Txt>
            <Txt size={fontSize.heading} weight="bold" color={colors.onColor}>
              {formatTaka(soldTotal(rows))}
            </Txt>
          </View>
      <Pressable
        accessibilityRole="button"
        onPress={() => openVoice("sale")}
        style={({ pressed }) => [styles.say, pressed && styles.pressed]}
      >
        <Icon name="mic" size={32} color={colors.onColor} />
        <Txt size={fontSize.button} weight="bold" color={colors.onColor}>
          নতুন বিক্রি বলুন
        </Txt>
      </Pressable>
      <EntryDetailSheet entry={detail} onClose={() => setDetail(null)} />
      {del.sheet}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingHorizontal: spacing.screen,
    paddingTop: spacing.screenTop,
    paddingBottom: spacing.screen,
    gap: spacing.sm,
  },
  top: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  flex: { flex: 1 },
  square: {
    width: size.iconButton,
    height: size.iconButton,
    borderRadius: radius.icon,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  listen: {
    width: size.iconButton,
    height: size.iconButton,
    borderRadius: radius.pill,
    backgroundColor: colors.dark,
    alignItems: "center",
    justifyContent: "center",
  },
  list: { gap: spacing.xs, paddingBottom: spacing.sm },
  empty: { textAlign: "center", padding: spacing.lg },
  total: {
    minHeight: size.iconButton,
    paddingHorizontal: spacing.md,
    borderRadius: radius.card,
    backgroundColor: colors.sale,
    flexDirection: "row",
    alignItems: "center",
  },
  say: {
    height: 68,
    borderRadius: radius.button,
    backgroundColor: colors.sale,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
  },
  pressed: { opacity: 0.85 },
});
