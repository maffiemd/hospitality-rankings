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
  // Count of named, currently sitting senior executives (C-suite/EVP) at major hospitality,
  // gaming, cruise, OTA, and foodservice companies whose public bio credits this program's
  // degree specifically (not just the parent university's general undergrad program). Found
  // via a fixed, neutrally selected sample of ~45 major companies, not an exhaustive alumni
  // census — named individuals, roles, and per-person source quality are listed in `notes`
  // rather than a single structured `source` (one count, many citations). Absent (not zero)
  // for a program means no hit turned up in that sample, not confirmed zero such alumni.
  industryLeadershipCount: metric,
});

export const admissionsMetrics = z.object({
  acceptanceRate: metric, // %
  satActEquivalent: metric, // SAT-equivalent composite score
});

export const academicResearchMetrics = z.object({
  facultyPubCitationIndex: metric, // normalized citation index from OpenAlex
  // Average field/year-normalized citation percentile (0-100) across named faculty with a Web
  // of Science Researcher Profile in data/research/wos-profiles.yaml (the "Author Impact
  // Beamplot" median) — a quality-adjusted complement to facultyPubCitationIndex's raw volume,
  // correcting for the fact that citation norms vary a lot by sub-field. Absent for a program
  // means no WoS-matched faculty have a computed percentile yet, not a confirmed low score.
  facultyCitationPercentile: metric,
  // Distinct patents + policy documents citing named faculty's work (Web of Science Core
  // Collection), summed across WoS-matched faculty — a real-world-impact signal distinct from
  // academic citation count. Not universally zero; see wos-profiles.yaml's field notes.
  facultyRealWorldImpact: metric,
  // USD/year. Must be a program-specific, self-reported or survey-based figure (e.g. a school's
  // own annual report or a dean's disclosure naming a figure for the hospitality unit itself).
  // University-wide federal R&D-expenditure totals (e.g. NSF HERD Survey data) were removed
  // project-wide as a source for this field: they measure whole-institution research spending
  // across every department, not funding specific to this program, making them a misleading
  // proxy regardless of the program.
  researchFundingUSD: metric,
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
  region: z.enum(["US", "Europe", "Asia-Pacific", "Canada"]),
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
