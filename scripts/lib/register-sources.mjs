import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { metaDescriptionFromHeader } from "../../src/lib/meta-description.mjs";

export const SNAPSHOT_BRANCH = "incoming/verified";

export function resolveSnapshotRef({ eventName, snapshotRef, pushSha }) {
  if (eventName === "workflow_dispatch") {
    const ref = String(snapshotRef || "").trim();
    return ref || SNAPSHOT_BRANCH;
  }
  if (eventName === "push") {
    const sha = String(pushSha || "").trim().toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("push 事件沒有完整 sha");
    return sha;
  }
  return SNAPSHOT_BRANCH;
}

export function missingSnapshotStatus(eventName) {
  return eventName === "schedule" ? 0 : 1;
}

export function syncBranchPrefix(digest) {
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error("摘要不是 64 位");
  return `sync/data-${digest.slice(0, 12)}`;
}

export function bodyHasSnapshotDigest(body, digest) {
  if (typeof body !== "string" || !/^[0-9a-f]{64}$/.test(digest)) return false;
  const needle = `Snapshot-Digest: ${digest}`;
  let from = 0;
  while (from < body.length) {
    const at = body.indexOf(needle, from);
    if (at < 0) return false;
    const next = body[at + needle.length];
    if (next === undefined || !/[0-9a-f]/i.test(next)) return true;
    from = at + needle.length;
  }
  return false;
}

export function isSyncHeadBranch(name, digest) {
  if (typeof name !== "string") return false;
  const prefix = syncBranchPrefix(digest);
  return name === prefix || name.startsWith(`${prefix}-`);
}

export function selectOwnedSyncPullRequest(pulls, { digest, repository }) {
  if (!repository) return [];
  return pulls.filter((pr) => {
    if (!pr || pr.isCrossRepository) return false;
    if (pr.repository !== repository || pr.headRepository !== repository) return false;
    if (!isSyncHeadBranch(pr.headRefName, digest)) return false;
    if (pr.snapshotDigest !== digest) return false;
    if (!bodyHasSnapshotDigest(pr.body, digest)) return false;
    return true;
  });
}

export function pullRequestAction({ decision, owned }) {
  const match = owned[0] || null;
  if (decision === "publish" && match && !match.isDraft) {
    return { action: "auto-merge", pr: match.number, branch: match.headRefName, draft: false, dispatch: true };
  }
  if (decision === "publish" && match && match.isDraft) {
    return { action: "update", pr: match.number, branch: match.headRefName, draft: true, dispatch: false };
  }
  if (decision === "publish") {
    return { action: "create", pr: null, branch: null, draft: false, dispatch: false };
  }
  if (decision === "draft" && match) {
    return { action: "update", pr: match.number, branch: match.headRefName, draft: true, dispatch: false };
  }
  if (decision === "draft") {
    return { action: "create", pr: null, branch: null, draft: true, dispatch: false };
  }
  return { action: "none", pr: null, branch: null, draft: false, dispatch: false };
}

export const SNAPSHOT_FILES = [
  "sources/REGISTER.md",
  "sources/ZH_OFFICIAL_SUMMARIES.md",
  "sources/presentation.json",
];

export const KNOWN_TYPES = new Set([
  "incident",
  "prosecution",
  "alert",
  "guidance",
  "ordinance/regulation",
  "code of practice",
]);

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

const SCAN_NOTE =
  "最近一次例行掃描；該次掃描未發現新的意外、檢控、職安警示、法例／規例、工作守則或指引";

