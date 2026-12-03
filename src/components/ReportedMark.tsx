export const REPORTED_BADGE = "已報道";
export const REPORTED_MICRO = "新聞報道，並非官方紀錄";
export const REPORTED_BADGE_NAME = "已報道（新聞報道，並非官方紀錄）";

export const REPORTED_NOTICE =
  "此筆為新聞報道，不是勞工處或其他官方機構的公報，亦不是職安警示或安全提示。來源以本冊已載明、註有日期的新聞連結為準，不得改寫為官方來源。";

export function ReportedBadge() {
  return (
    <span className="pill pill-reported" aria-label={REPORTED_BADGE_NAME}>
      {REPORTED_BADGE}
    </span>
  );
}

export function ReportedMicro() {
  return <span className="reported-micro">{REPORTED_MICRO}</span>;
}

export function ReportedMark() {
  return (
    <span className="reported-mark">
      <ReportedBadge />
      <ReportedMicro />
    </span>
  );
}
