# Data sync contract

This repository has no HTTP API. The contract is a GitHub Actions workflow that copies a verified register snapshot onto `main` only when the diff is safe to publish.

Official-source checking stays outside this repo. The workflow does not fetch government sites, does not invent titles, summaries, ids, or pattern groups, and does not replace `.github/workflows/pages.yml`.

## Living register deposit

osh’s living register is stored in osh’s own file store, not in this GitHub repository. GitHub Actions 不能讀取 that store. A later bot copy is not part of this contract.

After each osh scan, osh must write the three checked files to branch `incoming/osh` in this repository:

| Path on `incoming/osh` | Content |
| --- | --- |
| `sources/REGISTER.md` | The checked English register after that scan |
| `sources/ZH_OFFICIAL_SUMMARIES.md` | The checked Chinese summaries for the same records, same order |
| `sources/presentation.json` | Ids, titles, source links, and pattern groups for the same records |

Those three files must describe the same records in the same order. A new id must appear in exactly one **existing** `patternGroups` entry. osh must not write these files onto `incoming/verified` or `main`. `incoming/osh` should be created from `main` after the deposit workflow is on `main`, and it must keep `.github/workflows/deposit.yml` so a push to `incoming/osh` starts the deposit. The scheduled deposit on `main` still runs if that branch exists.

`.github/workflows/deposit.yml` reads `incoming/osh`, compares it with the already deposited snapshot (`incoming/verified`, or `main` if that branch is missing a published id), and writes a safe snapshot to `incoming/verified`. It does not copy a living file wholesale.

Deposit rules:

- Published historical text stays byte-identical. A living rewrite, including a rewritten Pui O sentence, is ignored.
- A dated update that is already published is kept even if the living file drops it or moves it to another field order.
- A published record is kept even if the living file deletes it.
- A new record is deposited only when the same id is present in all three living files and appears in exactly one existing pattern group. The deposit step does not invent an id or a group.
- If living `ZH_OFFICIAL_SUMMARIES.md` or `presentation.json` lags `REGISTER.md`, the incomplete new record is not deposited, and the written snapshot stays assemblable.
- Append-only dated updates, ordinary new official records, and newer scan-time metadata are deposited so the existing sync can publish them.
- The deposit job then starts `資料同步` with `workflow_dispatch`. A push made with `GITHUB_TOKEN` does not start `資料同步` by itself.

If `incoming/osh` is absent, the scheduled deposit exits 0 and publication continues from the last `incoming/verified` snapshot.

## Input

A verifier pushes a commit to the branch `incoming/verified`. These three files are read together; any other files on the branch are ignored:

| File | Role |
| --- | --- |
| `sources/REGISTER.md` | English register, including the `**Coverage:**` line and every record under `## Records` |
| `sources/ZH_OFFICIAL_SUMMARIES.md` | Official Chinese summaries, cutoff, coverage, record-count line, and `ZH source status` |
| `sources/presentation.json` | Stable `id`, English title, source links, `patternGroups`, `followThreads`, `noParticulars` |

The same record occupies the same index in all three files. Identity is `presentation.records[].id`. The workflow never mints an id. A new id must match `^[a-z0-9][a-z0-9-]*$`. Renaming an id is a removal plus an addition, which is not auto-merged.

Which commit is read:

| Event | Snapshot |
| --- | --- |
| `push` to `incoming/verified` | That push’s commit, `github.sha`. A later push does not replace it for the run already started. |
| `schedule` | The current tip of `incoming/verified`. If that branch does not exist, the run exits 0. |
| `workflow_dispatch` | Input `snapshot_ref`, default `incoming/verified`. A missing ref fails the job. |

GitHub starts the push run from the workflow file in the pushed commit. `incoming/verified` therefore has to contain `.github/workflows/data-sync.yml` (create it from `main` after this workflow is on `main`, and do not delete that file). The job checks out `main` and then reads the snapshot commit. Keep the workflow file on that branch the same as `main`.

Line endings are normalized to LF before comparison. A CRLF copy of an unchanged snapshot is `none`.

## When it runs

