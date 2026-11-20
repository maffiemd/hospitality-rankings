import { z } from "zod";

export const confidenceLevel = z.enum(["high", "medium", "low"]);

export const source = z.object({
  label: z.string(),
  url: z.string().url(),
  publisher: z.string(),
  asOfDate: z.string(), // ISO date (YYYY-MM-DD) the source data reflects
});

/** A single sourced data point. `value` is omitted when the metric is unknown for this program. */
export const metric = z.object({
  value: z.number().optional(),
  unit: z.string(),
  source: source.optional(),
  lastVerified: z.string().optional(), // ISO date this value was last checked by a maintainer
  confidence: confidenceLevel.default("medium"),
  notes: z.string().optional(),
});

export const outcomesMetrics = z.object({
  startingSalary: metric, // USD/year
  employmentRate: metric, // %
  recruiterReputationScore: metric, // 0-100, provisional proxy
  internshipPlacementRate: metric, // %, kept as a data point but not scored — see weights.ts
  requiredInternshipHours: metric, // hours, higher = more experiential rigor built into the curriculum
});

export const admissionsMetrics = z.object({
  acceptanceRate: metric, // %
  satActEquivalent: metric, // SAT-equivalent composite score
});

export const academicResearchMetrics = z.object({
  facultyPubCitationIndex: metric, // normalized citation index from OpenAlex
  researchFundingUSD: metric, // USD/year
  hasPhDProgram: metric, // 1 = yes, 0 = no
});

export const academicQualityMetrics = z.object({
  sixYearGraduationRate: metric, // %, higher is better — IPEDS "150% of normal time" completion rate
  retentionRate: metric, // %, higher is better — first-to-second-year full-time retention
  facultyStudentRatio: metric, // students per faculty (lower is better) — moved here from academicResearch
  facultyDoctorateRate: metric, // %, higher is better — share of named faculty roster holding a doctorate (PhD/EdD/DBA/JD/equivalent)
});

export const incomeBracketKeys = [
  "0-30000",
  "30001-48000",
  "48001-75000",
  "75001-110000",
  "110001-plus",
] as const;

export const netPriceMetric = metric.extend({
  // value = overall average net price (IPEDS College Navigator), same shape as `metric` otherwise
  byIncomeBracket: z
    .object({
      "0-30000": z.number().optional(),
      "30001-48000": z.number().optional(),
      "48001-75000": z.number().optional(),
      "75001-110000": z.number().optional(),
      "110001-plus": z.number().optional(),
    })
    .optional(),
});

export const costOfAttendanceMetrics = z.object({
  totalCost: metric, // USD/year, lower is better — published sticker price (tuition + fees + room & board)
  // US-only (IPEDS doesn't cover international institutions): average net price after grant/scholarship
  // aid, overall and by family income bracket. Absent for international programs and for a US program
  // not yet researched — getCostValue() in lib/cost.ts falls back to totalCost for those.
  netPrice: netPriceMetric.optional(),
});

export const programSchema = z.object({
  slug: z.string(),
  name: z.string(),
  institution: z.string(),
  country: z.string(),
  region: z.enum(["US", "Europe", "Asia-Pacific"]),
  website: z.string().url(),
  degreeName: z.string(),
  accreditation: z.string().optional(),
  outcomes: outcomesMetrics,
  admissions: admissionsMetrics,
  academicResearch: academicResearchMetrics,
  academicQuality: academicQualityMetrics,
  costOfAttendance: costOfAttendanceMetrics,
});

export type Metric = z.infer<typeof metric>;
export type Program = z.infer<typeof programSchema>;
