import { useCallback, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { useSQLiteContext } from "expo-sqlite";

import { Icon, productIcon } from "../components/Icon";
import { ClipIcon } from "../components/ClipIcon";
import { ListenButton } from "../components/ListenButton";
import { MonthView } from "../components/MonthView";
import { Txt } from "../components/Txt";
import { historyRows } from "../db/repo";
import { addDays, dayStart, today } from "../domain/cash";
import { buildHistory, type HistoryItem } from "../domain/history";
import { EXAMPLE_BN } from "../domain/keyboard";
import { monthWords, type MonthSummary } from "../domain/month";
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
 * আজকের বিক্রি: every sale of today (নগদ and বাকিতে) and every জমা (it counts in আজ বিক্রি), newest first. Tap a row = hear it;
 * ▶️ = hear the voice it was said with; ✏️ on a sale = ঠিক করুন (the card: goods text, amount, …). Day total below. Opens from the home "আজ বিক্রি" tile
 * and "আজকের সব বিক্রি" under the recent rows.
 */
export default function SalesScreen() {
  const db = useSQLiteContext();
  const synced = useDataVersion();
  const clip = useClipPlayer();
  const [rows, setRows] = useState<HistoryItem[]>([]);
  /** আজ = today's list; মাস = মাসের হিসাব with the chart. */
  const [view, setView] = useState<"day" | "month">("day");
  const [month, setMonth] = useState<{
    summary: MonthSummary;
    label: string;
  } | null>(null);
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
          {view === "day" ? "আজকের বিক্রি" : "মাসের বিক্রি"}
        </Txt>
        <ListenButton
          page
          text={() =>
            view === "day"
              ? soldDayWords(rows, "আজ")
              : month
                ? monthWords(month.summary, month.label)
                : null
          }
          style={styles.listen}
        />
      </View>

      <View style={styles.switch} accessibilityRole="tablist">
        {(
          [
            ["day", "আজ"],
            ["month", "মাসের হিসাব"],
          ] as const
        ).map(([k, label]) => (
          <Pressable
            key={k}
            accessibilityRole="tab"
            accessibilityState={{ selected: view === k }}
            onPress={() => {
              stopSpeaking();
              setView(k);
              void speak(label);
            }}
            style={[styles.switchBtn, view === k && styles.switchOn]}
          >
            {k === "month" && (
              <Icon
                name="chart"
                size={22}
                color={view === k ? colors.onColor : colors.ink}
              />
            )}
            <Txt
              size={fontSize.body}
              weight="bold"
              color={view === k ? colors.onColor : colors.ink}
            >
              {label}
            </Txt>
          </Pressable>
        ))}
      </View>

      {view === "day" ? (
        <>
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
                  onPress={() => void speak(line.words)}
                  style={({ pressed }) => [
                    styles.row,
                    i.fixed && styles.rowFixed,
                    pressed && styles.pressed,
                  ]}
                >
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
                  <View style={styles.flex}>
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
                  </View>
                  <View style={styles.right}>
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
                  </View>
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
        </>
      ) : (
        <MonthView summaryRef={setMonth} />
      )}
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
  switch: {
    flexDirection: "row",
    gap: spacing.xs,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    padding: 4,
  },
  switchBtn: {
    flex: 1,
    minHeight: 52,
    borderRadius: radius.pill,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
  },
  switchOn: { backgroundColor: colors.sale },
  empty: { textAlign: "center", padding: spacing.lg },
  row: {
    minHeight: 64,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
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
