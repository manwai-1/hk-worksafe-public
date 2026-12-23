export const CHART_MONTH_START: string;
export const MIN_CHART_YEAR: number;
export const MAX_CHART_YEAR: number;
export const MAX_CHART_MONTHS: number;

export function periodKey(datetime: string): string | null;

export function isChartMonth(key: string | null | undefined): boolean;

export function chartMonthForRecord(
  record: string | { datetime?: string; heading?: string } | null | undefined,
): string | null;

export function chartMonthsFromRecords(
  records: Iterable<{ datetime?: string; heading?: string }> | null | undefined,
): string[];
