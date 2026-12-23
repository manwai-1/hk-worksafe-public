const MONTH_FROM_NAME = {
  january: "01",
  february: "02",
  march: "03",
  april: "04",
  may: "05",
  june: "06",
  july: "07",
  august: "08",
  september: "09",
  october: "10",
  november: "11",
  december: "12",
};

/** First month of the published chart. Later snapshots keep this start unless a record is earlier. */
export const CHART_MONTH_START = "2025-11";
export const MIN_CHART_YEAR = 2000;
export const MAX_CHART_YEAR = 2100;
export const MAX_CHART_MONTHS = 1200;

export function periodKey(datetime) {
  const iso = String(datetime).match(/^(\d{4})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}`;
  const named = String(datetime).match(
    /^(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})/i,
  );
  if (!named) return null;
  const month = MONTH_FROM_NAME[named[1].toLowerCase()];
  return month ? `${named[2]}-${month}` : null;
}

function parseChartMonth(key) {
  if (typeof key !== "string") return null;
  const match = key.match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < MIN_CHART_YEAR || year > MAX_CHART_YEAR) return null;
  return { year, month };
}

export function isChartMonth(key) {
  return parseChartMonth(key) !== null;
}

function recordDatetime(record) {
  if (!record || typeof record !== "object") return "";
  return record.datetime || record.heading || "";
}

export function chartMonthForRecord(record) {
  const datetime = typeof record === "string" ? record : recordDatetime(record);
  const key = periodKey(datetime);
  return isChartMonth(key) ? key : null;
}

function monthIndex(year, month) {
  return year * 12 + (month - 1);
}

function formatChartMonth(index) {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

/**
 * Continuous YYYY-MM sequence from the earliest chart/register month through the
 * latest in-range record month. Existing months stay in the sequence; a later
 * record such as 2027-01 extends the end. Years outside 2000–2100 are ignored.
 */
export function chartMonthsFromRecords(records) {
  const startParsed = parseChartMonth(CHART_MONTH_START);
  let startIdx = monthIndex(startParsed.year, startParsed.month);
  let endIdx = startIdx;
  for (const record of records || []) {
    const key = chartMonthForRecord(record);
    const parsed = parseChartMonth(key);
    if (!parsed) continue;
    const index = monthIndex(parsed.year, parsed.month);
    if (index < startIdx) startIdx = index;
    if (index > endIdx) endIdx = index;
  }
  if (endIdx - startIdx + 1 > MAX_CHART_MONTHS) {
    endIdx = startIdx + MAX_CHART_MONTHS - 1;
  }
  const months = [];
  for (let index = startIdx; index <= endIdx; index += 1) {
    months.push(formatChartMonth(index));
  }
  return months;
}
