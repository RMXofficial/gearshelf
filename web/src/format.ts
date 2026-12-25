import type { BookingStatus } from "@gearshelf/shared";

export const money = (cents: number) =>
  new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" }).format(cents / 100);

export const statusLabel = (status: BookingStatus) => status.replace("_", " ");

export const today = () => new Date().toISOString().slice(0, 10);

export const message = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong");
