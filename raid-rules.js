// 시트가 일시적으로 응답하지 않을 때도 골드표를 표시한다.
const RaidRules = (() => {
  const fallback = [
    ["벨가르딘", "동료", "노말", "1인", 2000, 0, 40000, 40000],
    ["벨가르딘", "동료", "하드", "1인", 3400, 0, 50000, 50000],
    ["벨가르딘", "동료", "마스터", "1인", 5700, 0, 62000, 62000],
    ["벨가르딘", "파티", "하드", "8인", 3400, 25000, 25000, 50000],
    ["벨가르딘", "파티", "마스터", "8인", 5700, 46500, 15500, 62000],
    ["벨가르딘", "파티", "나이트메어", "8인", 8800, 75000, 0, 75000],
    ["세르카", "동료", "노말", "1인", 1250, 0, 30000, 30000],
    ["세르카", "동료", "하드", "1인", 2650, 0, 42000, 42000],
    ["세르카", "동료", "마스터", "1인", 4400, 0, 50000, 50000],
    ["세르카", "파티", "하드", "4인", 2650, 10500, 31500, 42000],
    ["세르카", "파티", "마스터", "4인", 4400, 25000, 25000, 50000],
    ["세르카", "파티", "나이트메어", "4인", 6900, 48000, 16000, 64000],
    ["지평의 성당", "동료", "노말", "1인", 1000, 0, 30000, 30000],
    ["지평의 성당", "동료", "하드", "1인", 2350, 0, 40000, 40000],
    ["지평의 성당", "동료", "마스터", "1인", 3900, 0, 50000, 50000],
    ["지평의 성당", "파티", "하드", "4인", 2350, 0, 40000, 40000],
    ["지평의 성당", "파티", "마스터", "4인", 3900, 0, 50000, 50000],
  ];
  const num = v => Number(String(v).replace(/,/g,''));
  function parse(rows) {
    return rows.map(([name,mode,diff,partyType,power,trade,bound]) => ({
      name,mode,diff,partyType,power:num(power),trade:num(trade),bound:num(bound)
    }));
  }
  const raids = parse(fallback);
  function load(rows) {
    const entries = parse(rows.slice(1).filter(r=>r[0]));
    if (entries.length && entries.every(r=>['파티','동료'].includes(r.mode) && r.diff &&
        /^[148]인$/.test(r.partyType) && r.power>0 && r.trade>=0 && r.bound>=0)) {
      raids.splice(0,raids.length,...entries);
    }
  }
  function reward(r, boundOnly) {
    const total = r.trade + r.bound;
    return {total, trade:boundOnly?0:r.trade, bound:boundOnly?total:r.bound};
  }
  function admission(r, power) {
    return power>0 ? (power>=r.power?'충족':'미달') : '미확인';
  }
  return { raids, load, reward, admission, slots:2 };
})();
