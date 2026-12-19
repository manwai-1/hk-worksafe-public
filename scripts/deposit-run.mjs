import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chartMonthsFrom, loadTexts, SNAPSHOT_FILES } from "./lib/register-sources.mjs";
import { buildDeposit, chooseBaseline, DEPOSIT_BRANCH, LIVING_BRANCH } from "./lib/deposit.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] || "" : "";
}

function run(command, args, options = {}) {
  return spawnSync(command, args, { cwd: repoRoot, encoding: "utf8", ...options });
}

function must(command, args) {
  const result = run(command, args);
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} 失敗\n${result.stderr || result.stdout || ""}`);
  }
  return result.stdout || "";
}

function chartMonths() {
  return chartMonthsFrom(fs.readFileSync(path.join(repoRoot, "src/lib/period.ts"), "utf8"));
}

function writeTexts(dir, texts) {
  fs.mkdirSync(path.join(dir, "sources"), { recursive: true });
  fs.writeFileSync(path.join(dir, "sources/REGISTER.md"), texts.register);
  fs.writeFileSync(path.join(dir, "sources/ZH_OFFICIAL_SUMMARIES.md"), texts.summaries);
  fs.writeFileSync(path.join(dir, "sources/presentation.json"), texts.presentation);
}

function readRemoteTexts(ref) {
  const texts = {};
  const names = {
    "sources/REGISTER.md": "register",
    "sources/ZH_OFFICIAL_SUMMARIES.md": "summaries",
    "sources/presentation.json": "presentation",
  };
  for (const [file, key] of Object.entries(names)) {
    const shown = run("git", ["show", `${ref}:${file}`]);
    if (shown.status !== 0) return null;
    texts[key] = shown.stdout;
  }
  return texts;
}

function fetchBranch(branch) {
  const remoteRef = `refs/remotes/origin/${branch}`;
  const fetched = run("git", ["fetch", "--depth=1", "origin", `+refs/heads/${branch}:${remoteRef}`]);
  if (fetched.status !== 0) return null;
  return remoteRef;
}

function report(result) {
  const lines = [
    `action: ${result.action}`,
    result.reason,
    `digest: ${result.digest}`,
    ...(result.skipped || []).map((item) => `skipped ${item.id}: ${item.reason}`),
    ...(result.notes || []).map((note) => `note: ${note}`),
  ];
  return lines.join("\n");
}

function dispatchSync() {
  must("gh", ["workflow", "run", "data-sync.yml", "--ref", "main", "-f", `snapshot_ref=${DEPOSIT_BRANCH}`]);
}

function main() {
  const baselineDir = arg("--baseline-dir");
  const livingDir = arg("--living-dir");
  const outDir = arg("--out-dir");
  if (baselineDir || livingDir || outDir) {
    if (!baselineDir || !livingDir) throw new Error("--baseline-dir 與 --living-dir 要一併使用");
    const result = buildDeposit(loadTexts(baselineDir), loadTexts(livingDir), { chartMonths: chartMonths() });
    if (outDir && result.action === "deposit") writeTexts(outDir, result.texts);
    console.log(JSON.stringify({
      action: result.action,
      reason: result.reason,
      digest: result.digest,
      skipped: result.skipped,
      notes: result.notes,
      kind: result.classified?.kind || "",
      plan: result.decision || "",
    }));
    process.exit(result.action === "refuse" ? 1 : 0);
  }

  const push = process.argv.includes("--push");
  if (push && process.env.GITHUB_ACTIONS !== "true") {
    console.error("deposit-run --push 只在 GitHub Actions 執行。");
    process.exit(1);
  }
  if (!push) {
    console.log("未加 --push，不讀取遠端 living 快照。");
    process.exit(0);
  }

  const eventName = process.env.GITHUB_EVENT_NAME || "";
  const livingRef = fetchBranch(LIVING_BRANCH);
  if (!livingRef) {
    if (eventName === "schedule" || eventName === "workflow_dispatch") {
      console.log("沒有 " + LIVING_BRANCH + "，結束。osh 尚未把已核對三檔寫入此分支。");
      process.exit(0);
    }
    throw new Error("找不到 living 分支 " + LIVING_BRANCH);
  }
  const living = readRemoteTexts(livingRef);
  if (!living) throw new Error(LIVING_BRANCH + " 缺少 sources 三檔");

  const mainRef = fetchBranch("main") || "HEAD";
  const mainTexts = readRemoteTexts(mainRef) || loadTexts(repoRoot);
  const verifiedRef = fetchBranch(DEPOSIT_BRANCH);
  const verifiedTexts = verifiedRef ? readRemoteTexts(verifiedRef) : null;
  const chosen = chooseBaseline(mainTexts, verifiedTexts);
  const result = buildDeposit(chosen.bundle.texts, living, { chartMonths: chartMonths() });
  console.log("基準：" + chosen.source);
  console.log(report(result));
  if (chosen.notes) for (const note of chosen.notes) console.log("note: " + note);

  if (result.action === "refuse") process.exit(1);
  if (result.action !== "deposit") process.exit(0);

  if (!verifiedRef) {
    must("git", ["fetch", "--depth=1", "origin", "+refs/heads/main:refs/remotes/origin/main"]);
    must("git", ["checkout", "-B", DEPOSIT_BRANCH, "refs/remotes/origin/main"]);
  } else {
    must("git", ["checkout", "-B", DEPOSIT_BRANCH, verifiedRef]);
  }
  writeTexts(repoRoot, result.texts);
  must("git", ["config", "user.name", "github-actions[bot]"]);
  must("git", ["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
  must("git", ["add", "--", ...SNAPSHOT_FILES]);
  const staged = must("git", ["diff", "--cached", "--name-only"]).trim();
  if (!staged) {
    console.log("三檔沒有變更。");
    process.exit(0);
  }
  must("git", ["commit", "-m", "deposit: safe snapshot from incoming/osh"]);
  must("git", ["push", "origin", `HEAD:refs/heads/${DEPOSIT_BRANCH}`]);
  dispatchSync();
  console.log("已存放至 " + DEPOSIT_BRANCH + "，並觸發資料同步。");
}

main();
