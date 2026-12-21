#!/usr/bin/env tsx
/**
 * One-time (but re-runnable) promotion script: aggregates two fields from the
 * raw Web of Science research cache (data/research/wos-profiles.yaml) into
 * two new scored program metrics — academicResearch.facultyCitationPercentile
 * and academicResearch.facultyRealWorldImpact — writing the result directly
 * into each program's own YAML file.
 *
 * This is a text-based insertion, not a full YAML parse+dump: re-serializing
 * an entire program file via js-yaml would reformat every hand-curated
 * multi-line note in the file, which we don't want. Every program file has
 * the identical key order `facultyPubCitationIndex, researchFundingUSD,
 * hasPhDProgram` under academicResearch (confirmed across all 49 files), so
 * the two new blocks are inserted as plain text immediately before the
 * `  researchFundingUSD:` line.
 *
 * Re-running after the WoS cache grows (e.g. once the deferred ~500-person
 * tranche is researched) is safe: it replaces its own previously-inserted
 * block rather than duplicating it, identified by a marker comment.
 *
 * Usage: npx tsx scripts/promote-wos-aggregate-metrics.ts [--dry-run]
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { load as loadYaml } from "js-yaml";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROGRAMS_DIR = join(__dirname, "../src/content/programs");
const CACHE_PATH = join(__dirname, "../data/research/wos-profiles.yaml");
const TODAY = new Date().toISOString().slice(0, 10);

const MARKER = "# wos-aggregate-metrics:generated";

interface CacheProfile {
  programSlug: string;
  personName: string;
  matchConfidence?: string;
  claimedStatus?: string;
  citationPercentile?: number | null;
  citingPatents?: number | null;
  citingPolicyDocuments?: number | null;
  asOfDate?: string;
}

function loadCache(): CacheProfile[] {
  const raw = loadYaml(readFileSync(CACHE_PATH, "utf-8")) as { profiles: CacheProfile[] };
  return raw.profiles.filter((p) => p.matchConfidence === "confident" || p.claimedStatus === "claimed");
}

function indentNotes(text: string, indent = "      "): string {
  // Wraps to roughly match the project's existing ~100-col folded-scalar style.
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > 96) {
      lines.push(line.trim());
      line = w;
    } else {
      line = (line + " " + w).trim();
    }
  }
  if (line) lines.push(line.trim());
  return lines.map((l) => indent + l).join("\n");
}

function buildPercentileBlock(entries: CacheProfile[]): string {
  const withPct = entries.filter((e) => typeof e.citationPercentile === "number");
  const asOfDate = entries.map((e) => e.asOfDate).filter(Boolean).sort().pop() ?? TODAY;

  if (withPct.length === 0) {
    return [
      `  facultyCitationPercentile: ${MARKER}`,
      `    unit: "average field/year-normalized citation percentile (0-100), Web of Science Core Collection"`,
      `    confidence: low`,
      `    notes: ${
        entries.length === 0
          ? "No Web of Science profile data captured yet for this program's faculty."
          : "No WoS-matched faculty for this program have a computable citation percentile yet (too few cited, indexed publications)."
      }`,
    ].join("\n");
  }

  const avg = Math.round(withPct.reduce((s, e) => s + (e.citationPercentile as number), 0) / withPct.length);
  const list = withPct.map((e) => `${e.personName} (${e.citationPercentile})`).join(", ");
  const notes =
    `Average citation percentile across ${withPct.length} of ${entries.length} WoS-matched named faculty ` +
    `with a computable percentile` +
    (withPct.length < entries.length ? ` (the rest had too few cited, indexed publications for WoS to compute one)` : "") +
    `: ${list}. This covers only faculty with a Web of Science profile captured in this project's research ` +
    `cache, not the program's full faculty roster — see data/research/wos-profiles.yaml.`;

  return [
    `  facultyCitationPercentile: ${MARKER}`,
    `    value: ${avg}`,
    `    unit: "average field/year-normalized citation percentile (0-100), Web of Science Core Collection"`,
    `    source:`,
    `      label: "Web of Science Core Collection Researcher Profiles"`,
    `      url: https://www.webofscience.com`,
    `      publisher: Clarivate`,
    `      asOfDate: "${asOfDate}"`,
    `    lastVerified: "${TODAY}"`,
    `    confidence: low`,
    `    notes: >-`,
    indentNotes(notes),
  ].join("\n");
}

function buildRealWorldImpactBlock(entries: CacheProfile[]): string {
  const withCounts = entries.filter(
    (e) => typeof e.citingPatents === "number" || typeof e.citingPolicyDocuments === "number",
  );
  const asOfDate = entries.map((e) => e.asOfDate).filter(Boolean).sort().pop() ?? TODAY;

  if (withCounts.length === 0) {
    return [
      `  facultyRealWorldImpact: ${MARKER}`,
      `    unit: "distinct patents + policy documents citing named faculty's work, Web of Science Core Collection"`,
      `    confidence: low`,
      `    notes: No Web of Science profile data captured yet for this program's faculty.`,
    ].join("\n");
  }

  const perPerson = withCounts.map((e) => ({
    name: e.personName,
    total: (e.citingPatents ?? 0) + (e.citingPolicyDocuments ?? 0),
    patents: e.citingPatents ?? 0,
    policy: e.citingPolicyDocuments ?? 0,
  }));
  const total = perPerson.reduce((s, p) => s + p.total, 0);
  const nonzero = perPerson.filter((p) => p.total > 0);

  const notes =
    nonzero.length === 0
      ? `Checked ${withCounts.length} of ${entries.length} WoS-matched named faculty for patent/policy-document citations; none show any nonzero count.`
      : `Sum of distinct citing patents + citing policy documents across ${withCounts.length} of ${entries.length} ` +
        `WoS-matched named faculty: ` +
        nonzero.map((p) => `${p.name} (${p.patents} patent, ${p.policy} policy)`).join(", ") +
        (withCounts.length > nonzero.length
          ? `. ${withCounts.length - nonzero.length} more checked faculty show zero in both counts`
          : "") +
        `. This covers only faculty with a Web of Science profile captured in this project's research cache, ` +
        `not the program's full faculty roster — see data/research/wos-profiles.yaml.`;

  return [
    `  facultyRealWorldImpact: ${MARKER}`,
    `    value: ${total}`,
    `    unit: "distinct patents + policy documents citing named faculty's work, Web of Science Core Collection"`,
    `    source:`,
    `      label: "Web of Science Core Collection Researcher Profiles"`,
    `      url: https://www.webofscience.com`,
    `      publisher: Clarivate`,
    `      asOfDate: "${asOfDate}"`,
    `    lastVerified: "${TODAY}"`,
    `    confidence: low`,
    `    notes: >-`,
    indentNotes(notes),
  ].join("\n");
}

function main() {
  const dryRun = process.argv.includes("--dry-run");
  const profiles = loadCache();
  const bySlug = new Map<string, CacheProfile[]>();
  for (const p of profiles) {
    if (!bySlug.has(p.programSlug)) bySlug.set(p.programSlug, []);
    bySlug.get(p.programSlug)!.push(p);
  }

  const files = readdirSync(PROGRAMS_DIR).filter((f) => f.endsWith(".yaml") || f.endsWith(".yml"));
  let written = 0;

  for (const file of files) {
    const slug = file.replace(/\.ya?ml$/, "");
    const entries = bySlug.get(slug) ?? [];
    const path = join(PROGRAMS_DIR, file);
    const raw = readFileSync(path, "utf-8");
    const lines = raw.split("\n");

    // Strip any previously-generated block from a prior run of this script,
    // identified by the marker comment on its first line.
    const cleaned: string[] = [];
    let skipping = false;
    for (const line of lines) {
      if (/^  (facultyCitationPercentile|facultyRealWorldImpact): # wos-aggregate-metrics:generated$/.test(line)) {
        skipping = true;
        continue;
      }
      if (skipping && /^  [a-zA-Z]/.test(line)) {
        skipping = false;
      }
      if (!skipping) cleaned.push(line);
    }

    const insertAt = cleaned.findIndex((l) => /^  researchFundingUSD:/.test(l));
    if (insertAt === -1) {
      console.error(`SKIP ${file}: could not find "  researchFundingUSD:" anchor line`);
      continue;
    }

    const percentileBlock = buildPercentileBlock(entries);
    const impactBlock = buildRealWorldImpactBlock(entries);
    const newLines = [...cleaned.slice(0, insertAt), percentileBlock, impactBlock, ...cleaned.slice(insertAt)];
    const output = newLines.join("\n");

    const pctAvg = entries.filter((e) => typeof e.citationPercentile === "number");
    const impactEntries = entries.filter((e) => typeof e.citingPatents === "number" || typeof e.citingPolicyDocuments === "number");
    console.log(
      `${slug.padEnd(20)} entries=${String(entries.length).padEnd(3)} percentile(${pctAvg.length}) impact(${impactEntries.length})`,
    );

    if (!dryRun) {
      writeFileSync(path, output);
      written += 1;
    }
  }

  console.log(dryRun ? `\n[dry run] would have updated ${files.length} files` : `\nUpdated ${written} files`);
}

main();
