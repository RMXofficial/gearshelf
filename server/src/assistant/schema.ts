import { z } from "zod";

/** Shape requested from the model; also used to re-validate what comes back. */
export const suggestionSchema = z.object({
  items: z.array(z.object({ itemId: z.number().int(), reason: z.string() })),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
});
