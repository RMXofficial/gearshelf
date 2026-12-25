import type { BookingAction, BookingStatus, Role } from "@gearshelf/shared";

interface Transition {
  from: BookingStatus;
  action: BookingAction;
  to: BookingStatus;
  /** A `renter` entry means "the renter who owns the booking". */
  by: readonly Role[];
}

/** The only place where booking status changes are defined. */
export const TRANSITIONS: readonly Transition[] = [
  { from: "requested", action: "approve", to: "approved", by: ["clerk"] },
  { from: "requested", action: "decline", to: "declined", by: ["clerk"] },
  { from: "requested", action: "cancel", to: "cancelled", by: ["renter", "clerk"] },
  { from: "approved", action: "cancel", to: "cancelled", by: ["renter", "clerk"] },
  { from: "approved", action: "pickup", to: "picked_up", by: ["clerk"] },
  { from: "picked_up", action: "return", to: "returned", by: ["clerk"] },
  { from: "returned", action: "settle", to: "settled", by: ["clerk"] },
];

/** Statuses that reserve the item for the booked dates. */
export const BLOCKING_STATUSES: readonly BookingStatus[] = ["requested", "approved", "picked_up"];

export const findTransition = (from: BookingStatus, action: BookingAction) =>
  TRANSITIONS.find((t) => t.from === from && t.action === action);

export const actionsFor = (status: BookingStatus, role: Role): BookingAction[] =>
  TRANSITIONS.filter((t) => t.from === status && t.by.includes(role)).map((t) => t.action);

export const roleMay = (role: Role, action: BookingAction): boolean =>
  TRANSITIONS.some((t) => t.action === action && t.by.includes(role));
