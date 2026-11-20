import { incomeBracketKeys, type Program } from "./schema.js";

/** The metric path scored for the costOfAttendance category — see config/weights.ts. */
export const COST_METRIC_PATH = "costOfAttendance.netPrice";

export type IncomeBracketKey = (typeof incomeBracketKeys)[number];
export type CostBracket = "overall" | IncomeBracketKey;

export const COST_BRACKETS: { key: CostBracket; label: string }[] = [
  { key: "overall", label: "Overall average" },
  { key: "0-30000", label: "Household income $0–$30,000" },
  { key: "30001-48000", label: "Household income $30,001–$48,000" },
  { key: "48001-75000", label: "Household income $48,001–$75,000" },
  { key: "75001-110000", label: "Household income $75,001–$110,000" },
  { key: "110001-plus", label: "Household income $110,001 and up" },
];

/**
 * The dollar figure to score/display for a program at a given income bracket.
 * Falls back to the published sticker price (`totalCost`) whenever net price
 * isn't available — true for every non-US program (IPEDS doesn't cover them)
 * and for any US program not yet researched for this metric. `isSticker`
 * tells the UI to flag that fallback rather than imply the figure accounts
 * for aid.
 */
export function getCostValue(program: Program, bracket: CostBracket): { value: number | undefined; isSticker: boolean } {
  const netPrice = program.costOfAttendance?.netPrice;
  if (netPrice?.value !== undefined) {
    const value = bracket === "overall" ? netPrice.value : netPrice.byIncomeBracket?.[bracket];
    if (value !== undefined) return { value, isSticker: false };
  }
  return { value: program.costOfAttendance?.totalCost.value, isSticker: true };
}
