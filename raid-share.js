// 진행 중 레이드 화면 공유는 [화면 공유]를 처음 누를 때 불러온다.
// 운영 승격 때는 이 파일을 raid-share.js로 복사한다(index.html은 raid-share.js를 불러옴).
// index.html의 전역을 사용한다. 일반 <script> 사이에서는 최상위 let/const도 공유된다.
//
// 하는 일(게임 창을 공유받아 2초마다 일부만 읽는다. 화면은 이 PC 안에서만 처리하고 어디에도 보내지 않음):
//  1) 입장 창(가운데): 레이드/난이도/남은 골드 횟수를 읽어 내 캐릭터가 여기서 골드를 받아도 되는지 판단,
//     받지 말아야 하면 "삐삐" 소리 + 사이트 알림창, 괜찮으면(골드 받기/소진) 읽었다는 표시로 "삐" 한 번 - 다른 소리가 났으면 생략(2026-11-27).
//  2) 강조한 사용자의 이번 캐릭터는 직접 선택하거나 모집창의 노란 이름으로 확인한다.
//     관리자 전체 명단은 입장 후 별도로 읽는다.
//  3) 레이드 안 왼쪽 위: "골드 보상 설정"으로 골드 알림 자동 닫기, 마지막 관문 뒤 "나가기" 버튼으로 레이드 끝 판정
//     (일정표 밖이면 내 캐릭터 완료 체크, 일정표 레이드면 관리자 모드에서 [완료 처리] 누른 것처럼 처리).
//  4) [ESC 읽기] 버튼(수동): 게임 메뉴 레이드 목록으로 캐릭터 현황 완료 체크를 맞춘다(체크 표시가 확인된 항목만 추가).
(function () {
  'use strict';

  const TICK_MS = 2000;
  const SELF_RECHECK_MS = 15000;       // 같은 노란 이름도 주기적으로 OCR로 재검증한다.
  const PARTY_FRESH_MS = 3 * 60 * 1000;
  const ROSTER_WATCH_MS = 30 * 1000;  // 레이드 시작 후 관리자 참여자 목록을 읽는 최대 시간
  // 관리자의 이름 표시가 켜진 게임 화면 기준. 오른쪽 목록은 1756×987 실측으로,
  // 미니맵 아래에 있고 왼쪽보다 줄 간격이 넓다. 제목, 번호, 직업 아이콘은 제외한다.
  const INRAID_PARTIES = [
    { side: 'left', region: { x: 28 / 1720, y: 322 / 963, w: 165 / 1720, h: 92 / 963 } },
    { side: 'right', region: { x: 1587 / 1756, y: 303 / 987, w: 163 / 1756, h: 108 / 987 } }
  ];
  const ROSTER_NAME_READS = 2;
  const END_WATCH_MS = 90 * 60 * 1000; // 입장 창 뒤 레이드 끝("나가기")을 기다리는 최대 시간
  // 입장 창은 항상 가운데라 화면 비율로 충분하다(1337~1919px 창모드 스샷 4장 기준 + 여유).
  const DIALOG_REGION = { x: 0.385, y: 0.27, w: 0.23, h: 0.46 };
  const GAME_RAID_ALIASES = RaidRules.aliases;

  let stream = null, video = null, tickWorker = null, busy = false;
  let frame = null;                    // 재사용 캔버스(매 박자 전체 프레임)
  let dialogOpen = false, dialogClosedAt = 0;
  let lastEntrySample = -Infinity;
  let entryGoldSamples = 0;
  let captureLayout = null;
  let endWatch = null;                 // { famKey, diffKey, charName, wild, until } 레이드 끝("나가기") 대기
  const rememberedCharacters = new Map();
  let escOcrCandidate = null;
  let lastEscTitle = null, lastEscName = '', lastEscNameAt = 0;
  let lastShareRoute = null, lastHudDiagnostic = null;
  let lastSlowFrameAt = -Infinity;
  const ESC_LAYOUT_THRESHOLD = .78;
  const ESC_TITLE_REGION = {x:.444,y:.073,w:.112,h:.057};
  // 게임 캡처에서 얻은 소형 명암 표본. 화면 분류에만 사용한다.
  const ESC_LAYOUT = { width:36,height:12,samples:['ExYPFRQTFRQXGBocHR8hIiUuMyMgHxwbGBgXFRMTERUSERESFhUSFhIYFRgaHB0fISUnLSsxNyQxJSAeHBwaGBcXFBIUExkSFhQZUF1bbs/eNCCnry1Q3DM0PS9dZU25rtYcqaQYGBYXFBQVHRYcLyP0MMr1LNBQPNxA8TAsLi3zRvCRavMef38bGhsWHhUdFRgUHhv2OMv2JfglKvJE8TIoMS31UO6/ZvQgi4EfHBsiGRobFSAYIyfLbsr0IZSloaJC7S8wPC33R++XZfQyK9TT09iEICcaGBwbHvUeN8r0JSpLMTM7nTA3SDDwS/GPavMvXVlSV09VFh0aGhsfgSIcOczzJTvF29bX9TBIcjJDdnOQbvQzN69uhpUtHBobIB4kICAkOcv3Kz6yfT5T8zE/ZzAtWk+bf/Q4GqdeeI8bGxgdKCAsIyMkN8vzXz6suqm29SsrRSkpd2KmhfExK75ogZEcHRkjLCU0MSwmKSs0ZXRoRnNndSwrPCN9h2pwbSU6YCkfHx0lKjUxMSoyJjtLT0dmQXZyY2ePmjN0PlZXiXqMTUBybCsgLFpONCVJ','FRgVFxUaFRUcHBwcISIiIjIyNS4iIhwcHBwbFRUVFRYVFRUVGBUaFR0VHBwcHCIiJSgtMTI5OC0uIyIiHhwcHBsVFRUZFRsVGhUY9vb0yUb1Ipnb9jCHuS4tM0f29qr2VL0c9SAcHBgVFRUVFhoVIyLrwEH1JfYncrGBtC4rKy72ba/2TbUf9RwcHBwcKRUeFSAbHj7x8EX1J/YngquEuS4uLzL2fvb2TrUk9R8cHBwmHBUdFRYdHPMgwkb1J3nu9TyKui8xMDD2hbH2TrU2IiEgIx0cHB8cHhwj5lUiw0X1Jz1iT1dtXzQ9OTL27q32cMJi9vb29vbmHCEcKBwlIiIiwlr1KE/2MzSKuV+Gf2RUUyz2TcAiHfY66CMcHB8cKSEiIiIiwk31Uyv2Q0CTuy09MC5BXTL2brtGHPYd6CMcHBwcJiQiIiIn4rznbV2r6ebqtSsrKSdfeTTqwOBFUeU95GYcHBwcIiYnQDxFMzJyOXhnP299kC5GKS2HlFqXVidrWxwcI1RAQyYjKScyK0RQXVddR3R9c3KXnj2aM4WTkoKZQ3d3bUolYllPIiUv'] };
  const RAID_LAYOUT = { width:36,height:10,samples:['ExMVHBobHhseHx0dHyAeGRsXGhgZGB0cJhsaGBcaFhUYGRoaExMVFh0fIx8jIR8cGhscHBobGRcaFxgZGB4dHxgYGhcVFhoZEhEaFR0sUFMoISAbGxwZGxsdGxoWHxsgFR0dHBsaGCVDJxUZEBQUGx5F0s9GHh8bGxcYGhkWGRYgFxwYGx0cGhcWGjRxSDUWDhcQFl9T0NJWQCAdHBocHBobHx0bHBwZHBsdHBkZQ0mJSCwnEhIRFENX1dNbQB4fIikzNz1DREJDRkI+ODEoIh4UHTKXQScnEg8SFktV0NJhTll3jaa8wsTI0NvYzsfDvbSgjHRNKDSVSC4sEw8SEj5L1c9QQS43R1diYWFgYWViXWNhZF9URz4rJTiLUC4qEQ4QD0lPz9JVTxcXFBkeISUsMDE0MSwoIyAeHB0SJTdjRSAnDg4QFSAmPTomIxgYFRcXGBoYGRwpGxobHRocHBsYEwsXDgwV','FhQXGhscHx0dHxwdHh4cGRsWHBUbGB0ZJRkaFhQYFRMWFhYXExMXFx0fIyEjISAdHBwcGRoZFxcYExcUFhwcHRgYGRcWFhgXEhMZFh8tT1IqIiEdHxwaGxsfGBoXHBceExoaGhkYFSZDJxQYERMVGyFG0c5HHyAdGxoZGRkWFxMbFBkXFhgYFhQTGDJxSDQWEBYRGF9T0NJVPiIeHBocHBwaHh0cGRoYGxkcGBQUQkqJSCwoDRMRF0JX1dRcQSAhIikzNz5DRURFRUI6OjEoIhwTHjKXQScmEQwTGExV0dJgTVt3j6W7wcPI0N3Zz8jBwbSjjXVQKDSVSC4rEg0VFT9L1c9OPy04R1dgYGFhY2RiXWNeZWBTR0AoJTiLUC4qEgwVEElN0NJVTxYWExgeISYrMDAzLyskIx0bGhsOJTdjRSAmDw8QFR8mPTokIRYWFBYVFxUWGBgZFxUVGRUaGhsYFAsXDgoT'] };
  const RAID_LAYOUT_REGION = {x:.0289,y:.106,w:.0901,h:.0374};
  const ESC_NAME_REGION = {x:.107,y:.779,w:.091,h:.031};
  let partyReadRequested = false;
  const confirmedLobbyRosters = new Set();
  let nextCharacter = null;        // 입장 전 선택한 캐릭터. 다음 레이드가 잡히면 소모한다.
  let completedRaid = null;            // 완료 화면이 남아 있는 동안 같은 종료를 다시 처리하지 않는다.
  let rosterWatch = null;
  let rosterEntry = null;
  const rosterAttempted = new Set();   // 입장 창이 새로 뜨기 전까지 같은 레이드 재시도 금지
  const ESC_WAIT_MS = 45000;           // [ESC 읽기] 누른 뒤 게임 메뉴를 기다리는 시간
  let escRequest = null;               // 수동 주간 완료 동기화
  let detectedSelf = null;             // 확정 이름과 검증 중인 후보를 따로 보관한다.
  let lastLobbyRecord = '';
  const logs = [];

  // ─── 시작/중지 ───────────────────────────────────────────
  async function start(mediaStream) {
    stop(true);
    stream = mediaStream;
    video = document.createElement('video');
    video.muted = true; video.srcObject = stream;
    await video.play();
    stream.getVideoTracks()[0].addEventListener('ended', () => stop());
    frame = document.createElement('canvas');
    if (recOn()) recPrune();
    renderBar();
    renderRecBtn();
    setHeaderActive(true);
    setStatus('인식 데이터 준비 중...');
    await loadScreenOcrWorker();
    const s = stream.getVideoTracks()[0].getSettings();
    log(`공유 시작 ${s.width}x${s.height}`);
    setStatus('화면 공유 중 · 모집창에서 본인 확인 및 입장 감시 중');
    // 탭이 가려져도 박자가 늦춰지지 않게 워커 안 타이머를 쓴다.
    const src = `setInterval(() => postMessage(0), ${TICK_MS});`;
    tickWorker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    tickWorker.onmessage = onTick;
  }

  let englishWorker;
  function stop(silent) {
    englishWorker?.then(w=>w.terminate()).catch(()=>{});
    englishWorker=null;
    if (tickWorker) tickWorker.terminate();
    tickWorker = null;
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null; video = null; endWatch = null; rosterWatch = null; escRequest = null; dialogOpen = false;
    goldWatch = null;
    nextCharacter = null;
    rememberedCharacters.clear();
    partyReadRequested = false;
    confirmedLobbyRosters.clear();
    escOcrCandidate = null;
    lastEscTitle = null;
    lastEscName = '';
    lastEscNameAt = 0;
    lastShareRoute = lastHudDiagnostic = null;
    lastSlowFrameAt = -Infinity;
    detectedSelf = null;
    lastLobbyRecord = '';
    partyShots.length = 0;
    captureLayout = null;
    lastEntrySample = -Infinity;
    completedRaid = null;
    document.getElementById('shareTempConfirm')?.remove();
    rosterEntry = null;
    rosterAttempted.clear();
    setHeaderActive(false);
    const bar = document.getElementById('raidShareBar');
    if (bar) bar.remove();
    if (!silent) log('공유 중지');
  }

  function isActive() { return !!stream; }

  // ─── 박자 ───────────────────────────────────────────────
  async function onTick() {
    if (!stream || busy || !video || !video.videoWidth) return;
    busy = true;
    const started = performance.now();
    try {
      grabFrame();
      if (partyReadRequested) {
        partyReadRequested = false;
        await readLobbyForTempRaid(frame);
      } else await processFrame(frame);
    } catch (e) {
      log('오류: ' + (e && e.message ? e.message : e));
    } finally {
      const elapsed = performance.now()-started;
      if (elapsed > TICK_MS && recOn() && started-lastSlowFrameAt > 30000) {
        lastSlowFrameAt = started;
        rec('slow-frame',{elapsedMs:Math.round(elapsed),intervalMs:TICK_MS,route:lastShareRoute?.route});
      }
      busy = false;
    }
  }

  function grabFrame() {
    if (frame.width !== video.videoWidth || frame.height !== video.videoHeight) {
      frame.width = video.videoWidth; frame.height = video.videoHeight;
    }
    frame.getContext('2d').drawImage(video, 0, 0);
  }

  // 한 프레임 처리(시험 때는 스샷 캔버스를 바로 넣을 수 있게 분리).
  const screenLayoutCanvas = document.createElement('canvas');
  const screenLayoutContext = screenLayoutCanvas.getContext('2d',{willReadFrequently:true});

  function screenLayoutScore(f, region, layout) {
    const {width,height} = layout;
    if (screenLayoutCanvas.width !== width) screenLayoutCanvas.width = width;
    if (screenLayoutCanvas.height !== height) screenLayoutCanvas.height = height;
    const templates = layout.decoded ||= layout.samples.map(sample=>{
      const pixels = Uint8Array.from(atob(sample),c=>c.charCodeAt(0));
      const mean = pixels.reduce((sum,v)=>sum+v,0)/pixels.length;
      const centered = Float32Array.from(pixels,v=>v-mean);
      return {centered,energy:centered.reduce((sum,v)=>sum+v*v,0)};
    });
    let best = 0;
    for (const dy of [0,-.004,.004]) {
      for (const dx of [0,-.004,.004]) {
        const x = (region.x+dx)*f.width, y = (region.y+dy)*f.height;
        screenLayoutContext.drawImage(f,x,y,region.w*f.width,region.h*f.height,0,0,width,height);
        const rgba = screenLayoutContext.getImageData(0,0,width,height).data;
        const gray = new Float32Array(width*height);
        let sum = 0, squares = 0;
        for (let i=0;i<gray.length;i++) {
          const j = i*4, v = gray[i] = .299*rgba[j]+.587*rgba[j+1]+.114*rgba[j+2];
          sum += v;
          squares += v*v;
        }
        const energy = squares-sum*sum/gray.length;
        if (energy < gray.length*36) continue;
        for (const {centered,energy:reference} of templates) {
          let product = 0;
          for (let i=0;i<gray.length;i++) product += gray[i]*centered[i];
          best = Math.max(best,product/Math.sqrt(energy*reference));
          if (best >= .94) return best;
        }
      }
    }
    return best;
  }

  function recordShareRoute(route, escScore, hudScore) {
    if (!recOn()) return;
    const now = Date.now();
    if (lastShareRoute?.route === route && now-lastShareRoute.at < 30000) return;
    lastShareRoute = {route,at:now};
    rec('screen-route',{route,escScore:Math.round(escScore*100),hudScore:Math.round(hudScore*100),
      raid:endWatch?.famKey,character:endWatch?.charName});
  }

  function recordHudDiagnostic(f, hud, layoutScore, titleKey, buttonText, gold, activeHud, evidence) {
    if (!recOn() || !(endWatch || titleKey || gold || layoutScore >= .55)) return;
    const now = Date.now();
    const signature = JSON.stringify([titleKey,Math.round(layoutScore*10),!!activeHud,gold?.state,hasRaidProgressButton(buttonText || ''),hasExitText(buttonText)]);
    if (lastHudDiagnostic && now-lastHudDiagnostic.at < (lastHudDiagnostic.signature === signature ? 20000 : 4000)) return;
    lastHudDiagnostic = {signature,at:now};
    const region = gameRegion(f,RAID_HUD_REGION);
    rec('hud-diagnostic',{score:Math.round(layoutScore*100),titleKey,text:hud.text,buttonText,goldState:gold?.state,
      active:activeHud,...evidence,region,img:shot(f,region,480)});
  }

  async function processFrame(f) {
    if (escRequest && Date.now() > escRequest.until) escTimeout();
    // 화면을 분류하는 두 영역은 매 프레임 확인하고, 확인된 화면의 상세 판독만 실행한다.
    const escRegion = gameRegion(f,ESC_TITLE_REGION);
    const escScore = screenLayoutScore(f,escRegion,ESC_LAYOUT);
    const hudScore = screenLayoutScore(f,gameRegion(f,RAID_LAYOUT_REGION),RAID_LAYOUT);
    const menu = escScore >= ESC_LAYOUT_THRESHOLD ? null : await readRegion(f,escRegion);
    if (await scanCharacterEsc(f,menu,escRegion,escScore)) {
      recordShareRoute('esc',escScore,hudScore);
      return;
    }
    // 입장창 뒤의 HUD는 입장창이 사라진 다음에 처리한다.
    if (!dialogOpen && await checkHud(f,undefined,hudScore)) {
      recordShareRoute('raid',escScore,hudScore);
      return;
    }
    const dialogRegion = gameRegion(f, DIALOG_REGION);
    const dialogText = await readRegion(f, dialogRegion);
    const dialog = parseDialog(dialogText);
    recordShareRoute(dialog ? 'entry' : 'lobby',escScore,hudScore);
    if (!dialog && recOn() && Date.now() - lastEntrySample >= 15000 &&
        /입장|골드보상|하시겠습니까/.test(dialogText.replace(/\s/g, ''))) {
      lastEntrySample = Date.now();
      rec('entry-candidate', { text: dialogText, region: dialogRegion, img: shot(f, dialogRegion, 450) });
    }
    // 기존 OCR 프레임만 사용한다. 입장 수락 전 설정 변경을 확인할 수 있게 중앙 영역을 남긴다.
    if (!dialog) entryGoldSamples = 0;
    else if (recOn() && entryGoldSamples < 6) {
      rec('gold-entry', {sample: ++entryGoldSamples, dialog, text:dialogText, region:dialogRegion,
        width:f.width, height:f.height, img:shot(f,dialogRegion,800)});
    }
    if (dialog && !dialogOpen) {
      await scanLobbySelf(f, true);
      await onEntryDialog(dialog, f);
    } else if (dialog && dialogOpen) {
      if (dialog.famKey && (!rosterEntry || !endWatch || endWatch.entry !== rosterEntry || rosterEntry.famKey !== dialog.famKey)) await onEntryDialog(dialog, f);
      if (dialog.famKey && dialog.famKey === rosterEntry?.famKey) {
        let updated = false;
        if (!rosterEntry.capacity && dialog.capacity) { rosterEntry.capacity = dialog.capacity; updated = true; }
        if (rosterEntry.left == null && dialog.left != null) { rosterEntry.left = dialog.left; updated = true; }
        if (!rosterEntry.diffKey && dialog.diffKey) {
          rosterEntry.diffKey = dialog.diffKey;
          rosterEntry.diffText = dialog.diffText;
          if (endWatch?.entry === rosterEntry) {
            endWatch.diffKey = dialog.diffKey;
            updated = true;
          }
          log('다음 입장 프레임에서 난이도 확인: ' + dialog.diffText);
        }
        if (updated && endWatch?.entry === rosterEntry && endWatch.charName) {
          closeGoldAlert(); goldWatch = null;
          judgeEntryGold(rosterEntry,endWatch.charName);
        }
      }
    }
    if (!dialog && dialogOpen) dialogClosedAt = Date.now();
    dialogOpen = !!dialog;
    if (endWatch && endWatch.user !== selectedUser) {
      const prior = endWatch;
      beginRaid(prior.entry, prior.inRaid, !!dialog);
    }
    if (!dialog) {
      if (endWatch?.inRaid || endWatch?.escUntil > Date.now()) return;
      if (!endWatch || Date.now() - dialogClosedAt > ENTRY_FLICKER_MS) await scanLobbySelf(f);
    }
  }

  // ─── 영역 읽기 ───────────────────────────────────────────
  // 16:9 게임 창 공유에는 Windows 제목줄이 함께 잡힐 수 있다. 예상 높이와
  // 상단의 단색 띠, 그 아래 게임 화면으로 바뀌는 경계가 모두 맞을 때만 제외한다.
  function gameRegion(f, r) {
    if (!captureLayout || captureLayout.width !== f.width || captureLayout.height !== f.height) {
      const extra = Math.round(f.height - f.width * 9 / 16);
      let top = 0;
      if (extra >= 12 && extra <= 64) {
        const pixels = f.getContext('2d').getImageData(0, 0, f.width, extra + 5).data;
        const at = (x, y) => (y * f.width + x) * 4;
        const delta = (a, b) => Math.max(...[0, 1, 2].map(c => Math.abs(pixels[a + c] - pixels[b + c])));
        const reference = at(Math.floor(f.width / 2), Math.floor(extra / 2));
        let edges = 0;
        for (const pos of [0.3, 0.45, 0.6, 0.75]) {
          const x = Math.floor(f.width * pos);
          if (delta(reference, at(x, Math.floor(extra / 3))) <= 10 &&
              delta(reference, at(x, extra - 4)) <= 10 && delta(reference, at(x, extra + 3)) >= 20) edges++;
        }
        if (edges >= 3) top = extra;
      }
      captureLayout = { width: f.width, height: f.height, top };
    }
    const offset = captureLayout.top / f.height;
    return { x: r.x, y: offset + r.y * (1 - offset), w: r.w, h: r.h * (1 - offset) };
  }

  // 어두운 바탕 밝은 글자 → 흰 바탕 검은 글자, 작은 영역은 키운다(긴 변 1200px 정도면 충분하고 빠르다).
  async function readRegion(f, r, withData) {
    const sx = Math.round(r.x * f.width), sy = Math.round(r.y * f.height);
    const sw = Math.round(r.w * f.width), sh = Math.round(r.h * f.height);
    if (sw < 10 || sh < 10) return withData ? { text: '', data: null } : '';
    const scale = Math.max(1, Math.min(3, 1200 / Math.max(sw, sh)));
    const c = invertedCanvas(f, sx, sy, sw, sh, scale);
    const worker = await loadScreenOcrWorker();
    const { data } = await worker.recognize(c);
    const text = (data.lines || []).map(l => l.text.trim()).filter(Boolean).join('\n');
    return withData ? { text, data, sx, sy, scale } : text;
  }

  function invertedCanvas(f, sx, sy, sw, sh, scale) {
    const c = document.createElement('canvas');
    c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(f, sx, sy, sw, sh, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
    for (let i = 0; i < p.length; i += 4) { const v = 255 - Math.max(p[i], p[i + 1], p[i + 2]); p[i] = p[i + 1] = p[i + 2] = v; }
    g.putImageData(d, 0, 0);
    return c;
  }

  // 화면 전체(긴 변 2000px로 줄여서) 읽기 - 파티창 위치 찾기에만 쓴다.
  async function readFull(f) {
    const scale = Math.min(1, 2000 / Math.max(f.width, f.height));
    const c = invertedCanvas(f, 0, 0, f.width, f.height, scale);
    const worker = await loadScreenOcrWorker();
    const { data } = await worker.recognize(c);
    return { data, scale };
  }

  // 한 줄에서 연속 글자(공백 무시) phrase가 차지하는 위치. 한글은 words가 글자 하나씩이라 이어 붙여 찾는다.
  function phraseBox(line, phrase) {
    const ws = (line.words || []).filter(w => (w.text || '').trim());
    const joined = ws.map(w => w.text.trim()).join('');
    const at = joined.indexOf(phrase);
    if (at < 0) return null;
    let pos = 0; const span = [];
    for (const w of ws) {
      const t = w.text.trim();
      if (pos + t.length > at && pos < at + phrase.length) span.push(w.bbox);
      pos += t.length;
    }
    if (!span.length) return null;
    return { x0: Math.min(...span.map(b => b.x0)), x1: Math.max(...span.map(b => b.x1)), y0: Math.min(...span.map(b => b.y0)), y1: Math.max(...span.map(b => b.y1)) };
  }

  // ─── 입장 창 ─────────────────────────────────────────────
  // 골드 남음: "(엔드 콘텐츠 골드 보상 2회 남음)", 다 받음: "엔드 콘텐츠 골드 보상 횟수 모두 소진".
  // 레이드 줄: "4막 : 파멸의 성채 - [싱글 모드]", "죽음의 계율자, 벨가르딘 - [나이트메어]".
  function parseDialog(text) {
    const compact = text.replace(/\s/g, '');
    const exhausted = compact.includes('모두소진');
    const lm = compact.match(/골드보상([0-2])회남/);
    const rm = text.match(/^(.*\S)\s*-\s*\[([^\]]+)\]/m);
    // 이름 앞에 배경 글자가 섞여 읽히는 경우("}드 빈      죽음의 계율자, …")가 있어 큰 공백 뒤 마지막 덩어리만 쓴다.
    const raidName = rm ? rm[1].split(/\s{3,}/).pop().replace(/^[^0-9A-Za-z가-힣]+/, '').trim() : '';
    const diffText = rm ? rm[2].trim() : '';
    // 성당은 단계마다 게임 안 이름이 다르다(예: 구원의 종탑). 이름을 못 알아보면 "N단계"로 성당을 추정한다.
    const famKey = gameRaidKey(raidName) || (/\d\s*단계/.test(diffText) ? 'cathedral' : null);
    // 골드 줄 OCR이 깨져도 레이드/난이도 줄과 입장 질문이 같이 보이면 감시를 시작한다.
    if (!(compact.includes('입장') && compact.includes('골드보상')) &&
        !(famKey && rm && compact.includes('입장하시겠습니까'))) return null;
    return {
      raidName,
      capacity: Number(text.match(/(?:^|[^0-9])([0-8])\s*\/\s*([48])(?:[^0-9]|$)/m)?.[2]) || 0,
      famKey,
      diffKey: gameDiffKey(diffText),
      diffText,
      left: exhausted ? 0 : (lm ? +lm[1] : null)
    };
  }

  function gameRaidKey(name) {
    if (!name) return null;
    const k = getRaidFamilyKey(name);
    if (k) return k;
    const hit = GAME_RAID_ALIASES.find(([word]) => name.includes(word));
    return hit ? hit[1] : null;
  }

  // 난이도 글자 오타 대비(나이트메이 등) 앞부분으로 맞춘 뒤 normalizeDiff.
  function gameDiffKey(t) {
    t = (t || '').trim();
    if (/나이트|나메/.test(t)) return 'NM';
    if (/싱글/.test(t)) return 'NORMAL';
    return normalizeDiff(t);
  }

  function entryLabel(d) { return `${d.raidName || '?'} [${d.diffText || '?'}]`; }

  async function onEntryDialog(d, f) {
    const raidLabel = entryLabel(d);
    entrySoundFrom = Date.now();
    // 관리자 기록: 입장 창 화면과 직전 본인 이름 판독 결과
    if (f && recOn()) rec('entry', { dialog: d, img: shot(f, FULL_REGION, 1200), party: partyShots.slice() });
    log(`입장 창: ${raidLabel}, 남은 골드 ${d.left === null ? '?' : d.left + '회'}`);
    // 관리자 모드로 화면 공유 중이면 입장 창마다 관리자 유휴 시간(1시간)을 갱신한다 - 레이드가 길거나 이어져도 안 풀리게.
    const admin = isAdminModeActive();
    if (admin) markAdminAction();
    const newEntry = d.famKey && (!rosterEntry || rosterEntry.famKey !== d.famKey || rosterEntry.diffKey !== d.diffKey ||
      Date.now() - dialogClosedAt >= ENTRY_FLICKER_MS);
    if (newEntry) {
      finishRosterWatch('새 입장 창 확인');
      rosterEntry = d;
      rosterAttempted.clear();
      completedRaid = null;
    }
    if (newEntry) beginRaid(d, false);
    else if (!d.famKey && !endWatch) judgeEntryGold(d, null);
  }

  // 입장 창을 제대로 읽었다는 표시로 성공(골드 받기, 골드 소진)일 때만 "삐" 한 번(주의 알림은 "삐삐" 두 번).
  // 이 입장 창에서 이미 다른 소리(인원 확인/자동 변경 "삐삐" 등)가 났으면 안 울린다 - "삐삐"가 들리면 "삐"는 필요 없음(2026-11-27 사용자).
  // 글자 인식이 한두 박자 빠졌다 다시 잡힌 같은 입장 창(닫힌 지 7초 안)만 다시 안 울린다. 누가 거절해서 다시 신청한 입장 창은
  // 닫혀 있던 시간이 그보다 길어 다시 울린다(처음엔 2분 막았는데 재신청 때 안 울리면 인식했는지 모름 - 2026-11-28 사용자).
  const ENTRY_FLICKER_MS = 7000;
  let entrySoundFrom = 0;             // 이번 입장 창(또는 ESC로 이어 판단) 시작 시각 - 이 뒤에 난 소리가 있으면 "삐" 생략
  let lastEntryBeepKey = null;
  function entryBeep(d, charName) {
    if (lastBeepAt >= entrySoundFrom) return;
    const key = [d.famKey, d.diffKey, d.left, charName].join('|');
    if (key === lastEntryBeepKey && Date.now() - dialogClosedAt < ENTRY_FLICKER_MS) return;
    lastEntryBeepKey = key;
    beep(1);
  }

  function judgeEntryGold(d, charName) {
    const raidLabel = entryLabel(d);
    if (d.left === 0) { setStatus(`${raidLabel} - 골드 횟수 소진`); entryBeep(d, charName); return; }
    if (!d.famKey) { setStatus(`${raidLabel} - 골드 판단 대상 레이드 아님`); return; }
    if (!charName) { setStatus(`${raidLabel} - 내 캐릭터를 못 찾음(상단 강조에서 본인 선택)`); return; }
    const j = judgeGold(charName, d.famKey, d.diffKey, d.left, d.capacity);
    if (j.verdict === 'take') entryBeep(d, charName);
    const head = `${charName} · ${raidLabel}`;
    if (j.verdict === 'skip') {
      setStatus(`⚠ ${head}: 골드 받지 마세요 - ${j.why}`, 'warn');
      showGoldAlert('skip', head, j.body || `${j.why || j.reason}\n\n→ 입장 창의 [골드 보상 획득] 체크를 끄고 들어가세요.`);
    } else if (j.verdict === 'unsure') {
      setStatus(`? ${head}: 골드 확인 필요 - ${j.why}`, 'warn');
      showGoldAlert('unsure', head, j.body || j.why || j.reason);
    }
    else if (j.verdict === 'take') setStatus(`✓ ${head}: [골드 보상 획득] 체크 켜기 - ${j.why}`);
    else setStatus(`${head}: ${j.reason}`);
    log(`판단 ${j.verdict}: ${j.reason}`);
  }

  // ─── 골드 알림창 + 레이드 안 골드 보상 설정 확인 ─────────────
  // 골드 알림은 한 창으로: 명백히 받지 말아야 하면 빨강(skip), 애매하면 노랑(unsure, 본인 판단).
  // 입장 후 왼쪽 위 "골드 보상 설정"(앞 아이콘 빨간 X = 끔, 금화만 = 켬, 1762x1016 실측)을 지켜본다.
  //  - 빨강: 시작 전 꺼진(X) 걸 보면 닫고, 켜져 있으면 한 번 더 알린다.
  //  - 레이드를 시작하면 이 줄이 사라지는데(더는 못 바꿈), 그걸 보면 빨강/노랑 모두 닫고 끝낸다.
  //  - 즉 입장 창 때 1번 + 시작 전 1번까지만 알리고, 시작 뒤엔 창을 정리한다. 3분 지나면 그냥 끝.
  const GOLD_ALERT_TITLES = { skip: '⚠ 골드 받지 마세요', unsure: '골드 받을지 확인해 주세요' };
  const GOLD_WATCH_MS = 3 * 60 * 1000;
  const HUD_GONE_MISSES = 2;          // 설정 줄이 2번 연속 안 보이면 레이드 시작으로 본다(글자 인식 실수 대비)
  const RAID_HUD_REGION = { x: 0, y: 0.04, w: 0.17, h: 0.22 };
  let goldWatch = null;               // { kind, head, until, seenHud, misses, realerted }

  function showGoldAlert(kind, head, body) {
    closeGoldAlert();
    notify(kind === 'skip' ? 'warn' : 'caution', `${head}\n\n${body}\n\n※ 레이드 안 왼쪽 위 골드 보상 설정을 확인하면 이 창은 자동으로 닫힙니다.`, GOLD_ALERT_TITLES[kind]);
    goldWatch = { kind, head, until: Date.now() + GOLD_WATCH_MS, seenHud: false, misses: 0, realerted: false };
  }

  function matchesKnownHudTitle(lines, watch) {
    if (!watch?.inRaid) return false;
    const names = [watch.entry.raidName, ...GAME_RAID_ALIASES.filter(([,key])=>key === watch.famKey).map(([name])=>name)]
      .filter(Boolean).map(name=>name.replace(/[^가-힣]/g,'')).filter(name=>name.length >= 4);
    return lines.slice(0,3).some(({text})=>{
      const line = text.replace(/[^가-힣]/g,'');
      return names.some(name=>{
        for (let i=0; i<=line.length-name.length; i++) {
          if (RaidOcr.screenOcrEditDistance(name,line.slice(i,i+name.length)) <= 1) return true;
        }
        return false;
      });
    });
  }

  function hasHudExit(lines) {
    return lines.some(({text})=>/^(나가기|낙가기|내가기)$/.test(text.replace(/[^가-힣]/g,'')));
  }

  // 레이드 안 왼쪽 위를 한 번 읽어 두 감시(골드 알림 / 레이드 끝)에 같이 쓴다. 레이드 안 화면(골드 줄이나 레이드 이름)이 보이면 true.
  async function checkHud(f, hud, layoutScore = 0) {
    if (rosterWatch && Date.now() >= rosterWatch.until && !document.getElementById('shareTempConfirm')) finishRosterWatch('30초 동안 명단을 확정하지 못함', true);
    hud ??= await readRegion(f,gameRegion(f,RAID_HUD_REGION),true);
    const lines = (hud.data && hud.data.lines) || [];
    const gold = goldFromHud(f, hud);
    if (goldWatch) checkGoldSetting(gold);
    const readTitleKey = lines.map(l=>gameRaidKey(l.text)).find(Boolean) || null;
    const matchingLayout = layoutScore >= .80;
    const watch = endWatch;
    const knownTitle = !readTitleKey && matchesKnownHudTitle(lines,watch);
    const sameRaid = !!watch && (readTitleKey === watch.famKey || knownTitle);
    const hudExit = !!watch?.inRaid && sameRaid && hasHudExit(lines);
    const titleKey = readTitleKey || (knownTitle ? watch.famKey : null);
    let buttonText;
    if (titleKey && !gold) {
      buttonText = await readRegion(f,gameRegion(f,RAID_BUTTON_REGION));
    }
    const activeHud = !!titleKey && (!!gold || hasRaidProgressButton(buttonText || '') ||
      (watch?.inRaid && sameRaid && (matchingLayout || hudExit || hasExitText(buttonText))));
    recordHudDiagnostic(f,hud,layoutScore,titleKey,buttonText,gold,activeHud,{readTitleKey,knownTitle,hudExit});
    if (activeHud && !watch && !goldWatch && await canRecoverEndWatch(f,titleKey,buttonText)) {
      const diffKey = lines.map(l => gameDiffKey(l.text)).find(Boolean) || null;
      beginRaid({ famKey: titleKey, raidName: raidShort(titleKey), diffKey, diffText: '', left: null }, true);
      log(`입장 창을 놓쳐 레이드 HUD에서 종료 감시 시작: ${endWatch.charName || '캐릭터 미확인'} ${raidShort(titleKey)}`);
    }
    if (recOn() && endWatch && (gold || titleKey === endWatch.famKey)) {
      const state = gold ? (gold.state || 'unknown') : 'absent';
      if (state !== endWatch.lastGoldSample && (endWatch.goldSamples || 0) < 8) {
        endWatch.lastGoldSample = state;
        endWatch.goldSamples = (endWatch.goldSamples || 0) + 1;
        rec('gold-hud', {state, famKey:endWatch.famKey, charName:endWatch.charName,
          text:lines.map(l=>l.text).join(' '), img:shot(f,gameRegion(f, RAID_HUD_REGION),600)});
      }
    }
    if (activeHud && endWatch && titleKey === endWatch.famKey) {
      detectedSelf = null;
      endWatch.inRaid = true;
      endWatch.goldEditable = !!gold;
    }
    if (activeHud && endWatch && titleKey === endWatch.famKey && gold && !endWatch.charName) await scanOwnPartyName(f,endWatch);
    if (endWatch && (endWatch.inRaid || activeHud)) await checkEnd(f, readTitleKey || (activeHud ? titleKey : null), buttonText, hudExit);
    if (activeHud && !gold && endWatch?.inRaid && !rosterWatch) startRosterWatch(titleKey);
    if (rosterWatch && activeHud && titleKey === rosterWatch.famKey) await readInRaidParty(f);
    return activeHud || matchingLayout;
  }

  // 레이드 이름 아래 버튼만(중단하기/재시작/던전 진행/나가기). 큰 화면에서 막 클리어한 직후의 회색 "나가기"는
  // 왼쪽 위 전체를 읽을 때 뭉개지고 이 부분만 읽으면 잡힌다(1919x1079 스샷 실측).
  const CLEAR_BANNER_REGION = { x:.34, y:.40, w:.32, h:.13 };
  const CLEAR_BANNER_MEMORY_MS = 12000;
  function hasClearBanner(text) {
    return /던전클리어/.test(text.replace(/[^가-힣]/g,''));
  }
  function looksLikeClearBanner(f, r) {
    const w = Math.round(r.w * f.width), h = Math.round(r.h * f.height);
    if (w < 1 || h < 1) return false;
    const pixels = f.getContext('2d').getImageData(Math.round(r.x*f.width),Math.round(r.y*f.height),w,h).data;
    let blue = 0, total = 0;
    for (let y=0; y<h; y+=6) for (let x=0; x<w; x+=6) {
      const i = (y*w+x)*4;
      if (pixels[i+2] > 125 && pixels[i+2]-pixels[i] > 50 && pixels[i+2]-pixels[i+1] > 18) blue++;
      total++;
    }
    return blue / total >= .10;
  }

  const RAID_BUTTON_REGION = { x: 0.035, y: 0.157, w: 0.09, h: 0.03 };
  function hasExitText(text) { return /(나|낙|내)가기/.test((text || '').replace(/\s/g, '')); }
  function hasRaidProgressButton(text) { return /^(중단하기|재시작|던전진행)$/.test(text.replace(/[^가-힣]/g, '')); }

  async function canRecoverEndWatch(f, titleKey, buttonText) {
    const completed = completedRaid;
    if (!completed || completed.famKey !== titleKey) return true;
    // 같은 레이드에 다시 들어가면서 입장 창을 놓친 경우, 진행 버튼이 돌아온 뒤에만 감시를 복구한다.
    const text = buttonText ?? await readRegion(f, gameRegion(f, RAID_BUTTON_REGION));
    if (completedRaid !== completed) return false;
    completed.activeReads = hasRaidProgressButton(text) ? completed.activeReads + 1 : 0;
    if (completed.activeReads < END_CONFIRM_READS) return false;
    completedRaid = null;
    return true;
  }

  function raidShort(k) { return RAID_SHORT_NAME[k] || k; }

  // ─── 레이드 끝 감시 ──────────────────────────────────────
  // 마지막 관문을 깨면 왼쪽 위 버튼이 "나가기"로 바뀌고 이때 보상도 들어온다(중단하기/재시작/던전 진행에는 "가기"가 없음).
  // 바로 뒤 컷신(길이는 로딩·자동 스킵에 따라 사람마다 다름) 동안은 안 보이다가 다시 보이고, 컷신 전에도 4초쯤 보여
  // 2초 박자로 1~2번은 잡힌다(2026-11-21 벨가 나메 종료 영상 실측, "낙가기/내가기"로도 읽혀 "가기"만 본다).
  // 위 레이드 이름도 입장 창과 같은 계열일 때만 인정한다. 입장 창에서 시작해 나가기를 보거나, 다음 입장 창이 뜨거나,
  // 1시간 반이 지나면 끝낸다. 중간 관문만 깨고 나가면 버튼이 "던전 진행"이라 끝으로 안 본다.
  const END_CONFIRM_READS = 2;
  function startEndWatch(d, charName, inRaid = false) {
    endWatch = {
      famKey: d.famKey, diffKey: d.diffKey, charName, user: selectedUser, entry: d, inRaid,
      until: Date.now() + END_WATCH_MS, exitReads: 0, escUntil: 0,
      scheduled: !!myProgressTarget(d), wild: !!charName && isWildTarget(charName, d.famKey)
    };
  }

  // 동료 레이드에서도 관리자의 이름 표시가 켜져 있으면 왼쪽 파티 목록에 본인이 보인다.
  async function scanOwnPartyName(f, watch) {
    if (!isAdminModeActive() || watch.user !== selectedUser || watch.entry.capacity > 0) return;
    if (Date.now() < (watch.nextOwnPartyRead || 0)) return;
    const own = ownCharacterNames();
    if (!own.length) return;
    watch.nextOwnPartyRead = Date.now() + 2500;
    const region = gameRegion(f,{x:28/1760,y:331/990,w:164/1760,h:94/990});
    const ocr = await readPartyNames(f,region,false);
    if (endWatch !== watch || watch.charName || watch.user !== selectedUser) return;
    const names = [...new Set(readPartyRowNames(ocr,Math.round(region.h*f.height),new Set(own)).flatMap(row=>row.names))];
    const candidate = names.length === 1 ? names[0] : null;
    watch.ownPartyReads = candidate && candidate === watch.ownPartyCandidate ? (watch.ownPartyReads || 0)+1 : 1;
    watch.ownPartyCandidate = candidate;
    if (candidate && watch.ownPartyReads >= 2) confirmCharacter(watch,candidate,'레이드 내 파티 목록');
  }

  // 완료 확인창을 취소하면 진행 버튼이 연달아 3번 보인 뒤부터 다시 잡는다.
  // 컷신이나 OCR 누락으로 잠깐 안 보였다 돌아오는 같은 "나가기"는 무시한다.
  const END_REARM_CLEAR = 3;
  async function checkEnd(f, titleKey, buttonText, hudExit = false) {
    const w = endWatch;
    if (Date.now() > w.until) {
      log(`레이드 끝 감시 그만: ${raidShort(w.famKey)} - 시간 지남`);
      completedRaid = { famKey: w.famKey, activeReads: 0 };
      endWatch = null;
      detectedSelf = null;
      partyShots.length = 0;
      renderCharacterPicker();
      return;
    }
    if ((!isAdminModeActive() && !w.inRaid) || (titleKey && titleKey !== w.famKey)) {
      w.exitReads = 0;
      return;
    }
    // 전체 HUD의 나가기는 같은 레이드에서 클리어 배너와 함께 잡힌 경우에만 인정한다.
    // 이미 입장·레이드 시작을 확인한 뒤에는 제목 OCR이 잠깐 흔들려도 전용 버튼 영역은 계속 읽는다.
    // 나가기 두 번 또는 최근 던전 클리어 배너와 나가기 한 번을 요구한다.
    const region = gameRegion(f, RAID_BUTTON_REGION);
    const text = buttonText ?? await readRegion(f, region);
    if (endWatch !== w) return;
    const exitButton = hasExitText(text);
    let exit = exitButton;
    const bannerRegion = gameRegion(f,CLEAR_BANNER_REGION);
    const progress = hasRaidProgressButton(text);
    if (progress && (w.exitReads || w.hudExitAt != null)) {
      w.clearBannerAt = undefined;
      w.hudExitAt = undefined;
    }
    const hudOnlyExit = hudExit && !progress && w.rearm == null;
    const now = Date.now();
    const firstHudExit = hudOnlyExit && !(now-w.hudExitAt <= CLEAR_BANNER_MEMORY_MS);
    if (hudOnlyExit) w.hudExitAt = now;
    if (w.inRaid && w.rearm == null && (exitButton || hudOnlyExit || looksLikeClearBanner(f,bannerRegion))) {
      const bannerText = await readRegion(f,bannerRegion);
      if (endWatch !== w) return;
      if (hasClearBanner(bannerText)) {
        w.clearBannerAt = Date.now();
        if (recOn() && !w.clearBannerLogged) {
          w.clearBannerLogged = true;
          rec('clear-banner',{famKey:w.famKey,text:bannerText,img:shot(f,bannerRegion,600)});
        }
      }
    }
    const hasRecentBanner = Date.now()-w.clearBannerAt <= CLEAR_BANNER_MEMORY_MS;
    const corroborated = hasRecentBanner && w.rearm == null && (exitButton || Date.now()-w.hudExitAt <= CLEAR_BANNER_MEMORY_MS);
    const evidence = corroborated ? (exitButton ? 'clear-banner+exit' : 'clear-banner+hud-exit') : 'repeated-exit';
    // 나가기 버튼이 가려지면 실제 결과 패널의 두 문구를 함께 확인한다.
    if (!exit && w.inRaid && !hasRaidProgressButton(text) && w.rearm == null) {
      const result = await readRegion(f, gameRegion(f,{x:.817,y:.045,w:.177,h:.105}));
      if (endWatch !== w) return;
      exit = /던전종료/.test(result.replace(/\s/g,'')) && /최종보상/.test(result.replace(/\s/g,''));
    }
    if (recOn() && (firstHudExit || (!w.exitReads && exit && w.rearm == null) || !w.lastSampleAt || Date.now() - w.lastSampleAt >= 60000)) {
      w.lastSampleAt = Date.now();
      rec('end-button', { famKey: w.famKey, titleKey, text, exit, hudExit:hudOnlyExit, clearBanner:hasRecentBanner, region, img: shot(f, region, 300) });
    }
    if (endWatch.rearm != null) {
      endWatch.rearm = hasRaidProgressButton(text) ? endWatch.rearm + 1 : 0;
      if (endWatch.rearm >= END_REARM_CLEAR) { delete endWatch.rearm; endWatch.clearBannerAt = undefined; endWatch.hudExitAt = undefined; log(`레이드 끝 감시 다시 켬: ${endWatch.charName} ${raidShort(endWatch.famKey)}`); }
      return;
    }
    endWatch.exitReads = exit ? endWatch.exitReads + 1 : 0;
    if (endWatch.exitReads < END_CONFIRM_READS && !corroborated) return;
    document.getElementById('shareTempConfirm')?.remove();
    endWatch = null;
    detectedSelf = null;
    partyShots.length = 0;
    completedRaid = { famKey: w.famKey, activeReads: 0 };
    renderCharacterPicker();
    rosterAttempted.add(w.famKey);
    if (rosterWatch && rosterWatch.famKey === w.famKey) finishRosterWatch('레이드 종료 확인');
    log(`레이드 끝(나가기): ${w.charName || '캐릭터 미확인'} ${raidShort(w.famKey)}`);
    if (recOn()) rec('end', { charName: w.charName, famKey: w.famKey, evidence, img: shot(f, FULL_REGION, 1200) });
    if (w.user !== selectedUser) return;
    const scheduled = w.scheduled || myProgressTarget(w.entry);
    if (scheduled) {
      // 캐릭터 교체로 일정표에 없는 캐릭터를 골라도 개인 완료로 잘못 기록하지 않는다.
      if (isAdminModeActive()) finishScheduled(w).catch(e => log('완료 처리 오류: ' + (e.message || e)));
      return;
    }
    if (!ownCharacterNames().includes(w.charName)) {
      setStatus(`${raidShort(w.famKey)} 종료 · 캐릭터를 확인하지 못했습니다. 캐릭터 현황에서 완료를 확인해 주세요.`, 'warn');
      return;
    }
    if (w.wild && isWildTarget(w.charName, w.famKey)) await finishWild(w);
  }

  // 일정표 밖 레이드 = 이미 체크됐거나, 잠겼거나, 일정표(남은 칸)/진행중 레이드에 들어 있으면 아님(그 레이드 완료 처리로 체크된다).
  function isWildTarget(charName, famKey) {
    if (getCharRaidStatus(charName, famKey)) return false;
    if (isRaidCheckLocked(charName, famKey) || scheduledPendingRow(charName, famKey)) return false;
    if (inProgressTargets().some(t => t.famKey === famKey && t.slots.some(s => s.name === charName))) return false;
    const c = characterPoolData.find(x => x.name === charName);
    return !!c && RAID_DEFINITIONS.some(r=>r.key===famKey);
  }

  // 일정표 밖: 캐릭터 현황 개별 완료로 체크(캐릭터 현황에서 직접 누를 때와 같은 저장).
  async function finishWild(w) {
    const name = raidShort(w.famKey);
    beep();
    if (!await setManualClear(w.charName, w.famKey, true)) return;
    log(`완료 체크: ${w.charName} ${name} (일정표 밖 레이드)`);
    setStatus(`✓ ${w.charName} ${name} 완료 체크함 (안 갔으면 캐릭터 현황에서 해제)`);
  }

  // 일정표 레이드(관리자 모드만): 내가 든 진행중 레이드(사람당 하나뿐)가 이 레이드면 [완료 처리]를 누른 것처럼 한다.
  //  - 같은 조에 다음 레이드가 있으면 "완료 처리 / 다음 레이드 진행" 확인창만 띄운다(고르는 건 사람).
  //  - 다음 레이드가 없으면 확인창 없이 바로 완료 처리한다.
  // 관리자 모드가 아니면 아무것도 안 한다(공유하는 사람마다 안내가 뜨면 헷갈림 - 2026-11-22 사용자 결정, [기록]에만 남김).
  // 누른 시점에 Raid_Status를 다시 받아 이미 완료/취소됐으면 아무것도 안 한다.
  async function finishScheduled(w) {
    const name = raidShort(w.famKey);
    if (!isAdminModeActive()) { log(`레이드 끝: ${w.charName} ${name} - 관리자 모드가 아니라 그대로 둠`); return; }
    markAdminAction();
    const t = myProgressTarget(w.entry);
    if (!t) { log(`레이드 끝: ${w.charName} ${name} - 내가 든 진행중 레이드가 없음`); return; }
    const head = t.block.title;
    const blockDiff = normalizeDiff(t.rawRaidTitle);
    if (w.diffKey && blockDiff && blockDiff !== w.diffKey) {
      log(`완료 처리 안 함: 진행중 레이드(${head})와 난이도가 다름`);
      setStatus(`${w.charName} ${name} 레이드 끝 - 진행중 레이드(${head})와 난이도가 달라 그대로 둠`, 'warn');
      return;
    }
    await refreshSheets(['Raid_Status'], true);
    const fresh = getRaidStatusFor(t.sheetId, t.blockIndex, t.rawRaidTitle);
    if (!fresh || fresh.status !== '진행중') {
      const why = fresh && fresh.status === '완료' ? '이미 완료됨' : '진행중 아님';
      log(`완료 처리 안 함: ${head} - ${why}`);
      setStatus(`${head} 끝 - ${why}`);
      return;
    }
    const slots = getEffectiveBlockSlots(t.sheetId, t.blockIndex, t.rawRaidTitle).slots;
    if (w.charName && !slots.some(s => s.name === w.charName)) {
      log(`완료 처리 보류: ${head} - 실제 캐릭터 ${w.charName}와 참여 명단 불일치`);
      setStatus(`${head} 종료 · 참여 명단에서 ${w.charName} 확인 후 완료해 주세요`, 'warn');
      openRaidProgressModal(t.sheetId, t.blockIndex, t.rawRaidTitle, head);
      notify('info');
      return;
    }
    const nextBlock = (sheetsDataStore[t.sheetId] && sheetsDataStore[t.sheetId].blocks[t.blockIndex + 1]) || null;
    const nextInfo = nextBlock ? getRaidStatusFor(t.sheetId, t.blockIndex + 1, nextBlock.rawTitle) : null;
    const hasNext = !!nextBlock && !(nextInfo && nextInfo.status === '완료');
    notify('info');
    if (hasNext) {
      log(`완료 처리 창 띄움: ${head} (다음 레이드 있음)`);
      setStatus(`✓ ${head} 끝 - 완료 처리 / 다음 레이드 진행을 골라 주세요`);
      // 진행중 창을 열고 그 [완료 처리]를 누른 것과 똑같이(같은 확인창, 취소하면 진행중 창이 남는다).
      openRaidProgressModal(t.sheetId, t.blockIndex, t.rawRaidTitle, head);
      await completeRaidBlock();
      // 취소했으면(아직 진행중) 같은 레이드 끝 감시를 다시 건다 - 잘못 뜬 창이었으면 진짜 끝에서 다시 뜨게.
      const after = getRaidStatusFor(t.sheetId, t.blockIndex, t.rawRaidTitle);
      if (after && after.status === '진행중' && !endWatch) {
        endWatch = { ...w, until: Date.now() + END_WATCH_MS, rearm: 0 };
        log(`완료 처리 취소: ${head} - 진행 버튼 확인 후 종료를 다시 감시`);
      }
      return;
    }
    if (isRaidProgressModalOpen()) closeRaidProgressModal();
    showSavingOverlay('레이드 완료 처리 중...');
    try {
      await doCompleteRaidBlock(t.sheetId, t.blockIndex, t.rawRaidTitle);
    } finally {
      hideSavingOverlay();
    }
    // 이걸로 모든 레이드가 끝나면 서버가 바로 다음 주로 넘겨 Raid_Status 줄이 없어진다(2026-11-29 주간 마지막 세르카가
    // "실패"로 뜬 일). 저장이 실패하면 진행중 그대로 남으므로, 진행중이 아니면 성공으로 본다.
    const done = getRaidStatusFor(t.sheetId, t.blockIndex, t.rawRaidTitle);
    if (!done || done.status !== '진행중') {
      const wk = done && done.status === '완료' ? '' : ' - 이번 주 레이드가 모두 끝나 다음 주로 넘어감';
      log(`자동 완료 처리: ${head} (다음 레이드 없음${wk})`);
      setStatus(`✓ ${head} 완료 처리함 (다음 레이드 없음${wk})`);
    } else {
      log(`자동 완료 처리 실패: ${head}`);
      setStatus(`${head} 완료 처리 실패 - 직접 [완료 처리]를 눌러 주세요`, 'warn');
    }
  }

  async function setManualClear(charName, famKey, on) {
    const ok = await saveClearState(charName, famKey, on);
    if (!ok) log('완료 상태 저장 실패: '+charName+' '+famKey);
    return ok;
  }

  function checkGoldSetting(hud) {
    if (Date.now() > goldWatch.until) { goldWatch = null; return; }
    const state = hud ? hud.state : null;
    if (!hud) {
      if (goldWatch.seenHud && ++goldWatch.misses >= HUD_GONE_MISSES) {
        log('레이드 시작(골드 보상 설정 사라짐) - 골드 알림 정리');
        closeGoldAlert();
        setStatus(`${goldWatch.head}: 레이드 시작`);
        goldWatch = null;
      }
      return;
    }
    goldWatch.seenHud = true; goldWatch.misses = 0;
    if (goldWatch.kind === 'skip' && state === 'off') {
      closeGoldAlert();
      setStatus(`✓ ${goldWatch.head}: 골드 꺼진 것 확인`);
      log('레이드 안 골드 보상 설정: 꺼짐 확인');
      notify('info');
      goldWatch = null;
    } else if (goldWatch.kind === 'skip' && state === 'on' && !goldWatch.realerted) {
      goldWatch.realerted = true;
      log('레이드 안 골드 보상 설정: 아직 켜져 있음');
      closeGoldAlert();
      notify('warn', `${goldWatch.head}\n\n골드가 아직 켜져 있습니다.\n레이드 왼쪽 위 [골드 보상 설정]에서 꺼 주세요.\n\n※ 레이드를 시작하거나 꺼진(X) 걸 확인하면 이 창은 자동으로 닫힙니다.`, GOLD_ALERT_TITLES.skip);
    }
  }

  // "골드 보상 설정" 줄이 없으면 null(레이드 밖이거나 시작함), 있으면 { state: 'off' | 'on' | null(아이콘 판별 못 함) }.
  // 켜짐(금화) 아이콘은 2026-11-21 1919x1079 벨가 나메 스샷으로 'on' 판별 확인.
  async function readGoldHud(f) { return goldFromHud(f, await readRegion(f,gameRegion(f,RAID_HUD_REGION),true)); }

  function goldFromHud(f, hud) {
    const line = ((hud.data && hud.data.lines) || []).find(l => /골드\s*보상/.test(l.text));
    const b = line && phraseBox(line, '골드보상');
    return b ? { state: goldIconState(f, hud, b) } : null;
  }

  async function readGoldSetting(f) { const h = await readGoldHud(f); return h ? h.state : null; }

  // 'off' | 'on' | null
  function goldIconState(f, hud, b) {
    const x0 = hud.sx + b.x0 / hud.scale, y0 = hud.sy + b.y0 / hud.scale, y1 = hud.sy + b.y1 / hud.scale;
    const h = y1 - y0;
    const x = Math.round(x0 - 2.4 * h), y = Math.round(y0 - 0.4 * h), w = Math.round(2.2 * h), hh = Math.round(1.8 * h);
    if (x < 0 || y < 0 || w < 4 || hh < 4) return null;
    const d = f.getContext('2d', { willReadFrequently: true }).getImageData(x, y, w, hh).data;
    let red = 0, gold = 0;
    for (let i = 0; i < d.length; i += 4) {
      const R = d[i], G = d[i + 1], B = d[i + 2];
      if (R > 170 && G < 100 && B < 100) red++;
      else if (R > 170 && G > 130 && B < 100 && R - B > 90) gold++;
    }
    const area = w * hh;
    if (red / area > 0.05 && red > gold) return 'off';
    if (gold / area > 0.05 && red < gold * 0.3) return 'on';
    return null;
  }

  function closeGoldAlert(titles) {
    const modal = document.getElementById('customAlertModal');
    const title = document.getElementById('customAlertTitle');
    if (modal && !modal.classList.contains('hidden') && title && (titles || Object.values(GOLD_ALERT_TITLES)).includes(title.textContent)) {
      document.getElementById('customAlertOkBtn').click();
    }
  }

  // ─── 골드 판단 ───────────────────────────────────────────
  // 이번 레이드보다 보상 우선순위가 높은 레이드(H) 중 "이번 주에 앞으로 갈" 것의 수가 남은 횟수보다 적으면 받기.
  // H 상태: 이번 주 완료(일정완료/개별 체크) → 끝, 일정표에 편성·미완료 → 앞으로 감, 그 외 → 모름.
  // 모름이 있으면 갔다/안 갔다 양쪽으로 계산해 결과가 같을 때만 단정한다.
  function judgeGold(charName, famKey, diffKey, left, capacity) {
    const c = characterPoolData.find(x => x.name === charName);
    if (!c) return { verdict: 'unsure', reason: '캐릭터 정보 없음' };
    if (!familyRows(famKey).length) return {verdict:'none',reason:'골드 보상 대상 아님'};
    if (!diffKey || !familyRows(famKey).some(r => normalizeDiff(r.diff) === diffKey))
      return {verdict:'unsure', why:'입장 난이도를 확인해 주세요',reason:'난이도 미확인'};
    if (!combatPower(charName)) return {verdict:'unsure',reason:'전투력 미확인',why:'전투력 미확인'};
    const plan = scheduledPendingRow(charName,famKey);
    const variants=familyRows(famKey,charName).filter(r=>normalizeDiff(r.diff)===diffKey);
    const mode = [4,8].includes(capacity) ? '파티' : plan?.mode;
    const cur=variants.find(r=>r.mode===mode) || variants[0];
    if (!mode && variants.some(r=>r.trade!==cur.trade))
      return {verdict:'unsure',why:'동료·파티 보상이 달라요. 모드를 확인해 주세요.',reason:'모드 미확인'};
    // 편성된 모드·난이도를 우선하고, 총액이 같으면 실제 유통골드를 비교한다.
    const higher = [];
    RAID_DEFINITIONS.forEach(def => {
      if (def.key === famKey) return;
      const s = scheduledPendingRow(charName, def.key);
      if (s && s.power > combatPower(charName)) return;
      const opts = s ? [s] : candidateDiffs(def.key, combatPower(c.name),charName);
      if (!opts.length || compareReward(opts[0], cur) <= 0) return;
      const alt = opts[1] && compareReward(opts[1], cur) <= 0 ? opts[1] : null;
      higher.push({ ...opts[0], scheduled: !!s, alt });
    });
    // 선택 구간은 귀속을 어떻게 보느냐에 따라 갈리므로 확정하지 않는다.
    const tiers = computeGoldTiers(charName);
    const isMaybePair = key => tiers[famKey] === 'MAYBE' && tiers[key] === 'MAYBE';
    if (left == null) return { verdict: 'unsure', reason: '남은 골드 횟수를 못 읽음', why: '남은 골드 횟수를 읽지 못했습니다' };
    if (left === 0) return { verdict: 'none', reason: '골드 횟수 소진' };
    const pending = [], unknown = [], done = [], desc = [];
    higher.forEach(h => {
      let st;
      if (isDoneThisWeek(charName, h.key)) st = 'done';
      else if (isMaybePair(h.key)) { st = 'unknown'; h.maybePair = true; }
      else if (h.scheduled) st = 'pending';
      else st = 'unknown';
      if (st === 'pending') pending.push(h);
      if (st === 'unknown') unknown.push(h);
      if (st === 'done') done.push(h);
      desc.push(`${raidLabelOf(h)}(${st === 'done' ? '완료' : st === 'pending' ? '남음' : '모름'})`);
    });
    // reason = 기록용 한 줄, why = 상태 바용 짧은 설명, body = 알림창 본문(창은 자동으로 닫히니 길어도 됨)
    const reason = `남은 ${left}회, 이번 ${cur ? raidLabelOf(cur) : '?'}, 우선순위가 높은 레이드: ${desc.join(' ') || '없음'}`;
    const curLine = `이번 레이드: ${cur ? raidLineOf(cur) : '?'}\n남은 골드: ${left}회`
      + (done.length ? `\n이번 주 완료한 우선순위가 높은 레이드: ${done.map(h => RAID_SHORT_NAME[h.key] || h.key).join(', ')}` : '');
    if (left > pending.length + unknown.length) return { verdict: 'take', reason, why: `남은 골드 ${left}회로 충분합니다` };
    if (left <= pending.length) {
      return { verdict: 'skip', reason,
        why: `남은 골드 ${left}회 · 우선순위가 높은 레이드 예정: ${pending.map(raidLabelOf).join(', ')}`,
        body: `${curLine}\n\n일정표에 남은 우선순위가 높은 레이드:\n${pending.map(h => '· ' + raidLineOf(h)).join('\n')}\n\n→ 입장 창의 [골드 보상 획득] 체크를 끄고 들어가세요.` };
    }
    // 애매할 때는 판단 기준을 그대로 알려 준다: 모르는 레이드 중 앞으로 골드 받을 곳이 (남은 횟수 - 예정 수) 이상이면 끄기.
    const need = left - pending.length;
    const cond = unknown.length === 1 ? '위 레이드에서 골드 받을 예정이면'
      : need >= unknown.length ? '위 레이드 모두에서 골드 받을 예정이면'
      : `위 레이드 중 ${need}곳 이상에서 골드 받을 예정이면`;
    const notes = h => [
      h.alt ? `${diffName(h.alt)} 난이도(${man(h.alt.payout)})면 이번 레이드가 같거나 유리함` : '',
      h.maybePair ? '선택 구간 - 귀속을 낮게 보면 이번 레이드가 나음' : ''
    ].filter(Boolean).join(', ');
    const unknownLines = unknown.map(h => { const n = notes(h); return `· ${raidLineOf(h)}${n ? '\n   └ ' + n : ''}`; }).join('\n');
    return { verdict: 'unsure', reason,
      why: `남은 골드 ${left}회 · ${unknown.map(raidLabelOf).join(', ')} 확인 필요`,
      body: `${curLine}${pending.length ? `\n일정표에 남은 우선순위가 높은 레이드: ${pending.map(raidLabelOf).join(', ')}` : ''}\n\n이번 주 기록이 없는 우선순위가 높은 레이드:\n${unknownLines}\n\n→ ${cond} 끄기, 아니면 받기` };
  }

  // ─── 레이드 금액 도우미 (Raid_Info) ─────────────────────────
  const compareReward = RaidRules.compare;
  function rowEntry(r,charName) {
    const c = characterPoolData.find(x=>x.name===charName);
    const {total,trade,bound} = RaidRules.reward(r,c && goldAccount(c).boundOnly);
    return {power:r.power,key:getRaidFamilyKey(r.name),mode:r.mode,diff:r.diff.trim(),payout:total,trade,bound};
  }
  function familyRows(key,charName) {
    return raidInfoData.filter(r=>getRaidFamilyKey(r.name)===key).map(r=>rowEntry(r,charName));
  }
  function candidateDiffs(key,power,charName) {
    const rows=familyRows(key,charName).filter(r=>RaidRules.eligible(r,power)).sort((a,b)=>compareReward(b,a));
    return rows.filter((r,i)=>rows.findIndex(x=>x.diff===r.diff)===i).slice(0,2);
  }
  function man(v) { return `${(v / 10000).toFixed(1).replace(/\.0$/, '')}만`; }
  function diffName(e) { return e.diff.replace('나이트메어', '나메').replace('단계', '단'); }
  function raidLabelOf(e) { return `${RAID_SHORT_NAME[e.key] || e.key} ${e.mode} ${diffName(e)}`; }
  function raidLineOf(e) {
    const kind = e.bound > 0 ? (e.trade > 0 ? '유통+귀속' : '귀속') : '유통';
    return `${raidLabelOf(e)} ${man(e.payout)} (${e.bound && e.trade ? '유통 '+e.trade.toLocaleString('ko-KR')+'골드 포함' : kind})`;
  }

  function isDoneThisWeek(charName, key) {
    const st = getCharRaidStatus(charName, key);
    return st === 'V' || st === 'W';
  }

  // 일정표에 이 캐릭터가 편성돼 있고 아직 완료 안 된 그 계열 블록의 레이드+난이도(여럿이면 비싼 것). 없으면 null.
  function scheduledPendingRow(charName, key) {
    let best = null;
    (window.allRaidInstancesStore || []).forEach(i => {
      if (i.charName !== charName || getRaidFamilyKey(i.raidTitle) !== key) return;
      const s = getRaidStatusFor(i.sheetId, i.blockIndex, i.rawRaidTitle);
      if (s && s.status === '완료') return;
      const match = getBlockRaidRow(i.raidTitle);
      const row = match ? rowEntry(match,charName) : null;
      if (row && (!best || compareReward(row,best) > 0)) best = row;
    });
    return best;
  }

  function myProgressTarget(d) {
    if (!selectedUser || /싱글/.test(d.diffText)) return null;
    const matches = inProgressTargets().filter(t => t.famKey === d.famKey &&
      (!d.diffKey || !normalizeDiff(t.rawRaidTitle) || normalizeDiff(t.rawRaidTitle) === d.diffKey) &&
      t.slots.some(s => baseAccount(s.user) === baseAccount(selectedUser)));
    return matches.length === 1 ? matches[0] : null;
  }


  function ownCharacterNames() {
    if (!selectedUser) return [];
    return [...new Set(characterPoolData.filter(c => baseAccount(c.user) === baseAccount(selectedUser)).map(c => c.name).filter(Boolean))];
  }

  // 1760×990 게임 화면의 참가자 탭과 하단 카드. 번호, 직업과 아이템 레벨은 OCR에서 제외한다.
  const LOBBY_LIST = Array.from({ length: 8 }, (_, i) => ({
    x: 1250 + (i % 2) * 270, y: 324 + Math.floor((i % 4) / 2) * 58 + Math.floor(i / 4) * 157, w: 183, h: 22
  }));
  const LOBBY_CARDS = Array.from({ length: 8 }, (_, i) => ({
    x: 84 + i * 131, y: 768 + (i % 2) * 53, w: 134, h: 17
  }));
  const LOBBY_RAID_HEADER = { x: 0.695, y: 0.145, w: 0.30, h: 0.06 };

  function lobbyRegion(f, slot) {
    return gameRegion(f, { x: slot.x / 1760, y: slot.y / 990, w: slot.w / 1760, h: slot.h / 990 });
  }

  function lobbyPixels(f, slot) {
    const r = lobbyRegion(f, slot);
    const x = Math.round(r.x * f.width), y = Math.round(r.y * f.height);
    const w = Math.round(r.w * f.width), h = Math.round(r.h * f.height);
    return { x, y, w, h, pixels: f.getContext('2d').getImageData(x, y, w, h).data };
  }

  function hasPartyHeader(f) {
    // 참가자 탭의 파란 '1번 파티' 제목. 다른 탭이나 닫힌 창은 이름 교체로 보지 않는다.
    const { pixels, h } = lobbyPixels(f, { x: 1210, y: 270, w: 60, h: 22 });
    let blue = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 2] > 130 && pixels[i + 2] - pixels[i] > 45 && pixels[i + 1] > 95) blue++;
    }
    return blue >= h;
  }

  function inspectLobbySlot(f, slot) {
    const { x, y, w, h, pixels } = lobbyPixels(f, slot);
    let yellow = 0, white = 0, dark = 0, left = w, right = -1;
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < pixels.length; i += 4) {
      const red = pixels[i], green = pixels[i + 1], blue = pixels[i + 2];
      if (red < 65 && green < 65 && blue < 65) dark++;
      if (red > 155 && green > 155 && blue > 155 && Math.abs(red - blue) < 35) white++;
      if (red < 150 || green < 108 || red - blue < 90 || green - blue < 55 || red < green) continue;
      mask[i / 4] = 1;
      const col = (i / 4) % w;
      left = Math.min(left, col);
      right = Math.max(right, col);
      yellow++;
    }
    if (dark < w * h * 0.68) return null;
    if (yellow < h || left > h * 0.55 || right - left < h * 0.7) {
      return white >= h && yellow < h / 2 ? { other: true } : null;
    }
    const region = { x: x / f.width, y: y / f.height, w: Math.min(w, right + h) / f.width, h: h / f.height };
    return { slot, region, mask };
  }

  function findLobbySelf(f) {
    const locked = detectedSelf?.slot;
    const listVisible = hasPartyHeader(f);
    const movedTab = locked && LOBBY_LIST.includes(locked) && !listVisible;
    if (locked && !movedTab) {
      const current = inspectLobbySlot(f, locked);
      if (!current?.other) return current;
    }
    // 다른 이름처럼 보이는 글자가 같은 자리에 들어왔거나 탭이 바뀐 경우에만 다시 찾는다.
    for (const slot of listVisible ? [...LOBBY_LIST, ...LOBBY_CARDS] : LOBBY_CARDS) {
      if (slot === locked) continue;
      const hit = inspectLobbySlot(f, slot);
      if (hit?.region) return hit;
    }
    return null;
  }

  function sameNamePixels(a, b) {
    if (!a || a.length !== b.length) return false;
    let changed = 0, foreground = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] || b[i]) foreground++;
      if (a[i] !== b[i]) changed++;
    }
    return foreground > 0 && changed < foreground * 0.1;
  }

  function lobbyNameFromOcr(text, ownNames) {
    if (ownNames.includes(text)) return text;
    if (text.length < 4) return null;
    // 자동 보정은 등록된 모든 이름 중 자모 한 곳의 뚜렷한 오인식 하나만 허용한다.
    // 가까운 타인 캐릭터가 있으면 본인 쪽 후보만 보고 끼워 맞추지 않는다.
    const near = new Set(characterPoolData.map(c => c.name).filter(name =>
      name?.length === text.length && RaidOcr.screenOcrEditDistance(name, text, true) <= 30));
    return near.size === 1 ? ownNames.find(name => near.has(name)) || null : null;
  }

  function lobbyAccountForName(name) {
    const accounts = new Set(characterPoolData.filter(c => c.name === name).map(c => baseAccount(c.user)).filter(Boolean));
    if (accounts.size !== 1) return null;
    const account = accounts.values().next().value;
    const selector = document.getElementById('userSelector');
    const matches = Array.from(selector?.options || []).filter(option => option.value && baseAccount(option.value) === account);
    return matches.length === 1 ? matches[0].value : null;
  }

  function lobbySwitchOffer() {
    const watch = endWatch;
    if (nextCharacter?.user === selectedUser || (watch?.user === selectedUser && watch.manual)) return null;
    const offer = watch?.inRaid ? watch.switchOffer : detectedSelf?.switchOffer;
    return offer && offer.from === selectedUser && !offer.dismissed ? offer : null;
  }

  function confirmLobbyAccountSwitch(accept) {
    const offer = lobbySwitchOffer();
    if (!offer) return;
    if (!accept || lobbyAccountForName(offer.name) !== offer.to) {
      offer.dismissed = true;
      renderCharacterPicker();
      return;
    }
    const watch = endWatch;
    selectCustomOption('userSelector', offer.to);
    if (selectedUser !== offer.to) return;
    detectedSelf = { user: offer.to, name: offer.name, candidate: offer.name, candidateUser: offer.to,
      reads: 2, slot: detectedSelf?.slot };
    log(`강조 변경 확인: ${offer.from} → ${offer.to} (${offer.name})`);
    if (watch) beginRaid(watch.entry, watch.inRaid, !!(dialogOpen || watch.goldEditable));
    else renderCharacterPicker();
  }

  function lobbyRaidTitle(header) {
    for (const line of header.split('\n')) {
      const title = line.match(/^(.*?)파티[\s:：]*모[집짐]\s*상세\s*정보/);
      if (!title) continue;
      const label = title[1].match(/\[([^\]]+)\]\s*(.*)/);
      const name = (label ? label[2] : title[1]).trim();
      if (!/[가-힣]{2}/.test(name.replace(/\s/g, ''))) continue;
      // 새 레이드는 게임 이름 목록에 추가되기 전에도 모집창의 난이도와 레이드명 형식으로 확인한다.
      if (gameRaidKey(name) || label && /노말|하드|마스터|나이트|나메|싱글|\d단계/.test(label[1].replace(/\s/g, ''))) return name;
    }
    return null;
  }

  function recordLobbySelf(f, reason, slot, detail = {}) {
    if (!recOn()) return;
    const { name, candidate } = detectedSelf || {};
    const listIndex = LOBBY_LIST.indexOf(slot);
    const area = listIndex >= 0 ? 'list' : 'cards';
    const slotIndex = listIndex >= 0 ? listIndex : LOBBY_CARDS.indexOf(slot);
    const key = JSON.stringify([selectedUser, name, candidate, reason, area, slotIndex, detail.text, detail.header]);
    if (key === lastLobbyRecord) return;
    lastLobbyRecord = key;
    const region = slot ? lobbyRegion(f, slot) : null;
    const headerRegion = gameRegion(f, LOBBY_RAID_HEADER);
    rec('lobby-self', {
      reason, area, slotIndex, name, candidate, selectedUser, ...detail, region, headerRegion,
      frameWidth: f.width, frameHeight: f.height,
      img: region && shot(f, region, 240), headerImg: shot(f, headerRegion, 560)
    });
  }

  async function scanLobbySelf(f, entering = false) {
    const user = selectedUser;
    if (nextCharacter?.user !== user) nextCharacter = null;
    if (!user || nextCharacter || endWatch?.manual || endWatch?.inRaid) return;
    const previous = lobbyCharacter();
    const previousOffer = detectedSelf?.switchOffer;
    const settled = previous || previousOffer?.name;
    const hit = findLobbySelf(f);
    if (!hit) {
      if (settled && !detectedSelf.missing) {
        detectedSelf.missing = true;
        recordLobbySelf(f, 'missing', detectedSelf.slot);
      }
      return;
    }
    const { region, mask, slot } = hit;
    if (detectedSelf?.missing) {
      detectedSelf.missing = false;
      recordLobbySelf(f, 'yellow-visible-again', slot);
    }
    const sample = detectedSelf?.sample;
    if (sample?.slot === slot && sameNamePixels(sample.mask, mask)) {
      const elapsed = Date.now() - detectedSelf.at;
      if (sample.accepted && settled && detectedSelf.candidate === settled && elapsed < SELF_RECHECK_MS) return;
      if (!sample.accepted && !entering && elapsed < 6000) return;
    }
    const watch = endWatch;
    const currentStream = stream;
    let text = await readRegion(f, region);
    // 모집창의 노란 글자처럼 보이는 전투 UI나 다른 창의 글자가 이름을 바꾸지 않게 제목도 확인한다.
    const header = await readRegion(f, gameRegion(f, LOBBY_RAID_HEADER));
    if (stream !== currentStream || user !== selectedUser || watch !== endWatch || nextCharacter || watch?.manual) return;
    if (lobbyRaidTitle(header) && !characterPoolData.some(c=>c.name===text.trim())) {
      text=await englishName(f,region,ownCharacterNames()) || text;
      if (stream !== currentStream || user !== selectedUser || watch !== endWatch || nextCharacter || watch?.manual) return;
    }
    const clean = text.replace(/\s/g, '').replace(/^[^가-힣A-Za-z0-9]+|[^가-힣A-Za-z0-9]+$/g, '');
    const raidTitle = lobbyRaidTitle(header);
    const name = raidTitle ? lobbyNameFromOcr(clean, ownCharacterNames()) : null;
    const owner = name ? user : raidTitle && clean ? lobbyAccountForName(clean) : null;
    const observed = name || (owner && owner !== user ? clean : null);
    const state = detectedSelf ||= { user, name: null, candidate: null, reads: 0, slot: null };
    state.at = Date.now();
    state.sample = { slot, mask, accepted: !!observed };
    if (observed) {
      if (state.candidate !== observed || state.candidateUser !== owner) {
        state.reads = 0;
        state.switchOffer = null;
      }
      state.reads = Math.min(2, state.reads + 1);
      state.candidate = observed;
      state.candidateUser = owner;
      state.slot = slot;
      if (state.reads >= 2) {
        state.name = name;
        if (!name) state.switchOffer ||= { from: user, to: owner, name: observed };
      }
    }
    if (recOn()) {
      const reason = !raidTitle ? 'missing-raid-title' : !observed ? 'unmatched'
        : !name ? (state.reads < 2 ? 'other-account-candidate' : 'other-account')
          : state.reads < 2 ? 'candidate' : 'confirmed';
      recordLobbySelf(f, reason, slot, { text, header, raidTitle, match: name, owner, corrected: !!name && name !== clean });
      partyShots.push({ t: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
        text, items: name ? [name] : [], img: shot(f, region, 240) });
      if (partyShots.length > PARTY_SHOTS_MAX) partyShots.shift();
    }
    const current = lobbyCharacter();
    if (current && state.reads >= 2 && state.candidate === current) rememberCharacter(current,'모집창');
    if (watch?.user === user) watch.switchOffer = state.switchOffer;
    if (previous !== current || previousOffer !== state.switchOffer) {
      if (watch && !entering && previous !== current) confirmCharacter(watch, current, '모집창');
      if (current && previous !== current) log(`입장 전 모집창에서 본인 확인: ${current}`);
      renderCharacterPicker();
    }
  }

  function lobbyCharacter() {
    if (!detectedSelf || detectedSelf.user !== selectedUser) {
      detectedSelf = null;
      return null;
    }
    return detectedSelf.name;
  }

  function beginRaid(d, inRaid, canJudgeGold = !inRaid) {
    const prior = endWatch;
    const retry = prior && prior.user === selectedUser && !prior.inRaid && prior.famKey === d.famKey;
    let manual = nextCharacter?.user === selectedUser ? nextCharacter.name : null;
    if (!manual && retry && prior.manual) manual = prior.charName;
    const lobbyName = lobbyCharacter();
    const switchOffer = lobbySwitchOffer();
    const recentLobby = detectedSelf?.candidate === lobbyName ? lobbyName : null;
    const remembered = rememberedCharacters.get(selectedUser);
    const candidate = manual || recentLobby || remembered?.name;
    const name = ownCharacterNames().includes(candidate) ? candidate : null;
    nextCharacter = null;
    if (inRaid) detectedSelf = null;
    closeGoldAlert();
    goldWatch = null;
    startEndWatch(d, name, inRaid);
    endWatch.manual = !!manual;
    endWatch.switchOffer = name ? null : switchOffer;
    log(`본인 캐릭터: ${name || '선택 필요'} (${name ? (manual ? '직접 선택' : recentLobby ? '모집창' : remembered.source) : '미확인'})`);
    if (!selectedUser) setStatus('상단 강조에서 본인을 먼저 선택해 주세요', 'warn');
    else if (!name) setStatus(`${raidShort(d.famKey)} · 이번 레이드 캐릭터를 선택해 주세요`, 'warn');
    else if (canJudgeGold) judgeEntryGold(d, name);
    else setStatus(`${name} · ${raidShort(d.famKey)} 종료 감시 중`);
    renderCharacterPicker();
  }

  function confirmCharacter(w, name, source) {
    if (endWatch !== w || w.user !== selectedUser || (name && !ownCharacterNames().includes(name))) return;
    goldWatch = null;
    closeGoldAlert();
    w.manual = source === '직접 선택' && !!name;
    if (name) {
      w.switchOffer = null;
      if (source === '레이드 내 파티 목록') rememberCharacter(name,source);
    }
    w.charName = name || null;
    w.wild = !!name && isWildTarget(name, w.famKey);
    w.escUntil = 0;
    log(`본인 캐릭터: ${name || '선택 해제'} (${source})`);
    if (!name) setStatus(`${raidShort(w.famKey)} · 캐릭터 확인 필요`, 'warn');
    else if ((dialogOpen || w.goldEditable) && w.entry.left !== null) judgeEntryGold(w.entry, name);
    else setStatus(`✓ ${name} · ${raidShort(w.famKey)} 종료 감시 중`);
    renderCharacterPicker();
  }

  function selectCharacter(name) {
    if (name && !ownCharacterNames().includes(name)) return;
    detectedSelf = null;
    if (endWatch) confirmCharacter(endWatch, name, '직접 선택');
    else {
      nextCharacter = name ? { name, user: selectedUser } : null;
      renderCharacterPicker();
    }
  }

  function inProgressTargets() {
    return raidStatusData.filter(s => s.status === '진행중').map(s => {
      const block = sheetsDataStore[s.sheetId] && sheetsDataStore[s.sheetId].blocks[s.blockIndex];
      if (!block) return null;
      const { slots, parallelParties } = getEffectiveBlockSlots(s.sheetId, s.blockIndex, s.rawRaidTitle);
      return {
        sheetId: s.sheetId, blockIndex: s.blockIndex, rawRaidTitle: s.rawRaidTitle, block: { ...block, parallelParties },
        famKey: getRaidFamilyKey(block.title),
        slots,
        startedAt: s.startedAt
      };
    }).filter(Boolean);
  }

  function requestCharacterEsc() {
    const watch = endWatch;
    if (!watch || watch.charName ||
        watch.user !== selectedUser || !ownCharacterNames().length) return;
    watch.escUntil = Date.now() + ESC_WAIT_MS;
    renderCharacterPicker();
  }

  // ─── 입장 전 모집 파티창 / 레이드 안 파티 목록 ──────────────
  function progressRunKey(t) {
    return JSON.stringify([t.sheetId,t.blockIndex,t.rawRaidTitle,t.startedAt]);
  }

  function lobbyProgressTargets(entry, diffKey) {
    return inProgressTargets().filter(t=>t.famKey === entry.famKey && normalizeDiff(t.rawRaidTitle) === diffKey);
  }

  function confirmLobbyRosterForRun(target) {
    const key = progressRunKey(target);
    confirmedLobbyRosters.add(key);
    if (rosterWatch && progressRunKey(rosterWatch.target) === key) finishRosterWatch('모집창에서 명단 확인');
  }

  function startRosterWatch(famKey) {
    if (!isAdminModeActive() || rosterAttempted.has(famKey)) return;
    const diffKey = rosterEntry && rosterEntry.famKey === famKey ? rosterEntry.diffKey : null;
    const targets = inProgressTargets().filter(t => t.famKey === famKey &&
      (!diffKey || normalizeDiff(t.rawRaidTitle) === diffKey));
    const own = selectedUser ? targets.filter(t => t.slots.some(s => baseAccount(s.user) === baseAccount(selectedUser))) : [];
    const target = own.length === 1 ? own[0] : targets.length === 1 ? targets[0] : null;
    if (!target || confirmedLobbyRosters.has(progressRunKey(target)) || document.getElementById('shareTempConfirm')) return;
    const ownParty = target.block.parallelParties ? ownParallelParty(target.slots) : undefined;
    if (target.block.parallelParties && !ownParty) return;
    const capacity = ownParty ? 4 : getBlockCapacity(target.block);
    if (capacity !== 4 && capacity !== 8) return;
    const parties = capacity === 4
      ? [{side:'left',region:{x:28/1760,y:331/990,w:164/1760,h:94/990}}]
      : INRAID_PARTIES.slice();
    const rows = parties.map(() => Array.from({ length: 4 }, () => ({
      names: new Set(), reads: 0, texts: new Map()
    })));
    rosterAttempted.add(famKey);
    rosterWatch = { famKey, target, parties, rows, until: Date.now() + ROSTER_WATCH_MS, attempts: 0, user: selectedUser };
    log(`레이드 시작 후 참여자 목록 읽기 시작: ${raidShort(famKey)} (${capacity}인, 최대 30초)`);
  }

  function finishRosterWatch(reason, incomplete = false) {
    if (!rosterWatch) return;
    const watch = rosterWatch;
    const { famKey, attempts, rows, target } = watch;
    rosterWatch = null;
    const confirmed = rows.map(party => party.filter(row => row.reads >= ROSTER_NAME_READS).length);
    log(`레이드 안 참여자 목록 읽기 종료: ${reason} (${confirmed.map(n => `${n}/4`).join(', ')})`);
    rec('roster-finish', { famKey, attempts, confirmed, reason });
    if (!incomplete || !isAdminModeActive() || target.block.parallelParties) return;
    const rosterNames = target.slots.map(s => s.name).concat(target.block.slots.map(s => s.name));
    const items = [];
    const seen = new Set();
    for (const row of rows.flat()) {
      const choices = [...row.names];
      // 마지막 프레임이 가려져도 자주 읽힌 이름부터 한 자리당 하나의 확인 항목을 만든다.
      const tokens = [...row.texts].sort((a, b) => b[1] - a[1]).map(([text]) => ({ text, confidence: 0 }));
      const found = choices.length
        ? [{ text: choices.join(' / '), candidates: choices, conf: 100, choice: row.reads >= ROSTER_NAME_READS ? 0 : null }]
        : matchScreenOcrTokens(tokens, rosterNames).slice(0, 1).map(item => ({ ...item, choice: null }));
      for (const item of found) {
        const key = item.candidates.slice().sort().join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        items.push(item);
      }
    }
    openPartyConfirm(famKey, reason, items, target);
  }

  function requestPartyRead() {
    if (!stream || !isAdminModeActive() || partyReadRequested || document.getElementById('shareTempConfirm')) return;
    if (!selectedUser) { setStatus('상단 강조에서 본인을 먼저 선택해 주세요.','warn'); return; }
    partyReadRequested = true;
    setStatus('모집창의 레이드와 파티원 읽는 중…');
  }

  // 영문 전용 닉네임이 실제로 등록된 경우에만 별도 모델을 지연 로딩한다.
  async function englishName(f,region,names) {
    const english=names.filter(n=>/^[a-z]+$/i.test(n));
    if (!english.length) return '';
    try {
      englishWorker ||= Tesseract.createWorker('eng');
      const worker=await englishWorker;
      const c=invertedCanvas(f,Math.round(region.x*f.width),Math.round(region.y*f.height),
        Math.round(region.w*f.width),Math.round(region.h*f.height),4);
      const {data}=await worker.recognize(c);
      const clean=data.text.replace(/\s/g,'').toLowerCase();
      const matches=english.filter(n=>n.toLowerCase()===clean);
      return matches.length===1 ? matches[0] : '';
    } catch { return ''; }
  }

  function lobbySuggestions(text,pool) {
    if(text.length<2) return [];
    return pool.map(c=>{
      const d=RaidOcr.screenOcrEditDistance(c.name,text,true);
      const partial=c.name.endsWith(text) || text.startsWith(c.name);
      return {name:c.name,score:partial?Math.min(d,70):d};
    }).filter(x=>x.score<=Math.min(230,text.length*75))
      .sort((a,b)=>a.score-b.score).slice(0,3).map(x=>x.name);
  }

  async function readLobbyForTempRaid(f) {
    const button = document.getElementById('raidShareReadPartyBtn');
    const currentStream = stream, user = selectedUser;
    if (!currentStream || !isAdminModeActive() || !user) return;
    if (button) button.disabled = true;
    try {
      const header = await readRegion(f,gameRegion(f,LOBBY_RAID_HEADER));
      const name = lobbyRaidTitle(header);
      const famKey = gameRaidKey(name);
      const diffText = header.split('\n').find(line=>/파티[\s:：]*모[집짐]\s*상세/.test(line))?.match(/\[([^\]]+)\]/)?.[1] || '';
      const diffKey = gameDiffKey(diffText);
      const variants = raidInfoData.filter(r=>r.mode === '파티' && getRaidFamilyKey(r.name) === famKey);
      const caps = new Set(variants.filter(r=>!diffKey || normalizeDiff(r.diff) === diffKey).map(r=>parseInt(r.partyType,10)));
      const capacity = caps.size === 1 ? [...caps][0] : 0;
      if (!famKey || ![4,8].includes(capacity)) {
        setStatus('모집 상세를 읽지 못했어요. 파티 찾기에서 내 파티 모집글을 열고 다시 눌러 주세요.','warn');
        return;
      }
      const names = new Set(characterPoolData.map(c=>c.name)), rows = [];
      const listVisible=capacity===4 && hasPartyHeader(f);
      for (let i=0; i<capacity; i++) {
        const x = (capacity === 4 ? 345 : 73) + i*131;
        const region = gameRegion(f,{x:x/1760,y:(766+(i%2)*53)/990,w:132/1760,h:21/990});
        const text = (await readRegion(f,region)).replace(/[^0-9A-Za-z가-힣]/g,'');
        // 4인 참가자 탭은 하단 카드와 같은 순서. 8인 우측 목록은 배치 확인 전까지 제외.
        const second=listVisible && !names.has(text)
          ? (await readRegion(f,lobbyRegion(f,LOBBY_LIST[i]))).replace(/[^0-9A-Za-z가-힣]/g,'') : '';
        const name=names.has(text)?text:names.has(second)?second:await englishName(f,region,[...names]);
        rows.push({text,second,name:name||null});
        if (stream !== currentStream || selectedUser !== user || !isAdminModeActive()) return;
      }
      const counts = new Map();
      for (const row of rows) if (row.name) counts.set(row.name,(counts.get(row.name)||0)+1);
      for (const row of rows) if (counts.get(row.name)>1) row.name = null;
      rec('temp-lobby',{header,famKey,diffKey,capacity,rows,img:shot(f,FULL_REGION,1100)});
      openTempConfirm({famKey,diffKey},rows);
      setStatus(raidShort(famKey)+' · 읽은 명단을 확인해 주세요');
    } finally {
      if (button) button.disabled = false;
    }
  }

  function openTempConfirm(entry, rows) {
    const user = selectedUser, currentStream = stream;
    if (!user || !currentStream || document.getElementById('shareTempConfirm')) return;
    const variants = raidInfoData.filter(r => r.mode === '파티' && getRaidFamilyKey(r.name) === entry.famKey &&
      parseInt(r.partyType, 10) === rows.length);
    const panel = document.createElement('dialog');
    panel.id = 'shareTempConfirm';
    panel.className = 'm-auto w-full max-w-md max-h-[90vh] overflow-auto rounded-xl bg-gray-900 text-gray-100 p-4';
    panel.innerHTML = '<h3 class="font-bold mb-3">레이드 참여 확인</h3><div class="space-y-2"></div><p class="my-2 text-amber-400 text-xs" role="status"></p><footer class="flex justify-end gap-4"><button>취소</button><button class="text-yellow-400">확인</button></footer>';
    const fields = panel.querySelector('div'), message = panel.querySelector('p');
    function field(label) {
      const line = document.createElement(label?'label':'div');
      line.className = 'grid grid-cols-2 items-center gap-2 text-sm';
      const caption = document.createElement('span');
      caption.textContent = label;
      const select = document.createElement('select');
      select.className = 'min-w-0 bg-gray-800 rounded p-1';
      line.append(caption, select);
      fields.append(line);
      return select;
    }
    const difficulty = field(raidShort(entry.famKey));
    difficulty.add(new Option('난이도 선택', ''));
    for (const variant of variants) difficulty.add(new Option(variant.diff, variant.diff));
    difficulty.value = variants.find(r => normalizeDiff(r.diff) === entry.diffKey)?.diff || '';
    const pool = [...characterPoolData].sort(byPower);
    const people = [...new Set(pool.map(c=>baseAccount(c.user)))].sort((a,b)=>a.localeCompare(b,'ko'));
    const slots = rows.map((row,i) => {
      const candidates=[...new Set([row.text,row.second].filter(Boolean).flatMap(t=>lobbySuggestions(t,pool)))];
      const select=field('');
      const line=select.parentElement, caption=line.firstElementChild;
      line.className='grid grid-cols-2 items-center gap-1 text-sm';
      caption.className='col-span-2 text-xs text-gray-400';
      caption.textContent=(i+1)+'번 · '+([row.text,row.second].filter(Boolean).join(' / ')||'미인식');
      const person=document.createElement('select');
      person.className=select.className;
      person.setAttribute('aria-label',(i+1)+'번 유저');
      select.setAttribute('aria-label',(i+1)+'번 캐릭터');
      line.insertBefore(person,select);
      person.add(new Option('유저 선택',''));
      person.add(new Option('외부 인원','-'));
      for(const u of people) person.add(new Option(u,u));
      function populate(name='') {
        select.replaceChildren();
        const u=person.value;
        select.disabled=u==='-';
        if(select.disabled) {select.add(new Option('외부 인원','-'));return;}
        select.add(new Option(u?'캐릭터 선택':'추천 후보',''));
        const options=u?pool.filter(c=>baseAccount(c.user)===u):candidates.map(n=>pool.find(c=>c.name===n));
        for(const c of options) select.add(new Option(c.name+' · '+c.user,c.name));
        select.value=name;
      }
      person.onchange=()=>populate();
      function choose(name) {
        const c=pool.find(c=>c.name===name);
        if(c) { person.value=baseAccount(c.user); populate(name); }
      }
      select.onchange=()=>choose(select.value);
      populate();
      if(row.name) choose(row.name);
      else if(candidates.length) {
        const suggestions=document.createElement('div');
        suggestions.className='col-span-2 flex flex-wrap gap-1';
        for(const name of candidates.slice(0,3)) {
          const chip=document.createElement('button');
          chip.type='button';
          chip.className='rounded bg-gray-800 px-2 py-1 text-xs text-cyan-300';
          chip.textContent=name;
          chip.onclick=()=>choose(name);
          suggestions.append(chip);
        }
        line.append(suggestions);
      }
      return select;
    });
    const self = lobbyCharacter() || rememberedCharacters.get(user)?.name;
    if (self) message.textContent = '확인한 본인 캐릭터 · '+self;
    const [cancel,confirm] = panel.querySelectorAll('footer button');
    cancel.onclick = () => panel.close();
    panel.onclose = () => panel.remove();
    panel.oncancel = event => { if (confirm.disabled) event.preventDefault(); };
    confirm.onclick = async () => {
      if (!isAdminModeActive() || user !== selectedUser || stream !== currentStream) { panel.close(); return; }
      const variant = variants.find(r => r.diff === difficulty.value);
      const choices = slots.map(s => s.value);
      if (!variant || choices.includes('')) { message.textContent = '난이도와 각 자리의 캐릭터 또는 외부 인원을 선택하세요.'; return; }
      const names = choices.filter(n => n !== '-');
      const chars = names.map(n => pool.find(c => c.name === n));
      if (!names.length || new Set(chars.map(c => baseAccount(c.user))).size !== names.length) {
        message.textContent = '등록 캐릭터를 한 명 이상, 사람마다 한 명씩 선택하세요.'; return;
      }
      const diffKey = normalizeDiff(variant.diff);
      confirm.disabled = cancel.disabled = true;
      try {
        await refreshSheets(['Raid_Status'],true);
        if (!isAdminModeActive() || selectedUser !== user || stream !== currentStream) return;
        const targets = lobbyProgressTargets(entry,diffKey);
        const mine = targets.filter(t=>t.slots.some(slot=>baseAccount(slot.user)===baseAccount(user)));
        const target = targets.length === 1 ? targets[0] : mine.length === 1 ? mine[0] : null;
        if (targets.length && !target) {
          message.textContent = '같은 난이도의 진행중 레이드가 여러 개예요. 진행중 목록에서 명단을 수정하세요.';
          return;
        }
        const ownParty = target?.block.parallelParties ? ownParallelParty(target.slots, user) : undefined;
        if (target?.block.parallelParties && (!ownParty || !chars.some(c => baseAccount(c.user) === user))) {
          message.textContent = '두 파티 중 본인 파티를 확인하지 못했어요.';
          return;
        }
        if (findRosterConflict(chars, target)) {
          message.textContent = '다른 진행중 레이드와 참여 인원이 겹쳐요.';
          return;
        }
        message.textContent = target ? '참여 명단 저장 중…' : '임시 레이드 시작 중…';
        const {abbrName,abbrDiff} = getAbbrRaidTitleParts(variant.name,variant.diff);
        const res = target
          ? await fetchActionOnce('setRaidActualRoster',{sheetId:target.sheetId,blockIndex:target.blockIndex,
            rawRaidTitle:target.rawRaidTitle,characters:chars,...parallelPartyUpdateFields(target.slots,ownParty)},message.textContent)
          : await fetchActionOnce('startScreenTempRaid',{raidName:abbrName,diff:abbrDiff,names,user,capacity:rows.length},message.textContent);
        rec('temp-raid',{famKey:entry.famKey,diff:variant.diff,names,external:rows.length-names.length,
          action:target?'update':'start',status:res.status});
        if (res.status !== 'success') {
          message.textContent = res.message || '저장하지 못했습니다. 다시 확인하세요.';
          await refreshSheets([TEMP_RAID_SHEET_ID_JS,'Raid_Status'],true);
          return;
        }
        if (target) {
          confirmLobbyRosterForRun(target);
          const info = getRaidStatusFor(target.sheetId,target.blockIndex,target.rawRaidTitle);
          if (info) { info.actualRoster = ownParty ? parseActualRoster(res.actual) : chars; recalcGoldFromStore(); }
        }
        const me = chars.find(c => baseAccount(c.user) === baseAccount(user));
        if (me && endWatch?.famKey === entry.famKey && (!endWatch.diffKey || endWatch.diffKey === diffKey)) {
          endWatch.entry.diffKey = endWatch.diffKey = diffKey;
          endWatch.entry.diffText = variant.diff;
          endWatch.scheduled = true;
          if (!endWatch.manual) confirmCharacter(endWatch,me.name,'확인한 모집 명단');
        } else if (me && !endWatch) rememberCharacter(me.name,'확인한 모집 명단');
        await refreshSheets([TEMP_RAID_SHEET_ID_JS,'Raid_Status'],true);
        if (!target) {
          const started = lobbyProgressTargets(entry,diffKey).find(t=>t.sheetId === TEMP_RAID_SHEET_ID_JS &&
            t.slots.length === names.length && t.slots.every(slot=>names.includes(slot.name)));
          if (started) confirmLobbyRosterForRun(started);
        }
        panel.close();
        renderRaidStatusDependents();
        refreshOpenRaidProgressModal();
        setStatus(raidShort(entry.famKey)+' '+variant.diff+(target?' · 참여 명단 갱신':' · 임시 레이드 진행중'));
      } finally { confirm.disabled = cancel.disabled = false; }
    };
    document.body.append(panel);
    panel.showModal();
    beep();
  }

  function lineBox(line) {
    const bs = (line.words || []).map(w => w.bbox).filter(Boolean);
    if (!bs.length) return null;
    return { x0: Math.min(...bs.map(b => b.x0)), x1: Math.max(...bs.map(b => b.x1)), y0: Math.min(...bs.map(b => b.y0)), y1: Math.max(...bs.map(b => b.y1)) };
  }

  function readPartyRowNames(ocr, height, poolNames) {
    const rows = Array.from({ length: 4 }, () => ({ names: [], texts: [] }));
    const rowHeight = height * ocr.scale / rows.length;
    for (const line of (ocr.data && ocr.data.lines) || []) {
      const box = line.bbox || lineBox(line);
      if (!box) continue;
      const idx = Math.floor((box.y0 + box.y1) / 2 / rowHeight);
      if (idx < 0 || idx >= rows.length) continue;
      const clean = (line.text || '').replace(/[^0-9A-Za-z가-힣]/g, '');
      const withoutNumber = clean.startsWith(String(idx + 1)) ? clean.slice(1) : clean;
      const name = poolNames.has(clean) ? clean : poolNames.has(withoutNumber) ? withoutNumber : '';
      const row = rows[idx];
      if (name && !row.names.includes(name)) row.names.push(name);
      if (withoutNumber.length >= 2 && !row.texts.includes(withoutNumber)) row.texts.push(withoutNumber);
    }
    return rows;
  }

  // 체력바는 빨강과 흰색이 섞이고 이름 획에는 어두운 테두리가 있다.
  // 원본 해상도에서 밝은 획과 주변의 명암 차이를 뽑아 네 줄을 한 번에 OCR한다.
  async function readPartyNames(f, region, useOutline) {
    const sw = Math.round(region.w * f.width), sh = Math.round(region.h * f.height);
    const c = document.createElement('canvas');
    c.width = sw; c.height = sh;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(f, Math.round(region.x * f.width), Math.round(region.y * f.height), sw, sh, 0, 0, sw, sh);
    const pixels = g.getImageData(0, 0, sw, sh);
    const p = pixels.data, brightness = new Uint8Array(sw * sh);
    for (let i = 0; i < brightness.length; i++) {
      const k = i * 4;
      brightness[i] = Math.min(p[k], p[k + 1], p[k + 2]);
    }
    const radius = Math.max(1, Math.round(sh / 48));
    // 이름 끝의 빈 칸 뒤에는 흰 체력바나 효과만 있다. 같은 높이의 이웃 픽셀과
    // 비교해 글자가 끝나는 열을 찾으면 이것들이 이름 뒤의 글자로 섞이지 않는다.
    const rowEnds = Array.from({ length: 4 }, (_, row) => {
      const firstY = Math.round((row + 0.22) * sh / 4);
      const lastY = Math.round((row + 0.75) * sh / 4);
      let lastStroke = -1;
      for (let x = 1; x < sw; x++) {
        for (let y = firstY; y < lastY; y++) {
          const i = y * sw + x;
          if (Math.max(brightness[i], brightness[i - 1]) > 90 && Math.abs(brightness[i] - brightness[i - 1]) > 32) {
            lastStroke = x;
            break;
          }
        }
        if (lastStroke >= 0 && x - lastStroke >= radius * 4) return x;
      }
      return sw;
    });
    for (let y = 0; y < sh; y++) {
      const row = 4 * (y + 0.5) / sh, phase = row % 1;
      for (let x = 0; x < sw; x++) {
        const i = y * sw + x, light = brightness[i];
        let ink = 0;
        if (x < rowEnds[Math.floor(row)] && phase > 0.08 && phase < 0.87 && light > 72) {
          ink = Math.max(0, Math.min(255, (light - 75) * 1.8));
          if (useOutline) {
            const left = Math.max(0, x - radius), right = Math.min(sw - 1, x + radius);
            const above = Math.max(0, y - radius) * sw, below = Math.min(sh - 1, y + radius) * sw;
            const dark = Math.min(brightness[y * sw + left], brightness[y * sw + right],
              brightness[above + x], brightness[below + x], brightness[below + right]);
            ink = Math.min(255, Math.max(0, light - dark - 25) * 2);
          }
        }
        const k = i * 4;
        p[k] = p[k + 1] = p[k + 2] = 255 - ink;
      }
    }
    g.putImageData(pixels, 0, 0);
    const scale = 4;
    const enlarged = document.createElement('canvas');
    enlarged.width = sw * scale; enlarged.height = sh * scale;
    enlarged.getContext('2d').drawImage(c, 0, 0, enlarged.width, enlarged.height);
    const worker = await loadScreenOcrWorker();
    const { data } = await worker.recognize(enlarged);
    return { text: data.text, data, scale };
  }

  async function readInRaidParty(f) {
    const watch = rosterWatch;
    if (!isAdminModeActive()) { finishRosterWatch('관리자 모드 종료'); return; }
    if (watch.user !== selectedUser) { finishRosterWatch('본인 선택 변경'); return; }
    if (document.getElementById('shareTempConfirm')) return;
    if (Date.now() >= watch.until) { finishRosterWatch('30초 동안 명단을 확정하지 못함', true); return; }
    const { famKey, target, parties, rows } = watch;
    const attempt = ++watch.attempts;
    const poolNames = new Set(characterPoolData.map(c => c.name));
    for (const [i, party] of parties.entries()) {
      if (Date.now() >= watch.until) break;
      const region = gameRegion(f, party.region);
      // 체력바 색과 효과에 대응해 기존 박자 안에서 두 방식을 번갈아 사용한다.
      const useOutline = attempt % 2 === 0;
      const ocr = await readPartyNames(f, region, useOutline);
      if (rosterWatch !== watch) return;
      if (!isAdminModeActive()) { finishRosterWatch('관리자 모드 종료'); return; }
      const matches = readPartyRowNames(ocr, Math.round(region.h * f.height), poolNames);
      if (recOn()) {
        rec('roster-attempt', {
          famKey, attempt, side: party.side, region, frameWidth: f.width, frameHeight: f.height,
          useOutline, text: ocr.text, matches: matches.map(row => row.names), img: shot(f, region, 600)
        });
      }
      if (Date.now() >= watch.until) break;
      matches.forEach(({ names, texts }, idx) => {
        const row = rows[i][idx];
        for (const text of texts) row.texts.set(text, (row.texts.get(text) || 0) + 1);
        if (!names.length) return; // 가려진 프레임은 이전 확인을 지우지 않는다.
        for (const name of names) row.names.add(name);
        // 끝자리 숫자 누락 등으로 등록 이름 두 개가 번갈아 잡히면 직접 확인한다.
        row.reads = row.names.size === 1 ? row.reads + 1 : 0;
      });
    }
    if (Date.now() >= watch.until) { finishRosterWatch('30초 동안 명단을 확정하지 못함', true); return; }
    const confirmed = rows.flat().filter(row => row.reads >= ROSTER_NAME_READS);
    const names = confirmed.map(row => [...row.names][0]);
    if (names.length !== parties.length * 4 || new Set(names).size !== names.length) return;
    const self = endWatch?.charName;
    const own = target.block.parallelParties ? names.filter(name => ownCharacterNames().includes(name)) : [];
    if (target.block.parallelParties && own.length !== 1) {
      finishRosterWatch('본인 파티를 확정하지 못함', true);
      return;
    }
    if (!target.block.parallelParties && self && endWatch.famKey === famKey && !names.includes(self)) {
      finishRosterWatch('이번 레이드 캐릭터와 인식된 명단이 다름', true);
      return;
    }
    finishRosterWatch('모든 파티의 이름을 두 번 이상 확인');
    await applyPartyToRoster(famKey, { at: Date.now(), items: [], names }, target);
  }

  // 레이드 안에서 확정한 참여 인원으로 진행중 레이드 참여 캐릭터를 바꾼다(관리자 모드).
  // 모든 이름이 정확히 일치할 때만 저장하고, 비슷한 이름이 섞이면 알리기만 한다. 규칙은 [인원 변경]과 같다.
  async function applyPartyToRoster(famKey, party, fixedTarget = null) {
    if (!party || Date.now() - party.at > PARTY_FRESH_MS) { log('인원 자동 변경 안 함: 최근 3분 안에 읽은 파티 정보가 없음'); return; }
    if (party.items.some(it => it.choice === null)) { openPartyConfirm(famKey, null, party.items, fixedTarget); return; }
    const names = Array.from(new Set(party.names));
    if (names.length < ADD_BLOCK_MIN_CHARS) { log(`인원 자동 변경 안 함: 읽은 파티 인원이 ${names.length}명`); return; }
    const candidates = inProgressTargets().filter(t => (!famKey || t.famKey === famKey) &&
      (!fixedTarget || (t.sheetId === fixedTarget.sheetId && t.blockIndex === fixedTarget.blockIndex &&
        t.rawRaidTitle === fixedTarget.rawRaidTitle && t.startedAt === fixedTarget.startedAt &&
        (t.block.parallelParties ? 4 : getBlockCapacity(t.block)) === names.length)));
    if (!candidates.length) { log('인원 자동 변경 안 함: 이 레이드에 해당하는 진행중 레이드가 없음'); return; }
    const score = t => t.slots.filter(s => names.includes(s.name)).length;
    const target = candidates.sort((a, b) => score(b) - score(a))[0];
    if (candidates.length > 1 && score(target) === 0) { log('인원 자동 변경 안 함: 진행중 레이드가 여럿인데 어느 쪽인지 모름'); return; }
    const ownParty = target.block.parallelParties ? ownParallelParty(target.slots) : undefined;
    if (target.block.parallelParties && (!ownParty || !fixedTarget || names.length !== 4 ||
        ownParallelParty(fixedTarget.slots) !== ownParty || names.filter(name => ownCharacterNames().includes(name)).length !== 1)) return;
    const capacity = ownParty ? 4 : getBlockCapacity(target.block);
    const current = target.slots.filter(s => !ownParty || s.party === ownParty).map(s => s.name);
    if (current.length === names.length && current.every(n => names.includes(n))) { log('인원 변경 없음: 파티가 지금 참여 캐릭터와 같음'); return; }
    // 파티가 정원보다 적게 읽혔는데 지금 참여 캐릭터 중 빠진 사람이 있으면, 진짜 불참인지 글자를 못 읽은 건지 알 수 없다
    // (2026-11-20 무한대로흑화가 안 읽혀 2명으로 바뀐 일) - 저장하지 않고 [화면 인식] 창으로 확인받는다.
    const missing = current.filter(n => !names.includes(n));
    if (missing.length && names.length < capacity) {
      openPartyConfirm(famKey, `파티창에서 안 읽힌 사람: ${missing.join(', ')}`, party.items, target);
      return;
    }

    const base = baseAccount;
    const chars = names.map(name => {
      const c = characterPoolData.find(x => x.name === name);
      return { user: c ? c.user : '', name };
    });
    const users = chars.map(c => base(c.user));
    if (users.some(u => !u) || new Set(users).size !== users.length) { log('인원 자동 변경 안 함: 같은 유저의 캐릭터가 둘 이상이거나 유저를 모름'); setStatus('파티 인원에 같은 유저 캐릭터가 둘 이상이라 자동 변경 안 함', 'warn'); return; }
    if (chars.length > capacity) { log(`인원 자동 변경 안 함: 읽은 인원 ${chars.length}명이 정원보다 많음`); return; }
    const busyElsewhere = findRosterConflict(chars, target);
    if (busyElsewhere) { log('인원 자동 변경 안 함: 다른 진행중 레이드에 있는 사람이 파티에 있음'); setStatus('파티 인원 중 다른 진행중 레이드에 있는 사람이 있어 자동 변경 안 함', 'warn'); return; }

    const result = await saveAction('setRaidActualRoster', {
      sheetId: target.sheetId, blockIndex: target.blockIndex, rawRaidTitle: target.rawRaidTitle, characters: chars,
      ...parallelPartyUpdateFields(fixedTarget?.slots || target.slots, ownParty)
    }, {
      errorLabel: '참여 캐릭터 자동 변경', loadingText: '파티 인원으로 참여 캐릭터 변경 중...'
    });
    if (result.status !== 'success') return;
    const info = getRaidStatusFor(target.sheetId, target.blockIndex, target.rawRaidTitle);
    if (info) { info.actualRoster = ownParty ? parseActualRoster(result.actual) : chars; recalcGoldFromStore(); }
    if (ownParty && endWatch?.famKey === famKey && !endWatch.manual) {
      const self = chars.find(c => baseAccount(c.user) === selectedUser);
      if (self) confirmCharacter(endWatch,self.name,'확인한 레이드 파티 명단');
    }
    renderActiveTabContent();
    refreshOpenRaidProgressModal();
    log(`참여 캐릭터 자동 변경: ${names.join(', ')}`);
    setStatus(`파티 인원으로 [${sanitizeTitle(target.rawRaidTitle)}] 참여 캐릭터를 바꿨습니다`);
    notify('info');
  }

  // 비슷한 이름이 있어 확정하지 못하면 알림창 대신 [화면 인식] 창을 캡처 없이 바로 연다(읽은 결과를 그대로 채워서).
  // 사람이 고른 뒤 [인원 변경 창에서 확인]으로 이어지고, 저장은 거기서 확인해야만 된다. 사이트가 아직 이 기능을 모르면
  // (index.html이 예전 버전) 예전처럼 알림창으로 알린다.
  function openPartyConfirm(famKey, reason, items = [], fixedTarget = null) {
    const unsure = items.filter(it => it.choice === null).map(it => it.text).join(', ');
    log(reason ? `인원 확인 필요: ${reason}` : `비슷한 이름이 있어 확정하지 못함: ${unsure}`);
    const names = items.flatMap(it => it.candidates);
    const targets = inProgressTargets().filter(t => (!famKey || t.famKey === famKey) &&
      (!fixedTarget || (t.sheetId === fixedTarget.sheetId && t.blockIndex === fixedTarget.blockIndex &&
        t.rawRaidTitle === fixedTarget.rawRaidTitle && t.startedAt === fixedTarget.startedAt)));
    const score = t => t.slots.concat(t.block.slots).filter(s => names.includes(s.name)).length;
    const target = targets.sort((a, b) => score(b) - score(a))[0];
    const canOpen = target && (targets.length === 1 || score(target) > 0) && typeof openScreenOcrFromShare === 'function';
    if (canOpen && typeof isScreenOcrModalOpen === 'function' && isScreenOcrModalOpen()) return; // 이미 열려 있음
    if (canOpen) {
      openScreenOcrFromShare(items, target, reason);
      setStatus(reason ? `${reason} - [화면 인식] 창에서 확인해 주세요` : '파티 인원 확인이 필요해 [화면 인식] 창을 열었습니다', 'warn');
      beep();
      return;
    }
    const why = reason || '파티 인원 중 비슷한 이름(조/죠 등)이 있음';
    setStatus(`${why} - 자동으로 바꾸지 않았습니다. [화면 인식]으로 확인하세요`, 'warn');
    notify('info', `${why}\n참여 캐릭터를 자동으로 바꾸지 않았습니다.\n\n필요하면 진행중 창의 [화면 인식]으로 확인해 주세요.`, '참여 캐릭터 확인');
  }

  // ─── ESC 게임 메뉴 읽기([ESC 읽기] 버튼으로만) ─────────────────
  // 게임 메뉴 오른쪽 레이드 목록(각자 직접 넣어 둔 레이드만 나옴)으로 캐릭터 현황 완료 체크를 맞춘다.
  //  - "참여 완료": 체크 안 돼 있으면 개별 완료로 체크
  //  - "참여 가능"(안 감): 개별 완료로 체크돼 있으면 해제(입장만 하고 나온 자동 체크 등 바로잡기)
  // 골드를 받았는지(초록 체크)는 안 본다 - 판단에는 이번 주에 갔는지만 필요하고 남은 횟수는 입장 창에서 읽는다.
  // 일정표 완료 체크와 일정표에 편성돼 잠긴 칸은 건드리지 않는다. 메뉴의 캐릭터가 본인(상단 "강조") 캐릭터일 때만 저장.
  function requestEsc() {
    if (!selectedUser) { setStatus('상단 "강조"에서 본인을 먼저 골라 주세요', 'warn'); return; }
    escRequest = { until: Date.now() + ESC_WAIT_MS };
    setStatus('게임에서 ESC를 눌러 게임 메뉴를 열어 주세요 (이번 주 완료 레이드 확인)', 'warn');
  }

  function escTimeout() {
    escRequest = null;
    setStatus('게임 메뉴를 못 찾았습니다 - 본인 캐릭터로 ESC를 열고 다시 [ESC 읽기]');
  }

  // 개편된 ESC는 이름과 콘텐츠 현황이 서로 반대편에 있다.
  function rememberCharacter(name, source) {
    if (!ownCharacterNames().includes(name)) return;
    rememberedCharacters.set(selectedUser,{name,source});
  }

  async function escName(f) {
    const region = gameRegion(f,ESC_NAME_REGION);
    const text = await readRegion(f,region);
    const lines = text.split('\n').map(line => line.replace(/[^0-9A-Za-z가-힣]/g,'')).filter(Boolean);
    const own = ownCharacterNames();
    if (!own.some(n=>lines.includes(n))) {
      const english=await englishName(f,region,own);
      if(english) lines.push(english);
    }
    const exact = own.filter(name=>lines.includes(name));
    const corrected = exact.length ? [] : [...new Set(lines.map(line=>lobbyNameFromOcr(line,own)).filter(Boolean))];
    let name = exact.length === 1 ? exact[0] : null;
    const candidate = corrected.length === 1 ? corrected[0] : null;
    if (!name && candidate && escOcrCandidate?.name === candidate &&
        escOcrCandidate.user === selectedUser && Date.now()-escOcrCandidate.at < 12000) name = candidate;
    escOcrCandidate = candidate ? {name:candidate,user:selectedUser,at:Date.now()} : null;
    const outcome = name ? (candidate ? 'corrected' : 'exact') :
      !own.length ? 'no-account-characters' : !lines.length ? 'empty' :
      exact.length > 1 || corrected.length > 1 ? 'ambiguous' : candidate ? 'awaiting-confirmation' : 'no-match';
    recordEscName(f,region,{text,name,candidates:[...exact,...corrected],outcome});
    return name;
  }

  function acceptEscCharacter(name) {
    const old = rememberedCharacters.get(selectedUser)?.name;
    rememberCharacter(name,'ESC');
    detectedSelf = null;
    const watch = endWatch;
    if (watch && watch.user === selectedUser && !watch.manual && watch.charName !== name) {
      confirmCharacter(watch,name,'ESC');
    }
    if (old !== name) log('ESC에서 본인 확인: '+name);
    renderCharacterPicker();
  }

  function isEscMenu(title) {
    return /게임[메매베]뉴/.test(title.replace(/[^가-힣]/g,''));
  }

  function recordEscTitle(f, region, layoutScore, text, method) {
    if (!recOn()) return;
    const score = Math.round(layoutScore*100);
    const near = layoutScore >= .55 || /게임|메뉴/.test(text || '');
    const signature = JSON.stringify([method,method === 'unrecognized' && !near ? '' : text]);
    const now = Date.now();
    if (lastEscTitle?.signature === signature && now-lastEscTitle.at < 30000) return;
    if (method === 'unrecognized' && lastEscTitle?.method === method && !near && now-lastEscTitle.at < 30000) return;
    lastEscTitle = {signature,at:now,method};
    rec('esc-title',{method,score,threshold:ESC_LAYOUT_THRESHOLD*100,text,region,
      width:f.width,height:f.height,img:shot(f,region,360)});
  }

  function recordEscName(f, region, result) {
    if (!recOn()) return;
    const signature = JSON.stringify([selectedUser,lastEscTitle?.at,result]);
    const now = Date.now();
    if (signature === lastEscName && now-lastEscNameAt < 10000) return;
    lastEscName = signature;
    lastEscNameAt = now;
    rec('esc-name',{titleAt:lastEscTitle?.at,selectedUser,...result,region,
      img:result.outcome === 'no-selected-user' ? undefined : shot(f,region,360)});
  }

  async function scanCharacterEsc(f,menu,region,layoutScore = 0) {
    const user = selectedUser, currentStream = stream;
    const method = layoutScore >= ESC_LAYOUT_THRESHOLD ? 'image' : isEscMenu(menu || '') ? 'ocr' : 'unrecognized';
    recordEscTitle(f,region,layoutScore,menu,method);
    if (method === 'unrecognized') {
      escOcrCandidate = null;
      lastEscName = '';
      return false;
    }
    if (!user) {
      recordEscName(f,gameRegion(f,ESC_NAME_REGION),{outcome:'no-selected-user'});
      return true;
    }
    const name = await escName(f);
    if (name && stream === currentStream && selectedUser === user) {
      acceptEscCharacter(name);
      if (escRequest) await scanEsc(name,f);
    }
    return true;
  }

  // 명시적으로 ESC 읽기를 요청한 경우에만 완료 목록을 확인한다.
  async function scanEsc(name, f) {
    const me = characterPoolData.find(c=>c.name===name && ownCharacterNames().includes(name));
    if (!me || !escRequest) return;
    const panel = await readRegion(f,gameRegion(f,{x:.8,y:.235,w:.174,h:.45}),true);
    if (!escRequest || !ownCharacterNames().includes(name)) return;
    const done = [];
    // 첫 번째 초록 체크만 완료 표시다. 우측 골드 아이콘이나 빈 칸은 해제 근거로 쓰지 않는다.
    for (const l of panel.data?.lines || []) {
      const key = gameRaidKey(l.text);
      if (!key || !l.bbox || done.includes(key)) continue;
      const y = Math.round(panel.sy+(l.bbox.y0+l.bbox.y1)/2/panel.scale);
      const x = Math.round(.923*f.width), w = Math.round(.019*f.width), h = Math.round(.022*f.height);
      const px = f.getContext('2d').getImageData(x,y-Math.floor(h/2),w,h).data;
      let green=0;
      for(let i=0;i<px.length;i+=4) if(px[i+1]>150 && px[i+1]-px[i]>42 && px[i+1]-px[i+2]>80) green++;
      if(green>w*h*.055) done.push(key);
    }
    if(done.length && !await customConfirm(name+' · '+done.map(raidShort).join(', ')+' 완료를 반영할까요?', 'ESC 인식 확인')) {
      escRequest=null; return;
    }
    escRequest = null;
    const charName = me.name;
    if (recOn()) rec('esc', { charName, done, open: [], img: shot(f, FULL_REGION, 1200) });
    const short = k => RAID_SHORT_NAME[k] || k;
    if (done.length && !ownCharacterNames().includes(charName)) return;
    const result = done.length ? await saveEscClearStates(charName, done) : { status: 'success', added: [], locked: [], inactive: [] };
    if (result.status !== 'success') {
      log(`ESC 완료 목록 저장 실패: ${charName} - ${result.message || '저장 실패'}`);
      setStatus(`ESC 확인: ${charName} - 완료 목록 저장 실패`, 'warn');
      return;
    }
    const changed = result.added.map(key => `${short(key)} 체크`);
    const locked = result.locked.map(short);
    const seen = done.length ? '참여 완료 '+done.map(short).join(', ') : '완료 체크를 확인하지 못했습니다';
    const inactive = result.inactive.map(short);
    log(`ESC 읽음: ${charName} - ${seen}${changed.length ? ' → ' + changed.join(', ') : ''}${locked.length ? ` (일정표 편성이라 그대로: ${locked.join(', ')})` : ''}${inactive.length ? ` (비활성 레이드: ${inactive.join(', ')})` : ''}`);
    setStatus(`ESC 확인: ${charName} - ${changed.length ? changed.join(', ') : '바꿀 것 없음'}`);
    notify('info');
  }

  // ─── 관리자 기록(점검용) ───────────────────────────────────
  // 관리자 모드로 공유하는 동안만 이 브라우저(IndexedDB)에 기록을 쌓고, 공유 상태 바의 [저장]으로 파일 하나(JSON)로 받는다
  // (2026-11-28 사용자 요청 - 매번 Claude가 감시를 심는 대신 하루 끝에 파일을 읽음). 관리자 모드가 아니면 아무것도 안 쌓는다.
  // 쌓는 것: 공유 기록, 상태, 알림, 입장 창과 직전 파티창, 모집창 이름 검증/가림, 레이드 안 파티·종료, ESC 화면.
  // 화면은 이 PC 안에만 저장된다(다운로드도 이 PC). 2일 지난 기록은 공유를 시작할 때 지운다.
  const REC_DB = 'loa_share_rec', REC_STORE = 'rec', REC_KEEP_MS = 2 * 24 * 60 * 60 * 1000;
  const FULL_REGION = { x: 0, y: 0, w: 1, h: 1 };
  const PARTY_SHOTS_MAX = 6;
  const partyShots = [];               // 최근 파티창 읽기 { t, text, items, img }
  let recDbP = null;

  function recOn() { return typeof isAdminModeActive === 'function' && isAdminModeActive(); }

  function recDb() {
    if (!recDbP) recDbP = new Promise((res, rej) => {
      const r = indexedDB.open(REC_DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(REC_STORE, { autoIncrement: true });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return recDbP;
  }

  function rec(type, data) {
    if (!recOn()) return;
    const item = { at: Date.now(), t: new Date().toLocaleString('ko-KR', { hour12: false }), type, ...data };
    recDb().then(db => { db.transaction(REC_STORE, 'readwrite').objectStore(REC_STORE).add(item); }).catch(() => {});
  }

  // 프레임의 비율 영역을 폭 maxW 이하로 줄인 JPEG(data URL)
  function shot(f, r, maxW) {
    try {
      const sx = f.width * r.x, sy = f.height * r.y, sw = f.width * r.w, sh = f.height * r.h;
      const s = Math.min(1, maxW / sw);
      const c = document.createElement('canvas');
      c.width = Math.round(sw * s); c.height = Math.round(sh * s);
      c.getContext('2d').drawImage(f, sx, sy, sw, sh, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.7);
    } catch (e) { return null; }
  }

  async function recPrune() {
    try {
      const db = await recDb();
      const store = db.transaction(REC_STORE, 'readwrite').objectStore(REC_STORE);
      const cut = Date.now() - REC_KEEP_MS;
      store.openCursor().onsuccess = e => {
        const cur = e.target.result;
        if (!cur) return;
        if (cur.value.at < cut) { cur.delete(); cur.continue(); }
      };
    } catch (e) {}
  }

  async function downloadRec() {
    let items = [];
    try {
      const db = await recDb();
      items = await new Promise((res, rej) => {
        const q = db.transaction(REC_STORE).objectStore(REC_STORE).getAll();
        q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
      });
    } catch (e) { customAlert('기록을 읽지 못했습니다: ' + (e && e.message ? e.message : e)); return; }
    if (!items.length) { customAlert('저장된 기록이 없습니다.\n관리자 모드로 화면 공유를 하는 동안만 기록이 쌓입니다.', '기록 저장'); return; }
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
    const blob = new Blob([JSON.stringify({ savedAt: d.toLocaleString('ko-KR', { hour12: false }), count: items.length, items })], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `raid-share-rec-${stamp}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  // 공유 상태 바(오른쪽 아래) [기록] 왼쪽의 [저장] - 관리자 모드일 때만 보인다(2026-11-29 사용자 요청으로 헤더에서 옮김,
  // 공유 중에만 보임). 공유 중 관리자 모드를 켜고 끌 수 있어 타이머로 맞춘다.
  function renderRecBtn() {
    const old = document.getElementById('raidShareRecBtn'); // 예전 헤더 버튼(이전 파일이 넣은 것)
    if (old) old.remove();
    for (const id of ['raidShareReadPartyBtn','raidShareSaveBtn']) {
      document.getElementById(id)?.classList.toggle('hidden', !stream || !recOn());
    }
    renderCharacterPicker();
  }
  // 공유를 다시 시작하면 이 파일을 새로 불러오므로 앞 타이머는 끈다
  clearInterval(window.__raidShareRecTimer);
  window.__raidShareRecTimer = setInterval(renderRecBtn, 3000);

  // ─── 화면 표시 / 소리 ─────────────────────────────────────
  function renderBar() {
    if (document.getElementById('raidShareBar')) return;
    const bar = document.createElement('div');
    bar.id = 'raidShareBar';
    bar.style.zIndex = '65'; // 모달(z-50/60) 배경 위, 저장 중 오버레이(z-70) 아래 - 어느 창이 열려 있어도 흐려지지 않게
    bar.className = 'fixed bottom-3 right-3 w-80 max-w-[calc(100vw-24px)] bg-[#161b22] border border-cyan-700/60 rounded-lg shadow-lg text-xs';
    bar.innerHTML = `
      <div class="flex items-start gap-2 px-3 py-2">
        <span class="mt-1 w-2 h-2 shrink-0 rounded-full bg-cyan-400 animate-pulse"></span>
        <span id="raidShareStatus" class="flex-1 text-gray-300 break-keep">화면 공유 중</span>
      </div>
      <div id="raidShareAccountSwitch" class="hidden mx-2 mb-2 rounded-lg border border-amber-400/50 bg-amber-950/40 p-2" role="group" aria-labelledby="raidShareAccountSwitchMessage">
        <p id="raidShareAccountSwitchMessage" class="break-keep text-amber-100" aria-live="polite"></p>
        <div class="mt-2 flex justify-end gap-2">
          <button type="button" id="raidShareAccountSwitchCancel" class="rounded border border-gray-600 px-2 py-1 text-gray-200 hover:bg-gray-800">유지</button>
          <button type="button" id="raidShareAccountSwitchAccept" class="rounded bg-amber-400 px-2 py-1 font-semibold text-gray-950 hover:bg-amber-300">강조 바꾸기</button>
        </div>
      </div>
      <div id="raidShareSoloPicker" class="hidden border-y border-gray-700/70 px-3 py-2">
        <label for="raidShareSoloCharacter" class="mb-1 block text-[11px] text-gray-400">이번 레이드 캐릭터</label>
        <select id="raidShareSoloCharacter" class="w-full rounded border border-gray-600 bg-gray-800 px-2 py-1.5 text-gray-100 focus:border-cyan-500">
        </select>
        <button type="button" id="raidShareSoloEsc" class="mt-1.5 hidden rounded border border-gray-600 px-2 py-1 text-[11px] text-cyan-300 hover:bg-gray-800 disabled:opacity-50">ESC로 본인 확인</button>
        <p id="raidShareSoloHint" class="mt-1 hidden text-[11px] text-amber-200"></p>
      </div>
      <div class="flex flex-wrap justify-end gap-1.5 px-3 pb-2">
        <button type="button" id="raidShareReadPartyBtn" onclick="RaidShare.requestPartyRead()" title="내 파티 모집글에서 레이드와 참가자를 읽습니다" class="hidden px-2 py-0.5 rounded border border-cyan-700 text-cyan-200 hover:bg-gray-700 disabled:opacity-50">파티 읽기</button>
        <button type="button" id="raidShareSaveBtn" onclick="RaidShare.downloadRec()" title="관리자 모드로 화면 공유한 기록(최근 2일, 화면 캡처 포함)을 파일 하나로 받습니다" class="hidden px-2 py-0.5 rounded border border-gray-700 bg-gray-800 hover:bg-gray-700 text-gray-300">저장</button>
        <button type="button" onclick="RaidShare.toggleLog()" class="px-2 py-0.5 rounded border border-gray-700 bg-gray-800 hover:bg-gray-700 text-gray-300">기록</button>
        <button type="button" onclick="RaidShare.requestEsc()" title="게임 메뉴(ESC) 레이드 목록으로 이번 주 완료 체크를 맞춥니다" class="px-2 py-0.5 rounded border border-gray-700 bg-gray-800 hover:bg-gray-700 text-gray-300">ESC 읽기</button>
        <button type="button" onclick="RaidShare.stop()" class="px-2 py-0.5 rounded border border-red-800/60 bg-red-950/30 hover:bg-red-900/40 text-red-300">중지</button>
      </div>
      <div id="raidShareLog" class="hidden max-h-48 overflow-auto px-3 pb-2 font-mono text-[11px] text-gray-400 whitespace-pre-wrap"></div>`;
    document.body.appendChild(bar);
    document.getElementById('raidShareAccountSwitchCancel').addEventListener('click', () => confirmLobbyAccountSwitch(false));
    document.getElementById('raidShareAccountSwitchAccept').addEventListener('click', () => confirmLobbyAccountSwitch(true));
    document.getElementById('raidShareSoloCharacter').addEventListener('change', e => selectCharacter(e.target.value));
    document.getElementById('raidShareSoloEsc').addEventListener('click', requestCharacterEsc);
    renderCharacterPicker();
  }

  function renderCharacterPicker() {
    const picker = document.getElementById('raidShareSoloPicker');
    if (!picker) return;
    picker.classList.remove('hidden');
    const select = document.getElementById('raidShareSoloCharacter');
    const escButton = document.getElementById('raidShareSoloEsc');
    const hint = document.getElementById('raidShareSoloHint');
    const switchPanel = document.getElementById('raidShareAccountSwitch');
    const switchMessage = document.getElementById('raidShareAccountSwitchMessage');
    const offer = lobbySwitchOffer();
    switchPanel.classList.toggle('hidden', !offer);
    const question = offer
      ? `모집창에서 ${offer.to} 계정의 ${offer.name} 캐릭터를 확인했어요. 상단 강조를 ${offer.from}에서 ${offer.to} 계정으로 바꿀까요?`
      : '';
    if (switchMessage.textContent !== question) switchMessage.textContent = question;
    const names = ownCharacterNames();
    const prompt = selectedUser ? '캐릭터 선택' : '상단 강조에서 본인 선택';
    const options = [prompt, ...names];
    if (select.options.length !== options.length || options.some((label, i) => select.options[i].text !== label)) {
      select.replaceChildren(new Option(prompt, ''), ...names.map(name => new Option(name, name)));
    }
    const watch = endWatch;
    select.disabled = !names.length;
    select.value = (watch && watch.user === selectedUser ? watch.charName
      : nextCharacter?.user === selectedUser ? nextCharacter.name : lobbyCharacter() || rememberedCharacters.get(selectedUser)?.name) || '';
    const needsName = !!(watch && !watch.charName && watch.user === selectedUser && names.length);
    const waitingForEsc = needsName && Date.now() < watch.escUntil;
    escButton.classList.toggle('hidden', !needsName);
    escButton.disabled = waitingForEsc;
    let message = '';
    if (waitingForEsc) message = '게임에서 ESC를 열어 주세요.';
    else if (!watch && !nextCharacter && select.value) message = (lobbyCharacter() ? '모집창' : rememberedCharacters.get(selectedUser)?.source || '화면')+'에서 확인 · 직접 선택하면 우선 적용';
    else if (!offer && !watch && detectedSelf && !detectedSelf.name) message = '본인 이름이 불분명해요. 캐릭터를 직접 선택해 주세요.';
    hint.classList.toggle('hidden', !message);
    hint.textContent = message;
  }

  function setStatus(text, tone) {
    const el = document.getElementById('raidShareStatus');
    if (!el) return;
    if (el.textContent !== text) rec('status', { text });
    el.textContent = text;
    el.className = `flex-1 break-keep ${tone === 'warn' ? 'text-amber-300' : 'text-gray-300'}`;
  }

  function log(msg) {
    const t = new Date().toLocaleTimeString('ko-KR', { hour12: false });
    rec('log', { msg });
    logs.unshift(`[${t}] ${msg}`);
    if (logs.length > 40) logs.pop();
    const el = document.getElementById('raidShareLog');
    if (el) el.textContent = logs.join('\n');
  }

  function toggleLog() {
    const el = document.getElementById('raidShareLog');
    if (!el) return;
    el.textContent = logs.join('\n');
    el.classList.toggle('hidden');
  }

  function setHeaderActive(on) {
    const btn = document.getElementById('raidShareBtn');
    if (!btn) return;
    btn.classList.toggle('border-cyan-500', on);
    btn.classList.toggle('text-cyan-300', on);
    btn.classList.toggle('border-gray-700', !on);
  }

  // 소리는 "삐삐" 하나로 통일(디스코드·유튜브 소리 위로도 잘 들림, 2026-11-15 사용자 확인). 내용은 사이트 알림창.
  // 골드 받지 말아야 할 때만 알림창을 빨간 테두리로 띄운다(음성은 어색하다고 해서 뺌, v2.19.16).
  function notify(kind, message, title) {
    beep();
    rec('alert', { kind, title: title || '', msg: message || '(소리만)' });
    if (message) customAlert(message, title, kind === 'warn' ? 'danger' : kind === 'caution' ? 'caution' : undefined);
  }

  let audioCtx = null;
  function getAudio() {
    audioCtx = audioCtx || new AudioContext();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }
  // 평소 알림은 시험 페이지에서 들어 본 그 소리 그대로(880Hz, 일정한 크기 0.18초) - 소리가 줄어드는 처리를 넣었더니
  // 너무 작게 들린다고 해서 되돌림(v2.19.13). 한 번은 놓치기 쉬워 두 번 울린다(v2.19.14).
  let lastBeepAt = 0;
  function beep(times = 2) {
    lastBeepAt = Date.now();
    try {
      const ctx = getAudio(), t0 = ctx.currentTime;
      for (let i = 0; i < times; i++) {
        const t = t0 + i * 0.28;
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = 880; g.gain.value = 0.15;
        o.connect(g).connect(ctx.destination);
        o.start(t); o.stop(t + 0.18);
      }
    } catch (e) {}
  }

  window.RaidShare = {
    start, stop, isActive, toggleLog,
    recordClearAction(action, payload, result) {
      if (!isActive() || !recOn()) return;
      rec('clear-save', {action, version:APP_VERSION, raid:payload.rawRaidTitle || payload.raidKey || payload.field,
        charName:payload.charName, status:result.status, cleared:result.cleared, raidKeys:payload.raidKeys,
        added:result.added, locked:result.locked, alreadyCompleted:result.alreadyCompleted, inactive:result.inactive});
    },
    testSound: kind => notify(kind === 'warn' ? 'warn' : 'info'),
    requestEsc, requestPartyRead, downloadRec,
    // 시험용(스샷 캔버스를 바로 넣어 보기)
    _test: { onEntryDialog, applyPartyToRoster, getLogs: () => logs.slice(), processFrame, readGoldSetting, readGoldHud, checkHud, startEndWatch, isWildTarget, setEndWatch: w => { endWatch = w; }, get endWatch() { return endWatch; }, setGoldWatch: w => { goldWatch = w; }, get goldWatch() { return goldWatch; }, parseDialog, judgeGold, scanEsc, setManualClear, setEscRequest: r => { escRequest = r; }, get escRequest() { return escRequest; } }
  };
})();
