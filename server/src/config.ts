import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 32) return secret;
  if (secret || process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET must be set to at least 32 characters");
  }
  // Development only: sessions stop being valid when the server restarts.
  return randomBytes(32).toString("hex");
}

export const loadConfig = () => ({
  port: Number(process.env.PORT ?? 3001),
  host: process.env.HOST ?? "127.0.0.1",
  databasePath: process.env.DATABASE_PATH ?? `${root}gearshelf.db`,
  webDist: `${root}web/dist`,
  sessionSecret: sessionSecret(),
});
