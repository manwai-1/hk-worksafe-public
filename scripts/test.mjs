import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assemble, formatCountLine } from "./lib/register-sources.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");

function chunksOf(markdown) {
  const body = markdown.split(/^## Records\s*$/m)[1];
  return body.split(/^### /m).filter((chunk) => chunk.trim());
}

const data = JSON.parse(read("src/data/register.json"));
const zhChunks = chunksOf(read("sources/ZH_OFFICIAL_SUMMARIES.md"));
const regChunks = chunksOf(read("sources/REGISTER.md"));
const failures = [];
const fail = (message) => failures.push(message);

if (data.records.length !== zhChunks.length || zhChunks.length !== regChunks.length) {
  fail(`來源分段與建置筆數不符：建置 ${data.records.length}、中文 ${zhChunks.length}、登記冊 ${regChunks.length}`);
}
const assembled = assemble({
  register: read("sources/REGISTER.md"),
  summaries: read("sources/ZH_OFFICIAL_SUMMARIES.md"),
  presentation: read("sources/presentation.json"),
});
if (assembled.errors.length) fail(assembled.errors.join("\n"));
if (assembled.records.length !== data.records.length) fail("分類器筆數與建置不符");

const knownTypes = ["incident", "prosecution", "alert", "guidance", "ordinance/regulation", "code of practice"];
const typeCounts = {};
let notes = 0;
const ids = new Set();
for (let index = 0; index < data.records.length; index += 1) {
  const record = data.records[index];
  if (ids.has(record.id)) fail("重複 id " + record.id);
  ids.add(record.id);
  typeCounts[record.type] = (typeCounts[record.type] || 0) + 1;
  const zh = zhChunks[index];
  const reg = regChunks[index];
  if (!zh.includes(record.summaryZh)) fail("中文摘要不在對應段落：" + record.id);
  if (!zh.includes(record.legalZh)) fail("中文法例編號不在對應段落：" + record.id);
  if (!zh.includes(record.titleZh)) fail("中文標題不在對應段落：" + record.id);
  if (record.sourceNote) {
    notes += 1;
    if (!zh.includes(record.sourceNote)) fail("來源說明不在對應段落：" + record.id);
  }
  for (const line of record.updatesZh) {
    if (!zh.includes(line.key) || !zh.includes(line.value)) fail("中文更新不在對應段落：" + record.id);
  }
  if (!reg.startsWith(record.datetime)) fail("日期不是登記冊標題：" + record.id);
  if (!reg.includes(record.titleEn) || !reg.includes(record.titleZh)) fail("標題不在登記冊：" + record.id);
  if (!reg.includes(record.summaryEn)) fail("英文摘要不在登記冊：" + record.id);
  if (!reg.includes(record.legalEn)) fail("英文法例編號不在登記冊：" + record.id);
  if (!reg.includes(record.officialSource)) fail("官方來源不在登記冊：" + record.id);
  for (const line of record.updatesEn) {
    if (!reg.includes(line.value)) fail("英文更新不在登記冊：" + record.id);
  }
  for (const source of record.sources) {
    if (!reg.includes(source.href) && !zh.includes(source.href)) fail("來源網址未見於原文：" + record.id + " " + source.href);
  }
}

for (const type of Object.keys(typeCounts)) {
  if (!knownTypes.includes(type)) fail("未知類型 " + type);
}
const typeTotal = Object.values(typeCounts).reduce((sum, count) => sum + count, 0);
if (typeTotal !== data.records.length) fail("類型合計與紀錄數目不符");

const patternLabels = ["高處墮下／棚架", "起重或機械", "車輛或倒車", "觸電", "物體倒塌或擊中", "火災", "其他"];
if (data.patternGroups.map((group) => group.label).join("|") !== patternLabels.join("|")) {
  fail("形態標籤或次序被改：" + data.patternGroups.map((group) => group.label).join("|"));
}
const grouped = new Set();
for (const group of data.patternGroups) {
  for (const id of group.ids) {
    if (grouped.has(id)) fail("形態重複 " + id);
    grouped.add(id);
    if (!ids.has(id)) fail("形態有未知紀錄 " + id);
  }
}
if (grouped.size !== data.records.length) fail("形態未覆蓋全部紀錄：" + grouped.size);
const monthName = {
  january: "01", february: "02", march: "03", april: "04", may: "05", june: "06",
  july: "07", august: "08", september: "09", october: "10", november: "11", december: "12",
};
function periodOf(datetime) {
  const iso = datetime.match(/^(\d{4})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}`;
  const named = datetime.match(/^(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})/i);
  if (!named) return null;
  return `${named[2]}-${monthName[named[1].toLowerCase()]}`;
}
const monthCounts = {};
const officialChartCounts = { incident: 0, prosecution: 0, alert: 0 };
for (const record of data.records) {
  if (!["incident", "prosecution", "alert"].includes(record.type)) continue;
  if (record.status !== "official" && record.status !== "updated") continue;
  officialChartCounts[record.type] += 1;
  const key = periodOf(record.datetime);
  if (!key) fail("圖表月份無法歸入：" + record.id + " " + record.datetime);
  else {
    if (!monthCounts[key]) monthCounts[key] = { incident: 0, prosecution: 0, alert: 0 };
    monthCounts[key][record.type] += 1;
  }
}

const periodSource = read("src/lib/period.ts");
const chartsSource = read("src/components/Charts.tsx");
const registerSource = read("src/components/RegisterLayer.tsx");
const appSource = read("src/App.tsx");
const followSource = read("src/components/FollowLayer.tsx");

const { chartMonthForRecord, chartMonthsFromRecords, isChartMonth } = await import("../src/lib/chart-months.mjs");
const chartMonths = chartMonthsFromRecords(data.records);
const sums = { incident: 0, prosecution: 0, alert: 0 };
for (const [key, counts] of Object.entries(monthCounts)) {
  if (!chartMonths.includes(key)) fail("圖表缺少月份 " + key);
  sums.incident += counts.incident;
  sums.prosecution += counts.prosecution;
  sums.alert += counts.alert;
}
if (sums.incident !== officialChartCounts.incident || sums.prosecution !== officialChartCounts.prosecution || sums.alert !== officialChartCounts.alert) {
  fail("月份合計與官方類型數目不符 " + JSON.stringify(sums) + " !== " + JSON.stringify(officialChartCounts));
}
if (chartMonths.join(",") !== [...chartMonths].sort().join(",")) fail("趨勢圖月份不是由早到晚：" + chartMonths.join(","));
if (chartMonths[0] !== "2025-11") fail("趨勢圖起始月份不是 2025-11：" + chartMonths[0]);
for (let index = 1; index < chartMonths.length; index += 1) {
  const prev = chartMonths[index - 1];
  const year = Number(prev.slice(0, 4));
  const month = Number(prev.slice(5, 7));
  const expected = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
  if (chartMonths[index] !== expected) fail(`趨勢圖月份不連續：${prev} 之後是 ${chartMonths[index]}`);
}
const lastMonth = chartMonths[chartMonths.length - 1];
const nextYear = Number(lastMonth.slice(0, 4)) + (lastMonth.endsWith("-12") ? 1 : 0);
const nextMonth = lastMonth.endsWith("-12") ? "01" : String(Number(lastMonth.slice(5, 7)) + 1).padStart(2, "0");
const nextKey = `${nextYear}-${nextMonth}`;
const extendedMonths = chartMonthsFromRecords([...data.records, { datetime: `${nextKey}-15 (HKT)` }]);
if (extendedMonths[extendedMonths.length - 1] !== nextKey || !extendedMonths.includes(lastMonth) || !extendedMonths.includes("2026-12")) {
  fail("加入下一個月份後趨勢圖月份未延伸：" + extendedMonths.join(","));
}
const january2027Months = chartMonthsFromRecords([...data.records, { datetime: "2027-01-15 (HKT)" }]);
if (!january2027Months.includes("2027-01") || !january2027Months.includes("2026-12")) {
  fail("加入 2027-01 後趨勢圖月份未包含該月：" + january2027Months.join(","));
}
for (const bad of ["9999-12", "9998-12", "0001-01", "0000-01", "2101-01", "1999-12"]) {
  if (isChartMonth(bad)) fail("超出範圍的圖表月份被接受：" + bad);
}
for (const bad of ["9999-12-01 (HKT)", "9998-12-01 (HKT)", "0001-01-01 (HKT)", "0000-01-01 (HKT)"]) {
  if (chartMonthForRecord({ datetime: bad }) !== null) fail("超出範圍的紀錄月份未被拒絕：" + bad);
  const guarded = chartMonthsFromRecords([...data.records, { datetime: bad }]);
  if (guarded.join(",") !== chartMonths.join(",")) fail("超出範圍的紀錄改變了圖表月份：" + bad);
  if (guarded.length > 1200) fail("圖表月份超過上限：" + guarded.length);
}
if (!isChartMonth("2027-01") || !isChartMonth("2026-12") || !isChartMonth("2000-01") || !isChartMonth("2100-12")) {
  fail("有效圖表月份被拒絕");
}
if (chartsSource.includes(".reverse(") || chartsSource.includes("TABLE_MONTHS")) fail("趨勢圖反轉了月份陣列");
if (!chartsSource.includes("chartMonths.map") || !chartsSource.includes("chartMonthsFromRecords")) fail("趨勢圖未按時間順序繪製");
if (periodSource.includes("export const CHART_MONTHS") || chartsSource.includes("CHART_MONTHS")) {
  fail("趨勢圖月份仍寫死在 CHART_MONTHS");
}
const categoryOrder = [...chartsSource.matchAll(/\.sort\(\(a, b\) => b\.value - a\.value\)/g)];
if (categoryOrder.length !== 1) fail("類別圖未按筆數由大至小排列");

const filterBlock = periodSource.slice(
  periodSource.indexOf("export const MONTH_FILTER_OPTIONS"),
  periodSource.indexOf("export function recordPeriod"),
);
const filterValues = [...filterBlock.matchAll(/value: "(\d{2})"/g)].map((match) => match[1]);
const filterLabels = [...filterBlock.matchAll(/label: "(\d+)"/g)].map((match) => match[1]);
const expectedValues = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"];
const expectedLabels = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];
if (filterValues.join(",") !== expectedValues.join(",")) fail("月份選單值不是 01 至 12：" + filterValues.join(","));
if (filterLabels.join(",") !== expectedLabels.join(",")) fail("月份選單標籤不是 1 至 12：" + filterLabels.join(","));
if (registerSource.includes("Object.entries") || registerSource.includes("Object.keys") || registerSource.includes("MONTH_LABELS")) {
  fail("月份選單仍依物件鍵列舉");
}
if (!registerSource.includes("MONTH_FILTER_OPTIONS.map") || !registerSource.includes(">全部月份<")) {
  fail("月份選單未以全部月份開頭並使用固定清單");
}
const zhHead = read("sources/ZH_OFFICIAL_SUMMARIES.md").split(/^## Records\s*$/m)[0];
const cutoffLine = (zhHead.match(/^\*\*資料截止時間：\*\*\s*(.*)$/m) || [])[1]?.trim();
const coverageLine = (zhHead.match(/^\*\*涵蓋範圍：\*\*\s*(.*)$/m) || [])[1]?.trim();
const countLine = (zhHead.match(/^\*\*紀錄數目：\*\*\s*(.*)$/m) || [])[1]?.trim();
let nOfficial = 0;
let nReported = 0;
const officialCounts = {};
for (const record of data.records) {
  if (record.status === "official" || record.status === "updated") {
    nOfficial += 1;
    officialCounts[record.type] = (officialCounts[record.type] || 0) + 1;
  } else if (record.status === "reported") {
    nReported += 1;
  } else {
    fail("未知狀態，不計入官方：" + record.id + " " + record.status);
  }
}
if (nOfficial + nReported !== data.records.length) fail("官方與已報道合計與紀錄不符");
const headerLine = `資料截止：${cutoffLine} · 收錄 ${data.records.length} 筆（官方 ${nOfficial} 筆、已報道 ${nReported} 筆）`;
const contentSource = read("src/content.ts");
if (!contentSource.includes(headerLine) || !appSource.includes("HEADER_LINE")) {
  fail("頁首截止列缺失");
}
if (!headerLine.includes("\u00b7")) fail("頁首截止列缺少間隔號");
if (countLine !== formatCountLine(assembled.records)) fail("紀錄數目行不是規範句：" + countLine);
const calloutLabels = [
  ["incident", "意外"],
  ["prosecution", "檢控"],
  ["alert", "職安警示"],
  ["guidance", "指引"],
  ["ordinance/regulation", "法例／規例"],
  ["code of practice", "工作守則"],
];
const calloutSentence = contentSource.match(/本冊共 (\d+) 筆紀錄，其中官方 (\d+) 筆、已報道 (\d+) 筆。官方紀錄狀態為 official（官方）或 updated（已更新）。已報道紀錄狀態為 reported（已報道），來源為已載明、註有日期的新聞，並非官方公報。([^。]*)。/);
if (!calloutSentence) fail("CALLOUT 筆數句缺失");
if (Number(calloutSentence[1]) !== nOfficial + nReported || Number(calloutSentence[2]) !== nOfficial || Number(calloutSentence[3]) !== nReported) {
  fail(`CALLOUT 筆數 ${calloutSentence && calloutSentence.slice(1, 4).join("/")} 與官方 ${nOfficial}、已報道 ${nReported} 不符`);
}
const headerCount = headerLine.match(/收錄 (\d+) 筆/);
if (!headerCount || headerCount[1] !== calloutSentence[1]) {
  fail(`HEADER_LINE 收錄 ${headerCount ? headerCount[1] : "缺"} 筆，CALLOUT 共 ${calloutSentence[1]} 筆`);
}
const expectedCallout = calloutLabels
  .filter(([type]) => officialCounts[type])
  .map(([type, label]) => `${label} ${officialCounts[type]}`)
  .join("、");
if (calloutSentence[4] !== expectedCallout) {
  fail("CALLOUT 類型筆數與官方紀錄不符：" + calloutSentence[4] + " !== " + expectedCallout);
}
if (!cutoffLine || !read("src/content.ts").includes(`涵蓋範圍：${coverageLine}`)) fail("免責截止涵蓋範圍缺失");
if (!appSource.includes(">說明<") || !appSource.includes("免責說明")) fail("說明或免責說明缺失");
if (!appSource.includes("關注與跟進") || !appSource.includes("按類別查看") || !appSource.includes("完整登記冊")) fail("層級分頁缺失");
if (appSource.includes("形態歸類") || followSource.includes("形態歸類")) fail("仍使用舊層級名稱");
if (!followSource.includes("近期關注") || !followSource.includes("其後發展") || !followSource.includes("致命意外")) fail("關注層分段缺失");
if (!followSource.includes("已有安全提示") || !followSource.includes("尚無職安警示")) fail("關注標示缺失");
if (!registerSource.includes("全部 {total} 筆紀錄（官方 {nOfficial} 筆、已報道 {nReported} 筆）")) {
  fail("登記冊總數仍寫死或未列官方／已報道");
}
if (registerSource.includes("筆官方紀錄，最新者在前")) fail("登記冊說明仍稱全部為官方紀錄");
if (!registerSource.includes("顯示英文原文") || !registerSource.includes("const PAGE_SIZE = 15")) {
  fail("登記冊英文開關或分頁缺失");
}
if (!registerSource.includes('aria-expanded={open}')) fail("詳情開關缺少 aria-expanded");
if (!registerSource.includes('open ? "收起詳情" : "查看詳情 ›"')) fail("詳情開關未同時標明收起與查看");
if (registerSource.includes("查看詳情 ›") && !registerSource.includes("收起詳情")) fail("展開後仍只標查看詳情");
if (!followSource.includes("搜尋近期關注的標題或地點") || !followSource.includes("搜尋跟進發展的標題或地點")) {
  fail("近期與跟進搜尋標籤未分開");
}
if (followSource.includes("關鍵字搜尋")) fail("仍使用相同的關鍵字搜尋標籤");
if (!followSource.includes('placeholder="地區、工程類型或事件描述"')) fail("近期或跟進的提示文字被改掉");
if (!registerSource.includes("搜尋標題、摘要、法例編號或來源") || !registerSource.includes('placeholder="例如：沙田、第59章、宏福苑"')) {
  fail("完整登記冊搜尋標籤或提示文字被改掉");
}
const chartsSourceForCue = read("src/components/Charts.tsx");
if (!chartsSourceForCue.includes("左右滑動查看其他月份") || !chartsSourceForCue.includes('aria-labelledby="month-chart-heading"')) {
  fail("按月分布缺少滑動提示或無障礙名稱");
}
if (appSource.includes("CALLOUT")) fail("未使用的 CALLOUT 被渲染");
for (const heading of ["資料截止", "本冊數目", "各層範圍", "收錄經過", "職安警示與安全提示", "法例、規例、工作守則及指引", "職業安全健康局", "香港法例與政府憲報", "紀錄編列", "來源網址"]) {
  if (!appSource.includes(heading)) fail("免責說明缺少分組標題：" + heading);
}
if (!appSource.includes("SCOPE_PARAGRAPHS.map") || !appSource.includes("RECORD_RULE") || !appSource.includes("LAYER_NOTE") || !appSource.includes("CHART_CAPTION") || !appSource.includes("{CUTOFF}")) {
  fail("免責說明原文沒有整段保留");
}
const css = read("src/styles.css");
const widths = [...css.matchAll(/max-width:\s*(\d+)px/g)].map((match) => match[1]);
if (widths.join(",") !== "860") fail("斷點不是既有的 860：" + widths.join(","));
if (/position:\s*fixed/.test(css)) fail("回到頂部仍用固定定位，或新增了固定定位");
if (!css.includes(".to-top-slot") || !css.includes("min-height: 44px")) fail("回到頂部或窄屏按鈕尺寸缺失");

function recordsInMonth(month) {
  return data.records.filter((record) => periodOf(record.datetime).endsWith("-" + month));
}
const march = recordsInMonth("03");
const november = recordsInMonth("11");
const october = recordsInMonth("10");
if (march.length === 0 || november.length === 0 || october.length === 0) fail("月份篩選樣本為空");
if (march.some((record) => !periodOf(record.datetime).endsWith("-03"))) fail("三月篩選夾入其他月份");
if (!november.some((record) => periodOf(record.datetime).startsWith("2025-")) || !november.some((record) => periodOf(record.datetime).startsWith("2026-"))) {
  fail("十一月篩選未同時包含 2025 與 2026");
}
if (november.some((record) => periodOf(record.datetime).endsWith("-10"))) fail("十一月篩選夾入十月");
if (march.length + november.length + october.length !== new Set([...march, ...november, ...october].map((record) => record.id)).size) {
  fail("月份篩選樣本互相重疊");
}

const shatin = data.records.find((record) => record.id === "2026-11-05-shatin");
const tungchung = data.records.find((record) => record.id === "2026-10-07-tungchung");
const wangfuk = data.records.find((record) => record.id === "2025-11-26-highly-concerned-about-no-5-alarm-fire-at-wang-f");
if (!shatin?.updatesZh[0]?.value.includes("並未列出2026年10月或11月的職安警示")) fail("沙田中文更新缺句");
if (!tungchung?.updatesZh[0]?.value.includes("此為安全提示，並非職安警示")) fail("東涌中文更新缺句");
if (tungchung?.status !== "official") fail("東涌紀錄狀態應仍為 official");
if (!wangfuk?.updatesZh[0]?.value.includes("巡查了467個建築地盤")) fail("宏福苑中文更新缺句");
if (!shatin.updatesEn.length || !tungchung.updatesEn.length || !wangfuk.updatesEn.length) fail("三筆英文更新缺失");
const named = data.records.find((record) => record.id === "2026-09-09-wangfuk");
if (named?.sourceNote !== "官方中文公報未點名被告人，亦未報道判決。") fail("宏福苑檢控來源說明不符");

const ui = [
  "src/App.tsx",
  "src/content.ts",
  "src/components/Charts.tsx",
  "src/components/FollowLayer.tsx",
  "src/components/PatternLayer.tsx",
  "src/components/RegisterLayer.tsx",
  "src/lib/period.ts",
].map((name) => read(name)).join("\n");
const joined = JSON.stringify(data) + ui;
if (joined.includes("檨控") || joined.includes("此策") || ui.includes("已關連警示") || ui.includes("無相關警示") || ui.includes("條例／規則") || ui.includes("全部 official")) {
  fail("出現禁用字句");
}
for (const phrase of ["此冊不是政府刊物", "來源說明", "Legal reference（英文原文）", "（英文原文）", "已有安全提示（並非職安警示）", "不是政府官方統計", "2026-12-01 09:06 香港時間"]) {
  if (!joined.includes(phrase)) fail("缺少字句：" + phrase);
}
if (!contentSource.includes("最近一次例行掃描截止於 2026-12-01 09:06 香港時間")) fail("範圍段例行掃描日期未更新");
if (!contentSource.includes("至 2026-12-01 09:06 香港時間，官方 2026 年職安警示")) fail("範圍段職安警示查核日期未更新");
if (contentSource.includes("2026-11-20 08:59")) fail("範圍段仍留有舊的例行掃描時間");
if (!contentSource.includes("2026-11-19 16:51") || !contentSource.includes("2026-11-19 17:20")) fail("初次掃描或補錄截止時間被改寫");
const { dateShort, dateFragments } = await import("../src/lib/period.ts");
const { linkSegments } = await import("../src/lib/links.ts");
const shortCases = [
  ["September 2026 (month only, as stated on the official alert)", "2026年9月（僅註明月份）"],
  ["2026-11-05, morning (HKT)", "2026-11-05 上午"],
  ["2026-10-07, afternoon (HKT)", "2026-10-07 下午"],
  ["2026-11-11 (HKT; time of day not stated)", "2026-11-11（時間未註明）"],
  ["2026-07-31, 09:00 HKT (issued time stated on the press release)", "2026-07-31 09:00"],
  ["2026-05-22 (HKT; Gazette date as stated on later official pages; no same-day Government press release was found)", "2026-05-22（憲報日期）"],
  ["2026-08-27 (announced); enhancement effective 2026-08-28 (HKT; time of day not stated)", "2026-08-27（公布）；2026-08-28 起生效（時間未註明）"],
];
for (const [input, expected] of shortCases) {
  if (dateShort(input) !== expected) fail(`短日期 ${input} => ${dateShort(input)}，應為 ${expected}`);
  const parts = dateFragments(expected);
  if (parts.map((part) => part.text).join("") !== expected) fail("日期拆段改變了展示字：" + expected);
}
for (const record of data.records) {
  const short = dateShort(record.datetime);
  const parts = dateFragments(short);
  if (parts.map((part) => part.text).join("") !== short) fail("日期拆段改變了紀錄：" + record.id);
}
const undated = dateFragments("2026-11-11（時間未註明）");
if (undated[0]?.text !== "2026-11-11" || undated[0]?.kind !== "token" || undated[1]?.text !== "（時間未註明）") {
  fail("時間未註明的日期token被拆散");
}
const morning = dateFragments("2026-11-05 上午");
if (morning.length !== 1 || morning[0].text !== "2026-11-05 上午" || morning[0].kind !== "token") fail("上午日期被拆開");
function hrefsIn(text) {
  return linkSegments(text).filter((segment) => segment.kind === "link").map((segment) => segment.href);
}
const wrapped = "見（https://example.com/a.htm）。下一句不應被吃掉";
const wrappedHrefs = hrefsIn(wrapped);
if (wrappedHrefs.length !== 1 || wrappedHrefs[0] !== "https://example.com/a.htm") fail("全形括號後的句子被併入網址：" + wrappedHrefs.join("|"));
if (linkSegments(wrapped).map((segment) => segment.kind === "link" ? segment.href : segment.text).join("") !== wrapped) {
  fail("連結拆段改變了原文");
}
const shatinRecord = data.records.find((record) => record.id === "2026-11-05-shatin");
const tungchungRecord = data.records.find((record) => record.id === "2026-10-07-tungchung");
const shatinHrefs = hrefsIn(shatinRecord.updatesZh.map((line) => line.value).join("\n"));
const tungchungHrefs = hrefsIn(tungchungRecord.updatesZh.map((line) => line.value).join("\n"));
if (!shatinHrefs.includes("https://www.labour.gov.hk/tc/news/work_safety_alert_2026.htm")) fail("沙田中文更新沒有正確職安警示連結");
if (!tungchungHrefs.includes("https://www.labour.gov.hk/tc/public/safety_hints_20261007.htm")) fail("東涌中文更新沒有正確安全提示連結");
for (const href of [...shatinHrefs, ...tungchungHrefs]) {
  if (/[（）]/.test(href) || /[\u4e00-\u9fff]/.test(href)) fail("更新連結吞了中文：" + href);
}
const intentional404 = "https://www.labour.gov.hk/eng/public/safety_hints_20261105.htm";
if (!shatinHrefs.includes(intentional404)) fail("沙田未能開啟的英文網址被改掉");
if (!JSON.stringify(shatinRecord).includes(intentional404)) fail("沙田原文不再引用未能開啟的英文網址");
const dotted = hrefsIn("見 https://example.com/a.htm。");
if (dotted.length !== 1 || dotted[0] !== "https://example.com/a.htm") fail("句號沒有從網址尾端裁掉");
if (!read("src/styles.css").includes("--muted: #637289;")) fail("muted 未改為 #637289");
if (!read("src/styles.css").includes("--accent: #3b82f6;")) fail("accent 被改掉");
if (!read("src/styles.css").includes("background: var(--accent-deep);")) fail("選中填色未改用 accent-deep");
if (!read("vite.config.ts").includes('base: "/hk-worksafe-public/"')) fail("Pages base path 不正確");
const workflow = read(".github/workflows/pages.yml");
if (!workflow.includes("actions/deploy-pages") || !workflow.includes("actions/upload-pages-artifact")) fail("Pages workflow 不完整");

const reportedUi = [
  read("src/components/ReportedMark.tsx"),
  read("src/lib/reported.ts"),
  registerSource,
  followSource,
  chartsSource,
  read("src/components/PatternLayer.tsx"),
  appSource,
  contentSource,
  css,
  read("index.html"),
].join("\n");
if (!reportedUi.includes("已報道（新聞報道，並非官方紀錄）")) fail("已報道徽章無障礙名稱缺失");
if (!reportedUi.includes("新聞報道，並非官方紀錄")) fail("已報道微文缺失");
if (!reportedUi.includes("此筆為新聞報道，不是勞工處或其他官方機構的公報")) fail("已報道提示缺失");
if (!reportedUi.includes("不適用（此筆為新聞報道，並無官方法例編號）")) fail("已報道法例編號句缺失");
if (!registerSource.includes("新聞來源") || !registerSource.includes("官方來源")) fail("來源標題未按紀錄狀態分開");
if (!registerSource.includes("本冊目前沒有已報道（新聞）紀錄。")) fail("登記冊已報道空狀態缺失");
if (!followSource.includes('id="reported-news"')) fail("已報道面板缺少 id");
if (!followSource.includes("沒有符合的已報道紀錄。")) fail("已報道搜尋空狀態缺失");
if (!followSource.includes("已報道而事實未述明死亡的紀錄不在此列。")) fail("致命意外說明未加句");
if (!followSource.includes("includeInFatalTable")) fail("致命意外未排除非致命已報道");
const reportedAt = followSource.indexOf('id="reported-news"');
const fatalAt = followSource.indexOf("致命意外");
const threadsAt = followSource.indexOf("其後發展");
if (!(threadsAt >= 0 && reportedAt > threadsAt && fatalAt > reportedAt)) fail("已報道面板次序不對");
if (!css.includes(".pill-reported") || !css.includes("border-left: 2px solid var(--warn)")) fail("已報道徽章樣式缺失");
if (!css.includes("#reported-news")) fail("已報道面板 scroll-margin 缺失");
if (!chartsSource.includes("只計官方紀錄，已報道新聞不列入。")) fail("圖表說明缺失");
if (!chartsSource.includes("isOfficialRecord") || !read("src/components/PatternLayer.tsx").includes("isOfficialRecord")) {
  fail("圖表或按類別查看未限官方紀錄");
}
if (!appSource.includes("本冊紀錄") || appSource.includes("總紀錄")) fail("KPI 標籤未改");
if (!appSource.includes("官方 {nOfficial} 筆 · 已報道 {nReported} 筆")) fail("KPI 未列官方與已報道");
if (!appSource.includes("reportedScanSentence")) fail("收錄經過未按已報道筆數附加");
if (contentSource.includes("紀錄按官方來源編列，並非勞工處或香港特區政府刊物。")) fail("紀錄編列或 CALLOUT 仍稱整冊只按官方來源");
if (!contentSource.includes("此冊是資料匯編")) fail("CALLOUT 缺少此冊是資料匯編標記");
if (!contentSource.includes("已報道紀錄的摘要只可取自該筆快照已載明的新聞來源")) fail("CALLOUT 尾段仍把摘要限於官方來源");
if (!contentSource.includes("加注日期的更新行") || contentSource.includes("加註")) fail("加注被改掉");
if (contentSource.includes("本冊亦收錄已報道")) fail("收錄經過在沒有已報道紀錄時寫入了新句");
if (!contentSource.includes('reported: "已報道"') || contentSource.includes('reported: "報道"')) fail("狀態標籤仍為報道");
if (!contentSource.includes('label: "已報道"')) fail("篩選標籤仍為報道");
if (read("index.html").includes("2026年11月20日") || read("index.html").includes("官方紀錄資料匯編")) fail("meta 仍是舊的官方匯編截止");

const {
  headerLineFor,
  metaDescriptionFromHeader,
  reportedScanSentence,
  includeInFatalTable,
  legalZhForDisplay,
  splitCounts,
  REPORTED_LEGAL_ABSENT,
} = await import("../src/lib/reported.ts");
const contentModule = await import("../src/content.ts");
const split = splitCounts(data.records);
if (split.nOfficial !== nOfficial || split.nReported !== nReported || split.total !== data.records.length) fail("筆數拆分不符");
if (headerLineFor(contentModule.HEADER_LINE, split.nOfficial, split.nReported) !== contentModule.HEADER_LINE) {
  fail("頁首組句與 HEADER_LINE 不一致");
}
const fixtureHeader = "資料截止：2026-12-03 17:08 香港時間 · 收錄 1 筆（官方 1 筆、已報道 0 筆）";
if (headerLineFor(fixtureHeader, 87, 1) !== "資料截止：2026-12-03 17:08 香港時間 · 收錄 88 筆（官方 87 筆、已報道 1 筆）") {
  fail("頁首組句未跟上已報道筆數：" + headerLineFor(fixtureHeader, 87, 1));
}
const meta = metaDescriptionFromHeader(contentModule.HEADER_LINE);
if (!meta || meta.includes("2026年11月20日") || !read("index.html").includes(meta)) {
  fail("meta description 未跟上頁首截止：" + meta);
}
const fixtureMeta = metaDescriptionFromHeader(fixtureHeader);
if (fixtureMeta !== "獨立編列的香港職業安全及健康紀錄資料匯編，含官方紀錄及已報道新聞。資料截止：2026年12月3日 17:08（香港時間）。此冊不是政府刊物，亦不是法律意見。") {
  fail("meta 截止形式不對：" + fixtureMeta);
}
if (reportedScanSentence(contentModule.CUTOFF, 0) !== "") fail("沒有已報道時仍附加收錄句");
const cutoffHead = contentModule.CUTOFF.match(/^資料截止：(.+?)（/)?.[1] || "";
const scanSentence = reportedScanSentence(contentModule.CUTOFF, split.nReported);
const expectedScan = split.nReported > 0
  ? `${cutoffHead} 起，本冊亦收錄已報道（新聞）紀錄；該等紀錄不是官方公報，來源以當筆已載明、註有日期的新聞連結為準。`
  : "";
if (scanSentence !== expectedScan) fail("收錄經過新句不對：" + scanSentence);
const fixtureCutoff = "資料截止：2026-12-03 17:08 香港時間（最近一次例行掃描）。涵蓋範圍：2025年11月19日至2026年12月1日。";
const fixtureScan = reportedScanSentence(fixtureCutoff, 1);
if (fixtureScan !== "2026-12-03 17:08 香港時間 起，本冊亦收錄已報道（新聞）紀錄；該等紀錄不是官方公報，來源以當筆已載明、註有日期的新聞連結為準。") {
  fail("收錄經過新句不對：" + fixtureScan);
}
for (const record of data.records) {
  if (record.status === "reported") continue;
  if (record.type === "incident" && !includeInFatalTable(record)) fail("官方意外被排除出致命意外：" + record.id);
  if (record.type !== "incident" && includeInFatalTable(record)) fail("非意外被列入致命意外：" + record.id);
}
const wahFu = data.records.find((record) => record.id === "2026-12-01-wahfu-swp-injury");
if (!wahFu || wahFu.status !== "reported" || wahFu.type !== "incident") fail("華富邨已報道紀錄缺失");
if (includeInFatalTable(wahFu)) fail("華富邨已報道被列入致命意外");
const nonFatal = {
  type: "incident",
  status: "reported",
  titleZh: "預覽夾具",
  titleEn: "fixture",
  summaryZh: "工人受傷並送院，並非致命，沒有死亡。",
  summaryEn: "A worker was injured and sent to hospital. This is not a fatality. No death was stated.",
  sourceNote: "未見勞工處新聞公報。",
};
if (includeInFatalTable(nonFatal)) fail("非致命已報道被列入致命意外");
if (!includeInFatalTable({ ...nonFatal, status: "official", summaryZh: "沒有死亡。" })) fail("官方意外因字面被排除");
if (!includeInFatalTable({ ...nonFatal, summaryZh: "一人死亡。", summaryEn: "One worker died.", titleZh: "已述明死亡" })) {
  fail("已述明死亡的已報道未被列入");
}
if (includeInFatalTable({ ...nonFatal, type: "prosecution", summaryZh: "一人死亡。", summaryEn: "One worker died." })) {
  fail("非意外已報道被列入致命意外");
}
if (legalZhForDisplay({ status: "reported", legalZh: "" }) !== REPORTED_LEGAL_ABSENT) fail("已報道無法例編號時未顯示不適用");
if (legalZhForDisplay({ status: "reported", legalZh: "官方中文來源未列明條次。" }) !== REPORTED_LEGAL_ABSENT) {
  fail("已報道沿用了官方法例缺項句");
}
if (legalZhForDisplay({ status: "official", legalZh: "官方中文來源未列明條次。" }) !== "官方中文來源未列明條次。") {
  fail("官方法例編號被改寫");
}
if (!legalZhForDisplay({ status: "reported", legalZh: "《工廠及工業經營條例》（第59章）。" }).includes("第59章")) {
  fail("已報道真實法例編號被蓋過");
}
if (contentModule.STATUS_LABEL.reported !== "已報道") fail("STATUS_LABEL 仍為報道");
if (read("src/fixtures/reported-preview.ts").includes("華富")) fail("測試夾具寫了華富邨");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`核對通過：${data.records.length} 筆、來源說明 ${notes} 則、類型與形態覆蓋、月份合計、三筆更新、免責聲明與 base path。`);
console.log(JSON.stringify(monthCounts));
