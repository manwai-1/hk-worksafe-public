import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  applySnapshot,
  assemble,
  chartMonthForRecord,
  chartMonthsFromRecords,
  classify,
  isChartMonth,
  formatCountLine,
  isSafeRef,
  loadTexts,
  missingSnapshotStatus,
  plan,
  pullRequestAction,
  resolveSnapshotRef,
  selectOwnedSyncPullRequest,
  syncExit,
  publicCopy,
  snapshotDigest,
} from "./lib/register-sources.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const watched = [
  "sources/REGISTER.md",
  "sources/ZH_OFFICIAL_SUMMARIES.md",
  "sources/presentation.json",
  "src/content.ts",
  "src/data/register.json",
];
const hashes = new Map(
  watched.map((file) => [file, crypto.createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex")]),
);
const failures = [];
const fail = (message) => failures.push(message);

function check(name, fn) {
  try {
    fn();
  } catch (error) {
    fail(name + "：" + (error && error.stack ? error.stack : error));
  }
}

function assertKind(result, kind) {
  if (result.kind !== kind) {
    throw new Error(`kind ${result.kind}，應為 ${kind}\n${result.errors.join("\n")}`);
  }
}

function recordMarkdown(item, update) {
  const extra = update
    ? `- **Update (2026-11-21 09:00 HKT):** A dated line.\n`
    : "";
  const status = item.recordStatus || "official";
  return `### ${item.date}

- **Type:** ${item.type}
- **Title:** ${item.titleEn} / ${item.titleZh}
- **Official source:** ${item.sourceLine || `Fixture page. ${item.href}`}
- **Summary:** ${item.summary}
- **Legal reference:** None stated.
${extra}- **Status:** ${status}
`;
}

function summaryMarkdown(item, update) {
  const extra = update
    ? `- **Update（2026-11-21 09:00 香港時間）：** 一則有日期的更新。\n`
    : "";
  return `### ${item.date}

- **Type:** ${item.type}
- **Official Chinese title:** ${item.titleZh}
- **Official Chinese source:** ${item.href}
- **Official Chinese summary:** ${item.zhSummary}
- **Legal reference (official Chinese):** 未有。
${extra}- **ZH source status:** ${item.status}
`;
}

function toy(options = {}) {
  const defs = {
    alpha: {
      id: "2026-11-01-alpha",
      type: "guidance",
      titleEn: "Alpha title",
      titleZh: "甲標題",
      href: "https://example.com/alpha",
      summary: options.summary || "A stated fact.",
      zhSummary: "一個已寫明的事實。",
      date: "2026-11-01 (HKT)",
      status: options.status || "fetched（2026-11-20 香港時間）",
    },
    beta: {
      id: "2026-11-02-beta",
      type: "guidance",
      titleEn: "Beta title",
      titleZh: "乙標題",
      href: "https://example.com/beta",
      summary: "Another stated fact.",
      zhSummary: "另一個已寫明的事實。",
      date: "2026-11-02 (HKT)",
      status: "fetched（2026-11-20 香港時間）",
    },
    january2027: {
      id: "2027-01-15-fixture",
      type: "incident",
      titleEn: "January 2027 fixture",
      titleZh: "二零二七年一月測試",
      href: "https://example.com/january-2027",
      summary: "A January 2027 fixture fact.",
      zhSummary: "一宗二零二七年一月的測試事實。",
      date: "2027-01-15 (HKT)",
      status: "fetched（2026-11-20 香港時間）",
    },
    undated: {
      id: "undated-incident",
      type: "incident",
      titleEn: "Undated fixture",
      titleZh: "無日期測試",
      href: "https://example.com/undated",
      summary: "An undated fixture fact.",
      zhSummary: "一宗沒有可歸入月份的測試事實。",
      date: "Date not stated (HKT)",
      status: "fetched（2026-11-20 香港時間）",
    },
    year9999: {
      id: "9999-12-01-fixture",
      type: "incident",
      titleEn: "Year 9999 fixture",
      titleZh: "九九九九年測試",
      href: "https://example.com/year-9999",
      summary: "A year 9999 fixture fact.",
      zhSummary: "一宗九九九九年的測試事實。",
      date: "9999-12-01 (HKT)",
      status: "fetched（2026-11-20 香港時間）",
    },
    year9998: {
      id: "9998-12-01-fixture",
      type: "incident",
      titleEn: "Year 9998 fixture",
      titleZh: "九九九八年測試",
      href: "https://example.com/year-9998",
      summary: "A year 9998 fixture fact.",
      zhSummary: "一宗九九九八年的測試事實。",
      date: "9998-12-01 (HKT)",
      status: "fetched（2026-11-20 香港時間）",
    },
    year0001: {
      id: "0001-01-01-fixture",
      type: "incident",
      titleEn: "Year 0001 fixture",
      titleZh: "元年測試",
      href: "https://example.com/year-0001",
      summary: "A year 0001 fixture fact.",
      zhSummary: "一宗元年的測試事實。",
      date: "0001-01-01 (HKT)",
      status: "fetched（2026-11-20 香港時間）",
    },
    year0000: {
      id: "0000-01-01-fixture",
      type: "incident",
      titleEn: "Year 0000 fixture",
      titleZh: "零年測試",
      href: "https://example.com/year-0000",
      summary: "A year 0000 fixture fact.",
      zhSummary: "一宗零年的測試事實。",
      date: "0000-01-01 (HKT)",
      status: "fetched（2026-11-20 香港時間）",
    },
    march2028: {
      id: "2028-03-15-fixture",
      type: "incident",
      titleEn: "March 2028 fixture",
      titleZh: "二零二八年三月測試",
      href: "https://example.com/march-2028",
      summary: "A March 2028 fixture fact.",
      zhSummary: "一宗二零二八年三月的測試事實。",
      date: "2028-03-15 (HKT)",
      status: "fetched（2026-11-20 香港時間）",
    },
    gamma: {
      id: "2026-11-03-gamma",
      type: "guidance",
      titleEn: "Gamma title",
      titleZh: "丙標題",
      href: "https://example.com/gamma",
      summary: "A third stated fact.",
      zhSummary: "第三個已寫明的事實。",
      date: "2026-11-03 (HKT)",
      status: "fetched（2026-11-20 香港時間）",
    },
    news: {
      id: "2026-11-15-reported-fixture",
      type: "incident",
      titleEn: "Fixture news item",
      titleZh: "測試報道",
      href: "https://example.com/fixture-news-2026-11-15",
      sourceLine: "Fixture News, 2026-11-15. https://example.com/fixture-news-2026-11-15",
      summary: "A fixture news sentence.",
      zhSummary: "一則測試報道，不是官方紀錄。",
      date: "2026-11-15 (HKT)",
      status: "fetched（2026-11-20 香港時間）",
      recordStatus: "reported",
      sources: [{
        title: "Fixture News, 2026-11-15",
        site: "example.com",
        href: "https://example.com/fixture-news-2026-11-15",
      }],
    },
  };
  const keys = options.keys || ["alpha"];
  const items = keys.map((key) => ({ ...defs[key], ...(options.overrides?.[key] || {}) }));
  const scan = options.scan || "2026-11-20 08:59";
  const coverage = options.coverage || "2026年11月1日至2026年11月20日";
  const countLine = formatCountLine(items.map((item) => ({
    type: item.type,
    status: item.recordStatus || "official",
  })));
  const patternIds = options.patternIds || items.map((item) => item.id);
  const register = `# Fixture

**Coverage:** 1 November 2026 to 20 November 2026. Last routine scan: ${scan} HKT.

${options.preamble || "Scope note alpha."}

## Records

${items.map((item) => recordMarkdown(item, options.update && item.id.endsWith("alpha"))).join("\n")}
`;
  const summaries = `# 測試

**資料截止時間：** ${scan} 香港時間

**涵蓋範圍：** ${coverage}

**紀錄數目：** ${countLine}

並於${scan.slice(0, 10)} 香港時間讀取核對。

## Records

${items.map((item) => summaryMarkdown(item, options.update && item.id.endsWith("alpha"))).join("\n")}
`;
  const presentation = {
    records: items.map((item) => ({
      id: item.id,
      titleEn: item.titleEn,
      sources: item.sources || [{ title: "Fixture", site: "example.com", href: item.href }],
    })),
    patternGroups: [{ key: "other", label: options.patternLabel || "其他", ids: patternIds }],
    followThreads: options.threads || [],
    noParticulars: options.noParticulars || [],
  };
  return {
    register,
    summaries,
    presentation: JSON.stringify(presentation, null, 2) + "\n",
  };
}

function classifyToy(current, incoming) {
  return classify(current, incoming);
}

function withRestatedCount(texts) {
  return {
    ...texts,
    summaries: texts.summaries.replace(/^(\*\*紀錄數目：\*\*\s*)(\d+)筆/m, "$1$2 筆"),
  };
}

function expectPublish(result, kind) {
  assertKind(result, kind);
  if (plan(result) !== "publish") throw new Error(plan(result));
  if (result.blocks.length) throw new Error(JSON.stringify(result.blocks));
}

function expectDraft(result) {
  if (plan(result) !== "draft") throw new Error(result.kind + " " + plan(result));
  const exit = syncExit(plan(result));
  if (exit.exitCode !== null || !exit.openPr) throw new Error(JSON.stringify(exit));
}

const production = loadTexts(root);
const FIXTURE_ID = `2099-01-01-fixture-${crypto.randomBytes(3).toString("hex")}`;

function withFixture(texts) {
  const current = assemble(texts);
  if (current.errors.length) throw new Error(current.errors.join("\n"));
  const total = current.records.length + 1;
  const countLine = formatCountLine([...current.records, { type: "guidance", status: "official" }]);
  const registerRecord = `### 2099-01-01 (HKT; fixture, not an official record)

- **Type:** guidance
- **Title:** Fixture only / 測試紀錄
- **Official source:** Isolated test fixture. https://example.com/fixture-record
- **Summary:** This fixture is not an official record.
- **Legal reference:** None stated.
- **Status:** official

`;
  const zhRecord = `### 2099-01-01 (HKT; fixture, not an official record)

- **Type:** guidance
- **Official Chinese title:** 測試紀錄
- **Official Chinese source:** https://example.com/fixture-record
- **Official Chinese summary:** 此為測試紀錄，不是官方事實。
- **Legal reference (official Chinese):** 未有。
- **ZH source status:** fetched（2099-01-01 香港時間）

`;
  const presentation = JSON.parse(texts.presentation);
  presentation.records.unshift({
    id: FIXTURE_ID,
    titleEn: "Fixture only",
    sources: [{ title: "Fixture", site: "example.com", href: "https://example.com/fixture-record" }],
  });
  const other = presentation.patternGroups.find((group) => group.key === "other");
  if (!other) throw new Error("沒有「其他」形態");
  other.ids.push(FIXTURE_ID);
  return {
    id: FIXTURE_ID,
    total,
    register: texts.register.replace("## Records\n", "## Records\n" + registerRecord),
    summaries: texts.summaries
      .replace("## Records\n", "## Records\n" + zhRecord)
      .replace(/^\*\*紀錄數目：\*\*.*$/m, `**紀錄數目：** ${countLine}`),
    presentation: JSON.stringify(presentation, null, 2) + "\n",
  };
}

const JANUARY_2027_ID = "2027-01-15-fixture-incident";

function withJanuary2027(texts) {
  const current = assemble(texts);
  if (current.errors.length) throw new Error(current.errors.join("\n"));
  const total = current.records.length + 1;
  const countLine = formatCountLine([...current.records, { type: "incident", status: "official" }]);
  const registerRecord = `### 2027-01-15 (HKT; fixture, not an official record)

- **Type:** incident
- **Title:** January 2027 fixture / 二零二七年一月測試
- **Official source:** Isolated test fixture. https://example.com/january-2027-incident
- **Summary:** This fixture is not an official record.
- **Legal reference:** None stated.
- **Status:** official

`;
  const zhRecord = `### 2027-01-15 (HKT; fixture, not an official record)

- **Type:** incident
- **Official Chinese title:** 二零二七年一月測試
- **Official Chinese source:** https://example.com/january-2027-incident
- **Official Chinese summary:** 此為測試紀錄，不是官方事實。
- **Legal reference (official Chinese):** 未有。
- **ZH source status:** fetched（2027-01-15 香港時間）

`;
  const presentation = JSON.parse(texts.presentation);
  presentation.records.unshift({
    id: JANUARY_2027_ID,
    titleEn: "January 2027 fixture",
    sources: [{ title: "Fixture", site: "example.com", href: "https://example.com/january-2027-incident" }],
  });
  const other = presentation.patternGroups.find((group) => group.key === "other");
  if (!other) throw new Error("沒有「其他」形態");
  other.ids.push(JANUARY_2027_ID);
  return {
    id: JANUARY_2027_ID,
    total,
    register: texts.register.replace("## Records\n", "## Records\n" + registerRecord),
    summaries: texts.summaries
      .replace("## Records\n", "## Records\n" + zhRecord)
      .replace(/^\*\*紀錄數目：\*\*.*$/m, `**紀錄數目：** ${countLine}`),
    presentation: JSON.stringify(presentation, null, 2) + "\n",
  };
}

function appendAfterFirstRecord(markdown, line) {
  const recordsAt = markdown.search(/^## Records\s*$/m);
  if (recordsAt < 0) throw new Error("沒有 Records");
  const bodyAt = markdown.indexOf("\n", recordsAt) + 1;
  const head = markdown.slice(0, bodyAt);
  const body = markdown.slice(bodyAt);
  const firstAt = body.search(/^### /m);
  if (firstAt < 0) throw new Error("沒有紀錄");
  const nextRel = body.slice(firstAt + 1).search(/^### /m);
  const end = nextRel < 0 ? body.length : firstAt + 1 + nextRel;
  const record = body.slice(firstAt, end);
  const trimmed = record.replace(/\s+$/, "");
  const gap = record.slice(trimmed.length);
  return head + body.slice(0, firstAt) + trimmed + "\n" + line + gap + body.slice(end);
}

function withUpdate(texts) {
  // Append after the last existing line of the first record, including any
  // real dated Update already sitting after Status / ZH source status.
  // Inserting before those stamps is a rewrite once a later Update exists.
  return {
    ...texts,
    register: appendAfterFirstRecord(
      texts.register,
      "- **Update (2098-12-31 23:59 HKT):** Fixture dated line, not an official fact.",
    ),
    summaries: appendAfterFirstRecord(
      texts.summaries,
      "- **Update（2098-12-31 23:59 香港時間）：** 測試用日期更新，不是官方事實。",
    ),
  };
}

function shiftScan(texts) {
  const bundle = assemble(texts);
  if (bundle.errors.length) throw new Error(bundle.errors.join("\n"));
  const routine = bundle.scan.regCoverage.match(/Last routine scan: (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) HKT/);
  if (!routine) throw new Error("沒有 Last routine scan");
  const target = bundle.scan.cutoff.startsWith("2098-12-31") ? "2098-12-30 23:59" : "2098-12-31 23:59";
  const marker = texts.summaries.search(/^## Records\s*$/m);
  const head = texts.summaries.slice(0, marker);
  const body = texts.summaries.slice(marker).replace(
    /^\*\*ZH source status:\*\*.*$/gm,
    "**ZH source status:** fetched（2098-12-31 香港時間）",
  );
  const nextHead = head
    .replace(`**資料截止時間：** ${bundle.scan.cutoff}`, `**資料截止時間：** ${target} 香港時間`)
    .replace(/並於\d{4}-\d{2}-\d{2} 香港時間讀取核對/, `並於${target.slice(0, 10)} 香港時間讀取核對`);
  return {
    ...texts,
    register: texts.register.replace(`Last routine scan: ${routine[1]} HKT`, `Last routine scan: ${target} HKT`),
    summaries: nextHead + body,
  };
}

check("identical toy is none", () => {
  const base = toy();
  const result = classifyToy(base, base);
  assertKind(result, "none");
  if (plan(result) !== "noop") throw new Error(plan(result));
  if (snapshotDigest(base) !== snapshotDigest(base)) throw new Error("digest unstable");
});

check("add-only toy", () => {
  const current = toy({ keys: ["alpha"] });
  const incoming = toy({ keys: ["beta", "alpha"] });
  const result = classifyToy(current, incoming);
  assertKind(result, "add");
  if (plan(result) !== "publish") throw new Error(plan(result));
  if (result.added.map((item) => item.id).join() !== "2026-11-02-beta") throw new Error(JSON.stringify(result.added));
  if (result.modified.length || result.removed.length) throw new Error("add path touched existing records");
});

check("append-only dated update auto-merges", () => {
  const current = toy();
  const incoming = toy({ update: true });
  const result = classifyToy(current, incoming);
  expectPublish(result, "append");
  if (result.added.length || result.removed.length) throw new Error("update was treated as an add or a removal");
  if (!result.modified[0].appendOnly || !result.modified[0].reasons.includes("update")) {
    throw new Error(JSON.stringify(result.modified));
  }
  const body = publicCopy(incoming, result).body;
  if (!body.includes("為 1 筆既有紀錄附加日期更新") || body.includes("尚待覆核")) throw new Error(body);
});

check("summary edit is modify", () => {
  const result = classifyToy(toy(), toy({ summary: "A stated fact, revised." }));
  assertKind(result, "modify");
  if (!result.modified[0].reasons.includes("register:Summary")) throw new Error(result.modified[0].reasons.join());
});

check("mixed add and modification", () => {
  const result = classifyToy(toy({ keys: ["alpha"] }), toy({ keys: ["beta", "alpha"], summary: "A stated fact, revised." }));
  assertKind(result, "mixed");
  if (plan(result) !== "draft") throw new Error(plan(result));
  if (result.added.length !== 1 || result.modified.length !== 1) throw new Error(JSON.stringify(result));
});

check("scan-time only", () => {
  const result = classifyToy(toy(), toy({ scan: "2026-11-21 09:10", status: "fetched（2026-11-21 香港時間）" }));
  assertKind(result, "scan-time");
  if (plan(result) !== "publish") throw new Error(plan(result));
  if (result.added.length || result.modified.length || result.preambleChanged) throw new Error(JSON.stringify(result));
  if (!result.scanChanged) throw new Error("scan not flagged");
});

check("scope prose is modify", () => {
  const result = classifyToy(toy(), toy({ preamble: "Scope note beta." }));
  assertKind(result, "modify");
  if (!result.preambleChanged) throw new Error("preamble not flagged");
});

check("reorder is modify", () => {
  const result = classifyToy(toy({ keys: ["alpha", "beta"] }), toy({ keys: ["beta", "alpha"] }));
  assertKind(result, "modify");
  if (!result.orderChanged) throw new Error("order not flagged");
  if (result.added.length || result.modified.length) throw new Error("reorder looked like a body edit");
});

check("deletion is modify", () => {
  const result = classifyToy(toy({ keys: ["alpha", "beta"] }), toy({ keys: ["alpha"] }));
  assertKind(result, "modify");
  expectDraft(result);
  if (result.removed.map((item) => item.id).join() !== "2026-11-02-beta") throw new Error(JSON.stringify(result.removed));
});

check("append-only dated update with new records, counts, and scan date auto-merges", () => {
  const current = toy({ keys: ["alpha"] });
  const incoming = withRestatedCount(toy({
    keys: ["beta", "alpha"],
    update: true,
    scan: "2026-11-21 09:10",
    status: "fetched（2026-11-21 香港時間）",
  }));
  const result = classifyToy(current, incoming);
  expectPublish(result, "append");
  if (result.added.map((item) => item.id).join() !== "2026-11-02-beta") throw new Error(JSON.stringify(result.added));
  if (!result.modified.length || !result.modified.every((item) => item.appendOnly)) {
    throw new Error(JSON.stringify(result.modified));
  }
  if (!result.scanChanged || result.preambleChanged || result.removed.length) throw new Error(JSON.stringify(result));
  const body = publicCopy(incoming, result).body;
  if (!body.includes("此次加入 1 筆") || !body.includes("附加日期更新") || body.includes("尚待覆核")) throw new Error(body);
});

check("a second dated update appended after an existing one auto-merges", () => {
  const current = toy({ update: true });
  const incoming = toy({ update: true });
  incoming.register = incoming.register.replace(
    "- **Status:** official",
    "- **Update (2026-11-22 10:00 HKT):** A later dated line.\n- **Status:** official",
  );
  incoming.summaries = incoming.summaries.replace(
    "- **ZH source status:**",
    "- **Update（2026-11-22 10:00 香港時間）：** 較後的一則。\n- **ZH source status:**",
  );
  const result = classifyToy(current, incoming);
  expectPublish(result, "append");
  if (!result.modified.every((item) => item.appendOnly)) throw new Error(JSON.stringify(result.modified));
});

check("dated lines appended inside an existing update field auto-merge", () => {
  const current = toy({ update: true });
  const incoming = toy({ update: true });
  incoming.register = incoming.register.replace(
    "A dated line.",
    "A dated line.\n  - 2026-11-22: a later dated bullet",
  );
  incoming.summaries = incoming.summaries.replace(
    "一則有日期的更新。",
    "一則有日期的更新。\n  - 2026-11-22：較後的日期更新",
  );
  const result = classifyToy(current, incoming);
  expectPublish(result, "append");
});

check("metadata, counts, and scan-date only auto-merges", () => {
  const countsOnly = classifyToy(toy(), withRestatedCount(toy()));
  expectPublish(countsOnly, "scan-time");
  if (countsOnly.modified.length || countsOnly.added.length || countsOnly.removed.length || countsOnly.preambleChanged) {
    throw new Error(JSON.stringify(countsOnly));
  }
  if (!countsOnly.scanChanged) throw new Error("count restatement was not scan metadata");
  const scanAndCounts = classifyToy(
    toy(),
    withRestatedCount(toy({ scan: "2026-11-21 09:10", status: "fetched（2026-11-21 香港時間）" })),
  );
  expectPublish(scanAndCounts, "scan-time");
  if (scanAndCounts.preambleChanged || scanAndCounts.modified.length) throw new Error(JSON.stringify(scanAndCounts));
});

check("deleting any record is a draft even with adds, appends, and metadata", () => {
  const incoming = withRestatedCount(toy({
    keys: ["gamma", "alpha"],
    update: true,
    scan: "2026-11-21 09:10",
    status: "fetched（2026-11-21 香港時間）",
  }));
  const result = classifyToy(toy({ keys: ["alpha", "beta"] }), incoming);
  assertKind(result, "mixed");
  expectDraft(result);
  if (result.removed.map((item) => item.id).join() !== "2026-11-02-beta") throw new Error(JSON.stringify(result.removed));
  if (!result.added.length || !result.scanChanged || !result.modified.some((item) => item.appendOnly)) {
    throw new Error(JSON.stringify(result));
  }
});

check("rewriting existing historical text is a draft even with an append, new records, and metadata", () => {
  const rewritten = toy({ update: true });
  rewritten.register = rewritten.register.replace("A dated line.", "A dated line, rewritten.");
  rewritten.summaries = rewritten.summaries.replace("一則有日期的更新。", "一則有日期的更新，已改寫。");
  const onlyRewrite = classifyToy(toy({ update: true }), rewritten);
  assertKind(onlyRewrite, "modify");
  expectDraft(onlyRewrite);
  if (onlyRewrite.modified.some((item) => item.appendOnly)) throw new Error(JSON.stringify(onlyRewrite.modified));

  const replaced = toy({ update: true });
  replaced.register = replaced.register.replace(
    "- **Update (2026-11-21 09:00 HKT):** A dated line.\n",
    "- **Update (2026-11-22 10:00 HKT):** A replacement line.\n",
  );
  replaced.summaries = replaced.summaries.replace(
    "- **Update（2026-11-21 09:00 香港時間）：** 一則有日期的更新。\n",
    "- **Update（2026-11-22 10:00 香港時間）：** 取代舊更新。\n",
  );
  const droppedHistory = classifyToy(toy({ update: true }), replaced);
  assertKind(droppedHistory, "modify");
  expectDraft(droppedHistory);

  const insertedBefore = toy({ update: true });
  insertedBefore.register = insertedBefore.register.replace(
    "- **Update (2026-11-21 09:00 HKT):**",
    "- **Update (2026-11-22 10:00 HKT):** A later dated line.\n- **Update (2026-11-21 09:00 HKT):**",
  );
  insertedBefore.summaries = insertedBefore.summaries.replace(
    "- **Update（2026-11-21 09:00 香港時間）：**",
    "- **Update（2026-11-22 10:00 香港時間）：** 較後的一則。\n- **Update（2026-11-21 09:00 香港時間）：**",
  );
  const notAppended = classifyToy(toy({ update: true }), insertedBefore);
  assertKind(notAppended, "modify");
  expectDraft(notAppended);

  const undated = toy();
  undated.register = undated.register.replace(
    "- **Status:** official",
    "- **Update:** An undated line.\n- **Status:** official",
  );
  undated.summaries = undated.summaries.replace(
    "- **ZH source status:**",
    "- **Update：** 沒有日期。\n- **ZH source status:**",
  );
  const undatedResult = classifyToy(toy(), undated);
  assertKind(undatedResult, "modify");
  expectDraft(undatedResult);

  const prose = toy({ update: true });
  prose.register = prose.register.replace("A dated line.", "A dated line.\n  later prose without a date");
  prose.summaries = prose.summaries.replace("一則有日期的更新。", "一則有日期的更新。\n  沒有日期的續句");
  expectDraft(classifyToy(toy({ update: true }), prose));

  const combined = toy({
    keys: ["beta", "alpha"],
    update: true,
    summary: "A stated fact, revised.",
    scan: "2026-11-21 09:10",
    status: "fetched（2026-11-21 香港時間）",
  });
  const mixed = classifyToy(toy({ keys: ["alpha"] }), withRestatedCount(combined));
  assertKind(mixed, "mixed");
  expectDraft(mixed);
  if (!mixed.added.length || !mixed.scanChanged || mixed.modified.some((item) => item.appendOnly)) {
    throw new Error(JSON.stringify(mixed));
  }
});

check("page structure or logic change is a draft even with appends and new records", () => {
  const reordered = classifyToy(toy({ keys: ["alpha", "beta"] }), toy({ keys: ["beta", "alpha"], update: true }));
  assertKind(reordered, "modify");
  expectDraft(reordered);
  if (!reordered.orderChanged) throw new Error("order not flagged");

  const label = classifyToy(toy(), toy({ patternLabel: "其他改", update: true }));
  assertKind(label, "modify");
  expectDraft(label);
  if (!label.taxonomy) throw new Error("pattern label not flagged");

  const patternOrder = classifyToy(
    toy({ keys: ["alpha", "beta"] }),
    toy({ keys: ["alpha", "beta"], patternIds: ["2026-11-02-beta", "2026-11-01-alpha"] }),
  );
  assertKind(patternOrder, "modify");
  expectDraft(patternOrder);
  if (!patternOrder.patternOrder) throw new Error("pattern order not flagged");

  const prose = classifyToy(toy(), toy({ update: true, preamble: "Scope note beta." }));
  assertKind(prose, "modify");
  expectDraft(prose);
  if (!prose.preambleChanged) throw new Error("preamble not flagged");

  const chart = classifyToy(toy(), toy({ keys: ["undated", "alpha"], update: true }));
  assertKind(chart, "append");
  expectDraft(chart);
  if (chart.blocks[0]?.reason !== "chart-month") throw new Error(JSON.stringify(chart.blocks));
});

check("unparseable chart month blocks publish", () => {
  const result = classifyToy(toy({ keys: ["alpha"] }), toy({ keys: ["undated", "alpha"] }));
  assertKind(result, "add");
  if (plan(result) !== "draft") throw new Error(plan(result));
  if (result.blocks[0]?.reason !== "chart-month") throw new Error(JSON.stringify(result.blocks));
});

check("a 2027-01 official incident auto-publishes and extends the chart months", () => {
  const current = toy({ keys: ["alpha"] });
  const incoming = toy({ keys: ["january2027", "alpha"] });
  const result = classifyToy(current, incoming);
  expectPublish(result, "add");
  if (result.added.map((item) => item.id).join() !== "2027-01-15-fixture") throw new Error(JSON.stringify(result.added));
  const assembled = assemble(incoming);
  if (assembled.errors.length) throw new Error(assembled.errors.join("\n"));
  const months = chartMonthsFromRecords(assembled.records);
  if (months[0] !== "2025-11") throw new Error("chart start " + months[0]);
  if (months[months.length - 1] !== "2027-01") throw new Error("chart end " + months[months.length - 1]);
  if (!months.includes("2026-12") || !months.includes("2027-01")) throw new Error(months.join(","));
  if (months.join(",") !== [...months].sort().join(",")) throw new Error("months not chronological");
  for (let index = 1; index < months.length; index += 1) {
    const prev = months[index - 1];
    const year = Number(prev.slice(0, 4));
    const month = Number(prev.slice(5, 7));
    const expected = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
    if (months[index] !== expected) throw new Error(`gap ${prev} -> ${months[index]}`);
  }
});

check("append-only update with a 2027-01 official incident auto-publishes", () => {
  const result = classifyToy(toy(), toy({ keys: ["january2027", "alpha"], update: true }));
  expectPublish(result, "append");
  if (result.added.map((item) => item.id).join() !== "2027-01-15-fixture") throw new Error(JSON.stringify(result.added));
});

check("a 2027-01 add with a rewrite stays a draft", () => {
  const result = classifyToy(toy(), toy({ keys: ["january2027", "alpha"], summary: "A stated fact, revised." }));
  assertKind(result, "mixed");
  expectDraft(result);
});

check("a multi-year gap through 2028-03 auto-publishes and fills missing months", () => {
  const incoming = toy({ keys: ["march2028", "alpha"] });
  const result = classifyToy(toy({ keys: ["alpha"] }), incoming);
  expectPublish(result, "add");
  const months = chartMonthsFromRecords(assemble(incoming).records);
  if (months[0] !== "2025-11" || months[months.length - 1] !== "2028-03") throw new Error(months.join(","));
  if (!months.includes("2026-12") || !months.includes("2027-01") || !months.includes("2028-03")) {
    throw new Error(months.join(","));
  }
  for (let index = 1; index < months.length; index += 1) {
    const prev = months[index - 1];
    const year = Number(prev.slice(0, 4));
    const month = Number(prev.slice(5, 7));
    const expected = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
    if (months[index] !== expected) throw new Error(`gap ${prev} -> ${months[index]}`);
  }
});

function expectOutOfRangeChartDraft(key, datetime) {
  if (isChartMonth(key)) throw new Error(key + " was accepted");
  if (chartMonthForRecord({ datetime }) !== null) throw new Error(datetime + " produced a chart month");
  const baseline = chartMonthsFromRecords([{ datetime: "2026-12-15 (HKT)" }, { datetime: "2025-11-19 (HKT)" }]);
  if (baseline[0] !== "2025-11" || baseline[baseline.length - 1] !== "2026-12") {
    throw new Error("baseline " + baseline.join(","));
  }
  const started = Date.now();
  const months = chartMonthsFromRecords([
    { datetime: "2026-12-15 (HKT)" },
    { datetime: "2025-11-19 (HKT)" },
    { datetime },
  ]);
  if (Date.now() - started > 1000) throw new Error(datetime + " chart derivation hung");
  if (months.join(",") !== baseline.join(",")) throw new Error(datetime + " changed months: " + months.join(","));
  if (months.length > 1200) throw new Error(datetime + " expanded to " + months.length);
  const result = classifyToy(toy({ keys: ["alpha"] }), toy({ keys: [key, "alpha"] }));
  assertKind(result, "add");
  expectDraft(result);
  if (result.blocks[0]?.reason !== "chart-month") throw new Error(JSON.stringify(result.blocks));
}

check("9999-12-01 is rejected, does not hang, and drafts", () => {
  expectOutOfRangeChartDraft("year9999", "9999-12-01 (HKT)");
});

check("9998-12-01 is rejected, does not expand the chart, and drafts", () => {
  expectOutOfRangeChartDraft("year9998", "9998-12-01 (HKT)");
});

check("0001-01-01 and 0000-01-01 are rejected and do not corrupt 2025-11 through 2026-12", () => {
  expectOutOfRangeChartDraft("year0001", "0001-01-01 (HKT)");
  expectOutOfRangeChartDraft("year0000", "0000-01-01 (HKT)");
});

check("missing pattern is invalid", () => {
  const incoming = toy({ keys: ["alpha", "beta"], patternIds: ["2026-11-01-alpha"] });
  const result = classifyToy(toy({ keys: ["alpha"] }), incoming);
  assertKind(result, "invalid");
  if (plan(result) !== "fail") throw new Error(plan(result));
});

check("unsafe ref rejected", () => {
  if (isSafeRef("incoming/verified") !== true) throw new Error("branch ref");
  if (isSafeRef("incoming/../main") || isSafeRef("-n") || isSafeRef("refs heads")) throw new Error("accepted unsafe ref");
});

check("snapshot ref follows the event", () => {
  const sha = "0123456789abcdef0123456789abcdef01234567";
  if (resolveSnapshotRef({ eventName: "schedule", snapshotRef: "other", pushSha: sha }) !== "incoming/verified") {
    throw new Error("schedule used the wrong ref");
  }
  if (resolveSnapshotRef({ eventName: "", snapshotRef: sha, pushSha: sha }) !== "incoming/verified") {
    throw new Error("unknown event used the sha");
  }
  if (resolveSnapshotRef({ eventName: "push", pushSha: sha.toUpperCase() }) !== sha) throw new Error("push did not pin the sha");
  if (resolveSnapshotRef({ eventName: "workflow_dispatch", snapshotRef: "incoming/other" }) !== "incoming/other") {
    throw new Error("dispatch ignored snapshot_ref");
  }
  if (resolveSnapshotRef({ eventName: "workflow_dispatch", snapshotRef: "  " }) !== "incoming/verified") {
    throw new Error("empty dispatch ref");
  }
  let rejected = false;
  try {
    resolveSnapshotRef({ eventName: "push", pushSha: "abc" });
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("short sha accepted");
  if (missingSnapshotStatus("schedule") !== 0) throw new Error("missing schedule branch should exit 0");
  if (missingSnapshotStatus("push") !== 1 || missingSnapshotStatus("workflow_dispatch") !== 1) {
    throw new Error("missing push or dispatch ref should fail");
  }
});

check("workflow runs at 10:00 and 18:00 and on push", () => {
  const workflow = fs.readFileSync(path.join(root, ".github/workflows/data-sync.yml"), "utf8");
  const spec = fs.readFileSync(path.join(root, "API_SPEC.md"), "utf8");
  if (!workflow.includes('cron: "0 2 * * *"') || !workflow.includes('cron: "0 10 * * *"')) throw new Error("cron");
  if (/08:15|20:15|15 0 \*|15 12 \*/.test(workflow) || /08:15|20:15|00:15 UTC|12:15 UTC/.test(spec)) {
    throw new Error("old schedule remains");
  }
  if (!workflow.includes("push:") || !workflow.includes("incoming/verified") || !workflow.includes("workflow_dispatch:")) {
    throw new Error("trigger");
  }
  if (!workflow.includes("snapshot_ref:") || !workflow.includes("SNAPSHOT_SHA:")) throw new Error("snapshot inputs");
  if (!spec.includes("10:00") || !spec.includes("18:00") || !spec.includes("02:00 UTC") || !spec.includes("10:00 UTC")) {
    throw new Error("spec times");
  }
  if (!spec.includes("github.sha")) throw new Error("spec does not pin the pushed commit");
});

const REPO = "manwai-1/hk-worksafe-public";

function plantedPullRequest(digest) {
  return {
    number: 99,
    repository: "attacker/unrelated",
    headRepository: "attacker/unrelated",
    headRefName: "unrelated",
    isCrossRepository: true,
    isDraft: false,
    body: `Snapshot-Digest: ${digest}`,
    snapshotDigest: digest,
  };
}

function ownedPullRequest(digest, { draft = false, number = 7 } = {}) {
  return {
    number,
    repository: REPO,
    headRepository: REPO,
    headRefName: `sync/data-${digest.slice(0, 12)}-ours`,
    isCrossRepository: false,
    isDraft: draft,
    body: `說明\nSnapshot-Digest: ${digest}\n`,
    snapshotDigest: digest,
  };
}

check("a digest in an unrelated pull request is not auto-merged", () => {
  const digest = "a".repeat(64);
  const planted = plantedPullRequest(digest);
  const owned = selectOwnedSyncPullRequest([planted], { digest, repository: REPO });
  if (owned.length) throw new Error("planted PR 99 was selected");
  const action = pullRequestAction({ decision: "publish", owned });
  if (action.action === "auto-merge" || action.pr === 99 || action.dispatch) throw new Error(JSON.stringify(action));
  if (action.action !== "create" || action.draft) throw new Error(JSON.stringify(action));
  const sameRepoWrongBranch = {
    ...planted,
    number: 99,
    repository: REPO,
    headRepository: REPO,
    isCrossRepository: false,
    headRefName: "unrelated",
  };
  const still = selectOwnedSyncPullRequest([sameRepoWrongBranch, planted], { digest, repository: REPO });
  if (still.length) throw new Error("unrelated branch was selected");
  const again = pullRequestAction({ decision: "publish", owned: still });
  if (again.pr === 99 || again.dispatch || again.action === "auto-merge") throw new Error(JSON.stringify(again));
});

check("draft classifications ignore a foreign digest and stay on the sync branch", () => {
  const digest = "b".repeat(64);
  const planted = plantedPullRequest(digest);
  const ours = ownedPullRequest(digest, { draft: true });
  const foreignOnly = selectOwnedSyncPullRequest([planted], { digest, repository: REPO });
  for (const decision of ["draft"]) {
    const created = pullRequestAction({ decision, owned: foreignOnly });
    if (created.action !== "create" || !created.draft || created.dispatch || created.pr !== null) {
      throw new Error(JSON.stringify(created));
    }
  }
  const owned = selectOwnedSyncPullRequest([planted, ours], { digest, repository: REPO });
  if (owned.map((pr) => pr.number).join(",") !== "7") throw new Error(owned.map((pr) => pr.number).join(","));
  const updated = pullRequestAction({ decision: "draft", owned });
  if (updated.action !== "update" || updated.pr !== 7 || updated.dispatch || !updated.draft) {
    throw new Error(JSON.stringify(updated));
  }
  const publishOwned = pullRequestAction({
    decision: "publish",
    owned: selectOwnedSyncPullRequest([planted, ownedPullRequest(digest, { draft: false })], { digest, repository: REPO }),
  });
  if (publishOwned.action !== "auto-merge" || publishOwned.pr !== 7 || !publishOwned.dispatch) {
    throw new Error(JSON.stringify(publishOwned));
  }
});

check("modify, mixed, and chart-month drafts are not dropped when a foreign digest exists", () => {
  const digest = "c".repeat(64);
  const planted = plantedPullRequest(digest);
  const owned = selectOwnedSyncPullRequest([planted], { digest, repository: REPO });
  const cases = [
    classifyToy(toy(), toy({ summary: "A stated fact, revised." })),
    classifyToy(toy({ keys: ["alpha"] }), toy({ keys: ["beta", "alpha"], summary: "A stated fact, revised." })),
    classifyToy(toy({ keys: ["alpha"] }), toy({ keys: ["undated", "alpha"] })),
  ];
  for (const result of cases) {
    if (plan(result) !== "draft") throw new Error(result.kind + " " + plan(result));
    const action = pullRequestAction({ decision: plan(result), owned });
    if (action.action !== "create" || !action.draft || action.dispatch || action.pr === 99) {
      throw new Error(result.kind + " " + JSON.stringify(action));
    }
  }
  const ours = ownedPullRequest(digest, { draft: true });
  const withOurs = selectOwnedSyncPullRequest([planted, ours], { digest, repository: REPO });
  const updated = pullRequestAction({ decision: "draft", owned: withOurs });
  if (updated.action !== "update" || updated.pr !== 7 || updated.dispatch) throw new Error(JSON.stringify(updated));
});

check("orphan or duplicate record text is a draft even when the cutoff changes", () => {
  const shifted = shiftScan(production);
  const heading = shifted.register.match(/^### .+$/m)[0];
  const orphan = classify(production, {
    ...shifted,
    register: shifted.register.replace(heading, `${heading}\nQA-INJECTED-LINE-NOT-A-FIELD`),
  });
  assertKind(orphan, "modify");
  if (plan(orphan) !== "draft") throw new Error(plan(orphan));
  if (!orphan.modified.some((item) => item.reasons.includes("raw"))) throw new Error(JSON.stringify(orphan.modified));
  const hidden = classify(production, {
    ...shifted,
    register: shifted.register.replace("- **Summary:**", "- **Summary:** QA HIDDEN FACT\n- **Summary:**"),
  });
  assertKind(hidden, "modify");
  if (plan(hidden) !== "draft") throw new Error(plan(hidden));
  if (!hidden.scanChanged) throw new Error("cutoff change was lost");
  const prose = classify(production, {
    ...shifted,
    summaries: shifted.summaries.replace(/^\*\*紀錄數目：\*\*.*$/m, (line) => `${line} QA count prose`),
  });
  assertKind(prose, "modify");
  if (plan(prose) !== "draft") throw new Error(plan(prose));
});

function glueCountLabel(summaries) {
  return summaries.replace("檢控（prosecution）", "這句不應自動發佈（prosecution）");
}

check("glued count-line text is a draft and is not dropped", () => {
  const shifted = shiftScan(production);
  const gluedCutoff = classify(production, {
    ...shifted,
    summaries: glueCountLabel(shifted.summaries),
  });
  assertKind(gluedCutoff, "modify");
  if (plan(gluedCutoff) !== "draft" || !gluedCutoff.preambleChanged || !gluedCutoff.scanChanged) {
    throw new Error(JSON.stringify({ kind: gluedCutoff.kind, plan: plan(gluedCutoff), preamble: gluedCutoff.preambleChanged }));
  }
  const secondTotal = classify(production, {
    ...shifted,
    summaries: shifted.summaries.replace("分為：", "999筆分為："),
  });
  assertKind(secondTotal, "modify");
  if (plan(secondTotal) !== "draft") throw new Error(plan(secondTotal));
  const labelOnly = classify(production, {
    ...production,
    summaries: glueCountLabel(production.summaries),
  });
  assertKind(labelOnly, "modify");
  if (plan(labelOnly) !== "draft") throw new Error(plan(labelOnly));
  const exit = syncExit(plan(labelOnly));
  if (exit.exitCode !== null || !exit.openPr) throw new Error(JSON.stringify(exit));

  const base = assemble(production);
  const gluedLine = formatCountLine([...base.records, { type: "incident", status: "official" }])
    .replace("檢控（prosecution）", "這句不應自動發佈（prosecution）");
  const id = "2026-11-25-count-line-fixture";
  const registerRecord = `### 2026-11-25 (HKT; fixture, not an official record)

- **Type:** incident
- **Title:** Fixture incident / 測試意外
- **Official source:** Isolated test fixture. https://example.com/fixture-incident
- **Summary:** This fixture is not an official record.
- **Legal reference:** None stated.
- **Status:** official

`;
  const zhRecord = `### 2026-11-25 (HKT; fixture, not an official record)

- **Type:** incident
- **Official Chinese title:** 測試意外
- **Official Chinese source:** https://example.com/fixture-incident
- **Official Chinese summary:** 此為測試意外，不是官方事實。
- **Legal reference (official Chinese):** 未有。
- **ZH source status:** fetched（2026-11-20 香港時間）

`;
  const presentation = JSON.parse(production.presentation);
  presentation.records.unshift({
    id,
    titleEn: "Fixture incident",
    sources: [{ title: "Fixture", site: "example.com", href: "https://example.com/fixture-incident" }],
  });
  const other = presentation.patternGroups.find((group) => group.key === "other");
  other.ids.push(id);
  const added = classify(production, {
    register: production.register.replace("## Records\n", "## Records\n" + registerRecord),
    summaries: production.summaries
      .replace("## Records\n", "## Records\n" + zhRecord)
      .replace(/^\*\*紀錄數目：\*\*.*$/m, `**紀錄數目：** ${gluedLine}`),
    presentation: JSON.stringify(presentation, null, 2) + "\n",
  });
  if (plan(added) !== "draft" || added.blocks.length) {
    throw new Error(JSON.stringify({ kind: added.kind, plan: plan(added), blocks: added.blocks, errors: added.errors }));
  }
});

function duplicateProsecution(summaries) {
  return summaries.replace("檢控（prosecution）31", "檢控（prosecution）999、檢控（prosecution）31");
}

check("a false count before the true count is a draft", () => {
  const alone = classify(production, {
    ...production,
    summaries: duplicateProsecution(production.summaries),
  });
  assertKind(alone, "modify");
  if (plan(alone) !== "draft" || !alone.preambleChanged) throw new Error(JSON.stringify({ kind: alone.kind, plan: plan(alone) }));
  const exit = syncExit(plan(alone));
  if (exit.exitCode !== null || !exit.openPr) throw new Error(JSON.stringify(exit));

  const shifted = shiftScan(production);
  const withCutoff = classify(production, {
    ...shifted,
    summaries: duplicateProsecution(shifted.summaries),
  });
  assertKind(withCutoff, "modify");
  if (plan(withCutoff) !== "draft" || !withCutoff.scanChanged || !withCutoff.preambleChanged) {
    throw new Error(JSON.stringify({ kind: withCutoff.kind, plan: plan(withCutoff) }));
  }

  const masked = classify(production, {
    ...shifted,
    summaries: shifted.summaries.replace(/^\*\*紀錄數目：\*\*.*$/m, (line) => `${line}«TOTAL»`),
  });
  assertKind(masked, "modify");
  if (plan(masked) !== "draft") throw new Error(plan(masked));

  const base = assemble(production);
  const countLine = formatCountLine([...base.records, { type: "incident", status: "official" }]);
  const id = "2026-11-25-qa-dup-add";
  const registerRecord = `### 2026-11-25 (HKT; fixture, not an official record)

- **Type:** incident
- **Title:** Fixture duplicate count / 測試重複筆數
- **Official source:** Isolated test fixture. https://example.com/fixture-dup-add
- **Summary:** This fixture is not an official record.
- **Legal reference:** None stated.
- **Status:** official

`;
  const zhRecord = `### 2026-11-25 (HKT; fixture, not an official record)

- **Type:** incident
- **Official Chinese title:** 測試重複筆數
- **Official Chinese source:** https://example.com/fixture-dup-add
- **Official Chinese summary:** 此為測試意外，不是官方事實。
- **Legal reference (official Chinese):** 未有。
- **ZH source status:** fetched（2026-11-20 香港時間）

`;
  const presentation = JSON.parse(production.presentation);
  presentation.records.unshift({
    id,
    titleEn: "Fixture duplicate count",
    sources: [{ title: "Fixture", site: "example.com", href: "https://example.com/fixture-dup-add" }],
  });
  presentation.patternGroups.find((group) => group.key === "other").ids.push(id);
  const added = classify(production, {
    register: production.register.replace("## Records\n", "## Records\n" + registerRecord),
    summaries: production.summaries
      .replace("## Records\n", "## Records\n" + zhRecord)
      .replace(/^\*\*紀錄數目：\*\*.*$/m, `**紀錄數目：** ${duplicateProsecution(countLine)}`),
    presentation: JSON.stringify(presentation, null, 2) + "\n",
  });
  if (plan(added) !== "draft" || added.kind === "add" || added.blocks.length) {
    throw new Error(JSON.stringify({ kind: added.kind, plan: plan(added), blocks: added.blocks, errors: added.errors }));
  }
  const lastWrong = classify(production, {
    ...production,
    summaries: production.summaries.replace("檢控（prosecution）31", "檢控（prosecution）31、檢控（prosecution）999"),
  });
  assertKind(lastWrong, "invalid");
  if (syncExit(plan(lastWrong)).exitCode !== 1) throw new Error(plan(lastWrong));
});

check("missing or incomplete count lines are invalid and open no pull request", () => {
  const removed = classify(production, {
    ...production,
    summaries: production.summaries.replace(/^\*\*紀錄數目：\*\*.*\n/m, ""),
  });
  assertKind(removed, "invalid");
  const removedExit = syncExit(plan(removed));
  if (removedExit.exitCode !== 1 || removedExit.openPr) throw new Error(JSON.stringify(removedExit));
  const total = assemble(production).records.length;
  const bare = classify(production, {
    ...production,
    summaries: production.summaries.replace(/^\*\*紀錄數目：\*\*.*$/m, `**紀錄數目：** ${total}筆。QA count prose`),
  });
  assertKind(bare, "invalid");
  const bareExit = syncExit(plan(bare));
  if (bareExit.exitCode !== 1 || bareExit.openPr) throw new Error(JSON.stringify(bareExit));
  if (!bare.errors.some((error) => error.includes("各類型"))) throw new Error(bare.errors.join("\n"));
});

check("published header matches the source cutoff and count", () => {
  const content = fs.readFileSync(path.join(root, "src/content.ts"), "utf8");
  const bundle = assemble(production);
  if (bundle.errors.length) throw new Error(bundle.errors.join("\n"));
  const copy = publicCopy(production, { kind: "scan-time", added: [], modified: [], removed: [] });
  if (!content.includes(copy.header)) throw new Error(copy.header);
  if (!content.includes(copy.callout)) throw new Error(copy.callout);
  const headerCount = copy.header.match(/收錄 (\d+) 筆（官方 (\d+) 筆、已報道 (\d+) 筆）/);
  const calloutCount = copy.callout.match(/本冊共 (\d+) 筆紀錄，其中官方 (\d+) 筆、已報道 (\d+) 筆/);
  const nOfficial = bundle.records.filter((record) => record.status === "official" || record.status === "updated").length;
  const nReported = bundle.records.filter((record) => record.status === "reported").length;
  if (!headerCount || !calloutCount || headerCount[1] !== calloutCount[1] || Number(headerCount[1]) !== bundle.records.length) {
    throw new Error(`${copy.header} / ${copy.callout}`);
  }
  if (headerCount[2] !== String(nOfficial) || headerCount[3] !== String(nReported) || calloutCount[3] !== String(nReported) || !copy.header.includes("\u00b7")) {
    throw new Error(`${copy.header} / ${copy.callout}`);
  }
  const typeCounts = {};
  for (const record of bundle.records) {
    if (record.status !== "official" && record.status !== "updated") continue;
    typeCounts[record.type] = (typeCounts[record.type] || 0) + 1;
  }
  const labels = [
    ["incident", "意外"],
    ["prosecution", "檢控"],
    ["alert", "職安警示"],
    ["guidance", "指引"],
    ["ordinance/regulation", "法例／規例"],
    ["code of practice", "工作守則"],
  ];
  for (const [type, label] of labels) {
    const count = typeCounts[type] || 0;
    if (!count) continue;
    if (!copy.callout.includes(`${label} ${count}`)) throw new Error(`${label} ${count} missing from ${copy.callout}`);
  }
  if (content.includes("該次掃描未發現新的意外、檢控、職安警示、法例／規例、工作守則或指引") && !content.includes(copy.body)) {
    throw new Error(copy.body);
  }
});

check("unknown status is invalid and is not counted as official", () => {
  const texts = toy();
  texts.register = texts.register.replace("- **Status:** official", "- **Status:** draft");
  const result = classifyToy(toy(), texts);
  assertKind(result, "invalid");
  if (!result.errors.some((error) => error.includes("未知狀態") && error.includes("不計入官方"))) {
    throw new Error(result.errors.join("\n"));
  }
  if (syncExit(plan(result)).exitCode !== 1 || syncExit(plan(result)).openPr) throw new Error(plan(result));
});

function applyFixture(texts, result) {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "sync-apply-"));
  fs.mkdirSync(path.join(dest, "src"), { recursive: true });
  fs.writeFileSync(path.join(dest, "src/content.ts"), fs.readFileSync(path.join(root, "src/content.ts")));
  applySnapshot(dest, texts, result);
  return dest;
}

check("mixed official and reported apply writes the new header, callout, and count line", () => {
  const incoming = toy({
    keys: ["news", "beta", "alpha"],
    overrides: { beta: { recordStatus: "updated" } },
  });
  const result = classifyToy(toy({ keys: ["alpha"] }), incoming);
  if (result.kind === "invalid") throw new Error(result.errors.join("\n"));
  const copy = publicCopy(incoming, result);
  const dest = applyFixture(incoming, result);
  const written = fs.readFileSync(path.join(dest, "src/content.ts"), "utf8");
  const summaries = fs.readFileSync(path.join(dest, "sources/ZH_OFFICIAL_SUMMARIES.md"), "utf8");
  const countLine = summaries.match(/^\*\*紀錄數目：\*\*\s*(.*)$/m)[1].trim();
  const expectedCount = formatCountLine([
    { type: "incident", status: "reported" },
    { type: "guidance", status: "updated" },
    { type: "guidance", status: "official" },
  ]);
  if (countLine !== expectedCount) throw new Error(countLine);
  if (!written.includes(copy.header) || !copy.header.includes("收錄 3 筆（官方 2 筆、已報道 1 筆）")) {
    throw new Error(copy.header);
  }
  if (!written.includes(copy.callout)) throw new Error(copy.callout);
  const lead =
    "本冊共 3 筆紀錄，其中官方 2 筆、已報道 1 筆。官方紀錄狀態為 official（官方）或 updated（已更新）。已報道紀錄狀態為 reported（已報道），來源為已載明、註有日期的新聞，並非官方公報。";
  if (!copy.callout.includes(lead) || !copy.callout.includes("指引 2。") || copy.callout.includes("意外 1")) {
    throw new Error(copy.callout);
  }
  if (!copy.header.includes("\u00b7")) throw new Error("middle dot missing");
  fs.rmSync(dest, { recursive: true, force: true });
});

check("all-official apply still shows zero reported records", () => {
  const incoming = toy();
  const result = classifyToy(incoming, incoming);
  const copy = publicCopy(incoming, result);
  const dest = applyFixture(incoming, result);
  const written = fs.readFileSync(path.join(dest, "src/content.ts"), "utf8");
  const summaries = fs.readFileSync(path.join(dest, "sources/ZH_OFFICIAL_SUMMARIES.md"), "utf8");
  if (!written.includes("收錄 1 筆（官方 1 筆、已報道 0 筆）")) throw new Error(copy.header);
  if (!written.includes("其中官方 1 筆、已報道 0 筆。")) throw new Error(copy.callout);
  if (!summaries.includes("其中官方 1、已報道 0，")) throw new Error(summaries.split(/^## Records\s*$/m)[0]);
  fs.rmSync(dest, { recursive: true, force: true });
});

check("reported without a named dated news URL is invalid", () => {
  const undated = toy({
    keys: ["news", "alpha"],
    overrides: {
      news: {
        href: "https://example.com/fixture-news-undated",
        sourceLine: "Fixture News. https://example.com/fixture-news-undated",
        sources: [{ title: "Fixture News", site: "example.com", href: "https://example.com/fixture-news-undated" }],
      },
    },
  });
  const missing = classifyToy(toy({ keys: ["alpha"] }), undated);
  assertKind(missing, "invalid");
  if (!missing.errors.some((error) => error.includes("缺少已載明並註有日期的新聞連結"))) {
    throw new Error(missing.errors.join("\n"));
  }
  if (syncExit(plan(missing)).exitCode !== 1 || syncExit(plan(missing)).openPr) throw new Error(plan(missing));
});

check("reported row with an invented official source is invalid", () => {
  const invented = toy({
    keys: ["news", "alpha"],
    overrides: {
      news: {
        sourceLine:
          "Fixture News, 2026-11-15. https://example.com/fixture-news-2026-11-15 Invented Labour Department source. https://www.labour.gov.hk/fixture/invented-official-source.htm",
        sources: [
          { title: "Fixture News, 2026-11-15", site: "example.com", href: "https://example.com/fixture-news-2026-11-15" },
          {
            title: "Invented Labour Department source",
            site: "labour.gov.hk",
            href: "https://www.labour.gov.hk/fixture/invented-official-source.htm",
          },
        ],
      },
    },
  });
  const result = classifyToy(toy({ keys: ["alpha"] }), invented);
  assertKind(result, "invalid");
  if (!result.errors.some((error) => error.includes("含官方勞工處來源"))) throw new Error(result.errors.join("\n"));
  if (result.errors.some((error) => error.includes("缺少已載明並註有日期的新聞連結"))) {
    throw new Error(result.errors.join("\n"));
  }
  const press = toy({
    keys: ["news"],
    overrides: {
      news: {
        href: "https://www.info.gov.hk/gia/general/2099/11/15/P2099111500001.htm",
        sourceLine: "Labour Department press release, 2026-11-15. https://www.info.gov.hk/gia/general/2099/11/15/P2099111500001.htm",
        sources: [{
          title: "Labour Department press release, 2026-11-15",
          site: "info.gov.hk",
          href: "https://www.info.gov.hk/gia/general/2099/11/15/P2099111500001.htm",
        }],
      },
    },
  });
  const pressResult = classifyToy(toy(), press);
  assertKind(pressResult, "invalid");
  if (!pressResult.errors.some((error) => error.includes("含官方勞工處來源"))) throw new Error(pressResult.errors.join("\n"));
});

check("adding a reported id is add-only and auto-merges", () => {
  const current = toy({ keys: ["alpha"] });
  const incoming = toy({
    keys: ["news", "alpha"],
    scan: "2026-11-21 09:10",
    status: "fetched（2026-11-21 香港時間）",
  });
  const result = classifyToy(current, incoming);
  expectPublish(result, "add");
  if (result.added.length !== 1 || result.added[0].status !== "reported" || result.added[0].id !== "2026-11-15-reported-fixture") {
    throw new Error(JSON.stringify(result.added));
  }
  if (result.preambleChanged || !result.scanChanged || result.blocks.length) {
    throw new Error(JSON.stringify({ preamble: result.preambleChanged, scan: result.scanChanged, blocks: result.blocks }));
  }
  const exit = syncExit(plan(result));
  if (exit.exitCode !== null || !exit.openPr) throw new Error(JSON.stringify(exit));
});

check("append-only dated update with a new reported record auto-merges", () => {
  const current = toy({ keys: ["alpha"] });
  const incoming = withRestatedCount(toy({
    keys: ["news", "alpha"],
    update: true,
    scan: "2026-11-21 09:10",
    status: "fetched（2026-11-21 香港時間）",
  }));
  const result = classifyToy(current, incoming);
  expectPublish(result, "append");
  if (result.added.length !== 1 || result.added[0].status !== "reported") {
    throw new Error(JSON.stringify(result.added));
  }
  if (!result.modified.length || !result.modified.every((item) => item.appendOnly)) {
    throw new Error(JSON.stringify(result.modified));
  }
});

check("reported add with a rewrite, deletion, or page-structure change stays a draft", () => {
  const rewritten = classifyToy(
    toy({ keys: ["alpha"] }),
    toy({ keys: ["news", "alpha"], summary: "A stated fact, revised." }),
  );
  assertKind(rewritten, "mixed");
  expectDraft(rewritten);
  if (!rewritten.added.some((item) => item.status === "reported")) throw new Error(JSON.stringify(rewritten.added));

  const deleted = classifyToy(
    toy({ keys: ["alpha", "beta"] }),
    toy({ keys: ["news", "alpha"] }),
  );
  assertKind(deleted, "mixed");
  expectDraft(deleted);
  if (deleted.removed.map((item) => item.id).join() !== "2026-11-02-beta") throw new Error(JSON.stringify(deleted.removed));

  const reordered = classifyToy(
    toy({ keys: ["alpha", "beta"] }),
    toy({ keys: ["news", "beta", "alpha"] }),
  );
  assertKind(reordered, "mixed");
  expectDraft(reordered);
  if (!reordered.orderChanged) throw new Error("order not flagged");
});

check("official-only add is still auto-merge", () => {
  const result = classifyToy(toy({ keys: ["alpha"] }), toy({ keys: ["beta", "alpha"] }));
  expectPublish(result, "add");
  if (result.added.some((item) => item.status === "reported")) throw new Error(JSON.stringify(result.added));
});

check("crlf snapshot matches", () => {
  const base = toy();
  const crlf = {
    register: base.register.replaceAll("\n", "\r\n"),
    summaries: base.summaries.replaceAll("\n", "\r\n"),
    presentation: base.presentation.replaceAll("\n", "\r\n"),
  };
  assertKind(classifyToy(base, crlf), "none");
});

check("follow thread on an existing record is modify", () => {
  const incoming = toy({ threads: [{ id: "thread-alpha", kind: "no-alert", ids: ["2026-11-01-alpha"] }] });
  const result = classifyToy(toy(), incoming);
  assertKind(result, "modify");
  if (!result.modified[0].reasons.includes("follow")) throw new Error(result.modified[0].reasons.join());
});

check("follow thread of only a new record stays add", () => {
  const incoming = toy({
    keys: ["beta", "alpha"],
    threads: [{ id: "thread-beta", kind: "file", ids: ["2026-11-02-beta"] }],
  });
  const result = classifyToy(toy({ keys: ["alpha"] }), incoming);
  assertKind(result, "add");
  if (plan(result) !== "publish") throw new Error(plan(result));
});

check("apply scan-time rewrites a stale CALLOUT from the snapshot counts", () => {
  const current = toy();
  const incoming = toy({ scan: "2026-11-21 09:10", status: "fetched（2026-11-21 香港時間）" });
  const result = classifyToy(current, incoming);
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "sync-apply-"));
  fs.mkdirSync(path.join(dest, "src"), { recursive: true });
  const original = fs.readFileSync(path.join(root, "src/content.ts"), "utf8");
  const marker = "export const CALLOUT = `${CUTOFF} ";
  const start = original.indexOf(marker);
  const tailAt = original.indexOf("此冊是資料匯編", start);
  const stale =
    original.slice(0, start + marker.length) +
    "本冊共 85 筆官方紀錄，狀態均為 official（官方）：意外 23、檢控 31、職安警示 25、指引 3、法例／規例 2、工作守則 1。" +
    original.slice(tailAt);
  fs.writeFileSync(path.join(dest, "src/content.ts"), stale);
  fs.writeFileSync(
    path.join(dest, "index.html"),
    '<meta name="description" content="獨立編列的香港職業安全及健康紀錄資料匯編，含官方紀錄及已報道新聞。資料截止：2026年12月3日 17:08（香港時間）。此冊不是政府刊物，亦不是法律意見。" />\n',
  );
  applySnapshot(dest, incoming, result);
  const patched = fs.readFileSync(path.join(dest, "src/content.ts"), "utf8");
  const html = fs.readFileSync(path.join(dest, "index.html"), "utf8");
  const copy = publicCopy(incoming, result);
  if (!patched.includes("資料截止：2026-11-21 09:10 香港時間 · 收錄 1 筆（官方 1 筆、已報道 0 筆）")) {
    throw new Error("header not refreshed");
  }
  if (!patched.includes("該次掃描未發現新的意外、檢控、職安警示、法例／規例、工作守則或指引")) {
    throw new Error("scan-time note missing");
  }
  if (!patched.includes(copy.callout)) throw new Error("CALLOUT was not generated from the snapshot: " + copy.callout);
  if (patched.includes("本冊共 85 筆") || patched.includes("意外 23")) throw new Error("stale CALLOUT counts survived");
  const headerCount = copy.header.match(/收錄 (\d+) 筆/);
  const calloutCount = copy.callout.match(/本冊共 (\d+) 筆/);
  if (!headerCount || !calloutCount || headerCount[1] !== "1" || calloutCount[1] !== "1" || !copy.callout.includes("指引 1")) {
    throw new Error(`${copy.header} / ${copy.callout}`);
  }
  if (!html.includes("資料截止：2026年11月21日 09:10（香港時間）") || html.includes("2026年12月3日 17:08")) {
    throw new Error("index.html meta was not generated from the snapshot header: " + html);
  }
  applySnapshot(dest, incoming, result);
  const twice = fs.readFileSync(path.join(dest, "src/content.ts"), "utf8");
  if (twice !== patched) throw new Error("second apply changed CALLOUT");
  if (fs.readFileSync(path.join(dest, "index.html"), "utf8") !== html) throw new Error("second apply changed index.html");
  const written = loadTexts(dest);
  const again = classifyToy(written, incoming);
  assertKind(again, "none");
  fs.rmSync(dest, { recursive: true, force: true });
});

check("production snapshot against itself is none", () => {
  const result = classify(production, production);
  assertKind(result, "none");
  if (result.blocks.length) throw new Error(JSON.stringify(result.blocks));
  const second = classify(production, production);
  if (JSON.stringify(result) !== JSON.stringify(second)) throw new Error("classify is not deterministic");
});

check("production scan-time only", () => {
  const incoming = shiftScan(production);
  const result = classify(production, incoming);
  assertKind(result, "scan-time");
  if (plan(result) !== "publish") throw new Error(plan(result));
  if (result.modified.length || result.added.length || result.removed.length || result.preambleChanged) {
    throw new Error(JSON.stringify({ modified: result.modified, preamble: result.preambleChanged }));
  }
});

check("production dated update is not add", () => {
  const incoming = withUpdate(production);
  const result = classify(production, incoming);
  expectPublish(result, "append");
  if (result.added.length || result.removed.length) throw new Error("dated update counted as new or removed");
  if (!result.modified.some((item) => item.appendOnly && item.reasons.includes("update"))) {
    throw new Error(JSON.stringify(result.modified));
  }
});

check("production append with a new record, counts, and scan date auto-merges", () => {
  const incoming = shiftScan(withFixture(withUpdate(production)));
  const result = classify(production, incoming);
  expectPublish(result, "append");
  if (result.added.length !== 1 || !result.scanChanged || result.preambleChanged || result.removed.length) {
    throw new Error(JSON.stringify({
      added: result.added,
      scan: result.scanChanged,
      preamble: result.preambleChanged,
      removed: result.removed,
      errors: result.errors,
    }));
  }
  if (!result.modified.every((item) => item.appendOnly)) throw new Error(JSON.stringify(result.modified));
});

check("production add-only", () => {
  const incoming = withFixture(production);
  const result = classify(production, incoming);
  assertKind(result, "add");
  if (plan(result) !== "publish") throw new Error(JSON.stringify({ plan: plan(result), blocks: result.blocks, errors: result.errors }));
  if (result.added.map((item) => item.id).join() !== incoming.id) throw new Error(JSON.stringify(result.added));
});

check("production 2027-01 official incident auto-publishes", () => {
  const incoming = withJanuary2027(production);
  const result = classify(production, incoming);
  expectPublish(result, "add");
  if (result.added.map((item) => item.id).join() !== incoming.id) throw new Error(JSON.stringify(result.added));
  const assembled = assemble(incoming);
  if (assembled.errors.length) throw new Error(assembled.errors.join("\n"));
  const months = chartMonthsFromRecords(assembled.records);
  if (!months.includes("2026-12") || !months.includes("2027-01")) {
    throw new Error(months.join(","));
  }
  const before = chartMonthsFromRecords(assemble(production).records);
  if (before[before.length - 1] === "2026-12" && months[months.length - 1] !== "2027-01") {
    throw new Error("chart end " + months[months.length - 1]);
  }
});

check("production append with a 2027-01 official incident auto-publishes", () => {
  const incoming = shiftScan(withJanuary2027(withUpdate(production)));
  const result = classify(production, incoming);
  expectPublish(result, "append");
  if (result.added.length !== 1 || result.added[0].id !== JANUARY_2027_ID) {
    throw new Error(JSON.stringify(result.added));
  }
});

check("production 2027-01 add with a rewrite stays a draft", () => {
  const rewritten = {
    ...production,
    register: production.register.replace("no casualties were reported", "no casualties were reported — rewritten"),
  };
  const result = classify(production, withJanuary2027(rewritten));
  assertKind(result, "mixed");
  expectDraft(result);
});

check("production add without count line is invalid", () => {
  const incoming = withFixture(production);
  const original = production.summaries.match(/^\*\*紀錄數目：\*\*.*$/m)[0];
  incoming.summaries = incoming.summaries.replace(/^\*\*紀錄數目：\*\*.*$/m, original);
  const result = classify(production, incoming);
  assertKind(result, "invalid");
});

check("production delete, rewrite, and page structure stay drafts", () => {
  const appended = shiftScan(withUpdate(production));
  const withExtra = withFixture(appended);
  const removed = classify(withExtra, appended);
  assertKind(removed, "modify");
  expectDraft(removed);
  if (removed.removed.map((item) => item.id).join() !== withExtra.id) throw new Error(JSON.stringify(removed.removed));

  const rewritten = {
    ...production,
    register: production.register.replace("no casualties were reported", "no casualties were reported — rewritten"),
  };
  const mixed = classify(production, shiftScan(withFixture(rewritten)));
  assertKind(mixed, "mixed");
  expectDraft(mixed);
  if (!mixed.added.length || !mixed.scanChanged || mixed.modified.some((item) => item.appendOnly)) {
    throw new Error(JSON.stringify({ added: mixed.added.length, scan: mixed.scanChanged, modified: mixed.modified, errors: mixed.errors }));
  }

  const currentUpdate = withUpdate(production);
  const overwritten = withUpdate(production);
  overwritten.register = overwritten.register.replace(
    "Fixture dated line, not an official fact.",
    "Fixture dated line, rewritten.",
  );
  const history = classify(currentUpdate, shiftScan(withFixture(overwritten)));
  assertKind(history, "mixed");
  expectDraft(history);
  if (history.modified.some((item) => item.appendOnly)) throw new Error(JSON.stringify(history.modified));

  const relabeled = JSON.parse(production.presentation);
  relabeled.patternGroups = relabeled.patternGroups.map((group) =>
    group.key === "other" ? { ...group, label: "其他改" } : group,
  );
  const structure = classify(production, {
    ...production,
    presentation: JSON.stringify(relabeled, null, 2) + "\n",
  });
  assertKind(structure, "modify");
  expectDraft(structure);
  if (!structure.taxonomy) throw new Error("pattern label not flagged");
});

if (process.env.SKIP_INTEGRATION !== "1") check("2027-01 add-only fixture publishes and renders in the chart months", () => {
  const incoming = withJanuary2027(production);
  const result = classify(production, incoming);
  expectPublish(result, "add");
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "sync-2027-"));
  fs.cpSync(root, dest, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(root, src);
      if (!rel) return true;
      const top = rel.split(path.sep)[0];
      return top !== "node_modules" && top !== "dist" && top !== ".git";
    },
  });
  fs.symlinkSync(path.join(root, "node_modules"), path.join(dest, "node_modules"), "dir");
  applySnapshot(dest, incoming, result);
  const steps = [
    ["node", ["scripts/build-data.mjs"]],
    ["node", [path.join(root, "node_modules/typescript/lib/tsc.js"), "--noEmit"]],
    ["node", ["--experimental-strip-types", "scripts/test.mjs"]],
  ];
  for (const [cmd, args] of steps) {
    const ran = spawnSync(cmd, args, { cwd: dest, encoding: "utf8" });
    if (ran.status !== 0) {
      throw new Error(`${cmd} ${args.join(" ")}\n${(ran.stdout || "").slice(-2500)}\n${(ran.stderr || "").slice(-2500)}`);
    }
  }
  const built = JSON.parse(fs.readFileSync(path.join(dest, "src/data/register.json"), "utf8"));
  if (built.records.length !== incoming.total) throw new Error("built " + built.records.length);
  if (built.records[0].id !== incoming.id) throw new Error(built.records[0].id);
  const months = chartMonthsFromRecords(built.records);
  if (months[0] !== "2025-11" || months[months.length - 1] !== "2027-01" || !months.includes("2026-12")) {
    throw new Error("chart months " + months.join(","));
  }
  const charts = fs.readFileSync(path.join(dest, "src/components/Charts.tsx"), "utf8");
  if (!charts.includes("chartMonthsFromRecords") || !charts.includes("chartMonths.map")) {
    throw new Error("chart renderer is not using the derived month sequence");
  }
  fs.rmSync(dest, { recursive: true, force: true });
});

if (process.env.SKIP_INTEGRATION !== "1") check("add-only fixture passes the data tests", () => {
  const incoming = withFixture(production);
  const result = classify(production, incoming);
  assertKind(result, "add");
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "sync-add-"));
  fs.cpSync(root, dest, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(root, src);
      if (!rel) return true;
      const top = rel.split(path.sep)[0];
      return top !== "node_modules" && top !== "dist" && top !== ".git";
    },
  });
  fs.symlinkSync(path.join(root, "node_modules"), path.join(dest, "node_modules"), "dir");
  applySnapshot(dest, incoming, result);
  const steps = [
    ["node", ["scripts/build-data.mjs"]],
    ["node", [path.join(root, "node_modules/typescript/lib/tsc.js"), "--noEmit"]],
    ["node", ["--experimental-strip-types", "scripts/test.mjs"]],
  ];
  for (const [cmd, args] of steps) {
    const ran = spawnSync(cmd, args, { cwd: dest, encoding: "utf8" });
    if (ran.status !== 0) {
      throw new Error(`${cmd} ${args.join(" ")}\n${(ran.stdout || "").slice(-2500)}\n${(ran.stderr || "").slice(-2500)}`);
    }
  }
  const built = JSON.parse(fs.readFileSync(path.join(dest, "src/data/register.json"), "utf8"));
  if (built.records.length !== incoming.total) throw new Error("built " + built.records.length);
  if (built.records[0].id !== incoming.id) throw new Error(built.records[0].id);
  const header = fs.readFileSync(path.join(dest, "src/content.ts"), "utf8");
  if (!header.includes(`收錄 ${incoming.total} 筆`)) throw new Error("count not applied");
  if (!header.includes("此次加入 1 筆")) throw new Error("add note missing");
  const nested = spawnSync("node", ["scripts/sync-classify.test.mjs"], {
    cwd: dest,
    encoding: "utf8",
    env: { ...process.env, SKIP_INTEGRATION: "1" },
  });
  if (nested.status !== 0) throw new Error((nested.stdout || "").slice(-2000) + "\n" + (nested.stderr || "").slice(-2000));
  fs.rmSync(dest, { recursive: true, force: true });
});

