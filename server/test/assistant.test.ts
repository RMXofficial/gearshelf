import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { createClaudeSuggester, MODEL } from "../src/assistant/claude.js";
import { parseDates } from "../src/assistant/rules.js";
import { suggest } from "../src/assistant/suggest.js";
import type { ModelSuggester, SuggestInput } from "../src/assistant/types.js";
import { CATALOG } from "../src/seed-data.js";
import { testApp } from "./helpers.js";

const input: SuggestInput = { text: "I need to film a wedding next Sat-Sun", today: "2026-03-02", catalog: CATALOG };
const usage = { inputTokens: 10, outputTokens: 5 };
const answering = (output: unknown): ModelSuggester => async () => ({ output, usage });

describe("rules fallback", () => {
  it("finds items and the weekend", async () => {
    const result = await suggest(input, undefined);
    assert.equal(result.source, "rules");
    assert.ok(result.items.some((i) => i.itemId === 1));
    assert.equal(result.startDate, "2026-03-07");
    assert.equal(result.endDate, "2026-03-08");
  });

  it("reads lengths and explicit dates, and ignores past ones", () => {
    assert.deepEqual(parseDates("for 3 days from tomorrow", "2026-03-02"), {
      startDate: "2026-03-03",
      endDate: "2026-03-05",
    });
    assert.deepEqual(parseDates("2026-04-01 to 2026-04-03", "2026-03-02"), {
      startDate: "2026-04-01",
      endDate: "2026-04-03",
    });
    assert.equal(parseDates("back on 2020-01-01", "2026-03-02"), undefined);
  });
});

describe("model output", () => {
  it("drops unknown and duplicate ids and unusable dates", async () => {
    const result = await suggest(
      input,
      answering({
        items: [
          { itemId: 1, reason: "camera" },
          { itemId: 999, reason: "invented" },
          { itemId: 1, reason: "again" },
        ],
        startDate: "2020-01-01",
        endDate: "2020-01-02",
      }),
    );
    assert.equal(result.source, "claude");
    assert.deepEqual(result.items, [{ itemId: 1, reason: "camera" }]);
    assert.equal(result.startDate, undefined);
  });

  it("falls back to rules on a malformed answer or a failed call", async () => {
    const errors: unknown[] = [];
    const failing: ModelSuggester = async () => {
      throw new Error("timeout");
    };
    for (const model of [answering({ items: "nope" }), failing]) {
      assert.equal((await suggest(input, model, (e) => errors.push(e))).source, "rules");
    }
    assert.equal(errors.length, 2);
  });

  it("never exposes token usage through the API", async () => {
    const t = await testApp(answering({ items: [], startDate: null, endDate: null }));
    const response = await t.call(t.renter, "POST", "/api/assistant/suggest", { text: "anything" });
    assert.deepEqual(response.json(), { items: [], source: "claude" });
  });
});

describe("Claude request", () => {
  /** A real SDK client whose transport is faked: checks what we send and how we read the reply. */
  const clientReplying = (text: string, stopReason: string, sent: Record<string, any>[]) =>
    new Anthropic({
      apiKey: "test-key",
      maxRetries: 0,
      fetch: async (_url, init) => {
        sent.push({ body: JSON.parse(String(init?.body)), beta: new Headers(init?.headers).get("anthropic-beta") });
        return Response.json({
          id: "msg_test",
          type: "message",
          role: "assistant",
          model: MODEL,
          content: [{ type: "text", text }],
          stop_reason: stopReason,
          usage: { input_tokens: 321, output_tokens: 45 },
        });
      },
    });

  it("asks for structured output and reports usage", async () => {
    const sent: Record<string, any>[] = [];
    const answer = { items: [{ itemId: 3, reason: "aerial shots" }], startDate: null, endDate: null };
    const model = createClaudeSuggester(clientReplying(JSON.stringify(answer), "end_turn", sent));

    const result = await model(input);
    assert.deepEqual(result, { output: answer, usage: { inputTokens: 321, outputTokens: 45 } });
    const [{ body, beta }] = sent as [Record<string, any>];
    assert.equal(body.model, MODEL);
    assert.equal(body.output_config.format.type, "json_schema");
    assert.equal(body.fallbacks, "default");
    assert.match(beta, /server-side-fallback/);
    assert.match(body.system, /Camera drone/);
  });

  it("treats a refusal as an error", async () => {
    const model = createClaudeSuggester(clientReplying("", "refusal", []));
    await assert.rejects(model(input));
  });
});
