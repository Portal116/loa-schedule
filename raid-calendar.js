// 웹과 메인 Apps Script에서 공유하는 레이드 난이도 및 주차 계산.
const RaidCalendar = (() => {
  function normalizeDiff(text) {
    const t = (text || '').toString();
    if (t.includes('나이트메어') || t.includes('나메')) return 'NM';
    if (t.includes('마스터')) return 'MASTER';
    if (t.includes('하드')) return 'HARD';
    if (t.includes('노말')) return 'NORMAL';
    const stage = t.match(/([0-9])\s*단/);
    if (stage) return 'STAGE' + stage[1];
    return '';
  }

  // 한국 시간 수요일 오전 6시가 속한 날짜를 주차 키로 사용한다.
  function week(now=Date.now()) {
    const d = new Date(Number(now)+3*3600000);
    d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+4)%7);
    return 'W'+d.toISOString().slice(0,10);
  }
  return { normalizeDiff, week };
})();