| Trigger | Implemented in | Owner setting |
| --- | --- | --- |
| `02:00 UTC` and `10:00 UTC` (10:00 and 18:00 Hong Kong, no daylight saving) | `.github/workflows/data-sync.yml` | One hour after the 09:00 and 17:00 HKT official scans, so a morning snapshot is not left until evening. GitHub may start a cron late. |
| `push` to `incoming/verified` | same file | The branch must contain this workflow file, as above. |
| Actions → 資料同步 → Run workflow, with `snapshot_ref` | same file | Write access to the repo |

## Classification

Records are compared by id. A dated progress update on an existing record is not an add. It is auto-merged only when it is strictly append-only: every earlier line of that record stays byte-identical, and the only new record text is dated update lines. Rewriting or deleting any earlier line is a modification, including when the same snapshot also appends a new line.

| Kind | Meaning | Plan |
| --- | --- | --- |
| `none` | Parsed snapshot matches `main` | Exit 0. No commit. |
| `add` | New ids only. Existing bodies, relative order, pattern labels, and non-scan prose are unchanged. Derived counts may change so they match the records. | Publish after CI and auto-merge, including when a new id is `reported`. |
| `append` | Existing records changed only by appended dated update lines. The snapshot may also add new ids and may update derived counts, statistics, or scan-date metadata. | Publish after CI and auto-merge, including when a new id is `reported`. |
| `scan-time` | Only scan-date metadata, derived counts, or statistics changed. No record body change. | Publish after CI. Auto-merge. |
| `modify` | An existing record’s historical text was rewritten, a record was removed, or page structure changed, and no new id was added. | Draft pull request. No auto-merge. |
| `mixed` | At least one new id and at least one real modification or removal. An append plus a new id is `append`, not `mixed`. | Draft pull request. The body lists both. No auto-merge. |
| `invalid` | The snapshot cannot be assembled (count mismatch, missing id, title or type mismatch, an official source URL missing from `presentation.json`, a `reported` record without a named dated news URL, a `reported` record that contains an official Labour Department source, an unknown status, record with no pattern group, bad JSON, missing cutoff). | Exit 1. No commit and no pull request. |

Auto-merge (a normal pull request, not a draft) when the snapshot only does any combination of these:

- adds new records (`status` `official`, `updated`, or `reported`)
- appends dated progress updates to existing records
- updates derived counts, statistics, or scan-date metadata

Open a draft for the owner’s manual approval when the snapshot does any of these, even if it also adds records, appends updates, or refreshes counts and scan dates:

- deletes any record
- rewrites or overwrites existing historical text
- changes page structure or logic

Adding a `reported` id follows the same publish path as adding an official id when the diff is otherwise add-only or append-only and also updates derived counts or the cutoff. A `reported` record still has to pass the named, dated news-source checks; a missing citation or an official Labour Department source is `invalid`. `nOfficial` counts `official` and `updated`. `nReported` counts `reported`. `total` is `nOfficial + nReported`. Any other status is unknown: the snapshot is `invalid`, and that status is not counted as 官方.

Append-only means the previous record text stays byte-identical. The new text is only dated update lines: a new field whose key starts with `Update`, is not `Updates`, and contains a `YYYY-MM-DD` date, or extra lines at the end of an existing update field where that field’s previous text is a byte-identical prefix and each added line contains a `YYYY-MM-DD` date. Those new lines come after every historical update line, or immediately before `Status` / `ZH source status` when that does not push a historical update line backward. `ZH source status` may change in the same record; that stamp is scan metadata. An undated update line, a line inserted before historical text, an edited or deleted earlier update, or any other change to an earlier line is not append-only.

Scan metadata and derived counts, which are not an item modification:

- the whole `**Coverage:**` line in `REGISTER.md` (coverage range, last routine scan, last initial scan, last backfill)
- `**資料截止時間：**` and `**涵蓋範圍：**`
- the preamble date in `並於YYYY-MM-DD 香港時間讀取核對`
- each record’s `ZH source status` fetch stamp
- the canonical total, the `其中官方` count, the `已報道` count, and each official type count on `**紀錄數目：**`, when those numbers match the records and the non-numeric wording left after those numbers are removed is unchanged

