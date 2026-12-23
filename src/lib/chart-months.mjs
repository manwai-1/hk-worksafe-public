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

export function isChartMonth(key) {
  return typeof key === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(key);
}

function recordDatetime(record) {
  if (!record || typeof record !== "object") return "";
  return record.datetime || record.heading || "";
}

function nextMonth(key) {
  let year = Number(key.slice(0, 4));
  let month = Number(key.slice(5, 7)) + 1;
  if (month === 13) {
    year += 1;
    month = 1;
  }
  return `${year}-${String(month).padStart(2, "0")}`;
}

/**
 * Continuous YYYY-MM sequence from the earliest chart/register month through the
 * latest parseable record month. Existing months stay in the sequence; a later
 * record such as 2027-01 extends the end.
 */
export function chartMonthsFromRecords(records) {
  let start = CHART_MONTH_START;
  let end = CHART_MONTH_START;
  for (const record of records || []) {
    const key = periodKey(recordDatetime(record));
    if (!isChartMonth(key)) continue;
    if (key < start) start = key;
    if (key > end) end = key;
  }
  const months = [];
  for (let key = start; key <= end; key = nextMonth(key)) months.push(key);
  return months;
}
