// 파티 스크린샷과 화면 공유에서 공통으로 사용하는 OCR 엔진 및 이름 비교.
const RaidOcr = (() => {
  const TESSERACT_SRC = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  const SCREEN_OCR_SURE_CONF = 85;   // 비슷한 이름이 있는 정확 일치를 자동 선택할 최소 신뢰도(이름 글자 중 최저값, 깨끗한 캡처는 89~93)
  let screenOcrWorkerPromise = null;

  function loadScreenOcrWorker() {
    if (!screenOcrWorkerPromise) {
      screenOcrWorkerPromise = new Promise((resolve, reject) => {
        if (window.Tesseract) return resolve();
        const s = document.createElement('script');
        s.src = TESSERACT_SRC;
        s.onload = resolve;
        s.onerror = () => reject(new Error('인식 기능을 불러오지 못했습니다.'));
        document.head.appendChild(s);
      }).then(() => Tesseract.createWorker('kor'));
      screenOcrWorkerPromise.catch(() => { screenOcrWorkerPromise = null; }); // 실패하면 다음에 다시 시도
    }
    return screenOcrWorkerPromise;
  }

  const OCR_INITIALS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const OCR_VOWELS = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
  const OCR_FINALS = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
  const OCR_SIMILAR_CONSONANTS = ['ㅁㅇ', 'ㅇㅎ', 'ㄱㅋ', 'ㅂㅍ', 'ㅅㅈ'];
  const OCR_SIMILAR_VOWELS = ['ㅜㅡ', 'ㅗㅛ', 'ㅏㅑ', 'ㅓㅕ', 'ㅐㅔ', 'ㅏㅘ', 'ㅓㅝ'];

  function screenOcrSyllableCost(a, b) {
    const x = a.charCodeAt(0) - 0xac00, y = b.charCodeAt(0) - 0xac00;
    if (x < 0 || x >= 11172 || y < 0 || y >= 11172) return 100;
    const split = n => [OCR_INITIALS[Math.floor(n / 588)], OCR_VOWELS[Math.floor(n / 28) % 21], OCR_FINALS[n % 28]];
    const before = split(x), after = split(y);
    let cost = 0;
    for (let i = 0; i < before.length; i++) {
      if (before[i] === after[i]) continue;
      const pairs = i === 1 ? OCR_SIMILAR_VOWELS : OCR_SIMILAR_CONSONANTS;
      cost += pairs.some(pair => pair.includes(before[i]) && pair.includes(after[i])) ? 30 : 75;
    }
    return Math.min(cost, 100);
  }

  function screenOcrEditDistance(a, b, byShape = false) {
    const step = byShape ? 100 : 1;
    const prev = Array.from({ length: b.length + 1 }, (_, j) => j * step);
    for (let i = 1; i <= a.length; i++) {
      let diag = prev[0];
      prev[0] = i * step;
      for (let j = 1; j <= b.length; j++) {
        const tmp = prev[j];
        const cost = a[i - 1] === b[j - 1] ? 0 : byShape ? screenOcrSyllableCost(a[i - 1], b[j - 1]) : step;
        prev[j] = Math.min(prev[j] + step, prev[j - 1] + step, diag + cost);
        diag = tmp;
      }
    }
    return prev[b.length];
  }

  // 인식 결과의 줄을 공백 단위 토큰으로 나눈다. 한글은 Tesseract의 words가 글자 하나씩이라 줄 글자를 공백으로 자르고,
  // 토큰 신뢰도는 그 토큰을 이루는 글자들(words) 중 가장 낮은 값으로 한다.
  function splitScreenOcrTokens(lines) {
    const tokens = [];
    for (const line of lines) {
      const words = (line.words || []).slice();
      for (const raw of (line.text || '').split(/\s+/).filter(Boolean)) {
        let len = 0, conf = 100;
        while (words.length && len < raw.length) {
          const w = words.shift();
          len += (w.text || '').length;
          conf = Math.min(conf, w.confidence || 0);
        }
        tokens.push({ text: raw, confidence: conf });
      }
    }
    return tokens;
  }

  // 토큰마다 캐릭터풀에서 정확히 같은 이름 + 한두 글자 차이 후보를 찾는다. 후보가 없는 토큰(파티, 모집중 등)은 버린다.
  // rosterNames(지금 참여캐릭 + 일정표 편성)는 짧은 이름도 두 글자 차이까지 후보로 본다 - 금색 장식 글꼴 영문처럼
  // 일부가 깨져 읽히는 경우("AP포탈" → "사포탈"). 글자 수 차이가 같으면 한글 자모 모양, 그 다음 명단을 본다.
  function matchScreenOcrTokens(tokens, rosterNames, names) {
    const poolNames = [...new Set(names)];
    const roster = new Set(rosterNames || []);
    const items = [];
    const seen = new Set();
    for (const w of tokens) {
      const text = (w.text || '').replace(/[^0-9A-Za-z가-힣]/g, '');
      if (text.length < 2 || seen.has(text)) continue;
      const exact = poolNames.includes(text);
      // 정확히 일치하면 바꿔 고를 후보는 한 글자 차이만, 일치하지 않으면 긴 이름은 두 글자 차이까지(최대 5개).
      const maxDist = exact || text.length <= 4 ? 1 : 2;
      const near = poolNames
        .filter(n => n !== text)
        .map(n => ({ n, d: screenOcrEditDistance(n, text), r: roster.has(n) }))
        .filter(x => x.d <= maxDist || (!exact && x.r && x.d <= 2 && x.d <= x.n.length - 2))
        .map(x => ({ ...x, shape: screenOcrEditDistance(x.n, text, true) }))
        .sort((a, b) => a.d - b.d || a.shape - b.shape || b.r - a.r)
        .slice(0, 5)
        .map(x => x.n);
      if (!exact && !near.length) continue;
      seen.add(text);
      const conf = Math.round(w.confidence || 0);
      const sure = exact && (!near.length || conf >= SCREEN_OCR_SURE_CONF);
      items.push({ text, conf, candidates: exact ? [text, ...near] : near, choice: sure ? 0 : null });
    }
    return items;
  }

  return { loadScreenOcrWorker, screenOcrEditDistance, splitScreenOcrTokens, matchScreenOcrTokens };
})();
