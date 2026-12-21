import { describe, expect, it } from "vitest";
import { scorePrograms } from "../src/lib/scoring.js";
import type { Program } from "../src/lib/schema.js";

function makeMetric(value: number | undefined, unit = "unit") {
  return { value, unit, confidence: "medium" as const };
}

function makeProgram(overrides: {
  slug: string;
  startingSalary?: number;
  employmentRate?: number;
  recruiterReputationScore?: number;
  internshipPlacementRate?: number;
  acceptanceRate?: number;
  satActEquivalent?: number;
  facultyPubCitationIndex?: number;
  facultyCitationPercentile?: number;
  facultyRealWorldImpact?: number;
  researchFundingUSD?: number;
  hasPhDProgram?: number;
  sixYearGraduationRate?: number;
  retentionRate?: number;
  facultyStudentRatio?: number;
}): Program {
  return {
    slug: overrides.slug,
    name: overrides.slug,
    institution: overrides.slug,
    country: "US",
    region: "US",
    website: "https://example.com",
    degreeName: "BS Hospitality",
    outcomes: {
      startingSalary: makeMetric(overrides.startingSalary, "USD/year"),
      employmentRate: makeMetric(overrides.employmentRate, "%"),
      recruiterReputationScore: makeMetric(overrides.recruiterReputationScore, "0-100"),
      internshipPlacementRate: makeMetric(overrides.internshipPlacementRate, "%"),
    },
    admissions: {
      acceptanceRate: makeMetric(overrides.acceptanceRate, "%"),
      satActEquivalent: makeMetric(overrides.satActEquivalent, "score"),
    },
    academicResearch: {
      facultyPubCitationIndex: makeMetric(overrides.facultyPubCitationIndex, "index"),
      facultyCitationPercentile: makeMetric(overrides.facultyCitationPercentile, "percentile"),
      facultyRealWorldImpact: makeMetric(overrides.facultyRealWorldImpact, "count"),
      researchFundingUSD: makeMetric(overrides.researchFundingUSD, "USD/year"),
      hasPhDProgram: makeMetric(overrides.hasPhDProgram, "bool"),
    },
    academicQuality: {
      sixYearGraduationRate: makeMetric(overrides.sixYearGraduationRate, "%"),
      retentionRate: makeMetric(overrides.retentionRate, "%"),
      facultyStudentRatio: makeMetric(overrides.facultyStudentRatio, "ratio"),
    },
  };
}

