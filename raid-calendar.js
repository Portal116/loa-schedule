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

  // 시트의 날짜 셀과 CSV의 한국 시각(예: 2026-12-27 0:57)을 같은 기준으로 읽는다.
  function clearTimestamp(value) {
    if (value instanceof Date) return value.getTime();
    const match = String(value ?? '').trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})?$/);
    if (!match) return NaN;
    const [, date, hour, minute, second = '00', offset = '+09:00'] = match;
    const midnight = new Date(date + 'T00:00:00Z');
    if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== date || Number(hour) > 23) return NaN;
    return Date.parse(`${date}T${hour.padStart(2, '0')}:${minute}:${second}${offset}`);
  }

  function maintenanceState(enabled, value, now = Date.now()) {
    if (String(enabled).trim().toUpperCase() !== 'TRUE') return { active: false, startAt: null };
    const parsed = clearTimestamp(value);
    const startAt = Number.isFinite(parsed) ? parsed : null;
    return { active: startAt === null || now >= startAt, startAt };
  }
  const weekdayNameToIndex = name => ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일']
    .indexOf(String(name || '').trim());

  function dateOnWeekday(anchor, weekday) {
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6 || !/^\d{4}-\d{2}-\d{2}$/.test(anchor)) return '';
    const date = new Date(anchor + 'T00:00:00Z');
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== anchor) return '';
    date.setUTCDate(date.getUTCDate() + (weekday - 3 + 7) % 7);
    return date.toISOString().slice(0, 10);
  }

  function scheduledDate(anchor, sheetId, groupDay) {
    if (sheetId === 'Main_8Man') return dateOnWeekday(anchor, 6);
    if (!/^Sub_Group\d+$/.test(sheetId)) return '';
    return dateOnWeekday(anchor, weekdayNameToIndex(groupDay));
  }

  const storedDate = value => String(value || '').match(/^\d{4}-\d{2}-\d{2}/)?.[0] || '';
  const attendanceDate = (sheetId, actual, planned) => sheetId === 'Temp_Raid' ? '' : storedDate(actual) || planned || '';
  const futureAnchor = (anchor, now) => /^\d{4}-\d{2}-\d{2}$/.test(anchor) && anchor > week(now).slice(1);

  return { normalizeDiff, week, clearTimestamp, maintenanceState, weekdayNameToIndex, dateOnWeekday, scheduledDate, storedDate, attendanceDate, futureAnchor };
})();