A derived-count or scan-date edit by itself is `scan-time` and is auto-merged. A count line that does not match the records is `invalid`. Unexpected wording on that line is `modify` or `mixed` and a draft.

Inserting a new record while leaving the previous ids in the same order is `add`. Swapping two existing ids is `modify`. A new follow thread whose ids are all new can stay on the `add` path. Changing a thread that already contains an existing id is `modify`. A new pattern-group label is `modify`.

Page structure or logic, which stays a draft, is any of: existing-record order, pattern-group labels or the relative order of existing ids inside a group, a follow thread that already contains an existing id, non-scan preamble, or an official incident, prosecution, or alert whose month cannot be placed on the monthly chart.

Comparison uses the raw record text that would be written, not only the fields the parser keeps. Text before the first field, an earlier duplicate field, or any other raw change to an existing record is `modify` (or `mixed` when new records are also present), even if the parsed summary is unchanged and the cutoff also moved. The only record-local text that may change on the `scan-time` path is `ZH source status`. On the `append` path the only additional record-local text is the new dated update lines.

The `**紀錄數目：**` line is required. Its canonical wording, including when `nReported` is 0, is:

`**紀錄數目：** {total}筆，與登記冊相同，其中官方 {nOfficial}、已報道 {nReported}，官方分為：檢控（prosecution）{n}、事故（incident）{n}、職安警示（alert）{n}、指引（guidance）{n}、工作守則（code of practice）{n}、條例／規例（ordinance/regulation）{n}。`

`{total}` is `nOfficial + nReported`. The `官方分為` counts are official-only (`official` and `updated`). A `reported` row is not included in those type counts, even when its type is `incident`. If the line is missing, or it states a total without the official / 已報道 split or without the per-type counts, the snapshot is `invalid`: exit 1 and no pull request. Unexpected text on a complete line is `modify` and a draft, not `scan-time`, `add`, or `none`. That includes a label rewritten directly against `（type）`, a second `N筆`, spaced trailing prose such as `QA count prose`, a repeated type token (a false count before the true count), and a literal mask such as `«TOTAL»`. The draft stands when that text is the only edit, when the cutoff also changes, and when a new in-range record is added in the same snapshot. Updating the single canonical total, the single `其中官方` count, the single `已報道` count, and each type’s single canonical count so the numbers match the records is not, by itself, a modification. Comparison removes the first `{total}筆`, the first `官方 {nOfficial}`, the first `已報道 {nReported}`, and the first count of each official type. A repeated token is not that update: the extra token stays in the comparison. If the last number for a type does not match the official records, or the stated official / 已報道 numbers do not match, the snapshot is `invalid`. The first change from the previous `分為：` line to this wording is page structure. After this wording is on `main`, later number-only updates are derived counts.

The monthly chart sequence is derived from the register records: a continuous `YYYY-MM` list from the earliest chart or register month through the latest in-range record month. The published start stays `2025-11` unless a record is earlier. Valid chart years are `2000` through `2100`, and the generated sequence is capped at 1200 months. A new calendar month such as `2027-01` extends that sequence. An add-only or append-only snapshot that adds a valid record in a new in-range month is auto-merged; the workflow does not require a code change in `period.ts`. An official or updated incident, prosecution, or alert whose heading has no parseable `YYYY-MM` month, or whose year is outside `2000`–`2100`, is not auto-merged. The kind may still be `add`, but the plan is a draft. A `reported` record is not a chart-month block: the charts count official records only.

## Scan-time choice

Scan-time snapshots are applied and published. They are not dropped.

The public cutoff is `HEADER_LINE`, `CUTOFF`, and the count sentences in `CALLOUT` in `src/content.ts`. On `scan-time`, `add`, `modify`, and `mixed`, the workflow copies the three source files, regenerates `src/data/register.json`, and rewrites those strings from the snapshot:

