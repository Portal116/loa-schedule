// 레이드 편성, 완료 잠금과 캐릭터에 대한 공통 판정.
const RaidPolicy = (() => {
  const baseUser = user => String(user || '').split('(')[0].trim();
  function isBlockTitle(value) {
    const title = String(value || '').trim();
    return title.startsWith('[') && title.includes(']');
  }
  const excludesAttendance = status => ['불참', '지각', '미정'].includes(status);
  const goldLimit = 6;
  const positions = Object.freeze(['딜러', '서포터', '스왑가능']);
  const supporterJobs = Object.freeze(['바드', '홀리나이트', '도화가', '발키리']);

  function parseRoster(raw) {
    return String(raw || '').split(',').flatMap(part => {
      const separator = part.indexOf('|');
      if (separator === -1) return [];
      const user = part.slice(0, separator).trim();
      const [name, party] = part.slice(separator + 1).trim().split('|');
      return user && name ? [{ user, name, ...(party === '1' || party === '2' ? { party: Number(party) } : {}) }] : [];
    });
  }

  function family(title, aliases) {
    const text = String(title || '');
    let match = null;
    for (const [word, key] of aliases) {
      if (word && text.includes(word) && (!match || word.length > match[0].length)) match = [word, key];
    }
    return match?.[1] || null;
  }

  function findRaidRow(title, rows, familyOf) {
    const familyKey = familyOf(title);
    if (!familyKey) return null;
    const difficulty = RaidCalendar.normalizeDiff(title);
    const mode = String(title || '').includes('동료') ? '동료' : '파티';
    return rows.find(r => r.mode === mode && familyOf(r.name) === familyKey &&
      RaidCalendar.normalizeDiff(r.diff) === difficulty) || null;
  }

  function capacity(row, max = 8) {
    const match = String(row?.partyType || '').match(/^([148])인$/);
    return match ? Math.min(max, Number(match[1])) : max;
  }
  const isParallelPartyBlock = marker => String(marker || '').trim() === '4인 2파티';

  const sameBlock = (a, b) => a.sheetId === b.sheetId && a.blockIndex === b.blockIndex && a.rawRaidTitle === b.rawRaidTitle;
  const rosterUsers = roster => new Set(roster.map(c => baseUser(c.rawUser || c.user)).filter(Boolean));
  const overlaps = (users, roster) => roster.some(c => users.has(baseUser(c.rawUser || c.user)));
  const validRoster = (roster, cap) => roster.length > 0 && roster.length <= cap &&
    rosterUsers(roster).size === roster.length && new Set(roster.map(c => c.name)).size === roster.length;
  const clearLocked = (future, completed, hasAttendee) => !future && !completed && hasAttendee;

  const number = value => Number(String(value ?? '').replace(/,/g, '')) || 0;
  const effectivePower = (current, planned) => Math.max(0, number(current), number(planned));
  const validPlannedPower = (target, current) => target === '' || (Number.isSafeInteger(target) && target > number(current));
  const reachedPower = (current, target) => number(target) > 0 && number(current) >= number(target);
  const goldFull = count => count >= goldLimit;

  return {
    baseUser, isBlockTitle, excludesAttendance, parseRoster, family, findRaidRow, capacity, isParallelPartyBlock,
    sameBlock, rosterUsers, overlaps, validRoster, clearLocked, number, effectivePower,
    validPlannedPower, reachedPower, goldFull, goldLimit, positions, supporterJobs
  };
})();