check("runner self-check and fixture plans", () => {
  const self = spawnSync("node", ["scripts/sync-run.mjs", "--self-check"], { cwd: root, encoding: "utf8" });
  if (self.status !== 0) throw new Error(self.stdout + self.stderr);
  if (!self.stdout.includes('"kind":"none"')) throw new Error(self.stdout);
  // npm test also runs inside Actions (data-sync CI and pages.yml). Leave SNAPSHOT_SHA,
  // GITHUB_EVENT_NAME, and the token in place, and remove only GITHUB_ACTIONS, so
  // this child is outside Actions and must stop on the real --push guard.
  const outsideActions = { ...process.env };
  delete outsideActions.GITHUB_ACTIONS;
  const blocked = spawnSync("node", ["scripts/sync-run.mjs", "--push"], {
    cwd: root,
    encoding: "utf8",
    env: outsideActions,
  });
  if (blocked.status === 0) throw new Error("push was allowed outside Actions");
  if (!`${blocked.stderr || ""}`.includes("sync-run --push 只在 GitHub Actions 執行。")) {
    throw new Error(
      `push was not rejected by the Actions guard (status ${blocked.status})\n${blocked.stderr || ""}\n${blocked.stdout || ""}`,
    );
  }
  const currentDir = fs.mkdtempSync(path.join(os.tmpdir(), "sync-current-"));
  const incomingDir = fs.mkdtempSync(path.join(os.tmpdir(), "sync-incoming-"));
  for (const dir of [currentDir, incomingDir]) fs.mkdirSync(path.join(dir, "sources"), { recursive: true });
  const write = (dir, texts) => {
    fs.writeFileSync(path.join(dir, "sources/REGISTER.md"), texts.register);
    fs.writeFileSync(path.join(dir, "sources/ZH_OFFICIAL_SUMMARIES.md"), texts.summaries);
    fs.writeFileSync(path.join(dir, "sources/presentation.json"), texts.presentation);
  };
  write(currentDir, toy());
  write(incomingDir, toy({ summary: "A stated fact, revised." }));
  const ran = spawnSync(
    "node",
    ["scripts/sync-run.mjs", "--current-dir", currentDir, "--incoming-dir", incomingDir],
    { cwd: root, encoding: "utf8" },
  );
  if (ran.status !== 0) throw new Error(ran.stdout + ran.stderr);
  if (!ran.stdout.includes('"plan":"draft"') || !ran.stdout.includes('"kind":"modify"')) throw new Error(ran.stdout);
  write(incomingDir, toy({ update: true }));
  const appended = spawnSync(
    "node",
    ["scripts/sync-run.mjs", "--current-dir", currentDir, "--incoming-dir", incomingDir],
    { cwd: root, encoding: "utf8" },
  );
  if (appended.status !== 0) throw new Error(appended.stdout + appended.stderr);
  if (!appended.stdout.includes('"plan":"publish"') || !appended.stdout.includes('"kind":"append"')) {
    throw new Error(appended.stdout);
  }
  fs.rmSync(currentDir, { recursive: true, force: true });
  fs.rmSync(incomingDir, { recursive: true, force: true });
});

for (const [file, hash] of hashes) {
  const next = crypto.createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex");
  if (next !== hash) failures.push("測試改動了正式檔案：" + file);
}

if (failures.length) {
  console.error(failures.join("\n\n"));
  process.exit(1);
}
console.log("同步分類通過：無變、新增、只附加日期更新、改動、混合、只更新掃描時間或筆數，以及新增紀錄可通過資料測試。");
