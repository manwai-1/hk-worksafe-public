import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { assemble, classify, formatCountLine, loadTexts, plan } from "./lib/register-sources.mjs";
import { buildDeposit, chooseBaseline } from "./lib/deposit.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const watched = [
  "sources/REGISTER.md",
  "sources/ZH_OFFICIAL_SUMMARIES.md",
  "sources/presentation.json",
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

function recordMarkdown(item, extra = "") {
  return `### ${item.date}

- **Type:** ${item.type}
- **Title:** ${item.titleEn} / ${item.titleZh}
- **Official source:** ${item.sourceLine || `Fixture page. ${item.href}`}
- **Summary:** ${item.summary}
- **Legal reference:** None stated.
- **Status:** ${item.recordStatus || "official"}
${extra}`;
}

function summaryMarkdown(item, extra = "") {
  return `### ${item.date}

- **Type:** ${item.type}
- **Official Chinese title:** ${item.titleZh}
- **Official Chinese source:** ${item.href}
- **Official Chinese summary:** ${item.zhSummary}
- **Legal reference (official Chinese):** 未有。
- **ZH source status:** ${item.status}
${extra}`;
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
      zhSummary: options.zhSummary || "一個已寫明的事實。",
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
  };
  const keys = options.keys || ["alpha"];
  const items = keys.map((key) => ({ ...defs[key], ...(options.overrides?.[key] || {}) }));
  const scan = options.scan || "2026-11-20 08:59";
  const coverage = options.coverage || "2026年11月1日至2026年11月20日";
  const countLine = formatCountLine(items.map((item) => ({
    type: item.type,
    status: item.recordStatus || "official",
  })));
  const patternIds = options.patternIds === undefined ? items.map((item) => item.id) : options.patternIds;
  const extraRegister = options.extraRegister || "";
  const extraZh = options.extraZh || "";
  const register = `# Fixture

**Coverage:** 1 November 2026 to 20 November 2026. Last routine scan: ${scan} HKT.

Scope note alpha.

## Records

${items.map((item) => recordMarkdown(item, item.id.endsWith("alpha") ? extraRegister : "")).join("\n")}
`;
  const summaries = `# 測試

**資料截止時間：** ${scan} 香港時間

**涵蓋範圍：** ${coverage}

**紀錄數目：** ${countLine}

並於${scan.slice(0, 10)} 香港時間讀取核對。

## Records

${items.map((item) => summaryMarkdown(item, item.id.endsWith("alpha") ? extraZh : "")).join("\n")}
`;
  const presentation = {
    records: items.map((item) => ({
      id: item.id,
      titleEn: item.titleEn,
      sources: [{ title: "Fixture", site: "example.com", href: item.href }],
    })),
    patternGroups: [{ key: "other", label: "其他", ids: patternIds }],
    followThreads: [],
    noParticulars: [],
  };
  return {
    register,
    summaries,
    presentation: JSON.stringify(presentation, null, 2) + "\n",
  };
}

const publishedUpdate = `- **Update (2026-11-21 09:00 HKT):** A dated line.
`;
const publishedZhUpdate = `- **Update（2026-11-21 09:00 香港時間）：** 一則有日期的更新。
`;

function deposit(baseline, living) {
  return buildDeposit(baseline, living);
}

function assertAction(result, action) {
  if (result.action !== action) {
    throw new Error(`action ${result.action}，應為 ${action}\n${result.reason}\n${(result.notes || []).join("\n")}`);
  }
}

check("identical living snapshot is noop", () => {
  const base = toy();
  const result = deposit(base, base);
  assertAction(result, "noop");
});

