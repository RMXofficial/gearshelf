import { isIsoDate } from "../domain/dates.js";
import { suggestByRules } from "./rules.js";
import { suggestionSchema } from "./schema.js";
import type { ModelOutput, ModelSuggester, SuggestInput, TokenUsage } from "./types.js";

const MAX_ITEMS = 5;

/** Never trust model output: check the shape, the item ids and the dates. */
export function checkModelOutput(raw: unknown, { catalog, today }: SuggestInput): ModelOutput {
  const parsed = suggestionSchema.parse(raw);
  const known = new Set(catalog.map((item) => item.id));
  const items = parsed.items
    .filter((entry, index, all) => known.has(entry.itemId) && all.findIndex((e) => e.itemId === entry.itemId) === index)
    .slice(0, MAX_ITEMS)
    .map((entry) => ({ itemId: entry.itemId, reason: entry.reason.slice(0, 300) }));

  const { startDate, endDate } = parsed;
  const datesUsable =
    !!startDate && !!endDate && isIsoDate(startDate) && isIsoDate(endDate) && startDate >= today && endDate >= startDate;
  return datesUsable ? { items, startDate, endDate } : { items };
}

export async function suggest(
  input: SuggestInput,
  model: ModelSuggester | undefined,
  onModelError: (error: unknown) => void = () => {},
): Promise<ModelOutput & { source: "claude" | "rules"; usage?: TokenUsage }> {
  if (model) {
    try {
      const { output, usage } = await model(input);
      return { ...checkModelOutput(output, input), source: "claude", usage };
    } catch (error) {
      onModelError(error);
    }
  }
  return { ...suggestByRules(input), source: "rules" };
}
