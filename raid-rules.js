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
  // Raid_Info I:M은 같은 레이드 중 한 행만 채운다. 열 순서 변경 시 Apps Script도 동기화한다.
  const defaults = [["벨가르딘","belga","벨가",true,3,"크라그마|계율자|안식의 묘원"],["세르카","serka","세르카",true,1,"코르부스|고통의 마녀|빙결의 성소"],["지평의 성당","cathedral","성당",true,2,"지평|구원의 종탑|종탑"]];
  const raids = [], definitions = [], labels = Object.create(null), aliases = [];
  const legacy = [['종막','final','종막',false,0,'카제로스|최후의 날'],['4막','act4','4막',false,0,'파멸의 성채']];
  let words = [];
  function load(rows) {
    const data = rows.slice(1).filter(r=>r[0]);
    const entries = parse(data);
    const settings = data.filter(r=>r[8]).map(r=>[r[0], ...r.slice(8,13)]);
    if (!entries.length || !settings.length || !entries.every(r=>['파티','동료'].includes(r.mode) && r.diff &&
        /^[148]인$/.test(r.partyType) && r.power>0 && r.trade>=0 && r.bound>=0)) return false;
    const catalog = new Map();
    const keys = new Set();
    for (const [name,key,label,on,order,extra] of settings) {
      if (!/^[a-z][a-z0-9_]*$/.test(key) || !label || !/^(true|false)$/i.test(String(on)) ||
          !Number.isFinite(+order) || catalog.has(name) || keys.has(key)) return false;
      keys.add(key);
      catalog.set(name,{name,key,label,active:String(on).toUpperCase()==='TRUE',order:+order,extra});
    }
    if (entries.some(r=>!catalog.has(r.name))) return false;
    for (const [name,key,label,active,order,extra] of legacy) {
      if (!keys.has(key) && !catalog.has(name)) catalog.set(name,{name,key,label,active,order,extra});
    }
    definitions.splice(0,definitions.length,...[...catalog.values()].filter(x=>x.active).sort((a,b)=>a.order-b.order));
    for (const k of Object.keys(labels)) delete labels[k];
    words = [];
    aliases.length = 0;
    for (const {name,key,label,extra} of catalog.values()) {
      labels[key] = label;
      words.push([name,key],[label,key]);
      for (const word of String(extra||'').split('|').map(x=>x.trim()).filter(Boolean)) aliases.push([word,key]);
    }
    words.sort((a,b)=>b[0].length-a[0].length);
    aliases.sort((a,b)=>b[0].length-a[0].length);
    raids.splice(0,raids.length,...entries.filter(r=>catalog.get(r.name).active));
    return true;
  }
  const seen = new Set();
  load([[],...fallback.map(r=>{
    if (seen.has(r[0])) return r;
    seen.add(r[0]);
    return [...r,...defaults.find(d=>d[0]===r[0]).slice(1)];
  })]);
  const family = title => words.find(([word])=>String(title||'').includes(word))?.[1] || null;
  const baseUser = user => String(user||'').split('(')[0].trim();
  const power = raw => Math.max(0,Math.floor(num(raw)||0));
  const compare = (a,b) => a.payout-b.payout || a.trade-b.trade;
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

  const eligible = (r,cp) => power(cp)>=r.power;
  function week(now=Date.now()) {
    const d = new Date(Number(now)+3*3600000);
    d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+4)%7);
    return 'W'+d.toISOString().slice(0,10);
  }
  function reward(r, boundOnly) {
    const total = r.trade + r.bound;
    return {total, trade:boundOnly?0:r.trade, bound:boundOnly?total:r.bound};
  }
  const slots = 2;
  // 같은 총액은 유통 골드를 우선한다. 귀속 가치에 따라 순위가 달라지면 선택 구간이다.
  function tiers(candidates) {
    const result = Object.create(null);
    for (const r of candidates) {
      const ranks = [0.8,1].map(weight=>{
        const delta = candidates.map(o=>o.payout===r.payout ? o.trade-r.trade :
          (o.trade-r.trade)+(o.bound-r.bound)*weight);
        if (delta.filter(n=>n>0).length>=slots) return 'NONE';
        return delta.filter(n=>n>=0).length<=slots ? 'EARN' : 'MAYBE';
      });
      result[r.key] = ranks[0]===ranks[1] ? ranks[0] : 'MAYBE';
    }
    return result;
  }
  return { raids, load, reward, slots, tiers, definitions, labels, aliases, family, baseUser, power, compare, eligible, normalizeDiff, week };
})();