function appendAfterFirstRecord(markdown, line) {
  const marker = markdown.search(/^## Records\s*$/m);
  if (marker < 0) throw new Error("沒有 ## Records");
  const head = markdown.slice(0, marker);
  const body = markdown.slice(marker);
  const firstAt = body.search(/^### /m);
  if (firstAt < 0) throw new Error("沒有紀錄");
  const nextRel = body.slice(firstAt + 1).search(/^### /m);
  const end = nextRel < 0 ? body.length : firstAt + 1 + nextRel;
  const record = body.slice(firstAt, end);
  const trimmed = record.replace(/\s+$/, "");
  const gap = record.slice(trimmed.length);
  return head + body.slice(0, firstAt) + trimmed + "\n" + line + gap + body.slice(end);
}

check("rerunning the deposited 106-record snapshot is noop", () => {
  const production = loadTexts(root);
  const assembled = assemble(production);
  if (assembled.errors.length) throw new Error(assembled.errors.join("\n"));
  if (assembled.records.length !== 106) throw new Error("record count " + assembled.records.length);
  const result = deposit(production, production);
  assertAction(result, "noop");
  if (result.classified?.kind !== "none") {
    throw new Error(JSON.stringify({ kind: result.classified?.kind, plan: result.decision }));
  }
});

check("later scan that only appends a dated update is append", () => {
  const baseline = loadTexts(root);
  const assembled = assemble(baseline);
  if (assembled.records.length !== 106) throw new Error("record count " + assembled.records.length);
  const living = {
    ...baseline,
    register: appendAfterFirstRecord(
      baseline.register,
      "- **Update (2098-12-31 23:59 HKT):** Fixture dated line, not an official fact.",
    ),
    summaries: appendAfterFirstRecord(
      baseline.summaries,
      "- **Update（2098-12-31 23:59 香港時間）：** 測試用日期更新，不是官方事實。",
    ),
  };
  const result = deposit(baseline, living);
  assertAction(result, "deposit");
  if (!result.texts.register.includes("Fixture dated line, not an official fact.")) {
    throw new Error("missing register append");
  }
  if (!result.texts.summaries.includes("測試用日期更新，不是官方事實。")) {
    throw new Error("missing zh append");
  }
  const statusLine = "- **ZH source status:** fetched（2026-12-29 09:04 香港時間）\n\n- **Update（2026-12-29 17:10 香港時間）：**";
  if (!result.texts.summaries.includes(statusLine)) {
    throw new Error("ZH source status blank line after the stamp was not kept");
  }
  const classified = classify(baseline, result.texts);
  if (classified.kind !== "append" || plan(classified) !== "publish") {
    throw new Error(JSON.stringify({ kind: classified.kind, plan: plan(classified), modified: classified.modified }));
  }
});

check("append-only dated update is deposited", () => {
  const baseline = toy({ extraRegister: publishedUpdate, extraZh: publishedZhUpdate });
  const living = toy({
    extraRegister: `${publishedUpdate}- **Update (2026-11-22 10:00 HKT):** A later dated line.\n`,
    extraZh: `${publishedZhUpdate}- **Update（2026-11-22 10:00 香港時間）：** 較後的一則。\n`,
    scan: "2026-11-22 10:00",
    status: "fetched（2026-11-22 香港時間）",
  });
  const result = deposit(baseline, living);
  assertAction(result, "deposit");
  if (!result.texts.register.includes("A later dated line.")) throw new Error("missing register append");
  if (!result.texts.summaries.includes("較後的一則。")) throw new Error("missing zh append");
  if (!result.texts.register.includes("A dated line.")) throw new Error("dropped published update");
  const classified = classify(baseline, result.texts);
  if (plan(classified) !== "publish" || classified.kind !== "append") {
    throw new Error(JSON.stringify({ kind: classified.kind, plan: plan(classified), modified: classified.modified }));
  }
});

check("rewritten published wording is not copied", () => {
  const baseline = toy();
  const living = toy({ summary: "A stated fact, rewritten by the living register." });
  const result = deposit(baseline, living);
  if (result.texts.register.includes("rewritten by the living register")) {
    throw new Error("living rewrite was deposited");
  }
  if (!result.texts.register.includes("A stated fact.")) throw new Error("published summary missing");
  if (result.action === "deposit") {
    const classified = classify(baseline, result.texts);
    if (classified.kind === "modify" || classified.kind === "mixed") throw new Error(classified.kind);
  }
});

check("Pui O style rewrite keeps published historical text", () => {
  const production = loadTexts(root);
  const living = {
    ...production,
    register: production.register.replace(
      "causing a short circuit and explosions.",
      "causing a short circuit and a minor explosion.",
    ),
  };
  if (living.register === production.register) throw new Error("fixture did not rewrite Pui O");
  const result = deposit(production, living);
  if (result.texts.register.includes("causing a short circuit and a minor explosion.")) {
    throw new Error("Pui O rewrite was deposited");
  }
  if (!result.texts.register.includes("causing a short circuit and explosions.")) {
    throw new Error("published Pui O wording missing");
  }
  const classified = classify(production, result.texts);
  if (classified.kind === "modify" || classified.kind === "mixed" || classified.kind === "invalid") {
    throw new Error(classified.kind + " " + classified.errors.join());
  }
});

check("dropped published dated update is kept", () => {
  const baseline = toy({ extraRegister: publishedUpdate, extraZh: publishedZhUpdate });
  const living = toy();
  const result = deposit(baseline, living);
  if (!result.texts.register.includes("A dated line.")) throw new Error("register update dropped");
  if (!result.texts.summaries.includes("一則有日期的更新。")) throw new Error("zh update dropped");
  if (result.action === "deposit") throw new Error("dropping updates should not create a new deposit by itself");
});

check("reordered published update field is not treated as a rewrite deposit", () => {
  const baseline = toy({ extraRegister: publishedUpdate, extraZh: publishedZhUpdate });
  const living = toy({
    extraRegister: "",
    extraZh: "",
  });
  living.register = living.register.replace(
    "- **Status:** official\n",
    `${publishedUpdate}- **Status:** official\n`,
  );
  living.summaries = living.summaries.replace(
    "- **ZH source status:** fetched（2026-11-20 香港時間）\n",
    `${publishedZhUpdate}- **ZH source status:** fetched（2026-11-20 香港時間）\n`,
  );
  const result = deposit(baseline, living);
  const publishedOrder = baseline.register.indexOf("- **Status:** official") < baseline.register.indexOf("A dated line.");
  const depositedOrder = result.texts.register.indexOf("- **Status:** official") < result.texts.register.indexOf("A dated line.");
  if (publishedOrder !== depositedOrder) throw new Error("published field order changed");
  if (!result.texts.register.includes("A dated line.")) throw new Error("update lost after reorder");
  const classified = classify(baseline, result.texts);
  if (classified.kind === "modify" || classified.kind === "mixed") throw new Error(classified.kind);
});

check("deleted published record is kept", () => {
  const baseline = toy({ keys: ["beta", "alpha"] });
  const living = toy({ keys: ["alpha"] });
  const result = deposit(baseline, living);
  const assembled = assemble(result.texts);
  if (!assembled.byId.has("2026-11-02-beta")) throw new Error("deleted record was dropped");
  if (assembled.records.length !== 2) throw new Error("record count " + assembled.records.length);
});

check("new record with one existing pattern group is deposited", () => {
  const baseline = toy({ keys: ["alpha"] });
  const living = toy({ keys: ["beta", "alpha"] });
  const result = deposit(baseline, living);
  assertAction(result, "deposit");
  const assembled = assemble(result.texts);
  if (assembled.errors.length) throw new Error(assembled.errors.join("\n"));
  if (!assembled.byId.has("2026-11-02-beta")) throw new Error("new id missing");
  const groups = assembled.presentation.patternGroups.filter((group) => group.ids.includes("2026-11-02-beta"));
  if (groups.length !== 1) throw new Error("pattern hits " + groups.length);
  const classified = classify(baseline, result.texts);
  if (classified.kind !== "add" || plan(classified) !== "publish") {
    throw new Error(JSON.stringify({ kind: classified.kind, plan: plan(classified), errors: classified.errors }));
  }
});

check("new record without a pattern group is not deposited", () => {
  const baseline = toy({ keys: ["alpha"] });
  const living = toy({ keys: ["beta", "alpha"], patternIds: ["2026-11-01-alpha"] });
  const result = deposit(baseline, living);
  const assembled = assemble(result.texts);
  if (assembled.byId.has("2026-11-02-beta")) throw new Error("ungrouped record was deposited");
  if (result.action === "deposit") {
    const classified = classify(baseline, result.texts);
    if (classified.kind === "invalid") throw new Error("deposited invalid snapshot");
  }
  if (!(result.skipped || []).some((item) => item.id === "2026-11-02-beta")) {
    throw new Error("ungrouped id was not skipped: " + JSON.stringify(result.skipped));
  }
});

check("lagging ZH summaries do not deposit an invalid snapshot", () => {
  const baseline = toy({ keys: ["alpha"] });
  const living = toy({ keys: ["beta", "alpha"] });
  living.summaries = toy({ keys: ["alpha"] }).summaries;
  const result = deposit(baseline, living);
  const assembled = assemble(result.texts);
  if (assembled.errors.length) throw new Error(assembled.errors.join("\n"));
  if (assembled.byId.has("2026-11-02-beta")) throw new Error("lagging ZH still added the new record");
  if (result.action === "deposit") {
    const classified = classify(baseline, result.texts);
    if (classified.kind === "invalid") throw new Error("invalid deposit");
  }
});

check("lagging presentation does not deposit an invalid snapshot", () => {
  const baseline = toy({ keys: ["alpha"] });
  const living = toy({ keys: ["beta", "alpha"] });
  living.presentation = toy({ keys: ["alpha"] }).presentation;
  const result = deposit(baseline, living);
  const assembled = assemble(result.texts);
  if (assembled.errors.length) throw new Error(assembled.errors.join("\n"));
  if (assembled.records.length !== 1) throw new Error("lagging presentation changed record count");
});

check("scan-time metadata from a newer living cutoff is deposited", () => {
  const baseline = toy();
  const living = toy({ scan: "2026-11-21 09:10", status: "fetched（2026-11-21 香港時間）" });
  const result = deposit(baseline, living);
  assertAction(result, "deposit");
  if (!result.texts.summaries.includes("2026-11-21 09:10")) throw new Error("cutoff not deposited");
  const classified = classify(baseline, result.texts);
  if (classified.kind !== "scan-time" || plan(classified) !== "publish") {
    throw new Error(JSON.stringify({ kind: classified.kind, plan: plan(classified) }));
  }
});

check("chooseBaseline keeps incoming/verified when it still has every published id", () => {
  const main = toy({ keys: ["alpha"] });
  const verified = toy({ keys: ["beta", "alpha"] });
  const chosen = chooseBaseline(main, verified);
  if (chosen.source !== "incoming/verified") throw new Error(chosen.source);
});

check("deposit workflow and docs name the living branch", () => {
  const workflow = fs.readFileSync(path.join(root, ".github/workflows/deposit.yml"), "utf8");
  const spec = fs.readFileSync(path.join(root, "API_SPEC.md"), "utf8");
  if (!workflow.includes("incoming/osh") || !workflow.includes("deposit-run.mjs --push")) {
    throw new Error("deposit workflow missing living branch or entrypoint");
  }
  if (!workflow.includes('cron: "20 1 * * *"') || !workflow.includes('cron: "20 9 * * *"')) {
    throw new Error("deposit schedule");
  }
  if (!spec.includes("incoming/osh") || !spec.includes("GitHub Actions 不能讀取")) {
    throw new Error("API_SPEC does not describe the living-store constraint");
  }
});

check("deposit --push is refused outside Actions", () => {
  const env = { ...process.env };
  delete env.GITHUB_ACTIONS;
  const blocked = spawnSync("node", ["scripts/deposit-run.mjs", "--push"], {
    cwd: root,
    encoding: "utf8",
    env,
  });
  if (blocked.status === 0) throw new Error("push was allowed outside Actions");
  if (!`${blocked.stderr || ""}`.includes("deposit-run --push 只在 GitHub Actions 執行。")) {
    throw new Error(blocked.stderr || blocked.stdout);
  }
});

check("local deposit runner writes only a safe snapshot", () => {
  const baselineDir = fs.mkdtempSync(path.join(os.tmpdir(), "deposit-base-"));
  const livingDir = fs.mkdtempSync(path.join(os.tmpdir(), "deposit-living-"));
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "deposit-out-"));
  const write = (dir, texts) => {
    fs.mkdirSync(path.join(dir, "sources"), { recursive: true });
    fs.writeFileSync(path.join(dir, "sources/REGISTER.md"), texts.register);
    fs.writeFileSync(path.join(dir, "sources/ZH_OFFICIAL_SUMMARIES.md"), texts.summaries);
    fs.writeFileSync(path.join(dir, "sources/presentation.json"), texts.presentation);
  };
  write(baselineDir, toy());
  write(livingDir, toy({ summary: "A stated fact, rewritten by the living register." }));
  const ran = spawnSync(
    "node",
    ["scripts/deposit-run.mjs", "--baseline-dir", baselineDir, "--living-dir", livingDir, "--out-dir", outDir],
    { cwd: root, encoding: "utf8" },
  );
  if (ran.status !== 0) throw new Error(ran.stdout + ran.stderr);
  if (fs.existsSync(path.join(outDir, "sources/REGISTER.md"))) {
    const written = fs.readFileSync(path.join(outDir, "sources/REGISTER.md"), "utf8");
    if (written.includes("rewritten by the living register")) throw new Error("runner wrote a rewrite");
  }
  fs.rmSync(baselineDir, { recursive: true, force: true });
  fs.rmSync(livingDir, { recursive: true, force: true });
  fs.rmSync(outDir, { recursive: true, force: true });
});

for (const [file, hash] of hashes) {
  const next = crypto.createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex");
  if (next !== hash) failures.push("測試改動了正式檔案：" + file);
}

if (failures.length) {
  console.error(failures.join("\n\n"));
  process.exit(1);
}
console.log("存放防護通過：不改寫已刊出正文、不丟日期更新、不刪紀錄、新紀錄要有既有形態，落後的中文或 presentation 不會寫成無效快照。");
