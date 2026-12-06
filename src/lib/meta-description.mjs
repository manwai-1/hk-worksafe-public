export function metaDescriptionFromHeader(headerLine) {
  const match = headerLine.match(/資料截止：(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})/);
  if (!match) return "";
  const chinese = `${match[1]}年${Number(match[2])}月${Number(match[3])}日 ${match[4]}`;
  return `獨立編列的香港職業安全及健康紀錄資料匯編，含官方紀錄及已報道新聞。資料截止：${chinese}（香港時間）。此冊不是政府刊物，亦不是法律意見。`;
}
