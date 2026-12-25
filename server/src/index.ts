import { createClaudeSuggester } from "./assistant/claude.js";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDb } from "./db.js";

const config = loadConfig();
const db = openDb(config.databasePath);
const model = process.env.ANTHROPIC_API_KEY ? createClaudeSuggester() : undefined;
const app = await buildApp({
  db,
  sessionSecret: config.sessionSecret,
  model,
  webDist: config.webDist,
  logger: true,
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void app.close().then(() => {
      db.close();
      process.exit(0);
    });
  });
}

await app.listen({ port: config.port, host: config.host });
app.log.info(`assistant: ${model ? "Claude with rules fallback" : "keyword rules (no ANTHROPIC_API_KEY)"}`);
