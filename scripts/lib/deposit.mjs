import {
  assemble,
  classify,
  formatCountLine,
  normalizeNewlines,
  parseRecords,
  plan,
  snapshotDigest,
} from "./register-sources.mjs";

export const LIVING_BRANCH = "incoming/osh";
export const DEPOSIT_BRANCH = "incoming/verified";

const ID_RE = /^[a-z0-9][a-z0-9-]*$/;

function finish(text) {
  const normalized = normalizeNewlines(text);
  return normalized.endsWith("\n") ? normalized : `${normalized}\n`;
}

function splitSnapshot(markdown) {
  const text = finish(markdown);
  const match = text.match(/^## Records\s*$/m);
  if (!match || match.index === undefined) {
    throw new Error("找不到 ## Records");
  }
  const preamble = text.slice(0, match.index);
  const header = match[0];
  const body = text.slice(match.index + header.length);
  const starts = [];
  const finder = /^### /gm;
  let found;
  while ((found = finder.exec(body))) starts.push(found.index);
  const lead = starts.length ? body.slice(0, starts[0]) : body;
  const chunks = starts.map((start, index) => body.slice(start, starts[index + 1] ?? body.length));
  return { preamble, header, lead, chunks };
}

function joinSnapshot(parts, chunks) {
  return finish(parts.preamble + parts.header + parts.lead + chunks.join(""));
}

function fieldBlocks(raw) {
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

function datedSuffix(before, after) {
  if (after === before || !after.startsWith(before)) return "";
  const extra = after.slice(before.length);
  if (!extra.startsWith("\n")) return "";
  const lines = extra.slice(1).split("\n");
  if (!lines.some((line) => line.trim() !== "")) return "";
  if (!lines.every((line) => line.trim() === "" || /\d{4}-\d{2}-\d{2}/.test(line))) return "";
  return extra;
}

function recordRaw(chunk) {
  const lines = normalizeNewlines(chunk).replace(/\s+$/, "").split("\n");
  return lines.slice(1).join("\n");
}

function replaceInChunk(chunk, before, after) {
  if (!chunk.includes(before)) throw new Error("找不到要保留的已刊出文字");
  return chunk.replace(before, after);
}

function livingBundles(texts) {
  const notes = [];
  let presentation;
  try {
    presentation = JSON.parse(normalizeNewlines(texts.presentation));
  } catch (error) {
    return { error: "living presentation.json 不是有效 JSON：" + error.message, notes, records: [] };
  }
  if (!presentation || !Array.isArray(presentation.records)) {
    return { error: "living presentation.records 不是陣列", notes, records: [] };
  }
  let registerChunks;
  let summaryChunks;
  try {
    registerChunks = splitSnapshot(texts.register).chunks;
    summaryChunks = splitSnapshot(texts.summaries).chunks;
  } catch (error) {
    return { error: "living 來源無法分段：" + error.message, notes, records: [] };
  }
  if (registerChunks.length !== summaryChunks.length || registerChunks.length !== presentation.records.length) {
    notes.push(
      `living 三檔筆數不一致：登記冊 ${registerChunks.length}、中文 ${summaryChunks.length}、presentation ${presentation.records.length}。只處理三者都齊的序位。`,
    );
  }
  const groups = Array.isArray(presentation.patternGroups) ? presentation.patternGroups : [];
  const patternHits = new Map();
  for (const group of groups) {
    if (!group || typeof group.key !== "string" || !Array.isArray(group.ids)) continue;
    for (const id of group.ids) {
      const hits = patternHits.get(id) || [];
      hits.push(group.key);
      patternHits.set(id, hits);
    }
  }
  const count = Math.min(registerChunks.length, summaryChunks.length, presentation.records.length);
  const records = [];
  const seen = new Set();
  for (let index = 0; index < count; index += 1) {
    const meta = presentation.records[index];
    const id = meta && typeof meta.id === "string" ? meta.id : "";
    if (!ID_RE.test(id) || seen.has(id)) {
      notes.push("living 序位 " + index + " 缺少可用 id，略過。");
      continue;
    }
    seen.add(id);
    records.push({
      id,
      index,
      meta,
      registerChunk: registerChunks[index],
      summaryChunk: summaryChunks[index],
      registerRaw: recordRaw(registerChunks[index]),
      summaryRaw: recordRaw(summaryChunks[index]),
      patternKeys: patternHits.get(id) || [],
    });
  }
  return {
    error: "",
    notes,
    records,
    byId: new Map(records.map((record) => [record.id, record])),
    presentation,
    registerChunks,
    summaryChunks,
  };
}

function baselineBundles(texts) {
  const assembled = assemble(texts);
  if (assembled.errors.length) {
    throw new Error("基準快照無效：\n" + assembled.errors.join("\n"));
  }
  const register = splitSnapshot(texts.register);
  const summaries = splitSnapshot(texts.summaries);
  if (register.chunks.length !== assembled.records.length || summaries.chunks.length !== assembled.records.length) {
    throw new Error("基準快照分段與組裝筆數不符");
  }
  return {
    texts: {
      register: finish(texts.register),
      summaries: finish(texts.summaries),
      presentation: finish(texts.presentation),
    },
    assembled,
    register,
    summaries,
    presentation: JSON.parse(normalizeNewlines(texts.presentation)),
  };
}

function appendLivingUpdates(baselineChunk, livingRaw, notes, id, side) {
  const baselineRaw = recordRaw(baselineChunk);
  const baselineBlocks = fieldBlocks(baselineRaw);
  const livingBlocks = fieldBlocks(livingRaw);
  const baselineByKey = new Map();
  for (const block of baselineBlocks) {
    if (!block.key.startsWith("Update")) continue;
    const list = baselineByKey.get(block.key) || [];
    list.push(block);
    baselineByKey.set(block.key, list);
  }
  let nextRaw = baselineRaw.replace(/\s+$/, "");
  let changed = false;
  for (const block of livingBlocks) {
    if (!block.key.startsWith("Update")) continue;
    const existing = baselineByKey.get(block.key) || [];
    if (!existing.length) {
      if (!isDatedUpdateKey(block.key)) {
        notes.push(`${id} ${side} 略過沒有日期的新更新欄 ${block.key}`);
        continue;
      }
      nextRaw = `${nextRaw}\n${block.text}`;
      changed = true;
      continue;
    }
    const published = existing[existing.length - 1];
    if (published.text === block.text) continue;
    const extra = datedSuffix(published.text, block.text);
    if (extra) {
      nextRaw = nextRaw.replace(published.text, published.text + extra);
      published.text += extra;
      changed = true;
      continue;
    }
    notes.push(`${id} ${side} 保留已刊出更新「${block.key}」，不採用 living 改寫。`);
  }
  for (const [key, blocks] of baselineByKey) {
    const livingHas = livingBlocks.some((block) => block.key === key);
    if (!livingHas) notes.push(`${id} ${side} 保留已刊出更新「${key}」，living 沒有這欄。`);
    for (const block of blocks) {
      if (!nextRaw.includes(block.text)) {
        throw new Error(`${id} 已刊出更新在合併後消失`);
      }
    }
  }
  if (!changed) return { chunk: baselineChunk, changed: false };
  const originalRaw = recordRaw(baselineChunk);
  return { chunk: replaceInChunk(baselineChunk, originalRaw.replace(/\s+$/, ""), nextRaw), changed: true };
}

function replaceZhStatus(chunk, livingRaw) {
  const livingBlock = (fieldBlocks(livingRaw).find((block) => block.key === "ZH source status") || {}).text || "";
  const livingStatus = livingBlock.split("\n")[0];
  if (!livingStatus) return chunk;
  const match = chunk.match(/^- \*\*ZH source status[:：]\*\*.*$/m);
  if (!match) return chunk;
  if (match[0] === livingStatus) return chunk;
  return chunk.replace(match[0], livingStatus);
}

function livingCutoffStamp(texts) {
  const head = normalizeNewlines(texts.summaries).split(/^## Records\s*$/m)[0] || "";
  return (head.match(/^\*\*資料截止時間：\*\*\s*(.*)$/m) || [])[1]?.trim() || "";
}

function stampKey(cutoff) {
  const match = String(cutoff).match(/(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/);
  return match ? match[1] : "";
}

function applyScanMetadata(registerText, summariesText, livingTexts, recordsForCount) {
  let register = normalizeNewlines(registerText);
  let summaries = normalizeNewlines(summariesText);
  const livingRegister = normalizeNewlines(livingTexts.register);
  const livingSummaries = normalizeNewlines(livingTexts.summaries);
  const livingCoverage = (livingRegister.match(/^\*\*Coverage:\*\*.*$/m) || [])[0];
  const livingCutoff = (livingSummaries.match(/^\*\*資料截止時間：\*\*.*$/m) || [])[0];
  const livingScope = (livingSummaries.match(/^\*\*涵蓋範圍：\*\*.*$/m) || [])[0];
  const livingRead = livingSummaries.match(/並於\d{4}-\d{2}-\d{2} 香港時間讀取核對/);
  if (livingCoverage) register = register.replace(/^\*\*Coverage:\*\*.*$/m, livingCoverage);
  if (livingCutoff) summaries = summaries.replace(/^\*\*資料截止時間：\*\*.*$/m, livingCutoff);
  if (livingScope) summaries = summaries.replace(/^\*\*涵蓋範圍：\*\*.*$/m, livingScope);
  if (livingRead) summaries = summaries.replace(/並於\d{4}-\d{2}-\d{2} 香港時間讀取核對/, livingRead[0]);
  const countLine = `**紀錄數目：** ${formatCountLine(recordsForCount)}`;
  summaries = summaries.replace(/^\*\*紀錄數目：\*\*.*$/m, countLine);
  return { register: finish(register), summaries: finish(summaries) };
}

function existingGroupKeys(presentation) {
  return new Set((presentation.patternGroups || []).map((group) => group.key));
}

function livingGroupForNewId(living, id, allowedKeys) {
  const hits = (living.presentation.patternGroups || []).filter(
    (group) => group && Array.isArray(group.ids) && group.ids.includes(id),
  );
  if (hits.length !== 1) return { error: `新紀錄 ${id} 沒有剛好一個形態歸類` };
  if (!allowedKeys.has(hits[0].key)) return { error: `新紀錄 ${id} 的形態 ${hits[0].key} 不是既有組別` };
  return { key: hits[0].key, livingIds: hits[0].ids };
}

function insertGroupId(groupIds, livingIds, id) {
  if (groupIds.includes(id)) return groupIds;
  const next = groupIds.slice();
  const livingIndex = livingIds.indexOf(id);
  for (let index = livingIndex + 1; index < livingIds.length; index += 1) {
    const successor = livingIds[index];
    const at = next.indexOf(successor);
    if (at >= 0) {
      next.splice(at, 0, id);
      return next;
    }
  }
  next.push(id);
  return next;
}

function newRecordReady(livingRecord, livingPresentation, baselinePresentation) {
  const title = (parseRecords(`## Records\n${livingRecord.registerChunk}`)[0]?.fields.Title || "").split(" / ")[0];
  if (!title || title !== livingRecord.meta.titleEn) {
    return "新紀錄英文標題與 presentation 不符：" + livingRecord.id;
  }
  if (!Array.isArray(livingRecord.meta.sources) || !livingRecord.meta.sources.length) {
    return "新紀錄缺少來源連結：" + livingRecord.id;
  }
  const group = livingGroupForNewId(
    { presentation: livingPresentation },
    livingRecord.id,
    existingGroupKeys(baselinePresentation),
  );
  if (group.error) return group.error;
  return "";
}

export function chooseBaseline(mainTexts, verifiedTexts) {
  const main = baselineBundles(mainTexts);
  if (!verifiedTexts) return { source: "main", bundle: main };
  try {
    const verified = baselineBundles(verifiedTexts);
    const missing = main.assembled.records.filter((record) => !verified.assembled.byId.has(record.id));
    if (missing.length) {
      return {
        source: "main",
        bundle: main,
        notes: ["incoming/verified 缺少已刊出紀錄，改以 main 為已刊出正文基準。"],
      };
    }
    return { source: "incoming/verified", bundle: verified };
  } catch (error) {
    return { source: "main", bundle: main, notes: [String(error.message || error)] };
  }
}

export function buildDeposit(baselineTexts, livingTexts, options = {}) {
  const notes = [];
  const skipped = [];
  const baseline = baselineBundles(baselineTexts);
  const living = livingBundles(livingTexts);
  if (living.error) {
    return {
      action: "refuse",
      reason: living.error,
      notes,
      skipped,
      texts: baseline.texts,
      digest: snapshotDigest(baseline.texts),
    };
  }
  notes.push(...living.notes);

  const baselineIds = baseline.assembled.records.map((record) => record.id);
  const baselineSet = new Set(baselineIds);
  for (const id of baselineIds) {
    if (!living.byId.has(id)) notes.push("living 沒有已刊出紀錄 " + id + "，保留已刊出正文。");
  }

  const nextRegister = baseline.register.chunks.slice();
  const nextSummaries = baseline.summaries.chunks.slice();
  const nextPresentation = JSON.parse(JSON.stringify(baseline.presentation));
  let presentationChanged = false;

  for (let index = 0; index < baselineIds.length; index += 1) {
    const id = baselineIds[index];
    const livingRecord = living.byId.get(id);
    if (!livingRecord) continue;
    const registerMerge = appendLivingUpdates(nextRegister[index], livingRecord.registerRaw, notes, id, "REGISTER");
    const summaryMerge = appendLivingUpdates(nextSummaries[index], livingRecord.summaryRaw, notes, id, "ZH");
    nextRegister[index] = registerMerge.chunk;
    nextSummaries[index] = replaceZhStatus(summaryMerge.chunk, livingRecord.summaryRaw);
    const published = baseline.assembled.byId.get(id);
    if (livingRecord.registerRaw !== published.reg.raw) {
      const livingSummary = parseRecords(`## Records\n${livingRecord.registerChunk}`)[0]?.fields.Summary;
      if (livingSummary && livingSummary !== published.reg.fields.Summary) {
        notes.push(id + " 保留已刊出英文摘要，不採用 living 改寫。");
      }
    }
  }

  const acceptedNew = [];
  for (const livingRecord of living.records) {
    if (baselineSet.has(livingRecord.id)) continue;
    const problem = newRecordReady(livingRecord, living.presentation, baseline.presentation);
    if (problem) {
      skipped.push({ id: livingRecord.id, reason: problem });
      notes.push(problem);
      continue;
    }
    const group = livingGroupForNewId(living, livingRecord.id, existingGroupKeys(baseline.presentation));
    acceptedNew.push({ livingRecord, group });
  }

  const livingNewOrder = living.records.filter((record) => acceptedNew.some((item) => item.livingRecord.id === record.id));
  const prependRegister = [];
  const prependSummaries = [];
  const prependMeta = [];
  for (const livingRecord of livingNewOrder) {
    prependRegister.push(livingRecord.registerChunk.endsWith("\n") ? livingRecord.registerChunk : `${livingRecord.registerChunk}\n`);
    prependSummaries.push(livingRecord.summaryChunk.endsWith("\n") ? livingRecord.summaryChunk : `${livingRecord.summaryChunk}\n`);
    prependMeta.push(livingRecord.meta);
    const accepted = acceptedNew.find((item) => item.livingRecord.id === livingRecord.id);
    const group = nextPresentation.patternGroups.find((item) => item.key === accepted.group.key);
    group.ids = insertGroupId(group.ids, accepted.group.livingIds, livingRecord.id);
    presentationChanged = true;
    if (Array.isArray(living.presentation.noParticulars) && living.presentation.noParticulars.includes(livingRecord.id)) {
      if (!nextPresentation.noParticulars.includes(livingRecord.id)) nextPresentation.noParticulars.push(livingRecord.id);
    }
  }
  if (Array.isArray(living.presentation.followThreads)) {
    const newIds = new Set(livingNewOrder.map((record) => record.id));
    for (const thread of living.presentation.followThreads) {
      if (!thread || typeof thread.id !== "string" || !Array.isArray(thread.ids) || !thread.ids.length) continue;
      if (!thread.ids.every((id) => newIds.has(id))) continue;
      if (nextPresentation.followThreads.some((item) => item.id === thread.id)) continue;
      nextPresentation.followThreads.push({ id: thread.id, kind: thread.kind, ids: thread.ids.slice() });
      presentationChanged = true;
    }
  }

  const livingStamp = stampKey(livingCutoffStamp(livingTexts));
  const baselineStamp = stampKey(baseline.assembled.scan.cutoff);
  const takeLivingScan = Boolean(livingStamp) && (!baselineStamp || livingStamp >= baselineStamp);

  let registerText = joinSnapshot(baseline.register, [...prependRegister, ...nextRegister]);
  let summariesText = joinSnapshot(baseline.summaries, [...prependSummaries, ...nextSummaries]);
  nextPresentation.records = [...prependMeta, ...nextPresentation.records];
  let presentationText = presentationChanged
    ? finish(JSON.stringify(nextPresentation, null, 2))
    : baseline.texts.presentation;

  const previewRecords = [
    ...livingNewOrder.map((record) => {
      const parsed = parseRecords(`## Records\n${record.registerChunk}`)[0];
      return { type: (parsed?.fields.Type || "").trim(), status: (parsed?.fields.Status || "").trim() };
    }),
    ...baseline.assembled.records,
  ];
  if (acceptedNew.length) {
    summariesText = finish(
      summariesText.replace(/^\*\*紀錄數目：\*\*.*$/m, `**紀錄數目：** ${formatCountLine(previewRecords)}`),
    );
  }

  const assembledPreview = assemble({
    register: registerText,
    summaries: summariesText,
    presentation: presentationText,
  });
  if (assembledPreview.errors.length && acceptedNew.length) {
    return {
      action: "refuse",
      reason: "加入新紀錄後快照無效：\n" + assembledPreview.errors.join("\n"),
      notes,
      skipped,
      texts: baseline.texts,
      digest: snapshotDigest(baseline.texts),
    };
  }

  if (takeLivingScan) {
    const scan = applyScanMetadata(
      registerText,
      summariesText,
      livingTexts,
      assembledPreview.records.length ? assembledPreview.records : previewRecords,
    );
    registerText = scan.register;
    summariesText = scan.summaries;
  }

  const texts = {
    register: finish(registerText),
    summaries: finish(summariesText),
    presentation: presentationText,
  };
  const assembled = assemble(texts);
  if (assembled.errors.length) {
    return {
      action: "refuse",
      reason: "合併後快照無效：\n" + assembled.errors.join("\n"),
      notes,
      skipped,
      texts: baseline.texts,
      digest: snapshotDigest(baseline.texts),
    };
  }
  for (const id of baselineIds) {
    if (!assembled.byId.has(id)) {
      return {
        action: "refuse",
        reason: "合併後失去已刊出紀錄 " + id,
        notes,
        skipped,
        texts: baseline.texts,
        digest: snapshotDigest(baseline.texts),
      };
    }
  }

  const classified = classify(baseline.texts, texts);
  const decision = plan(classified);
  if (classified.kind === "invalid" || classified.kind === "modify" || classified.kind === "mixed") {
    return {
      action: "refuse",
      reason: `合併結果會變成 ${classified.kind}，不存放。`,
      notes,
      skipped,
      texts: baseline.texts,
      digest: snapshotDigest(baseline.texts),
      classified,
      decision,
    };
  }
  const digest = snapshotDigest(texts);
  if (digest === snapshotDigest(baseline.texts) || classified.kind === "none") {
    return {
      action: "noop",
      reason: "沒有可安全存放的新內容。",
      notes,
      skipped,
      texts: baseline.texts,
      digest: snapshotDigest(baseline.texts),
      classified,
      decision,
    };
  }
  return {
    action: "deposit",
    reason: `可存放：${classified.kind}`,
    notes,
    skipped,
    texts,
    digest,
    classified,
    decision,
  };
}