- `HEADER_LINE` is `資料截止：{資料截止時間} · 收錄 {total} 筆（官方 {nOfficial} 筆、已報道 {nReported} 筆）`. `{資料截止時間}` is the snapshot cutoff and already includes `香港時間`. The dot between the cutoff and `收錄` is U+00B7. `{total}` is `nOfficial + nReported`. Always write `已報道 0 筆` when there are no reported rows. Do not fold an unknown status into 官方. Apply also rewrites `index.html`’s meta description from that `HEADER_LINE` with `metaDescriptionFromHeader`, and the sync commit includes `index.html`.
- For `scan-time`, `CUTOFF` keeps the sentence that the routine scan found no new incident, prosecution, alert, ordinance/regulation, code of practice, or guidance, and uses the snapshot’s coverage line.
- For `add`, the sentence states how many records were added.
- For `modify` and `mixed`, the sentence states the added, changed, and removed counts and that they await review.
- `CALLOUT` stays a template that begins with `${CUTOFF}` and keeps the sentences after the count. The count sentences are generated from the assembled records, not copied from the previous `content.ts`. Apply does not fail merely because a status is `reported`. The required sentences are `本冊共 {total} 筆紀錄，其中官方 {nOfficial} 筆、已報道 {nReported} 筆。官方紀錄狀態為 official（官方）或 updated（已更新）。已報道紀錄狀態為 reported（已報道），來源為已載明、註有日期的新聞，並非官方公報。` Then the official type-count tail follows, for each official type that has at least one record, in the order 意外、檢控、職安警示、指引、法例／規例、工作守則. Those type counts are official-only, the same official counts the `**紀錄數目：**` line must match. `scripts/test.mjs` fails when the `HEADER_LINE` total, the `CALLOUT` total, the official / 已報道 split, or a `CALLOUT` type count disagrees with the built records.

Official records (`official` and `updated`) still need each URL in the register `Official source` field to be listed in that record’s `presentation.json` `sources`. A `reported` record must cite at least one named, dated news URL already in the snapshot: a `presentation.json` source with a non-empty title, an `http` or `https` href written in that record’s `Official source` or `Official Chinese source` field, and a date in the source title or in that citing field (`YYYY-MM-DD`, `YYYY年M月D日`, or an English month with a day and year). The record heading’s date does not satisfy this. A `labour.gov.hk` or `info.gov.hk` URL does not count as that news citation. A `reported` record is `invalid` if it lacks that citation, or if it contains an official Labour Department source: any `labour.gov.hk` URL, or an `info.gov.hk` URL whose official-source field or presentation source title names the Labour Department, a Work Safety Alert, 職安警示, or 安全提示. Apply does not invent titles or URLs.

`SCOPE_PARAGRAPHS` and `README.md` are left as written. They are historical prose, not the live cutoff.

The register caption uses `RECORDS.length`. `HEADER_LINE` and `CALLOUT` take `{total}`, `{nOfficial}`, `{nReported}`, and the official type counts from the snapshot, so an add-only publish does not leave a hardcoded total of 85.

## Merge rules

Publish (`add` or `append` with no unparseable chart-month block, or `scan-time`):

1. Run `npm test` and `npm run build` on the snapshot branch.
2. If either fails, do not push and exit 1.
3. Push `sync/data-<digest12>-<suffix>`, open a pull request into `main`, and enable squash auto-merge.
4. After the pull request is merged, dispatch the existing `pages.yml` workflow with `workflow_dispatch`.

A push made with the default `GITHUB_TOKEN` does not trigger `pages.yml`’s `on: push`. The dispatch uses the workflow file that is already on `main`. This repository’s Pages deploy steps are not edited.

Draft (`modify`, `mixed`, or an unparseable chart-month block):

1. Run the same CI commands and record the result in the pull request body.
2. Open a draft pull request. Do not enable auto-merge, do not request reviewers, and do not mention anyone.

Idempotency:

