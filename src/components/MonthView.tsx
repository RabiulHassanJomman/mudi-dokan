import { useCallback, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { useSQLiteContext } from "expo-sqlite";
import Svg, { Line, Path, Text as SvgText } from "react-native-svg";

import { Icon } from "./Icon";
import { Txt } from "./Txt";
import { bakiByCustomer, cashFlows, historyRows, savingsIn } from "../db/repo";
import { savingsOut, today } from "../domain/cash";
import { buildHistory } from "../domain/history";
import {
  addMonths,
  afterCostLabel,
  afterCostWords,
  bakiChange,
  compareLabel,
  compareWords,
  customerLine,
  dayAtX,
  estProfitLabel,
  estProfitWords,
  monthCompare,
  monthLabel,
  monthOf,
  monthRange,
  monthSummary,
  niceMax,
  otherCosts,
  topBaki,
  topBakiWords,
  topCostsWords,
  type MonthMore,
  type MonthSummary,
  type YearMonth,
} from "../domain/month";
import { formatTaka, toBnDigits } from "../lib/bn";
import { nav } from "../lib/nav";
import { speak } from "../lib/speak";
import { useDataVersion } from "../sync/app";
import { colors, fontSize, radius, size, spacing } from "../theme/tokens";

const CHART_H = 190;
const AXIS_W = 72; // y labels on the left
const RIGHT_PAD = 14; // room for the last day number
const TOP_PAD = 16; // room for the top label
const LABEL_H = 22; // day numbers under the bars
const PLOT_H = CHART_H - LABEL_H - TOP_PAD - 6;
const BASE = TOP_PAD + PLOT_H; // the baseline's y

/** "৳১৫,০০০" */
const axisTaka = (p: number) => formatTaka(p).replace(" ", "");
const dayWords = (s: MonthSummary, day: number, label: string) => {
  const d = s.days[day - 1]!;
  return `${toBnDigits(day)} ${label.split(" ")[0]}: বিক্রি ${toBnDigits(Math.round(d.salesPoisha / 100))} টাকা।`;
};

/** A bar with a 4 px rounded top, standing on the baseline. */
const bar = (x: number, w: number, h: number, base: number) => {
  const r = Math.min(4, w / 2, h);
  return `M${x},${base} V${base - h + r} Q${x},${base - h} ${x + r},${base - h} H${x + w - r} Q${x + w},${base - h} ${x + w},${base - h + r} V${base} Z`;
};

/**
 * মাসের হিসাব (খাতা › 📊 মাসের হিসাব): ◀ month ▶, the month's বিক্রি, a bar per day (tap the
 * chart = that day, said aloud; খাতা opens that day), আনুমানিক লাভ (বিক্রি − মাল কেনা), খরচ বাদে লাভ, and বাকি / জমা / বাকি বাড়ল / মাল কেনা / খরচ / মালিক নিল / সঞ্চয় / সেরা দিন / সেরা বার tiles,
 * গত মাসের তুলনা, the 5 who took most বাকি (tap = their page) and the 3 biggest খরচ.
 * `summaryRef` hands the month to the screen, for its 🔊. `startDate`: the month to open on
 * (default this month). `onOpenDay`: the খাতা button (default: push the খাতা screen).
 */
export function MonthView({
  summaryRef,
  startDate,
  onOpenDay,
}: {
  summaryRef: (s: { summary: MonthSummary; label: string; more: MonthMore } | null) => void;
  startDate?: string;
  onOpenDay?: (date: string) => void;
}) {
  const db = useSQLiteContext();
  const synced = useDataVersion();
  const now = today();
  const [ym, setYm] = useState<YearMonth>(monthOf(startDate && startDate <= now ? startDate : now));
  const [s, setS] = useState<MonthSummary | null>(null);
  const [more, setMore] = useState<MonthMore>({ compare: null, topBaki: [] });
  const [picked, setPicked] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const label = monthLabel(ym);
  const current = ym === monthOf(now);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void (async () => {
        const { start, end } = monthRange(ym);
        const sum = monthSummary(
          buildHistory(await historyRows(db, start, end)),
          ym,
          now,
          await savingsIn(db, start, end),
          savingsOut(await cashFlows(db, start, end)),
        );
        const last = monthRange(addMonths(ym, -1));
        const extra: MonthMore = {
          compare: monthCompare(sum, buildHistory(await historyRows(db, last.start, last.end)), ym, now),
          topBaki: topBaki(await bakiByCustomer(db, start, end)),
        };
        if (!alive) return;
        setS(sum);
        setMore(extra);
        summaryRef({ summary: sum, label, more: extra });
        setPicked(current ? Number(now.slice(8)) : (sum.best?.day ?? null));
      })();
      return () => {
        alive = false;
      };
    }, [db, synced, ym, now, current, label, summaryRef]),
  );

  const go = (n: number) => {
    const next = addMonths(ym, n);
    if (next > monthOf(now)) return;
    setS(null);
    setYm(next);
    void speak(monthLabel(next));
  };

  const plotW = Math.max(0, width - AXIS_W - RIGHT_PAD);
  const top = s
    ? niceMax(Math.max(...s.days.map((d) => d.salesPoisha)))
    : 10000;
  const n = s?.days.length ?? 30;
  const col = plotW / n;
  const pickedDay = s && picked ? s.days[picked - 1] : null;

  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      <View style={styles.monthRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="আগের মাস"
          onPress={() => go(-1)}
          style={styles.square}
        >
          <Icon name="back" size={26} color={colors.ink} strokeWidth={2.2} />
        </Pressable>
        <Txt size={fontSize.label} weight="bold" style={styles.monthLabel}>
          {label}
        </Txt>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="পরের মাস"
          accessibilityState={{ disabled: current }}
          onPress={() => go(1)}
          style={[styles.square, current && styles.off]}
        >
          <Icon name="forward" size={26} color={colors.ink} strokeWidth={2.2} />
        </Pressable>
      </View>

      <View style={styles.hero}>
        <Txt size={fontSize.label} weight="medium" color={colors.saleDark}>
          মাসের মোট বিক্রি
        </Txt>
        <Txt size={fontSize.heading} weight="bold" color={colors.saleDark}>
          {s ? formatTaka(s.total.salesPoisha) : "…"}
        </Txt>
        {s && (
          <Txt
            wrap
            size={fontSize.captionLg}
            weight="medium"
            color={colors.ink2}
          >
            {`${toBnDigits(s.daysWithSales)} দিন বিক্রি | দিনে গড় ${formatTaka(s.avgPoisha)}`}
          </Txt>
        )}
      </View>

      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel={`${label}, দিনের বিক্রির দাগ। চাপলে সেই দিন শুনবেন।`}
        onLayout={(e: LayoutChangeEvent) =>
          setWidth(e.nativeEvent.layout.width)
        }
        onPress={(e) => {
          if (!s || !plotW) return;
          const d = dayAtX(e.nativeEvent.locationX - AXIS_W, plotW, n);
          if (s.days[d - 1]!.future) return;
          setPicked(d);
          void speak(dayWords(s, d, label));
        }}
        style={styles.chart}
      >
        {s && width > 0 && (
          <Svg width={width} height={CHART_H}>
            {[top, top / 2].map((v) => {
              const y = BASE - (v / top) * PLOT_H;
              return [
                <Line
                  key={`g${v}`}
                  x1={AXIS_W}
                  x2={width - RIGHT_PAD}
                  y1={y}
                  y2={y}
                  stroke={colors.border}
                  strokeWidth={1}
                  strokeDasharray="3 4"
                />,
                <SvgText
                  key={`t${v}`}
                  x={AXIS_W - 6}
                  y={y + 5}
                  fontSize={13}
                  fill={colors.muted}
                  textAnchor="end"
                >
                  {axisTaka(v)}
                </SvgText>,
              ];
            })}
            <Line
              x1={AXIS_W}
              x2={width - RIGHT_PAD}
              y1={BASE}
              y2={BASE}
              stroke={colors.border}
              strokeWidth={1}
            />
            {s.days.map((d) => {
              if (d.future || d.salesPoisha <= 0) return null;
              const h = Math.max(2, (d.salesPoisha / top) * PLOT_H);
              const w = Math.max(2, col - 2); // 2 px gap between bars
              return (
                <Path
                  key={d.day}
                  d={bar(AXIS_W + (d.day - 1) * col + 1, w, h, BASE)}
                  fill={d.day === picked ? colors.saleDark : colors.sale}
                  opacity={picked && d.day !== picked ? 0.75 : 1}
                />
              );
            })}
            {[1, 5, 10, 15, 20, 25, n].map((day) => (
              <SvgText
                key={`x${day}`}
                x={AXIS_W + (day - 0.5) * col}
                y={CHART_H - 4}
                fontSize={13}
                fill={day === picked ? colors.ink : colors.muted}
                fontWeight={day === picked ? "bold" : "normal"}
                textAnchor="middle"
              >
                {toBnDigits(day)}
              </SvgText>
            ))}
          </Svg>
        )}
      </Pressable>

      {pickedDay && (
        <View style={styles.dayCard}>
          <View style={styles.flex}>
            <Txt size={fontSize.captionLg} weight="medium" color={colors.ink2}>
              {`${toBnDigits(pickedDay.day)} ${label.split(" ")[0]}${pickedDay.date === now ? " (আজ)" : ""}`}
            </Txt>
            <Txt size={fontSize.label} weight="bold">
              {`বিক্রি ${formatTaka(pickedDay.salesPoisha)}`}
            </Txt>
            {pickedDay.savingsPoisha > 0 && (
              <Txt size={fontSize.body} weight="bold" color={colors.stock}>
                {`সঞ্চয় ${formatTaka(pickedDay.savingsPoisha)}`}
              </Txt>
            )}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${toBnDigits(pickedDay.day)} তারিখের খাতা দেখুন`}
            onPress={() =>
              onOpenDay
                ? onOpenDay(pickedDay.date)
                : nav.push({
                    pathname: "/history",
                    params: { date: pickedDay.date },
                  })
            }
            style={styles.khata}
          >
            <Icon name="book" size={22} color={colors.onColor} />
            <Txt size={fontSize.body} weight="bold" color={colors.onColor}>
              খাতা
            </Txt>
          </Pressable>
        </View>
      )}

      {s && (
        <ProfitCard
          label={estProfitLabel(s)}
          poisha={s.estProfitPoisha}
          how={
            s.estProfitPoisha === null
              ? "এই মাসে মাল কেনা লেখা নেই"
              : `বিক্রি ${formatTaka(s.total.salesPoisha)} − মাল কেনা ${formatTaka(s.boughtPoisha)}`
          }
          words={estProfitWords(s)}
        />
      )}
      {s && s.estProfitPoisha !== null && (
        <ProfitCard
          label={afterCostLabel(s)}
          poisha={s.afterCostPoisha}
          how={`${s.estProfitPoisha < 0 ? "লোকসান" : "লাভ"} ${formatTaka(Math.abs(s.estProfitPoisha))} ${s.estProfitPoisha < 0 ? "+" : "−"} খরচ ${formatTaka(s.costPoisha)}`}
          words={afterCostWords(s)}
        />
      )}

      {s && more.compare && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={compareWords(more.compare)}
          onPress={() => void speak(compareWords(more.compare!))}
          style={styles.list}
        >
          <Txt wrap size={fontSize.label} weight="medium" color={colors.ink2}>
            {compareLabel(more.compare)}
          </Txt>
          <DiffLine label="বিক্রি" poisha={more.compare.salesDiff} percent={more.compare.salesPercent} />
          {more.compare.profitDiff !== null && <DiffLine label="আনুমানিক লাভ" poisha={more.compare.profitDiff} />}
        </Pressable>
      )}

      {s && (
        <View style={styles.tiles}>
          {[
            {
              label: "বাকি দিলাম",
              poisha: s.total.bakiPoisha,
              bg: colors.bakiTint,
              ink: colors.bakiInk,
            },
            {
              label: "জমা পেলাম",
              poisha: s.total.jomaPoisha,
              bg: colors.saleTint,
              ink: colors.saleDark,
            },
            {
              label: bakiChange(s).label,
              poisha: bakiChange(s).poisha,
              bg: bakiChange(s).up ? colors.bakiTint : colors.saleTint,
              ink: bakiChange(s).up ? colors.bakiInk : colors.saleDark,
            },
            {
              label: "মাল কেনা",
              poisha: s.boughtPoisha,
              bg: colors.stockTint,
              ink: colors.stock,
            },
            {
              label: "মালিক নিল",
              poisha: s.withdrawnPoisha,
              bg: colors.neutralTint,
              ink: colors.ink,
            },
            {
              label: "খরচ",
              poisha: s.costPoisha,
              bg: colors.neutralTint,
              ink: colors.ink,
            },
            {
              // put aside − paid from it
              label: s.savingsPaidPoisha ? "সঞ্চয় (খরচ বাদে)" : "সঞ্চয়",
              poisha: s.savingsPoisha - s.savingsPaidPoisha,
              bg: colors.stockTint,
              ink: colors.stock,
            },
            {
              label: s.best
                ? `সেরা দিন: ${toBnDigits(s.best.day)} তারিখ`
                : "সেরা দিন",
              poisha: s.best?.salesPoisha ?? 0,
              bg: colors.surface,
              ink: colors.ink,
            },
            ...(s.bestWeekday
              ? [
                  {
                    label: `${s.bestWeekday.name}ে সাধারণত সবচেয়ে বেশি বিক্রি`,
                    poisha: s.bestWeekday.poisha,
                    bg: colors.saleTint,
                    ink: colors.saleDark,
                  },
                ]
              : []),
          ].map((t) => (
            <Pressable
              key={t.label}
              accessibilityRole="button"
              accessibilityLabel={`${t.label} ${formatTaka(t.poisha)}`}
              onPress={() =>
                void speak(
                  `${t.label}, ${toBnDigits(Math.round(t.poisha / 100))} টাকা।`,
                )
              }
              style={[styles.tile, { backgroundColor: t.bg }]}
            >
              <Txt size={fontSize.label} weight="bold" color={t.ink}>
                {formatTaka(t.poisha)}
              </Txt>
              <Txt
                wrap
                size={fontSize.captionLg}
                weight="medium"
                color={colors.ink2}
              >
                {t.label}
              </Txt>
            </Pressable>
          ))}
        </View>
      )}

      {s && more.topBaki.length > 0 && (
        <View style={styles.list}>
          <ListHead text="সবচেয়ে বেশি বাকি নিয়েছে" words={topBakiWords(more.topBaki)} />
          {more.topBaki.map((c) => (
            <Pressable
              key={c.id}
              accessibilityRole="button"
              accessibilityLabel={`${c.name}, বাকি ${formatTaka(c.bakiPoisha)}, ${customerLine(c)}। হিসাব দেখুন`}
              onPress={() => nav.push({ pathname: "/customer/[id]", params: { id: c.id } })}
              style={styles.listRow}
            >
              <View style={styles.flex}>
                <Txt wrap size={fontSize.label} weight="bold">
                  {c.name}
                </Txt>
                <Txt wrap size={fontSize.captionLg} weight="medium" color={c.jomaPoisha > 0 ? colors.saleDark : colors.bakiInk}>
                  {customerLine(c)}
                </Txt>
              </View>
              <Txt size={fontSize.label} weight="bold" color={colors.bakiInk}>
                {formatTaka(c.bakiPoisha)}
              </Txt>
              <Icon name="forward" size={22} color={colors.muted} />
            </Pressable>
          ))}
        </View>
      )}

      {s && s.topCosts.length > 0 && (
        <View style={styles.list}>
          <ListHead text="সবচেয়ে বেশি খরচ" words={topCostsWords(s)} />
          {[...s.topCosts, ...otherCosts(s)].map((c, i) => (
            <Pressable
              key={`${i}${c.item}`}
              accessibilityRole="button"
              accessibilityLabel={`${c.item} ${formatTaka(c.poisha)}`}
              onPress={() => void speak(`${c.item}, ${toBnDigits(Math.round(c.poisha / 100))} টাকা।`)}
              style={styles.listRow}
            >
              <Txt wrap size={fontSize.label} weight={i < s.topCosts.length ? "bold" : "medium"} style={styles.flex}>
                {c.item}
              </Txt>
              <Txt size={fontSize.label} weight="bold">
                {formatTaka(c.poisha)}
              </Txt>
            </Pressable>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

/** A list's title; tap = the whole list, heard. */
function ListHead({ text, words }: { text: string; words: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${text}, শুনুন`} onPress={() => void speak(words)} style={styles.listRow}>
      <Txt wrap size={fontSize.label} weight="medium" color={colors.ink2} style={styles.flex}>
        {text}
      </Txt>
      <Icon name="speaker" size={24} color={colors.ink} />
    </Pressable>
  );
}