export function parseRecords(markdown) {
  const body = normalizeNewlines(markdown).split(/^## Records\s*$/m)[1];
  if (!body) throw new Error("找不到 ## Records");
  return body
    .split(/^### /m)
    .filter((chunk) => chunk.trim())
    .map((chunk) => {
      const lines = chunk.replace(/\s+$/, "").split("\n");
      const heading = lines[0].trim();
      const raw = lines.slice(1).join("\n");
      const fields = {};
      let key = null;
      let buf = [];
      const flush = () => {
        if (!key) return;
        fields[key] = buf.join("\n").trim();
        key = null;
        buf = [];
      };
      for (const line of lines.slice(1)) {
        const match = line.match(/^- \*\*(.+?)[:：]\*\*\s*(.*)$/);
        if (match) {
          flush();
          key = match[1];
          buf = [match[2]];
        } else if (key) {
          buf.push(line);
        }
      }
      flush();
      return { heading, fields, raw };
    });
}

export function normalizeNewlines(text) {
  return String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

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

export function chartMonthsFrom(source) {
  const start = source.indexOf("export const CHART_MONTHS");
  if (start < 0) return [];
  const end = source.indexOf("] as const", start);
  const slice = source.slice(start, end < 0 ? start : end);
  return [...slice.matchAll(/"(\d{4}-\d{2})"/g)].map((match) => match[1]);
}

export function isSafeRef(ref) {
  return (
    typeof ref === "string" &&
    /^[A-Za-z0-9._/-]{1,200}$/.test(ref) &&
    !ref.includes("..") &&
    !ref.startsWith("/") &&
    !ref.startsWith("-") &&
    !ref.endsWith("/")
  );
}

export function snapshotDigest(texts) {
  const hash = crypto.createHash("sha256");
  hash.update(normalizeNewlines(texts.register));
  hash.update("\0");
  hash.update(normalizeNewlines(texts.summaries));
  hash.update("\0");
  hash.update(normalizeNewlines(texts.presentation));
  return hash.digest("hex");
}

export function loadTexts(dir) {
  return {
    register: fs.readFileSync(path.join(dir, "sources/REGISTER.md"), "utf8"),
    summaries: fs.readFileSync(path.join(dir, "sources/ZH_OFFICIAL_SUMMARIES.md"), "utf8"),
    presentation: fs.readFileSync(path.join(dir, "sources/presentation.json"), "utf8"),
  };
}

function urlsIn(text) {
  return [...String(text).matchAll(/https?:\/\/[^\s)]+/g)].map((match) => match[0].replace(/[),.;]+$/, ""));
}

function hostnameOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function isLabourHost(url) {
  const host = hostnameOf(url);
  return host === "labour.gov.hk" || host.endsWith(".labour.gov.hk");
}

function isInfoGovHost(url) {
  const host = hostnameOf(url);
  return host === "info.gov.hk" || host.endsWith(".info.gov.hk");
}

const LD_SOURCE_MARK = /Labour Department|勞工處|Work Safety Alert|職安警示|安全提示|Safety Hint/i;

function hasCitationDate(text) {
  return (
    /\d{4}-\d{2}-\d{2}/.test(text) ||
    /\d{4}年\d{1,2}月\d{1,2}日/.test(text) ||
    /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4}\b/i.test(text) ||
    /\b\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}\b/i.test(text)
  );
}

function citedFields(reg, zh, href) {
  return [reg.fields["Official source"] || "", zh.fields["Official Chinese source"] || ""].filter((field) => field.includes(href));
}

