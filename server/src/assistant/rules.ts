import type { DateRange } from "@gearshelf/shared";
import { addDays, isIsoDate, weekday } from "../domain/dates.js";
import type { ModelOutput, SuggestInput } from "./types.js";

/** Words in a request that point at a catalog item (matched by item name). */
const KEYWORDS: Record<string, string[]> = {
  "Mirrorless camera": ["wedding", "photo", "photoshoot", "portrait", "film", "filming", "video", "interview", "camera"],
  "Fast prime lens": ["wedding", "portrait", "low light", "lens"],
  "Camera drone": ["drone", "aerial", "from above", "roof inspection"],
  "Wireless lavalier mic kit": ["wedding", "interview", "podcast", "mic", "microphone", "audio", "speech", "vows"],
  "LED light panel kit": ["interview", "studio", "lighting", "lights", "indoor shoot"],
  "Video tripod": ["tripod", "wedding", "interview", "timelapse"],
  "Portable projector": ["projector", "movie night", "presentation", "slideshow"],
  "Portable PA speaker": ["party", "speaker", "dj", "music", "speech", "announcement"],
  "Cordless hammer drill": ["drill", "drilling", "shelves", "holes", "mount", "mounting"],
  "Orbital sander": ["sand", "sanding", "refinish", "furniture"],
  "Pressure washer": ["pressure wash", "power wash", "patio", "deck", "driveway", "facade"],
  "Four-person tent": ["camping", "camp", "tent", "festival", "hiking"],
};

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

const mentions = (text: string, word: string) => new RegExp(`\\b${word}\\b`).test(text);

/** Understands ISO dates, today/tomorrow, weekends, weekday names and "for N days". */
export function parseDates(text: string, today: string): DateRange | undefined {
  const next = (day: number) => addDays(today, (day - weekday(today) + 7) % 7 || 7);
  const length = Number(/\b(\d{1,2})[ -]days?\b/.exec(text)?.[1] ?? 1);
  const from = (startDate: string, days = length): DateRange => ({
    startDate,
    endDate: addDays(startDate, Math.max(days, 1) - 1),
  });

  const iso = [...text.matchAll(/\d{4}-\d{2}-\d{2}/g)].map((m) => m[0]).filter(isIsoDate);
  if (iso[0] && iso[0] >= today) {
    return iso[1] && iso[1] >= iso[0] ? { startDate: iso[0], endDate: iso[1] } : from(iso[0]);
  }
  if (mentions(text, "weekend") || /\bsat(urday)?\s*(-|to|and|&)\s*sun(day)?\b/.test(text)) {
    return from(next(6), 2);
  }
  if (mentions(text, "tomorrow")) return from(addDays(today, 1));
  if (mentions(text, "today") || mentions(text, "tonight")) return from(today);
  const named = WEEKDAYS.findIndex((day) => mentions(text, day));
  if (named >= 0) return from(next(named));
  if (/\bnext week\b/.test(text)) return from(next(1), length > 1 ? length : 5);
  return undefined;
}

/** Deterministic fallback: rank items by how many of their keywords the request mentions. */
export function suggestByRules({ text, today, catalog }: SuggestInput): ModelOutput {
  const request = text.toLowerCase();
  const items = catalog
    .map((item) => ({ item, hits: (KEYWORDS[item.name] ?? []).filter((word) => mentions(request, word)) }))
    .filter(({ hits }) => hits.length > 0)
    .sort((a, b) => b.hits.length - a.hits.length || a.item.id - b.item.id)
    .slice(0, 5)
    .map(({ item, hits }) => ({ itemId: item.id, reason: `Matches "${hits.join('", "')}" in your request.` }));
  return { items, ...parseDates(request, today) };
}
