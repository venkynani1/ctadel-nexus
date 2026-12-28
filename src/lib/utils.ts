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
export const formatDateTime = (value: Date | string) => dateTime.format(new Date(value));

export type FormState = { error?: string; success?: string } | undefined;

/** Larger files would be slow to read on an ordinary laptop. */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
/** What a requirement can be read from. */
export const ACCEPTED = ".pdf,.docx,.xlsx,.eml,.msg,.txt,.png,.jpg,.jpeg,.webp";
export const FILE_TOO_LARGE = "Files can be up to 4 MB.";
