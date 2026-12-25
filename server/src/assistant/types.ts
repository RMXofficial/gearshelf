import type { Item, Suggestion } from "@gearshelf/shared";

export interface SuggestInput {
  text: string;
  today: string;
  catalog: readonly Item[];
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export type ModelOutput = Omit<Suggestion, "source">;

/** The model-backed suggester, injectable so tests never call the network. */
export type ModelSuggester = (input: SuggestInput) => Promise<{ output: unknown; usage: TokenUsage }>;
