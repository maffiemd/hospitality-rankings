import { CATEGORIES, MIN_COMPLETENESS_FOR_RANK } from "../config/weights.js";
import { COST_BRACKETS, COST_METRIC_PATH, getCostValue } from "./cost.js";
import { minMaxNormalize, weightedAverage } from "./normalize.js";
import type { Program } from "./schema.js";
import type { CategoryScore, MetricScore, RankingsOutput, ScoredProgram } from "./types.js";

function getByPath(obj: unknown, path: string): number | undefined {
  const value = path.split(".").reduce<unknown>((acc, key) => {
    if (acc && typeof acc === "object" && key in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[key];
    }
    return undefined;
  }, obj);
  if (value && typeof value === "object" && "value" in (value as Record<string, unknown>)) {
    return (value as { value?: number }).value;
  }
  return undefined;
}

/** Like getByPath, but costOfAttendance.netPrice falls back to the sticker price (totalCost) when net price isn't sourced for this program — see lib/cost.ts. */
function resolveRawValue(program: Program, path: string): number | undefined {
  if (path === COST_METRIC_PATH) return getCostValue(program, "overall").value;
  return getByPath(program, path);
}

const TIE_EPSILON = 1e-6;

/**
 * Computes normalized metric/category/composite scores and ranks for a set
 * of programs. Pure function of its input — re-running with the same
 * programs always produces the same output, which is what makes the
 * pipeline deterministic and re-runnable after editing source data.
 */
export function scorePrograms(programs: Program[]): RankingsOutput {
  const rawByPath = new Map<string, number[]>();
  for (const category of CATEGORIES) {
    for (const m of category.metrics) {
      const values = programs
        .map((p) => resolveRawValue(p, m.path))
        .filter((v): v is number => v !== undefined);
      rawByPath.set(m.path, values);
    }
  }

  // Cost-of-attendance needs the same cross-program min/max computed separately for each income
  // bracket, so the client can re-score that one metric against a different bracket's field without
  // a server round-trip (see the income-bracket selector in index.astro).
  const rawByBracket = new Map<string, number[]>();
  for (const b of COST_BRACKETS) {
    const values = programs
      .map((p) => getCostValue(p, b.key).value)
      .filter((v): v is number => v !== undefined);
    rawByBracket.set(b.key, values);
  }

  const scored: Omit<ScoredProgram, "rank">[] = programs.map((program) => {
    let totalMetrics = 0;
    let presentMetrics = 0;

    const categories: CategoryScore[] = CATEGORIES.map((category) => {
      const metricScores: MetricScore[] = category.metrics.map((m) => {
        totalMetrics += 1;
        const rawValue = resolveRawValue(program, m.path) ?? null;
        if (rawValue !== null) presentMetrics += 1;

        const field = rawByPath.get(m.path) ?? [];
        let normalized: number | null = null;
        if (rawValue !== null && field.length > 0) {
          const min = Math.min(...field);
          const max = Math.max(...field);
          normalized = minMaxNormalize(rawValue, min, max, m.direction);
        }

        if (m.path !== COST_METRIC_PATH) {
          return { path: m.path, label: m.label, rawValue, normalized };
        }

        const rawByBracketForRow: Record<string, number | null> = {};
        const normalizedByBracket: Record<string, number | null> = {};
        for (const b of COST_BRACKETS) {
          const bv = getCostValue(program, b.key).value ?? null;
          rawByBracketForRow[b.key] = bv;
          const bField = rawByBracket.get(b.key) ?? [];
          normalizedByBracket[b.key] =
            bv !== null && bField.length > 0
              ? minMaxNormalize(bv, Math.min(...bField), Math.max(...bField), m.direction)
              : null;
        }
        return { path: m.path, label: m.label, rawValue, normalized, rawByBracket: rawByBracketForRow, normalizedByBracket };
      });

      const score = weightedAverage(
        category.metrics.map((m, i) => ({ value: metricScores[i].normalized, weight: m.weight })),
      );

      return { key: category.key, label: category.label, score, metrics: metricScores };
    });

    const compositeScore = weightedAverage(
      CATEGORIES.map((category, i) => ({ value: categories[i].score, weight: category.weight })),
    );

    const dataCompleteness = totalMetrics === 0 ? 0 : presentMetrics / totalMetrics;

    return { program, categories, compositeScore, dataCompleteness };
  });

  const isEligible = (entry: (typeof scored)[number]) =>
    entry.compositeScore !== null && entry.dataCompleteness >= MIN_COMPLETENESS_FOR_RANK;

  // Eligible programs sort by score, highest first; ineligible ones (too
  // little data to rank meaningfully) sort after all eligible ones,
  // alphabetically, so sparse data can never outrank well-documented data.
  const ranked = [...scored].sort((a, b) => {
    const aEligible = isEligible(a);
    const bEligible = isEligible(b);
    if (aEligible !== bEligible) return aEligible ? -1 : 1;
    if (aEligible) return (b.compositeScore ?? 0) - (a.compositeScore ?? 0);
    return a.program.name.localeCompare(b.program.name);
  });

  const rankings: ScoredProgram[] = [];
  let rank = 0;
  let previousScore: number | null = null;
  for (const entry of ranked) {
    if (!isEligible(entry)) {
      rankings.push({ ...entry, rank: null });
      continue;
    }
    const score = entry.compositeScore as number;
    if (previousScore === null || Math.abs(score - previousScore) > TIE_EPSILON) {
      rank += 1;
    }
    previousScore = score;
    rankings.push({ ...entry, rank });
  }

  return { generatedAt: new Date().toISOString(), programCount: programs.length, rankings };
}