describe("scorePrograms", () => {
  it("handles a single-program dataset without dividing by zero", () => {
    const programs = [
      makeProgram({
        slug: "solo",
        startingSalary: 50000,
        employmentRate: 90,
        recruiterReputationScore: 70,
        internshipPlacementRate: 80,
        acceptanceRate: 40,
        satActEquivalent: 1200,
        facultyPubCitationIndex: 50,
        researchFundingUSD: 500000,
        hasPhDProgram: 1,
        sixYearGraduationRate: 80,
        retentionRate: 85,
        facultyStudentRatio: 12,
      }),
    ];
    const { rankings } = scorePrograms(programs);
    expect(rankings).toHaveLength(1);
    expect(rankings[0].rank).toBe(1);
    expect(Number.isNaN(rankings[0].compositeScore)).toBe(false);
  });

  it("scores an all-equal metric as a neutral 100 rather than dividing by zero", () => {
    const programs = [
      makeProgram({ slug: "a", startingSalary: 50000 }),
      makeProgram({ slug: "b", startingSalary: 50000 }),
    ];
    const { rankings } = scorePrograms(programs);
    const salaryMetric = rankings[0].categories[0].metrics.find((m) => m.path === "outcomes.startingSalary");
    expect(salaryMetric?.normalized).toBe(100);
  });

  it("re-weights within a category when a metric is missing, instead of penalizing to zero", () => {
    const programs = [
      makeProgram({ slug: "complete", startingSalary: 60000, employmentRate: 95, recruiterReputationScore: 80 }),
      makeProgram({ slug: "missing-recruiter", startingSalary: 60000, employmentRate: 95 }),
    ];
    const { rankings } = scorePrograms(programs);
    const complete = rankings.find((r) => r.program.slug === "complete")!;
    const missing = rankings.find((r) => r.program.slug === "missing-recruiter")!;
    // Both have identical salary/employment, so re-weighting the remaining
    // metrics should put them at the same outcomes score, not penalize the
    // one missing recruiterReputationScore down to a lower score.
    expect(missing.categories[0].score).toBeCloseTo(complete.categories[0].score ?? NaN, 5);
  });

  it("re-weights the academicResearch category when the WoS-derived metrics are absent (sparse program coverage)", () => {
    const programs = [
      makeProgram({
        slug: "wos-covered",
        facultyPubCitationIndex: 50000,
        facultyCitationPercentile: 80,
        facultyRealWorldImpact: 10,
        hasPhDProgram: 1,
      }),
      makeProgram({ slug: "wos-uncovered", facultyPubCitationIndex: 50000, hasPhDProgram: 1 }),
    ];
    const { rankings } = scorePrograms(programs);
    const covered = rankings.find((r) => r.program.slug === "wos-covered")!;
    const uncovered = rankings.find((r) => r.program.slug === "wos-uncovered")!;
    const academicResearch = (r: (typeof rankings)[number]) => r.categories.find((c) => c.key === "academicResearch")!;
    // Both share the same facultyPubCitationIndex and hasPhDProgram; the program missing
    // facultyCitationPercentile/facultyRealWorldImpact (a program not yet WoS-researched) should
    // still land at the same academicResearch score via re-weighting, not a penalized lower one.
    expect(academicResearch(uncovered).score).toBeCloseTo(academicResearch(covered).score ?? NaN, 5);
  });

  it("inverts direction for lower-is-better metrics (acceptance rate)", () => {
    const programs = [
      makeProgram({ slug: "selective", acceptanceRate: 10 }),
      makeProgram({ slug: "open", acceptanceRate: 90 }),
    ];
    const { rankings } = scorePrograms(programs);
    const selective = rankings.find((r) => r.program.slug === "selective")!;
    const open = rankings.find((r) => r.program.slug === "open")!;
    const selectiveAcceptance = selective.categories
      .find((c) => c.key === "admissions")!
      .metrics.find((m) => m.path === "admissions.acceptanceRate")!;
    const openAcceptance = open.categories
      .find((c) => c.key === "admissions")!
      .metrics.find((m) => m.path === "admissions.acceptanceRate")!;
    expect(selectiveAcceptance.normalized).toBeGreaterThan(openAcceptance.normalized ?? -Infinity);
  });

  it("assigns the same rank to tied composite scores", () => {
    const tiedOverrides = {
      startingSalary: 50000,
      employmentRate: 90,
      recruiterReputationScore: 70,
      internshipPlacementRate: 80,
      acceptanceRate: 40,
      satActEquivalent: 1200,
      facultyPubCitationIndex: 50,
      researchFundingUSD: 500000,
      hasPhDProgram: 1,
      sixYearGraduationRate: 80,
      retentionRate: 85,
      facultyStudentRatio: 12,
    };
    const programs = [
      makeProgram({ slug: "a", ...tiedOverrides }),
      makeProgram({ slug: "b", ...tiedOverrides }),
      makeProgram({ slug: "c", ...tiedOverrides, startingSalary: 70000 }),
    ];
    const { rankings } = scorePrograms(programs);
    const a = rankings.find((r) => r.program.slug === "a")!;
    const b = rankings.find((r) => r.program.slug === "b")!;
    const c = rankings.find((r) => r.program.slug === "c")!;
    expect(a.rank).toBe(b.rank);
    expect(c.rank).toBe(1);
    expect(a.rank).toBe(2);
  });

  it("does not let a sparsely-populated program outrank a well-documented one", () => {
    // Regression test: a program with a single metric present (here, just
    // hasPhDProgram=1, the only value in its field so it normalizes to a
    // "neutral" 100) must not out-rank a program with rich, merely-average
    // data just because its one data point happened to score well.
    const sparse = makeProgram({ slug: "sparse", hasPhDProgram: 1 });
    const wellDocumented = makeProgram({
      slug: "well-documented",
      startingSalary: 60000,
      employmentRate: 85,
      recruiterReputationScore: 60,
      internshipPlacementRate: 70,
      acceptanceRate: 40,
      satActEquivalent: 1200,
      facultyPubCitationIndex: 50,
      researchFundingUSD: 500000,
      facultyStudentRatio: 12,
      hasPhDProgram: 1,
    });
    const { rankings } = scorePrograms([sparse, wellDocumented]);
    const sparseEntry = rankings.find((r) => r.program.slug === "sparse")!;
    const wellDocumentedEntry = rankings.find((r) => r.program.slug === "well-documented")!;

    expect(sparseEntry.compositeScore).toBeCloseTo(100, 5); // still computed/shown...
    expect(sparseEntry.rank).toBeNull(); // ...but not eligible for a numeric rank
    expect(wellDocumentedEntry.rank).toBe(1);
  });

  it("marks programs with no usable metrics as unranked (null) rather than crashing", () => {
    const programs = [makeProgram({ slug: "empty" }), makeProgram({ slug: "full", startingSalary: 50000 })];
    const { rankings } = scorePrograms(programs);
    const empty = rankings.find((r) => r.program.slug === "empty")!;
    expect(empty.compositeScore).toBeNull();
    expect(empty.rank).toBeNull();
  });
});
