import { useCallback, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { useSQLiteContext } from "expo-sqlite";

import { Icon, productIcon } from "../components/Icon";
import { ClipIcon } from "../components/ClipIcon";
import { RowLines } from "../components/RowLines";
import { EntryDetailSheet } from "../components/EntryDetailSheet";
import { ListenButton } from "../components/ListenButton";
import { Txt } from "../components/Txt";
import { historyRows } from "../db/repo";
import { addDays, dayStart, today } from "../domain/cash";
import { buildHistory, type HistoryItem } from "../domain/history";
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
    }, [db, date, synced]),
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
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${line.words} শুনুন`}
                  onPress={() => {
                    setDetail(i);
                    void speak(line.words);
                  }}
                  style={({ pressed }) => [
                    styles.row,
                    i.fixed && styles.rowFixed,
                    pressed && styles.pressed,
                  ]}
                >
                  <RowLines
                    leadWidth={44}
                    lead={
                      <View
                        style={[
                          styles.tile,
                          {
                            backgroundColor:
                              (i.kind === "sales_adjust" || i.kind === "sales_fix" || i.kind === "joma_fix")
                                ? colors.neutralTint
                                : joma
                                  ? colors.saleTint
                                  : (i.lines === 1 && productTiles[i.title]) ||
                                    colors.saleTint,
                          },
                        ]}
                      >
                        <Icon
                          name={
                            (i.kind === "sales_adjust" || i.kind === "sales_fix" || i.kind === "joma_fix")
                              ? "edit"
                              : joma
                                ? "book"
                                : i.lines === 1
                                  ? productIcon(i.title)
                                  : "box"
                          }
                          size={26}
                          color={colors.ink}
                          strokeWidth={1.6}
                        />
                      </View>
                    }
                    text={
                      <>
                        <Txt wrap size={fontSize.bodyLg} weight="bold">
                          {line.title}
                        </Txt>
                        <Txt
                          wrap
                          size={fontSize.captionLg}
                          weight="medium"
                          color={colors.ink2}
                        >
                          {line.detail}
                        </Txt>
                      </>
                    }
                    money={
                      <>
                        <Txt
                          size={fontSize.label}
                          weight="bold"
                          color={
                            joma
                              ? colors.saleDark
                              : i.credit
                                ? colors.bakiInk
                                : colors.ink
                          }
                        >
                          {line.amount}
                        </Txt>
                        {line.badge && (
                          <Txt
                            size={fontSize.caption}
                            weight="bold"
                            color={joma ? colors.saleDark : colors.bakiInk}
                          >
                            {line.badge}
                          </Txt>
                        )}
                      </>
                    }
                    buttons={
                      <>
                        {i.kind === "sale" && (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`${line.title} ঠিক করুন`}
                            onPress={() => {
                              stopSpeaking();
                              nav.push({ pathname: "/confirm", params: { fix: `${i.table}:${i.id}` } });
                            }}
                            style={styles.edit}
                          >
                            <Icon name="edit" size={22} color={colors.ink} strokeWidth={1.8} />
                          </Pressable>
                        )}
                        {i.audio_path ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`${line.title}, রেকর্ড শুনুন`}
                            onPress={() => clip.toggle(i.audio_path)}
                            style={styles.play}
                          >
                            <ClipIcon
                              state={clip.icon(i.audio_path)}
                              size={24}
                              color={colors.sale}
                            />
                          </Pressable>
                        ) : (
                          // no clip (typed, or Android < 13): ▶️ hidden, the row keeps its shape
                          <View style={[styles.play, styles.noClip]} />
                        )}
                      </>
                    }
                  />
                </Pressable>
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
  row: {
    minHeight: 64,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    gap: spacing.xxs,
    borderWidth: 3,
    borderColor: "transparent",
  },
  rowFixed: { borderColor: colors.stock },
  play: {
    width: size.iconButton,
    height: size.iconButton,
    borderRadius: radius.pill,
    backgroundColor: colors.saleTint,
    alignItems: "center",
    justifyContent: "center",
  },
  noClip: { opacity: 0 },
  tile: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  right: { alignItems: "flex-end" },
  edit: {
    width: size.iconButton,
    height: size.iconButton,
    alignItems: "center",
    justifyContent: "center",
  },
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
