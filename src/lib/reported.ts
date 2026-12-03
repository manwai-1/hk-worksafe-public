import type { OshRecord, RecType } from "../types";

export function isOfficialRecord(record: { status: string }): boolean {
  return record.status === "official" || record.status === "updated";
}

export function splitCounts(records: { status: string; type?: RecType }[]) {
  let nOfficial = 0;
  let nReported = 0;
  let unknown = 0;
  for (const record of records) {
    if (isOfficialRecord(record)) nOfficial += 1;
    else if (record.status === "reported") nReported += 1;
    else unknown += 1;
  }
  return { nOfficial, nReported, total: nOfficial + nReported, unknown };
}

export function headerLineFor(headerLine: string, nOfficial: number, nReported: number): string {
  const match = headerLine.match(/^資料截止：(.+) \u00b7 收錄 /);
  const cutoff = match?.[1] ?? "";
  const total = nOfficial + nReported;
  return `資料截止：${cutoff} \u00b7 收錄 ${total} 筆（官方 ${nOfficial} 筆、已報道 ${nReported} 筆）`;
}

export function metaDescriptionFromHeader(headerLine: string): string {
  const match = headerLine.match(/資料截止：(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})/);
  if (!match) return "";
  const chinese = `${match[1]}年${Number(match[2])}月${Number(match[3])}日 ${match[4]}`;
  return `獨立編列的香港職業安全及健康紀錄資料匯編，含官方紀錄及已報道新聞。資料截止：${chinese}（香港時間）。此冊不是政府刊物，亦不是法律意見。`;
}

/** Appended to 收錄經過 only when the candidate actually includes reported records. */
export function reportedScanSentence(cutoffBody: string, nReported: number): string {
  if (nReported <= 0) return "";
  const match = cutoffBody.match(/^資料截止：(.+?)（/);
  const cutoff = match?.[1] ?? "";
  if (!cutoff) return "";
  return `${cutoff} 起，本冊亦收錄已報道（新聞）紀錄；該等紀錄不是官方公報，來源以當筆已載明、註有日期的新聞連結為準。`;
}

const DEATH = /死亡|身亡|遇難|致命|喪生|殉職|不治|斃命|\bfatal(?:ity|ities)?\b|\bkilled\b|\bdied\b|\bdeaths?\b/iu;
const NEGATED =
  /沒有(?:人)?死亡|沒有指工人死亡|並非致命|非致命|無人死亡|沒有傷亡|無傷亡|無死亡|未述明死亡|未有死亡|not a fatality|non-fatal|no fatality|no deaths?|not fatal|without (?:a )?fatality/iu;

export function reportedFactsStateFatality(
  record: Pick<OshRecord, "titleZh" | "titleEn" | "summaryZh" | "summaryEn" | "sourceNote">,
): boolean {
  const text = [record.titleZh, record.titleEn, record.summaryZh, record.summaryEn, record.sourceNote].join("\n");
  const parts = text.split(/[。！？；\n]+|(?<=[.!?])\s+/);
  return parts.some((part) => {
    const sentence = part.trim();
    if (!sentence || NEGATED.test(sentence)) return false;
    return DEATH.test(sentence);
  });
}

export function includeInFatalTable(
  record: Pick<OshRecord, "type" | "status" | "titleZh" | "titleEn" | "summaryZh" | "summaryEn" | "sourceNote">,
): boolean {
  if (record.type !== "incident") return false;
  if (record.status === "reported") return reportedFactsStateFatality(record);
  return true;
}

const LAW = /《[^》]+》|第\s*\d+\s*章/;

export const REPORTED_LEGAL_ABSENT = "不適用（此筆為新聞報道，並無官方法例編號）";

export function legalZhForDisplay(record: Pick<OshRecord, "status" | "legalZh">): string {
  if (record.status !== "reported") return record.legalZh;
  if (LAW.test(record.legalZh)) return record.legalZh;
  return REPORTED_LEGAL_ABSENT;
}
