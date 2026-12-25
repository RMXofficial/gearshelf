import type { Settlement } from "@gearshelf/shared";
import { daysBetween } from "./dates.js";

/** Both ends of the range are billed. */
export const rentalCents = (dailyPriceCents: number, startDate: string, endDate: string): number =>
  dailyPriceCents * (daysBetween(startDate, endDate) + 1);

/**
 * Splits the deposit on return. Late days are charged at the daily price and
 * withholding is capped at the deposit, so the refund is never negative.
 */
export function settle(input: {
  depositCents: number;
  dailyPriceCents: number;
  endDate: string;
  returnedOn: string;
  damageCents: number;
}): Settlement {
  const daysLate = Math.max(0, daysBetween(input.endDate, input.returnedOn));
  const lateFeeCents = daysLate * input.dailyPriceCents;
  const refundCents = Math.max(0, input.depositCents - lateFeeCents - input.damageCents);
  return { lateFeeCents, damageCents: input.damageCents, refundCents };
}