function isNamedDatedNewsSource(source, reg, zh) {
  const title = String(source?.title || "").trim();
  const href = String(source?.href || "").trim();
  if (!title || title === href || !/^https?:\/\//.test(href)) return false;
  if (isLabourHost(href) || isInfoGovHost(href)) return false;
  const cited = citedFields(reg, zh, href);
  if (!cited.length) return false;
  return hasCitationDate(title) || cited.some((field) => hasCitationDate(field));
}

function reportedSourceErrors(id, reg, zh, meta) {
  const errors = [];
  const snapshotText = `${reg.raw}\n${zh.raw}`;
  const sources = Array.isArray(meta.sources) ? meta.sources : [];
  const urls = [...urlsIn(snapshotText), ...sources.map((source) => source?.href || "")];
  const fields = [reg.fields["Official source"] || "", zh.fields["Official Chinese source"] || ""];
  const infoPairedWithLabour =
    fields.some((field) => urlsIn(field).some((url) => isInfoGovHost(url)) && LD_SOURCE_MARK.test(field)) ||
    sources.some((source) => isInfoGovHost(source?.href || "") && LD_SOURCE_MARK.test(`${source?.title || ""} ${source?.site || ""}`));
  if (urls.some((url) => isLabourHost(url)) || infoPairedWithLabour) {
    errors.push(`已報道紀錄含官方勞工處來源：${id}`);
  }
  if (!sources.some((source) => isNamedDatedNewsSource(source, reg, zh))) {
    errors.push(`已報道紀錄缺少已載明並註有日期的新聞連結：${id}`);
  }
  return errors;
}

function isUpdateKey(key) {
  return key.startsWith("Update");
}

function emptyBundle(errors, texts) {
  return {
    errors,
    records: [],
    byId: new Map(),
    presentation: { records: [], patternGroups: [], followThreads: [], noParticulars: [] },
    scan: { cutoff: "", coverage: "", regCoverage: "" },
    preambleNorm: { register: "", summaries: "" },
    digest: snapshotDigest(texts),
  };
}

function readScan(register, summaries) {
  const regHead = preambleOf(register);
  const zhHead = preambleOf(summaries);
  const cutoff = (zhHead.match(/^\*\*資料截止時間：\*\*\s*(.*)$/m) || [])[1]?.trim() || "";
  const coverage = (zhHead.match(/^\*\*涵蓋範圍：\*\*\s*(.*)$/m) || [])[1]?.trim() || "";
  const countLine = (zhHead.match(/^\*\*紀錄數目：\*\*\s*(.*)$/m) || [])[1]?.trim() || "";
  const regCoverage = (regHead.match(/^\*\*Coverage:\*\*\s*(.*)$/m) || [])[1]?.trim() || "";
  return { cutoff, coverage, countLine, regCoverage };
}

function preambleOf(markdown) {
  const parts = normalizeNewlines(markdown).split(/^## Records\s*$/m);
  return parts[0] || "";
}

const COUNT_LABELS = [
  ["prosecution", "檢控"],
  ["incident", "事故"],
  ["alert", "職安警示"],
  ["guidance", "指引"],
  ["code of practice", "工作守則"],
  ["ordinance/regulation", "條例／規例"],
];

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function splitCounts(records) {
  let nOfficial = 0;
  let nReported = 0;
  let unknown = 0;
  const officialTypeCounts = new Map();
  for (const record of records) {
    const status = String(record.status || "").trim();
    if (status === "official" || status === "updated") {
      nOfficial += 1;
      officialTypeCounts.set(record.type, (officialTypeCounts.get(record.type) || 0) + 1);
    } else if (status === "reported") {
      nReported += 1;
    } else {
      unknown += 1;
    }
  }
  return { nOfficial, nReported, total: nOfficial + nReported, unknown, officialTypeCounts };
}

function countResidue(text) {
  const spans = [];
  const total = /\d+\s*筆/.exec(text);
  if (total) spans.push([total.index, total.index + total[0].length]);
  const official = /官方\s*\d+/.exec(text);
  if (official) spans.push([official.index, official.index + official[0].length]);
  const reported = /已報道\s*\d+/.exec(text);
  if (reported) spans.push([reported.index, reported.index + reported[0].length]);
  for (const [type, label] of COUNT_LABELS) {
    const match = new RegExp(`${escapeRegExp(label)}（${escapeRegExp(type)}）\\s*\\d+`).exec(text);
    if (match) spans.push([match.index, match.index + match[0].length]);
  }
  spans.sort((left, right) => left[0] - right[0] || left[1] - right[1]);
  const parts = [];
  let cursor = 0;
  for (const [start, end] of spans) {
    if (start < cursor) continue;
    parts.push(text.slice(cursor, start));
    cursor = end;
  }
  parts.push(text.slice(cursor));
  return parts.filter((part) => !/^[、\s]*$/.test(part)).join("");
}

function normalizePreamble(register, summaries) {
  let reg = preambleOf(register);
  let zh = preambleOf(summaries);
  reg = reg.replace(/^\*\*Coverage:\*\*.*$/m, "**Coverage:** «COVERAGE»");
  zh = zh.replace(/^\*\*資料截止時間：\*\*.*$/m, "**資料截止時間：** «CUTOFF»");
  zh = zh.replace(/^\*\*涵蓋範圍：\*\*.*$/m, "**涵蓋範圍：** «COVERAGE»");
  zh = zh.replace(/^\*\*紀錄數目：\*\*\s*(.*)$/m, (_all, rest) => `**紀錄數目：** ${countResidue(rest)}`);
  zh = zh.replace(/並於\d{4}-\d{2}-\d{2} 香港時間讀取核對/g, "並於«DATE» 香港時間讀取核對");
  return { register: reg.trim(), summaries: zh.trim() };
}

function validateCountLine(countLine, records, errors) {
  if (!countLine) {
    errors.push("缺少紀錄數目行");
    return;
  }
  const totalMatch = countLine.match(/(\d+)\s*筆/);
  if (!totalMatch) {
    errors.push("紀錄數目行沒有筆數");
    return;
  }
  const { nOfficial, nReported, officialTypeCounts } = splitCounts(records);
  if (Number(totalMatch[1]) !== records.length) {
    errors.push(`紀錄數目行是 ${totalMatch[1]}，實際 ${records.length}`);
  }
  const officialMatch = countLine.match(/其中官方\s*(\d+)/);
  const reportedMatch = countLine.match(/已報道\s*(\d+)/);
  if (!officialMatch || !reportedMatch) {
    errors.push("紀錄數目行沒有官方或已報道筆數");
  } else {
    const statedOfficial = Number(officialMatch[1]);
    const statedReported = Number(reportedMatch[1]);
    if (statedOfficial !== nOfficial) errors.push(`紀錄數目行的官方是 ${statedOfficial}，實際 ${nOfficial}`);
    if (statedReported !== nReported) errors.push(`紀錄數目行的已報道是 ${statedReported}，實際 ${nReported}`);
    if (statedOfficial + statedReported !== Number(totalMatch[1])) {
      errors.push("紀錄數目行的官方與已報道合計與總筆數不符");
    }
  }
  const pairs = [...countLine.matchAll(/（([a-z][a-z /]+)）\s*(\d+)/g)];
  if (!pairs.length) {
    errors.push("紀錄數目行沒有各類型筆數");
    return;
  }
  const seen = new Map(pairs.map((match) => [match[1], Number(match[2])]));
  for (const [type, count] of officialTypeCounts) {
    if (seen.get(type) !== count) {
      errors.push(`紀錄數目行的 ${type} 是 ${seen.has(type) ? seen.get(type) : "缺"}，實際 ${count}`);
    }
  }
  for (const [type, count] of seen) {
    if (count > 0 && !officialTypeCounts.get(type)) errors.push(`紀錄數目行列出沒有紀錄的類型 ${type}`);
    if (!KNOWN_TYPES.has(type)) errors.push("紀錄數目行有未知類型 " + type);
  }
}

export function formatCountLine(records) {
  const { nOfficial, nReported, total, officialTypeCounts } = splitCounts(records);
  const parts = [];
  for (const [type, label] of COUNT_LABELS) {
    const count = officialTypeCounts.get(type) || 0;
    if (!count) continue;
    parts.push(`${label}（${type}）${count}`);
  }
  return `${total}筆，與登記冊相同，其中官方 ${nOfficial}、已報道 ${nReported}，官方分為：${parts.join("、")}。`;
}

export function assemble(texts) {
  const register = normalizeNewlines(texts.register);
  const summaries = normalizeNewlines(texts.summaries);
  const presentationText = normalizeNewlines(texts.presentation);
  const errors = [];
  let presentation;
  try {
    presentation = JSON.parse(presentationText);
  } catch (error) {
    return emptyBundle(["presentation.json 不是有效 JSON：" + error.message], texts);
  }
  if (!presentation || !Array.isArray(presentation.records)) {
    return emptyBundle(["presentation.records 不是陣列"], texts);
  }
  if (!Array.isArray(presentation.patternGroups)) errors.push("presentation.patternGroups 不是陣列");
  const groups = Array.isArray(presentation.patternGroups) ? presentation.patternGroups : [];
  const threads = Array.isArray(presentation.followThreads) ? presentation.followThreads : [];
  const noParticulars = Array.isArray(presentation.noParticulars) ? presentation.noParticulars : [];
  if (!Array.isArray(presentation.followThreads)) errors.push("presentation.followThreads 不是陣列");
  if (!Array.isArray(presentation.noParticulars)) errors.push("presentation.noParticulars 不是陣列");

  let regRecords;
  let zhRecords;
  try {
    regRecords = parseRecords(register);
    zhRecords = parseRecords(summaries);
  } catch (error) {
    return emptyBundle([error.message], texts);
  }
  if (zhRecords.length !== regRecords.length || regRecords.length !== presentation.records.length) {
    errors.push(
      `紀錄數目不符：中文 ${zhRecords.length}、登記冊 ${regRecords.length}、presentation ${presentation.records.length}`,
    );
  }
  if (presentation.records.length === 0) errors.push("沒有紀錄");

  const patternOf = new Map();
  for (const group of groups) {
    if (!group || typeof group.key !== "string" || typeof group.label !== "string" || !Array.isArray(group.ids)) {
      errors.push("形態歸類格式不符");
      continue;
    }
    for (const id of group.ids) {
      if (patternOf.has(id)) errors.push("形態歸類重複：" + id);
      else patternOf.set(id, group.key);
    }
  }

  const records = [];
  const seen = new Set();
  const count = Math.min(zhRecords.length, regRecords.length, presentation.records.length);
  for (let index = 0; index < count; index += 1) {
    const meta = presentation.records[index];
    const zh = zhRecords[index];
    const reg = regRecords[index];
    if (!meta || typeof meta.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(meta.id)) {
      errors.push("缺少或不合規格的 id 於序位 " + index);
      continue;
    }
    if (seen.has(meta.id)) errors.push("重複 id " + meta.id);
    seen.add(meta.id);
    const title = reg.fields.Title || "";
    const parts = title.split(" / ");
    let titleEn = "";
    let titleZh = "";
    if (parts.length !== 2) errors.push("標題無法拆成中英兩段：" + meta.id);
    else {
      [titleEn, titleZh] = parts;
      if (titleEn !== meta.titleEn) errors.push("英文標題與 presentation 不符：" + meta.id);
      if (titleZh !== zh.fields["Official Chinese title"]) errors.push("中文標題不符：" + meta.id);
    }
    const type = (reg.fields.Type || "").trim();
    if ((zh.fields.Type || "").trim() !== type) errors.push("類型不符：" + meta.id);
    if (!KNOWN_TYPES.has(type)) errors.push("未知類型：" + meta.id + " " + type);
    const officialSource = (reg.fields["Official source"] || "").trim();
    const hrefs = new Set((Array.isArray(meta.sources) ? meta.sources : []).map((source) => source.href));
    if (!Array.isArray(meta.sources)) errors.push("presentation 來源不是陣列：" + meta.id);
    for (const url of urlsIn(officialSource)) {
      if (!hrefs.has(url)) errors.push(`官方來源網址未列入連結：${meta.id} ${url}`);
    }
    const status = (reg.fields.Status || "").trim();
    if (status !== "official" && status !== "updated" && status !== "reported") {
      errors.push(`未知狀態，不計入官方：${meta.id} ${status || "缺"}`);
    }
    if (status === "reported") errors.push(...reportedSourceErrors(meta.id, reg, zh, meta));
    if (!patternOf.has(meta.id)) errors.push("未有形態歸類：" + meta.id);
    const summaryZh = zh.fields["Official Chinese summary"];
    const legalZh = zh.fields["Legal reference (official Chinese)"];
    const legalEn = reg.fields["Legal reference"];
    if (!summaryZh || !legalZh || !legalEn) errors.push("缺少摘要或法例編號：" + meta.id);
    records.push({
      id: meta.id,
      heading: reg.heading,
      type,
      titleEn,
      titleZh,
      status,
      reg,
      zh,
      meta,
      patternKey: patternOf.get(meta.id) || "",
    });
  }

  for (const id of patternOf.keys()) {
    if (!seen.has(id)) errors.push("形態有未知紀錄 " + id);
  }
  for (const thread of threads) {
    if (!thread || typeof thread.id !== "string" || !Array.isArray(thread.ids)) {
      errors.push("跟進線索格式不符");
      continue;
    }
    for (const id of thread.ids) {
      if (!seen.has(id)) errors.push("跟進線索有未知紀錄 " + thread.id + " " + id);
    }
  }
  for (const id of noParticulars) {
    if (!seen.has(id)) errors.push("noParticulars 有未知紀錄 " + id);
  }

  const scan = readScan(register, summaries);
  if (!scan.cutoff) errors.push("缺少資料截止時間");
  if (!scan.coverage) errors.push("缺少涵蓋範圍");
  if (!scan.regCoverage) errors.push("缺少英文 Coverage 行");
  if (records.length === presentation.records.length) validateCountLine(scan.countLine, records, errors);

  return {
    errors,
    records,
    byId: new Map(records.map((record) => [record.id, record])),
    presentation: { ...presentation, patternGroups: groups, followThreads: threads, noParticulars },
    scan,
    preambleNorm: normalizePreamble(register, summaries),
    digest: snapshotDigest(texts),
  };
}

function updateEntries(fields) {
  return Object.entries(fields).filter(([key]) => isUpdateKey(key));
}

function plainEntries(fields, extraSkip = []) {
  return Object.entries(fields).filter(([key]) => !isUpdateKey(key) && !extraSkip.includes(key));
}

function threadsTouching(presentation, id) {
  return presentation.followThreads
    .filter((thread) => thread.ids.includes(id))
    .map((thread) => JSON.stringify({ id: thread.id, kind: thread.kind, ids: thread.ids }))
    .sort();
}

function fieldDiff(before, after, prefix) {
  const left = new Map(before);
  const right = new Map(after);
  const keys = [...new Set([...left.keys(), ...right.keys()])].sort();
  const reasons = [];
  for (const key of keys) {
    if (left.get(key) !== right.get(key)) reasons.push(prefix + key);
  }
  return reasons;
}

function hideStatus(text) {
  return String(text || "").replace(/^- \*\*ZH source status[:：]\*\*.*$/gm, "- **ZH source status:** «STATUS»");
}

function comparableRaw(record) {
  return `${hideStatus(record.reg.raw)}\0${hideStatus(record.zh.raw)}`;
}

function splitFieldBlocks(raw) {
  const text = String(raw || "").replace(/\s+$/, "");
  if (!text) return [];
  const blocks = [];
  let key = null;
  let buf = [];
  const flush = () => {
    if (!buf.length) return;
    blocks.push({ key: key || "", text: buf.join("\n") });
    key = null;
    buf = [];
  };
  for (const line of text.split("\n")) {
    const match = line.match(/^- \*\*(.+?)[:：]\*\*/);
    if (match) {
      flush();
      key = match[1];
      buf = [line];
    } else {
      buf.push(line);
    }
  }
  flush();
  return blocks;
}

function isDatedUpdateKey(key) {
  return key.startsWith("Update") && !key.startsWith("Updates") && /\d{4}-\d{2}-\d{2}/.test(key);
}

function appendedDatedSuffix(before, after) {
  if (after === before || !after.startsWith(before)) return false;
  const extra = after.slice(before.length);
  if (!extra.startsWith("\n")) return false;
  const lines = extra.slice(1).split("\n");
  if (!lines.some((line) => line.trim() !== "")) return false;
  return lines.every((line) => line.trim() === "" || /\d{4}-\d{2}-\d{2}/.test(line));
}

// "append" when incoming only adds dated update lines and every earlier line stays
// byte-identical. "same" when nothing changed. "rewrite" for any other edit.
function rawRelation(currentRaw, incomingRaw) {
  const left = splitFieldBlocks(hideStatus(currentRaw));
  const right = splitFieldBlocks(hideStatus(incomingRaw));
  let i = 0;
  let j = 0;
  let added = false;
  let seenHistoricalUpdate = false;
  let historicalUpdatesRemaining = left.filter((block) => isUpdateKey(block.key)).length;
  while (i < left.length || j < right.length) {
    const current = left[i];
    const incoming = right[j];
    if (current && incoming && current.key === incoming.key && current.text === incoming.text) {
      if (isUpdateKey(current.key)) {
        seenHistoricalUpdate = true;
        historicalUpdatesRemaining -= 1;
      }
      i += 1;
      j += 1;
      continue;
    }
    if (
      current &&
      incoming &&
      isUpdateKey(current.key) &&
      current.key === incoming.key &&
      historicalUpdatesRemaining === 1 &&
      appendedDatedSuffix(current.text, incoming.text)
    ) {
      seenHistoricalUpdate = true;
      historicalUpdatesRemaining -= 1;
      added = true;
      i += 1;
      j += 1;
      continue;
    }
    if (incoming && isDatedUpdateKey(incoming.key)) {
      if (historicalUpdatesRemaining > 0) return "rewrite";
      const atEnd = !current;
      const beforeStamp = current && (current.key === "Status" || current.key === "ZH source status");
      const afterUpdates = seenHistoricalUpdate && current;
      if (!(atEnd || beforeStamp || afterUpdates)) return "rewrite";
      added = true;
      j += 1;
      continue;
    }
    return "rewrite";
  }
  return added ? "append" : "same";
}

function isAppendOnlyUpdate(current, incoming, reasons) {
  if (!reasons.length || reasons.some((reason) => reason !== "raw" && reason !== "update")) return false;
  const reg = rawRelation(current.reg.raw, incoming.reg.raw);
  const zh = rawRelation(current.zh.raw, incoming.zh.raw);
  if (reg === "rewrite" || zh === "rewrite") return false;
  return reg === "append" || zh === "append";
}

function recordReasons(current, incoming, currentBundle, incomingBundle) {
  const reasons = [];
  if (comparableRaw(current) !== comparableRaw(incoming)) reasons.push("raw");
  if (current.heading !== incoming.heading) reasons.push("heading");
  reasons.push(
    ...fieldDiff(plainEntries(current.reg.fields), plainEntries(incoming.reg.fields), "register:"),
    ...fieldDiff(
      plainEntries(current.zh.fields, ["ZH source status"]),
      plainEntries(incoming.zh.fields, ["ZH source status"]),
      "zh:",
    ),
  );
  if (JSON.stringify(updateEntries(current.reg.fields)) !== JSON.stringify(updateEntries(incoming.reg.fields))) {
    reasons.push("update");
  }
  if (JSON.stringify(updateEntries(current.zh.fields)) !== JSON.stringify(updateEntries(incoming.zh.fields))) {
    reasons.push("update");
  }
  if (current.meta.titleEn !== incoming.meta.titleEn) reasons.push("titleEn");
  if (JSON.stringify(current.meta.sources) !== JSON.stringify(incoming.meta.sources)) reasons.push("sources");
  if (current.patternKey !== incoming.patternKey) reasons.push("pattern");
  if (
    JSON.stringify(threadsTouching(currentBundle.presentation, current.id)) !==
    JSON.stringify(threadsTouching(incomingBundle.presentation, incoming.id))
  ) {
    reasons.push("follow");
  }
  const currentNo = currentBundle.presentation.noParticulars.includes(current.id);
  const incomingNo = incomingBundle.presentation.noParticulars.includes(incoming.id);
  if (currentNo !== incomingNo) reasons.push("no-particulars");
  return [...new Set(reasons)].sort();
}

function sharedSequence(ids, shared) {
  return ids.filter((id) => shared.has(id)).join("\0");
}

function taxonomyChanged(current, incoming) {
  const currentGroups = current.presentation.patternGroups;
  const incomingGroups = incoming.presentation.patternGroups;
  const currentKeys = currentGroups.map((group) => group.key + "\0" + group.label).join("\n");
  const incomingKeys = incomingGroups.map((group) => group.key + "\0" + group.label).join("\n");
  return currentKeys !== incomingKeys;
}

function patternOrderChanged(current, incoming, shared) {
  for (const group of current.presentation.patternGroups) {
    const next = incoming.presentation.patternGroups.find((item) => item.key === group.key);
    if (!next) continue;
    if (sharedSequence(group.ids, shared) !== sharedSequence(next.ids, shared)) return true;
  }
  return false;
}

function scanChanged(current, incoming, sharedIds) {
  if (current.scan.cutoff !== incoming.scan.cutoff) return true;
  if (current.scan.coverage !== incoming.scan.coverage) return true;
  if (current.scan.regCoverage !== incoming.scan.regCoverage) return true;
  if (current.scan.countLine !== incoming.scan.countLine) return true;
  for (const id of sharedIds) {
    const left = (current.byId.get(id).zh.fields["ZH source status"] || "").trim();
    const right = (incoming.byId.get(id).zh.fields["ZH source status"] || "").trim();
    if (left !== right) return true;
  }
  return false;
}

function chartBlocks(incoming, chartMonths) {
  if (!chartMonths) return [];
  const blocks = [];
  for (const record of incoming.records) {
    if (record.status === "reported") continue;
    if (!["incident", "prosecution", "alert"].includes(record.type)) continue;
    const period = periodKey(record.heading);
    if (!period || !chartMonths.includes(period)) {
      blocks.push({ id: record.id, reason: "chart-month", period: period || "" });
    }
  }
  return blocks;
}

export function classify(currentTexts, incomingTexts, options = {}) {
  const digest = snapshotDigest(incomingTexts);
  const current = assemble(currentTexts);
  const incoming = assemble(incomingTexts);
  const base = {
    digest,
    added: [],
    modified: [],
    removed: [],
    orderChanged: false,
    preambleChanged: false,
    taxonomy: false,
    patternOrder: false,
    scanChanged: false,
    blocks: [],
    errors: [],
  };
  if (current.errors.length || incoming.errors.length) {
    return {
      ...base,
      kind: "invalid",
      errors: [
        ...current.errors.map((error) => "現行來源：" + error),
        ...incoming.errors.map((error) => "快照：" + error),
      ],
    };
  }

  const currentIds = current.records.map((record) => record.id);
  const incomingIds = incoming.records.map((record) => record.id);
  const currentSet = new Set(currentIds);
  const incomingSet = new Set(incomingIds);
  const shared = new Set(currentIds.filter((id) => incomingSet.has(id)));
  const added = incoming.records
    .filter((record) => !currentSet.has(record.id))
    .map((record) => ({ id: record.id, type: record.type, titleEn: record.titleEn, status: record.status }));
  const removed = current.records
    .filter((record) => !incomingSet.has(record.id))
    .map((record) => ({ id: record.id, titleEn: record.titleEn }));
  const modified = [];
  for (const id of currentIds) {
    if (!incomingSet.has(id)) continue;
    const currentRecord = current.byId.get(id);
    const incomingRecord = incoming.byId.get(id);
    const reasons = recordReasons(currentRecord, incomingRecord, current, incoming);
    if (!reasons.length) continue;
    modified.push({
      id,
      reasons,
      appendOnly: isAppendOnlyUpdate(currentRecord, incomingRecord, reasons),
    });
  }
  const orderChanged = sharedSequence(incomingIds, shared) !== sharedSequence(currentIds, shared);
  const preambleChanged =
    current.preambleNorm.register !== incoming.preambleNorm.register ||
    current.preambleNorm.summaries !== incoming.preambleNorm.summaries;
  const taxonomy = taxonomyChanged(current, incoming);
  const patternOrder = patternOrderChanged(current, incoming, shared);
  const scan = scanChanged(current, incoming, shared);
  const realModified = modified.filter((item) => !item.appendOnly);
  const structural =
    removed.length > 0 || realModified.length > 0 || orderChanged || preambleChanged || taxonomy || patternOrder;
  let kind = "none";
  if (structural && added.length) kind = "mixed";
  else if (structural) kind = "modify";
  else if (modified.some((item) => item.appendOnly)) kind = "append";
  else if (added.length) kind = "add";
  else if (scan) kind = "scan-time";

  return {
    ...base,
    kind,
    added,
    modified,
    removed,
    orderChanged,
    preambleChanged,
    taxonomy,
    patternOrder,
    scanChanged: scan,
    blocks: chartBlocks(incoming, options.chartMonths),
  };
}

export function plan(result) {
  if (result.kind === "invalid") return "fail";
  if (result.kind === "none") return "noop";
  if (result.blocks.length > 0) return "draft";
  if (result.added.some((item) => item.status === "reported")) return "draft";
  if (result.kind === "add" || result.kind === "scan-time" || result.kind === "append") return "publish";
  return "draft";
}

export function syncExit(decision) {
  if (decision === "fail") return { exitCode: 1, openPr: false };
  if (decision === "noop") return { exitCode: 0, openPr: false };
  return { exitCode: null, openPr: true };
}

export function cutoffNote(result) {
  if (result.kind === "scan-time") return SCAN_NOTE;
  if (result.kind === "add") return `最近一次例行掃描；此次加入 ${result.added.length} 筆`;
  if (result.kind === "append") {
    const addedNote = result.added.length ? `此次加入 ${result.added.length} 筆，` : "";
    return `最近一次例行掃描；${addedNote}為 ${result.modified.length} 筆既有紀錄附加日期更新`;
  }
  return `最近一次例行掃描；加入 ${result.added.length} 筆，既有紀錄改動 ${result.modified.length} 筆，移除 ${result.removed.length} 筆，尚待覆核`;
}

// Page labels. The count line uses 事故 and 條例／規例; the public callout uses 意外 and 法例／規例.
const CALLOUT_LABELS = [
  ["incident", "意外"],
  ["prosecution", "檢控"],
  ["alert", "職安警示"],
  ["guidance", "指引"],
  ["ordinance/regulation", "法例／規例"],
  ["code of practice", "工作守則"],
];

export function calloutCountSentence(records) {
  const { nOfficial, nReported, total, unknown, officialTypeCounts } = splitCounts(records);
  if (unknown) throw new Error("CALLOUT 不能把未知狀態算入官方");
  const parts = [];
  let covered = 0;
  for (const [type, label] of CALLOUT_LABELS) {
    const count = officialTypeCounts.get(type) || 0;
    if (!count) continue;
    parts.push(`${label} ${count}`);
    covered += count;
  }
  if (covered !== nOfficial) throw new Error("CALLOUT 類型未覆蓋全部官方紀錄");
  const lead =
    `本冊共 ${total} 筆紀錄，其中官方 ${nOfficial} 筆、已報道 ${nReported} 筆。` +
    "官方紀錄狀態為 official（官方）或 updated（已更新）。" +
    "已報道紀錄狀態為 reported（已報道），來源為已載明、註有日期的新聞，並非官方公報。";
  return parts.length ? `${lead}${parts.join("、")}。` : lead;
}

export function publicCopy(texts, result) {
  const bundle = assemble(texts);
  if (bundle.errors.length) throw new Error(bundle.errors.join("\n"));
  const { nOfficial, nReported, total } = splitCounts(bundle.records);
  const header = `資料截止：${bundle.scan.cutoff} · 收錄 ${total} 筆（官方 ${nOfficial} 筆、已報道 ${nReported} 筆）`;
  const body = `資料截止：${bundle.scan.cutoff}（${cutoffNote(result)}）。涵蓋範圍：${bundle.scan.coverage}。`;
  const callout = calloutCountSentence(bundle.records);
  return { header, body, callout, recordCount: total };
}

function replaceOnce(source, regex, replacement) {
  const match = regex.exec(source);
  if (!match) throw new Error("content.ts 格式不符");
  return source.slice(0, match.index) + replacement + source.slice(match.index + match[0].length);
}

export function patchContent(content, texts, result) {
  const copy = publicCopy(texts, result);
  let next = replaceOnce(content, /export const HEADER_LINE = ".*";/, `export const HEADER_LINE = ${JSON.stringify(copy.header)};`);
  next = replaceOnce(next, /export const CUTOFF =\n  ".*";/, `export const CUTOFF =\n  ${JSON.stringify(copy.body)};`);
  const marker = "export const CALLOUT = `${CUTOFF} ";
  const start = next.indexOf(marker);
  if (start < 0) throw new Error("content.ts 格式不符");
  const bodyStart = start + marker.length;
  const tail = next.indexOf("此冊是資料匯編", bodyStart);
  if (tail < 0) throw new Error("content.ts 格式不符");
  return next.slice(0, bodyStart) + copy.callout + next.slice(tail);
}

function finish(text) {
  const normalized = normalizeNewlines(text);
  return normalized.endsWith("\n") ? normalized : normalized + "\n";
}

export function patchIndexDescription(html, headerLine) {
  const description = metaDescriptionFromHeader(headerLine);
  if (!description) throw new Error("index.html meta 無法由頁首截止組句");
  if (!html.includes('name="description"')) throw new Error("index.html 缺少 description");
  const next = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/>/,
    `<meta name="description" content="${description}" />`,
  );
  if (!next.includes(description)) throw new Error("index.html meta 未寫入");
  return next;
}

function headerLineFromContent(content) {
  const match = content.match(/export const HEADER_LINE = ("(?:\\.|[^"\\])*");/);
  if (!match) throw new Error("content.ts 頁首截止列缺失");
  return JSON.parse(match[1]);
}

export function applySnapshot(repoRoot, texts, result) {
  const sources = path.join(repoRoot, "sources");
  fs.mkdirSync(sources, { recursive: true });
  fs.writeFileSync(path.join(sources, "REGISTER.md"), finish(texts.register));
  fs.writeFileSync(path.join(sources, "ZH_OFFICIAL_SUMMARIES.md"), finish(texts.summaries));
  fs.writeFileSync(path.join(sources, "presentation.json"), finish(texts.presentation));
  const contentPath = path.join(repoRoot, "src/content.ts");
  const content = fs.readFileSync(contentPath, "utf8");
  const patched = patchContent(content, texts, result);
  fs.writeFileSync(contentPath, patched);
  const indexPath = path.join(repoRoot, "index.html");
  if (!fs.existsSync(indexPath)) return;
  const html = fs.readFileSync(indexPath, "utf8");
  fs.writeFileSync(indexPath, patchIndexDescription(html, headerLineFromContent(patched)));
}

function line(label, items, render) {
  if (!items.length) return `## ${label}\n\n無。`;
  return `## ${label}\n\n${items.map(render).join("\n")}`;
}

export function summarize(result) {
  const decision = plan(result);
  const lines = [
    "## 分類",
    "",
    `\`${result.kind}\`。合併路徑：\`${decision}\`。`,
    "",
    line("新增", result.added, (item) => `- \`${item.id}\` ${item.type} ${item.status || ""} — ${item.titleEn}`),
    "",
    line(
      "改動",
      result.modified,
      (item) => `- \`${item.id}\`：${item.reasons.join("、")}${item.appendOnly ? "（只附加日期更新）" : ""}`,
    ),
    "",
    line("移除", result.removed, (item) => `- \`${item.id}\` — ${item.titleEn}`),
    "",
    "## 掃描元資料",
    "",
    result.scanChanged ? "截止時間、涵蓋範圍或 ZH source status 有變。" : "無變。",
    "",
    "## 其他",
    "",
    `- 既有紀錄相對次序：${result.orderChanged ? "有變" : "無變"}`,
    `- 序言（非掃描欄）：${result.preambleChanged ? "有變" : "無變"}`,
    `- 形態分類標籤：${result.taxonomy ? "有變" : "無變"}`,
    `- 形態內既有次序：${result.patternOrder ? "有變" : "無變"}`,
  ];
  if (result.blocks.length) {
    lines.push(
      "",
      "## 未能自動合併",
      "",
      ...result.blocks.map(
        (block) =>
          `- \`${block.id}\` ${block.reason} ${block.period}。事故、檢控或職安警示的月份不在 src/lib/period.ts 的 CHART_MONTHS 內。`,
      ),
    );
  }
  if (result.errors.length) {
    lines.push("", "## 快照無效", "", ...result.errors.map((error) => `- ${error}`));
  }
  lines.push("", `Snapshot-Digest: ${result.digest}`);
  return lines.join("\n");
}