- The snapshot digest is the SHA-256 of the three LF-normalized files. The pull request body contains `Snapshot-Digest: <hex>`.
- Auto-merge and the Pages dispatch run only for a pull request that this repository opened from `sync/data-<first 12 hex>-…`, whose head is in this repository, and whose three source files hash to that same digest. A digest string in any other pull request, including another repository or an unrelated branch, is ignored.
- For `modify`, `mixed`, and an unparseable chart-month block, the run still opens or updates the draft on that sync branch and does not auto-merge, even if some other pull request body already contains the digest. A delete, a rewrite of earlier text, or a page-structure change stays on that draft path even when the same snapshot also adds records or appends dated updates. `append` is a publish kind: it opens a normal pull request and is offered to auto-merge.
- A non-draft publish pull request that passes the checks above is offered to auto-merge again on the next run. Drafts are updated in place and are not auto-merged.
- After merge, the next run classifies `none`.
- If `main` was merged and Pages was not dispatched, the next run sees a `sync:` commit with no Pages run for that SHA and dispatches `pages.yml` once.

Failure notification is the failed Actions run. The workflow does not send mail, Slack, or review requests.

## Local commands

```bash
node scripts/sync-run.mjs --self-check
node scripts/sync-run.mjs --current-dir <repo> --incoming-dir <repo>
node scripts/sync-classify.test.mjs
node scripts/deposit-run.mjs --baseline-dir <repo> --living-dir <living> --out-dir <out>
node scripts/deposit.test.mjs
```

`node scripts/sync-run.mjs --push` exits immediately unless `GITHUB_ACTIONS=true`. It is the entrypoint of the workflow, not a local publish command.

`scripts/sync-classify.test.mjs` proves that guard by spawning `--push` with `GITHUB_ACTIONS` removed from the child. Other Actions variables, including `SNAPSHOT_SHA`, `SNAPSHOT_REF`, and `GITHUB_EVENT_NAME`, stay inherited. The child must exit non-zero with the guard's refusal, on a workstation and when `npm test` itself runs inside Actions. That spawn returns before snapshot fetch, pull requests, merge, or a Pages dispatch. The data-sync workflow still runs `--push` with `GITHUB_ACTIONS=true`.

## Implemented here vs configured in GitHub

Implemented in this repository:

- `.github/workflows/data-sync.yml` (10:00 and 18:00 HKT schedule, push to `incoming/verified`, manual dispatch, permissions `contents: write`, `pull-requests: write`, `actions: write`)
- `.github/workflows/deposit.yml` (09:20 and 17:20 HKT schedule, push to `incoming/osh`, manual dispatch, permissions `contents: write`, `actions: write`)
- classification, apply, deposit guards, and tests in `scripts/lib/register-sources.mjs`, `scripts/lib/deposit.mjs`, `scripts/sync-run.mjs`, `scripts/deposit-run.mjs`, `scripts/sync-classify.test.mjs`, and `scripts/deposit.test.mjs`
- data-build checks that follow the source files instead of a fixed total of 85, fixed type counts, or 39 source notes
- `.github/workflows/pages.yml` left unchanged

No `.env.example`. There is no secret. `GITHUB_TOKEN` is the token Actions already provides. `SNAPSHOT_REF` is the workflow input above, not an environment secret.

The owner still has to set, after this pull request is merged:

1. Settings → Actions → General → Workflow permissions → Read and write permissions. A repository locked to read-only ignores the write permissions in the workflow file.
2. Settings → General → Pull Requests → Allow auto-merge. Without it, a publish run (`add`, `append`, or `scan-time`) opens the pull request, fails, and retries on the next schedule.
3. Branch protection on `main` must not require a review for unattended publish merges (`add`, `append`, or `scan-time`). This workflow does not use an admin bypass. A required review leaves the pull request open and fails the wait; the next run retries.
4. Create nothing until a verifier is ready. The verifier needs permission to push `incoming/verified`, and that branch must contain this workflow file so a push starts the sync. This pull request does not create that branch and does not run the workflow. The schedule on `main` still exits 0 while the branch is absent.
5. After the deposit workflow is on `main`, osh (or the owner) must create `incoming/osh` from `main` and, after each scan, push the three checked source files to that branch. osh needs permission to push `incoming/osh`. This pull request does not create `incoming/osh` and does not write a living snapshot.