/** "বিক্রি ৳ ১০০ বেশি (২৫%)": green more, orange less. */
function DiffLine({ label, poisha, percent }: { label: string; poisha: number; percent?: number }) {
  const end = poisha > 0 ? " বেশি" : " কম";
  return (
    <Txt wrap size={fontSize.label} weight="bold" color={poisha < 0 ? colors.bakiInk : colors.saleDark}>
      {poisha === 0
        ? `${label} সমান`
        : `${label} ${formatTaka(Math.abs(poisha))}${end}${percent ? ` (${toBnDigits(Math.abs(percent))}%)` : ""}`}
    </Txt>
  );
}

/** A full-width লাভ card: green, orange for লোকসান, grey without a number. Tap = heard. */
function ProfitCard({ label, poisha, how, words }: { label: string; poisha: number | null; how: string; words: string }) {
  const loss = poisha !== null && poisha < 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={words}
      onPress={() => void speak(words)}
      style={[styles.hero, { backgroundColor: poisha === null ? colors.neutralTint : loss ? colors.bakiTint : colors.saleTint }]}
    >
      <Txt size={fontSize.label} weight="medium" color={colors.ink2}>
        {label}
      </Txt>
      {poisha !== null && (
        <Txt size={fontSize.heading} weight="bold" color={loss ? colors.bakiInk : colors.saleDark}>
          {formatTaka(Math.abs(poisha))}
        </Txt>
      )}
      <Txt wrap size={fontSize.captionLg} weight="medium" color={colors.ink2}>
        {how}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm, paddingBottom: spacing.sm },
  flex: { flex: 1 },
  monthRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  monthLabel: { flex: 1, textAlign: "center" },
  square: {
    width: size.iconButton,
    height: size.iconButton,
    borderRadius: radius.icon,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  off: { opacity: 0.35 },
  hero: {
    backgroundColor: colors.saleTint,
    borderRadius: radius.card,
    padding: spacing.md,
    gap: 2,
  },
  chart: {
    height: CHART_H,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    overflow: "hidden",
  },
  dayCard: {
    minHeight: 64,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  khata: {
    minHeight: 52,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.sale,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  list: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.md, gap: 2 },
  listRow: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: spacing.sm },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  tile: {
    width: "48%",
    flexGrow: 1,
    minHeight: 72,
    borderRadius: radius.card,
    padding: spacing.sm,
    justifyContent: "center",
  },
});
