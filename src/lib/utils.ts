import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const dateTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
export const formatDateTime = (value: Date) => dateTime.format(value);

export type FormState = { error?: string; success?: string } | undefined;

/** Amounts are shown in the currency they were quoted in and never converted. */
export function formatMoney(amount: string | number | null, currency: string): string {
  if (amount === null) return "Not quoted";
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  }).format(Number(amount));
}

/** Vercel accepts request bodies up to 4.5 MB. */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const FILE_TOO_LARGE = "Files can be up to 4 MB.";
