import type { OshRecord } from "../types";

/**
 * Test-only rows for the reported-record UI path.
 * They are not production data and are not written into sources or register.json.
 * The preview shows them only when the page is opened with ?fixture=reported.
 * Titles, summaries, and the example.com URL are fixture text, not a real incident.
 */
export const REPORTED_FIXTURE_RECORDS: OshRecord[] = [
  {
    id: "fixture-reported-nonfatal",
    datetime: "2026-12-03, 12:00 HKT",
    type: "incident",
    titleEn: "Preview fixture: news-reported injury, not production data",
    titleZh: "預覽夾具：已報道受傷個案（並非生產資料）",
    summaryEn:
      "Test fixture only. A worker was injured and sent to hospital. This is not a fatality. No death was stated. Do not treat this row as a real incident.",
    summaryZh: "此列只供預覽介面，不是生產資料，亦不是真實事故。工人受傷並送院，並非致命，沒有死亡。",
    legalEn: "None.",
    legalZh: "",
    sourceNote: "於2026-12-03 12:00香港時間的預覽掃描，未見勞工處新聞公報或職安警示。此說明只屬測試夾具。",
    status: "reported",
    officialSource: "預覽夾具引用，2026-12-03：https://example.com/hk-worksafe-reported-fixture",
    updatesEn: [],
    updatesZh: [],
    sources: [
      {
        title: "預覽夾具新聞，2026-12-03",
        site: "example.com",
        href: "https://example.com/hk-worksafe-reported-fixture",
      },
    ],
    patternKey: "",
  },
];
