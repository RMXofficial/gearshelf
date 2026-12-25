/**
 * Scores the suggester against labelled requests. Scores the free keyword rules by
 * default; `--live` calls Claude, which needs ANTHROPIC_API_KEY and costs money.
 */
import { readFileSync } from "node:fs";
import { createClaudeSuggester, MODEL } from "../src/assistant/claude.js";
import { suggest } from "../src/assistant/suggest.js";
import { CATALOG } from "../src/seed-data.js";

interface Case {
  text: string;
  items: string[];
  dates: [string, string] | null;
}

const TODAY = "2026-03-02"; // a Monday; the labels depend on it
const cases = JSON.parse(readFileSync(new URL("cases.json", import.meta.url), "utf8")) as Case[];
const live = process.argv.includes("--live");
if (live && !process.env.ANTHROPIC_API_KEY) throw new Error("--live needs ANTHROPIC_API_KEY");
const model = live ? createClaudeSuggester() : undefined;

let itemHits = 0;
let dateHits = 0;
let fallbacks = 0;
let extras = 0;
const latencies: number[] = [];
const tokens = { input: 0, output: 0 };

for (const c of cases) {
  const started = performance.now();
  const result = await suggest({ text: c.text, today: TODAY, catalog: CATALOG }, model, (error) =>
    console.error(`  model error: ${error instanceof Error ? error.message : error}`),
  );
  latencies.push(performance.now() - started);

  const got = result.items.map((s) => CATALOG.find((i) => i.id === s.itemId)!.name);
  // A hit needs every expected item; for requests we cannot serve, an empty answer.
  const itemsOk = c.items.length ? c.items.every((name) => got.includes(name)) : got.length === 0;
  const datesOk = (result.startDate ?? null) === (c.dates?.[0] ?? null) && (result.endDate ?? null) === (c.dates?.[1] ?? null);

  itemHits += Number(itemsOk);
  dateHits += Number(datesOk);
  extras += got.filter((name) => !c.items.includes(name)).length;
  if (model && result.source === "rules") fallbacks += 1;
  tokens.input += result.usage?.inputTokens ?? 0;
  tokens.output += result.usage?.outputTokens ?? 0;

  if (!itemsOk || !datesOk) {
    console.log(`MISS "${c.text}"\n  items: ${got.join(", ") || "none"}; dates: ${result.startDate ?? "-"}..${result.endDate ?? "-"}`);
  }
}

latencies.sort((a, b) => a - b);
const percentile = (p: number) => `${latencies[Math.ceil(p * latencies.length) - 1]!.toFixed(0)} ms`;

console.log(`
suggester        ${model ? MODEL : "keyword rules"}
cases            ${cases.length}
item hit rate    ${itemHits}/${cases.length}
date accuracy    ${dateHits}/${cases.length}
extra items      ${extras} (suggested but not labelled)
latency p50/p95  ${percentile(0.5)} / ${percentile(0.95)}
tokens in/out    ${tokens.input} / ${tokens.output}
rules fallbacks  ${fallbacks}`);
