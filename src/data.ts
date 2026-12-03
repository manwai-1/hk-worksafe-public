import register from "./data/register.json";
import { REPORTED_FIXTURE_RECORDS } from "./fixtures/reported-preview";
import type { OshRecord, RegisterData } from "./types";

export const data = register as RegisterData;

function recordsForView(): OshRecord[] {
  const records = data.records;
  if (typeof window === "undefined") return records;
  if (new URLSearchParams(window.location.search).get("fixture") !== "reported") return records;
  const ids = new Set(records.map((record) => record.id));
  const extra = REPORTED_FIXTURE_RECORDS.filter((record) => !ids.has(record.id));
  return [...extra, ...records];
}

export const RECORDS: OshRecord[] = recordsForView();

export const BY_ID: Record<string, OshRecord> = Object.fromEntries(RECORDS.map((record) => [record.id, record]));

export function hasDatedUpdate(record: OshRecord): boolean {
  return record.updatesEn.length > 0 || record.status === "updated" || record.updatesZh.length > 0;
}

export function scrollToId(id: string) {
  const element = document.getElementById(id);
  if (!element) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  element.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}
