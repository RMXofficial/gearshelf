/** API contract shared by server and web. Types only: nothing here exists at runtime. */

export type Role = "renter" | "clerk";

export interface User {
  id: number;
  email: string;
  role: Role;
}

export interface Session {
  token: string;
  user: User;
}

export interface Item {
  id: number;
  name: string;
  category: string;
  description: string;
  dailyPriceCents: number;
  depositCents: number;
}

/** Calendar dates are `YYYY-MM-DD`; both ends are inclusive. */
export interface DateRange {
  startDate: string;
  endDate: string;
}

export type BookingStatus =
  | "requested"
  | "approved"
  | "picked_up"
  | "returned"
  | "settled"
  | "declined"
  | "cancelled";

export type BookingAction = "approve" | "decline" | "cancel" | "pickup" | "return" | "settle";

export interface Settlement {
  lateFeeCents: number;
  damageCents: number;
  refundCents: number;
}

export interface Booking extends DateRange {
  id: number;
  itemId: number;
  itemName: string;
  renterEmail: string;
  status: BookingStatus;
  rentalCents: number;
  depositCents: number;
  returnedOn: string | null;
  settlement: Settlement | null;
  /** What the requesting user may do next, decided by the server. */
  actions: BookingAction[];
}

export interface BookingEvent {
  action: BookingAction | "request";
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus;
  actorEmail: string;
  at: string;
}

export interface BookingDetail extends Booking {
  history: BookingEvent[];
}

export interface Page<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Suggestion {
  items: { itemId: number; reason: string }[];
  startDate?: string;
  endDate?: string;
  source: "claude" | "rules";
}

export interface ApiError {
  error: string;
  message: string;
}
