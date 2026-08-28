/* ===================================================
   6分間/2分間歩行試験アプリ
   ・個人情報は入力/保存しません
   ・データは端末内 localStorage にのみ保存し、7日で自動削除
   =================================================== */

const STORAGE_KEY = '6mwt_records';
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

// ---- Borg CR10 スケール定義（数値と説明） ----
const CR10_SCALE = [
  {v:0,  label:'感じない'},
  {v:0.5,label:'非常に弱い'},
  {v:1,  label:'やや弱い'},
  {v:2,  label:'弱い'},
  {v:3,  label:'中等度'},
  {v:4,  label:'多少強い'},
  {v:5,  label:'強い'},
  {v:6,  label:''},
  {v:7,  label:'とても強い'},
  {v:8,  label:''},
  {v:9,  label:''},
  {v:10, label:'非常に強い'},
];

const RPE_SCALE = [
  {v:6,  label:''},
  {v:7,  label:'非常に楽である・40%'},
  {v:8,  label:''},
  {v:9,  label:'かなり楽である・50%'},
  {v:10, label:''},
  {v:11, label:'楽である・60%'},
  {v:12, label:''},
  {v:13, label:'ややきつい・70%'},
  {v:14, label:''},
  {v:15, label:'きつい・80%'},
  {v:16, label:''},
  {v:17, label:'かなりきつい・100%'},
  {v:18, label:''},
  {v:19, label:'非常にきつい'},
  {v:20, label:''},
];

// ---- 教示（画面表示のみ／音声なし） ----
const INSTRUCTIONS = {
  6: {
    360: 'この試験の目的は、6分間でできるだけ距離を長く歩くことです。6分間は長いですが努力してください。途中で息切れがしたり、疲労感を感じたりした場合、必要に応じてペースを落としたり、立ち止まって休んだりしても構いません。ただし、6分間に歩ける距離をみているので、できるだけ早く歩行を開始してください。今から、私が歩行路を実際に歩きますので、見てください。',
    300: 'うまく歩けています。残り時間はあと5分です。',
    240: 'うまく歩けています。残り時間はあと4分です。',
    180: 'うまく歩けています。残り時間はあと3分です。',
    120: 'うまく歩けています。残り時間はあと2分です。',
    60:  'うまく歩けています。残り時間はあと1分です。',
    15:  'まもなく終了です。歩みを止める準備をしてください。',
    10:  '残り10秒です。私が止まってくださいと言ったらすぐに立ち止まってください。私があなたのところに行くので動かないでください。',
    0:   'そこで止まってください。お疲れ様でした。'
  },
  2: {
    120: 'この試験の目的は、2分間でできるだけ距離を長く歩くことです。2分間は長いですが努力してください。途中で息切れがしたり、疲労感を感じたりした場合、必要に応じてペースを落としたり、立ち止まって休んだりしても構いません。ただし、2分間に歩ける距離をみているので、できるだけ早く歩行を開始してください。今から、私が歩行路を実際に歩きますので、見てください。',
    60:  'うまく歩けています。残り時間はあと1分です。',
    15:  'まもなく終了です。歩みを止める準備をしてください。',
    10:  '残り10秒です。私が止まってくださいと言ったらすぐに立ち止まってください。私があなたのところに行くので動かないでください。',
    0:   'そこで止まってください。お疲れ様でした。'
  }
};

// ---- アプリの状態 ----
const state = {
  mode: 6,
  type: 'resp',
  liveBorgValues: {},
  postBorgValues: {},
  laps: 0,
  events: [],
  borgLog: [],
  lastMinuteMark: 0,
  recoveryElapsed: 0,
  recoveryInterval: null,
  recoveryLog: [],
  historyRecords: [],
  timerSeconds: 360,
  totalSeconds: 360,
  timerInterval: null,
  running: false,
};

// ---- 種別ごとのBorgトラック定義 ----
function borgTracks(){
  return state.type === 'resp'
    ? [
        { key:'dyspnea', label:'呼吸困難感',   scale: CR10_SCALE },
        { key:'fatigue', label:'全身の疲労感', scale: CR10_SCALE },
      ]
    : [
        { key:'rpe', label:'自覚的運動強度（RPE）', scale: RPE_SCALE },
      ];
}

// ===================== 画面切り替え =====================
function showScreen(id){
  document.querySelectorAll('.screen').forEach(el => el.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

// ===================== 数値ホイールピッカー =====================
const WHEEL_CONFIG = [
  { id:'pre-sbp',  min:70, max:220, unit:'mmHg', initial:120 },
  { id:'pre-dbp',  min:40, max:140, unit:'mmHg', initial:70 },
  { id:'pre-hr',   min:30, max:200, unit:'bpm',  initial:75 },
  { id:'pre-spo2', min:60, max:100, unit:'%',    initial:97 },
  { id:'post-sbp', min:70, max:220, unit:'mmHg', initial:130, onChange:() => updateVitalsDiff() },
  { id:'post-dbp', min:40, max:140, unit:'mmHg', initial:75,  onChange:() => updateVitalsDiff() },
  { id:'post-hr',  min:30, max:200, unit:'bpm',  initial:100, onChange:() => updateVitalsDiff() },
  { id:'post-spo2',min:60, max:100, unit:'%',    initial:95,  onChange:() => updateVitalsDiff() },
  { id:'recovery-spo2', min:60, max:100, unit:'%', initial:97 },
];
const wheelPickers = {};

// ===================== 検査前後のバイタル変化 =====================
function updateVitalsDiff(){
  const items = [
    ['sbp','mmHg'], ['dbp','mmHg'], ['hr','bpm'], ['spo2','%']
  ];
  items.forEach(([key, unit]) => {
    const el = document.getElementById('diff-' + key);
    if(!el || !wheelPickers['pre-' + key] || !wheelPickers['post-' + key]) return;
    const pre = wheelVal('pre-' + key);
    const post = wheelVal('post-' + key);
    const diff = Math.round((post - pre) * 10) / 10;
    const sign = diff > 0 ? '+' : '';
    el.textContent = `${pre} → ${post} （${sign}${diff}${unit}）`;
  });
}

function initWheelPicker(cfg){
  const el = document.getElementById('wheel-' + cfg.id);
  if(!el) return;
  el.innerHTML = '';
  const values = [];
  for(let v = cfg.min; v <= cfg.max; v++) values.push(v);
  const spacerCount = 1; // 上下1個ずつのダミーで中央揃え(高さ計算はitemHeightで動的取得)

  const makeItem = (v, isSpacer) => {
    const div = document.createElement('div');
    div.className = 'wheel-item' + (isSpacer ? ' spacer' : '');
    if(!isSpacer) div.textContent = v;
    return div;
  };
  for(let i=0;i<spacerCount;i++) el.appendChild(makeItem(null,true));
  values.forEach(v => el.appendChild(makeItem(v,false)));
  for(let i=0;i<spacerCount;i++) el.appendChild(makeItem(null,true));

  const picker = { value: cfg.initial, unit: cfg.unit };

  let cachedItemHeight = 44;
  function itemHeight(){
    const first = el.querySelector('.wheel-item:not(.spacer)');
    if(first){
      const h = first.getBoundingClientRect().height;
      if(h > 0){ cachedItemHeight = h; return h; }
    }
    return cachedItemHeight; // 非表示(display:none)で高さ0の時は直近の有効値を使う
  }
  function scrollToValue(v, smooth){
    const idx = values.indexOf(v);
    el.scrollTo({ top: idx * itemHeight(), behavior: smooth ? 'smooth' : 'auto' });
  }
  function highlight(){
    const h = itemHeight();
    const idx = Math.round(el.scrollTop / h);
    [...el.children].forEach((child,i) => child.classList.toggle('center', i === idx + spacerCount));
  }

  let debounce;
  el.addEventListener('scroll', () => {
    if(el.offsetParent === null) return; // 非表示中のスクロールイベントは無視（値の誤上書き防止）
    highlight();
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      if(el.offsetParent === null) return; // 100ms後に非表示になっていた場合も無視
      const h = itemHeight();
      const idx = Math.max(0, Math.min(values.length-1, Math.round(el.scrollTop / h)));
      picker.value = values[idx];
      if(cfg.onChange) cfg.onChange(picker.value);
    }, 100);
  });

  requestAnimationFrame(() => { scrollToValue(picker.value, false); highlight(); });

  picker.setValue = (v, instant) => {
    picker.value = v; scrollToValue(v, !instant); setTimeout(highlight, instant ? 0 : 250);
    if(cfg.onChange) cfg.onChange(v);
  };
  wheelPickers[cfg.id] = picker;
}

WHEEL_CONFIG.forEach(initWheelPicker);
// 画面切替後にレイアウトが確定してから位置合わせし直す（初回のズレ防止）
window.addEventListener('load', () => {
  setTimeout(() => WHEEL_CONFIG.forEach(cfg => wheelPickers[cfg.id].setValue(wheelPickers[cfg.id].value, true)), 150);
});

function wheelVal(id){ return wheelPickers[id].value; }
function resetWheel(id, initial){ wheelPickers[id].setValue(initial); }

function buildVerticalBorg(container, scale, onSelect){
  container.innerHTML = '';
  for(let i = 0; i < scale.length; i++){
    const item = scale[i];
    const row = document.createElement('button');
    row.className = 'borg-row';
    row.innerHTML = `<span class="num">${item.v}</span><span class="label">${item.label || ''}</span>`;
    row.addEventListener('click', () => {
      onSelect(item.v);
    });
    container.appendChild(row);
  }
}

function openBorgOverlay(titleText, scale, onSelect){
  document.getElementById('borg-overlay-title').textContent = titleText;
  buildVerticalBorg(document.getElementById('borg-vertical-list'), scale, onSelect);
  document.getElementById('borg-overlay').classList.add('show');
}
function closeBorgOverlay(){
  document.getElementById('borg-overlay').classList.remove('show');
}
document.getElementById('borg-overlay-close').addEventListener('click', closeBorgOverlay);
document.getElementById('borg-overlay').addEventListener('click', (e) => {
  if(e.target.id === 'borg-overlay') closeBorgOverlay();
});

// containerId: ボタンを並べる場所 / titlePrefix: '検査前 '等 / valuesObj: state.liveBorgValues等 / isLive: 検査中ログを残すか
function buildBorgButtons(containerId, titlePrefix, valuesObj, isLive){
  const container = document.getElementById(containerId);
  container.innerHTML = '';
  if(isLive) state.liveBorgButtonEls = {};
  borgTracks().forEach(track => {
    const btn = document.createElement('button');
    btn.className = 'borg-open-btn';
    btn.innerHTML = `<span class="borg-open-label">${titlePrefix}${track.label}</span><span class="borg-open-value">${valuesObj[track.key] ?? '未入力'}</span>`;
    btn.addEventListener('click', () => {
      openBorgOverlay(titlePrefix + track.label, track.scale, v => {
        valuesObj[track.key] = v;
        btn.querySelector('.borg-open-value').textContent = v;
        if(isLive) recordBorgLog(track.label, v);
        closeBorgOverlay();
      });
    });
    container.appendChild(btn);
    if(isLive) state.liveBorgButtonEls[track.key] = btn;
  });
}

// 1分経過ごとに、その時点のBorg項目を自動で順番に聞く（呼吸リハは2項目を連続で）
function autoPromptBorg(){
  const tracks = borgTracks();
  let idx = 0;
  function askNext(){
    if(idx >= tracks.length){ closeBorgOverlay(); return; }
    const track = tracks[idx];
    idx++;
    openBorgOverlay(track.label, track.scale, v => {
      state.liveBorgValues[track.key] = v;
      const btn = state.liveBorgButtonEls && state.liveBorgButtonEls[track.key];
      if(btn) btn.querySelector('.borg-open-value').textContent = v;
      recordBorgLog(track.label, v);
      askNext();
    });
  }
  askNext();
}

// ===================== 設定画面：モード/種別の選択 =====================
document.querySelectorAll('.choice-btn[data-group="mode"]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-group="mode"]').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    state.mode = Number(btn.dataset.value);
  });
});
document.querySelectorAll('.choice-btn[data-group="type"]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-group="type"]').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    state.type = btn.dataset.value;
  });
});

// ===================== 検査開始 =====================
document.getElementById('start-test-btn').addEventListener('click', () => {
  state.totalSeconds = state.mode * 60;
  state.timerSeconds = state.totalSeconds;
  state.laps = 0;
  state.liveBorgValues = {};
  state.events = [];
  state.borgLog = [];
  state.lastMinuteMark = 0;
  state.running = false;
  clearInterval(state.timerInterval);
  state.timerInterval = null;
  document.getElementById('test-mode-label').textContent =
    (state.mode === 6 ? '6分間歩行' : '2分間歩行') + '（' + (state.type === 'resp' ? '呼吸リハ' : '心リハ') + '）';
  updateTimerDisplay();
  updateLapDisplay();
  buildProgressTicks(state.mode);
  updateProgress();
  document.getElementById('instruction-text').textContent = INSTRUCTIONS[state.mode][state.totalSeconds] || '準備ができたら「開始」を押してください';
  document.getElementById('pause-btn').textContent = '開始';
  buildBorgButtons('live-borg-buttons', '', state.liveBorgValues, true);
  renderEvents();
  renderBorgLog();
  showScreen('screen-test');
});

// ===================== タイマー =====================
// ===================== 進捗バー（分の目盛り） =====================
function buildProgressTicks(totalMinutes){
  const wrap = document.getElementById('progress-ticks');
  wrap.innerHTML = '';
  for(let m = 0; m <= totalMinutes; m++){
    const span = document.createElement('span');
    span.textContent = m;
    span.dataset.minute = m;
    wrap.appendChild(span);
  }
}
function updateProgress(){
  const elapsed = state.totalSeconds - state.timerSeconds;
  const pct = Math.min(100, (elapsed / state.totalSeconds) * 100);
  document.getElementById('progress-fill').style.width = pct + '%';
  document.querySelectorAll('#progress-ticks span').forEach(span => {
    const minute = Number(span.dataset.minute);
    span.classList.toggle('passed', elapsed >= minute * 60);
  });

  // 分が切り替わった瞬間に演出を発火（1分経過した実感を出す）
  const currentMinute = Math.floor(elapsed / 60);
  if(elapsed > 0 && elapsed < state.totalSeconds && elapsed % 60 === 0 && currentMinute !== state.lastMinuteMark){
    state.lastMinuteMark = currentMinute;
    const tickEl = document.querySelector(`#progress-ticks span[data-minute="${currentMinute}"]`);
    if(tickEl){
      tickEl.classList.remove('pop'); void tickEl.offsetWidth; tickEl.classList.add('pop');
    }
    const fillEl = document.getElementById('progress-fill');
    fillEl.classList.remove('flash'); void fillEl.offsetWidth; fillEl.classList.add('flash');
    const timerEl = document.getElementById('timer-display');
    timerEl.classList.remove('pulse'); void timerEl.offsetWidth; timerEl.classList.add('pulse');
    autoPromptBorg();
  }
}

function updateTimerDisplay(){
  const m = Math.floor(state.timerSeconds / 60).toString().padStart(2,'0');
  const s = (state.timerSeconds % 60).toString().padStart(2,'0');
  document.getElementById('timer-display').textContent = `${m}:${s}`;
}

function tick(){
  state.timerSeconds--;
  updateTimerDisplay();
  updateProgress();
  const msg = INSTRUCTIONS[state.mode][state.timerSeconds];
  if(msg){
    document.getElementById('instruction-text').textContent = msg;
  }
  if(state.timerSeconds <= 0){
    stopTimer();
    goToPostScreen();
  }
}

function startTimer(){
  state.running = true;
  document.getElementById('pause-btn').textContent = '一時停止';
  state.timerInterval = setInterval(tick, 1000);
}
function stopTimer(){
  state.running = false;
  clearInterval(state.timerInterval);
  state.timerInterval = null;
  document.getElementById('pause-btn').textContent = '再開';
}

document.getElementById('pause-btn').addEventListener('click', () => {
  if(state.running){
    stopTimer();
  } else {
    startTimer();
  }
});

// ===================== 周回カウント =====================
function updateLapDisplay(){
  document.getElementById('lap-count').innerHTML = state.laps + ' <span style="font-size:20px;">周</span>';
  document.getElementById('lap-distance').textContent = `${state.laps * 20} m（20m×${state.laps}周）`;
}
document.getElementById('lap-tap-btn').addEventListener('click', () => {
  state.laps++;
  updateLapDisplay();
});
document.getElementById('lap-minus-btn').addEventListener('click', () => {
  state.laps = Math.max(0, state.laps - 1);
  updateLapDisplay();
});

// ===================== 観察項目（ふらつき・つまずき） =====================
function fmtMMSS(sec){
  const m = Math.floor(sec / 60).toString().padStart(2,'0');
  const s = (sec % 60).toString().padStart(2,'0');
  return `${m}:${s}`;
}
function addEvent(type){
  const elapsed = state.totalSeconds - state.timerSeconds; // 開始からの経過時間
  state.events.push({ type, elapsed });
  renderEvents();
}
function renderEvents(){
  const of = (t) => state.events.filter(e => e.type === t);
  const fura = of('ふらつき');
  const tsuma = of('つまずき');
  const line = (label, list) =>
    `<div>${label} ${list.length}回${list.length ? '：' + list.map(e => fmtMMSS(e.elapsed) + '経過').join(' / ') : ''}</div>`;
  document.getElementById('event-log').innerHTML = line('ふらつき', fura) + line('つまずき', tsuma);
}
document.getElementById('event-furatsuki-btn').addEventListener('click', () => addEvent('ふらつき'));
document.getElementById('event-tsumazuki-btn').addEventListener('click', () => addEvent('つまずき'));

// ===================== Borgの推移ログ（何分目に何点だったか） =====================
function borgSeverityColor(value, min, max){
  const ratio = (value - min) / (max - min);
  if(ratio < 0.4) return '#2e8f5f';
  if(ratio < 0.7) return '#c98a1f';
  return '#e05a3d';
}

// entries: [{label, value, timeLabel}] / tracks: [{label, scale}]
function buildBorgTableHTML(entries, tracks, light){
  if(!entries.length) return '';
  const times = [...new Set(entries.map(e => e.timeLabel))];
  let html = `<table class="borg-log-table${light ? ' borg-log-table-light' : ''}"><thead><tr><th>経過</th>` +
    tracks.map(t => `<th>${t.label}</th>`).join('') + '</tr></thead><tbody>';
  times.forEach(t => {
    html += `<tr><td>${t}</td>`;
    tracks.forEach(track => {
      const entry = entries.find(e => e.timeLabel === t && e.label === track.label);
      if(entry){
        const min = track.scale[0].v, max = track.scale[track.scale.length - 1].v;
        html += `<td style="color:${borgSeverityColor(entry.value, min, max)}">${entry.value}</td>`;
      } else {
        html += '<td>ー</td>';
      }
    });
    html += '</tr>';
  });
  html += '</tbody></table>';
  return html;
}

function recordBorgLog(label, value){
  const elapsed = state.totalSeconds - state.timerSeconds;
  state.borgLog.push({ label, value, elapsed });
  renderBorgLog();
}
function renderBorgLog(){
  const el = document.getElementById('borg-log');
  if(!el) return;
  if(state.borgLog.length === 0){ el.innerHTML = ''; return; }
  const entries = state.borgLog.map(e => ({ label: e.label, value: e.value, timeLabel: fmtMMSS(e.elapsed) }));
  el.innerHTML = '<div class="borg-log-title">Borg推移</div>' + buildBorgTableHTML(entries, borgTracks(), false);
}

// ===================== 検査終了 → 検査後画面 =====================
document.getElementById('finish-btn').addEventListener('click', () => {
  stopTimer();
  clearInterval(state.timerInterval);
  goToPostScreen();
});

document.getElementById('cancel-test-btn').addEventListener('click', () => {
  if(confirm('検査を中止して設定画面に戻ります。この検査のデータは破棄されます。よろしいですか？')){
    stopTimer();
    clearInterval(state.timerInterval);
    state.timerInterval = null;
    closeBorgOverlay();
    showScreen('screen-settings');
  }
});

// ===================== SpO2回復モニタリング =====================
const RECOVERY_MAX_SECONDS = 600; // 最大10分

function updateRecoveryTimerDisplay(){
  const m = Math.floor(state.recoveryElapsed / 60).toString().padStart(2,'0');
  const s = (state.recoveryElapsed % 60).toString().padStart(2,'0');
  document.getElementById('recovery-timer').textContent = `${m}:${s}`;
}

function recoveryTick(){
  state.recoveryElapsed++;
  updateRecoveryTimerDisplay();
  if(state.recoveryElapsed > 0 && state.recoveryElapsed % 30 === 0){
    const el = document.getElementById('recovery-timer');
    el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse');
  }
  if(state.recoveryElapsed >= RECOVERY_MAX_SECONDS){
    stopRecoveryTimer(true);
  }
}

function startRecoveryTimer(){
  state.recoveryElapsed = 0;
  updateRecoveryTimerDisplay();
  resetWheel('recovery-spo2', wheelVal('post-spo2')); // 検査後SpO2の値から開始（スクロールの手間を減らす）
  clearInterval(state.recoveryInterval);
  state.recoveryInterval = setInterval(recoveryTick, 1000);
  document.getElementById('recovery-start-btn').style.display = 'none';
  document.getElementById('recovery-record-btn').style.display = '';
  document.getElementById('recovery-stop-btn').style.display = '';
}
function stopRecoveryTimer(auto){
  clearInterval(state.recoveryInterval);
  state.recoveryInterval = null;
  document.getElementById('recovery-record-btn').style.display = 'none';
  document.getElementById('recovery-stop-btn').style.display = 'none';
  const startBtn = document.getElementById('recovery-start-btn');
  startBtn.style.display = '';
  startBtn.textContent = auto ? '10分に達したため終了しました（もう一度計測）' : '計測終了（もう一度計測）';
}
function renderRecoveryLog(){
  const el = document.getElementById('recovery-log');
  if(state.recoveryLog.length === 0){ el.innerHTML = ''; return; }
  el.innerHTML = state.recoveryLog
    .map(e => `<div class="result-row"><span>${fmtMMSS(e.elapsed)}経過</span><span>${e.spo2}%</span></div>`)
    .join('');
}
document.getElementById('recovery-start-btn').addEventListener('click', startRecoveryTimer);
document.getElementById('recovery-stop-btn').addEventListener('click', () => stopRecoveryTimer(false));
document.getElementById('recovery-record-btn').addEventListener('click', () => {
  const v = wheelVal('recovery-spo2');
  state.recoveryLog.push({ elapsed: state.recoveryElapsed, spo2: v });
  renderRecoveryLog();
});
function resetRecoveryUI(){
  clearInterval(state.recoveryInterval);
  state.recoveryInterval = null;
  state.recoveryElapsed = 0;
  state.recoveryLog = [];
  updateRecoveryTimerDisplay();
  renderRecoveryLog();
  const startBtn = document.getElementById('recovery-start-btn');
  startBtn.style.display = '';
  startBtn.textContent = '計測開始';
  document.getElementById('recovery-record-btn').style.display = 'none';
  document.getElementById('recovery-stop-btn').style.display = 'none';
  resetWheel('recovery-spo2', 97);
}

function goToPostScreen(){
  state.testDuration = state.totalSeconds - state.timerSeconds;
  const completed = state.timerSeconds <= 0;
  showScreen('screen-post');
  document.getElementById('post-duration').textContent =
    fmtMMSS(state.testDuration) + (completed ? '（時間通り完了）' : '（途中終了）');
  document.getElementById('post-laps').value = state.laps;
  document.getElementById('post-remainder').value = 0;
  updatePostDistance();
  state.postBorgValues = {};
  resetRecoveryUI();
  buildBorgButtons('post-borg-buttons', '検査後 ', state.postBorgValues, false);
  ['post-sbp','post-dbp','post-hr','post-spo2'].forEach(id => {
    const cfg = WHEEL_CONFIG.find(c => c.id === id);
    if(cfg) resetWheel(id, cfg.initial);
  });
  const historyCard = document.getElementById('post-borg-history-card');
  if(state.borgLog.length > 0){
    const entries = state.borgLog.map(e => ({ label: e.label, value: e.value, timeLabel: fmtMMSS(e.elapsed) }));
    document.getElementById('post-borg-history').innerHTML = buildBorgTableHTML(entries, borgTracks(), true);
    historyCard.style.display = '';
  } else {
    historyCard.style.display = 'none';
  }
}

function updatePostDistance(){
  const laps = Number(document.getElementById('post-laps').value) || 0;
  const rem = Number(document.getElementById('post-remainder').value) || 0;
  document.getElementById('post-total-distance').textContent = (laps * 20 + rem) + ' m';
}
document.getElementById('post-laps').addEventListener('input', updatePostDistance);
document.getElementById('post-remainder').addEventListener('input', updatePostDistance);

// ===================== 保存 =====================
function loadRecords(){
  let records = [];
  try {
    records = JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
  } catch(e){ records = []; }
  const cutoff = Date.now() - SEVEN_DAYS_MS;
  records = records.filter(r => r.timestamp >= cutoff);
  return records;
}
function saveRecords(records){
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

document.getElementById('save-result-btn').addEventListener('click', () => {
  clearInterval(state.recoveryInterval);
  state.recoveryInterval = null;
  const laps = Number(document.getElementById('post-laps').value) || 0;
  const remainder = Number(document.getElementById('post-remainder').value) || 0;

  const record = {
    id: Date.now(),
    timestamp: Date.now(),
    mode: state.mode,
    type: state.type,
    pre: {
      sbp: wheelVal('pre-sbp'),
      dbp: wheelVal('pre-dbp'),
      hr: wheelVal('pre-hr'),
      spo2: wheelVal('pre-spo2'),
    },
    post: {
      sbp: wheelVal('post-sbp'),
      dbp: wheelVal('post-dbp'),
      hr: wheelVal('post-hr'),
      spo2: wheelVal('post-spo2'),
      borg: { ...state.postBorgValues },
    },
    laps, remainder,
    totalDistance: laps * 20 + remainder,
    durationSec: state.testDuration,
    completed: state.timerSeconds <= 0,
    events: state.events.map(e => ({ type: e.type, at: fmtMMSS(e.elapsed) })),
    borgLog: state.borgLog.map(e => ({ label: e.label, value: e.value, at: fmtMMSS(e.elapsed) })),
    recoveryLog: state.recoveryLog.map(e => ({ spo2: e.spo2, at: fmtMMSS(e.elapsed) })),
    memo: document.getElementById('post-memo').value,
  };

  const records = loadRecords();
  records.push(record);
  saveRecords(records);

  // フォームをリセットして設定画面へ
  resetSettingsForm();
  showScreen('screen-settings');
});

document.getElementById('discard-post-btn').addEventListener('click', () => {
  if(confirm('この検査結果を保存せずに設定画面に戻ります。よろしいですか？')){
    clearInterval(state.recoveryInterval);
    state.recoveryInterval = null;
    resetSettingsForm();
    showScreen('screen-settings');
  }
});

function resetSettingsForm(){
  ['post-memo'].forEach(id=>{
    document.getElementById(id).value = '';
  });
  WHEEL_CONFIG.forEach(cfg => resetWheel(cfg.id, cfg.initial));
}

// ===================== 履歴画面 =====================
document.getElementById('goto-history-btn').addEventListener('click', renderHistory);
document.getElementById('back-from-history-btn').addEventListener('click', () => showScreen('screen-settings'));

document.getElementById('clear-history-btn').addEventListener('click', () => {
  if(confirm('保存されている記録を全て削除します。よろしいですか？')){
    localStorage.removeItem(STORAGE_KEY);
    renderHistory();
  }
});

function fmtDate(ts){
  const d = new Date(ts);
  return `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
}

function renderHistory(){
  const records = loadRecords().sort((a,b) => b.timestamp - a.timestamp);
  state.historyRecords = records; // 詳細表示用に保持
  const container = document.getElementById('history-list');
  if(records.length === 0){
    container.innerHTML = '<div class="card empty">まだ記録がありません</div>';
    showScreen('screen-history');
    return;
  }
  let html = '<div class="card"><table><thead><tr>' +
    '<th>日時</th><th>種別</th><th>時間</th><th>距離</th><th>HR前→後</th><th>SpO2前→後</th><th>検査後Borg</th><th>観察</th><th>回復</th>' +
    '</tr></thead><tbody>';
  records.forEach((r, i) => {
    const typeLabel = (r.mode===6?'6分':'2分') + '/' + (r.type==='resp'?'呼吸':'心リハ');
    const fura = (r.events||[]).filter(e=>e.type==='ふらつき').length;
    const tsuma = (r.events||[]).filter(e=>e.type==='つまずき').length;
    const eventsLabel = (fura===0 && tsuma===0) ? '-' : `ふら${fura}/つま${tsuma}`;
    const durationLabel = (r.durationSec!=null) ? fmtMMSS(r.durationSec) + (r.completed===false ? '(途中)' : '') : '-';
    const borgObj = r.post.borg || {};
    const borgLabel = r.type === 'resp'
      ? `呼吸${borgObj.dyspnea ?? '-'}/疲労${borgObj.fatigue ?? '-'}`
      : `${borgObj.rpe ?? '-'}`;
    const recoveryLabel = (r.recoveryLog && r.recoveryLog.length) ? `${r.recoveryLog.length}件` : '-';
    html += `<tr class="history-row" data-index="${i}">
      <td>${fmtDate(r.timestamp)}</td>
      <td>${typeLabel}</td>
      <td>${durationLabel}</td>
      <td>${r.totalDistance}m</td>
      <td>${r.pre.hr||'-'}→${r.post.hr||'-'}</td>
      <td>${r.pre.spo2||'-'}→${r.post.spo2||'-'}</td>
      <td>${borgLabel}</td>
      <td>${eventsLabel}</td>
      <td>${recoveryLabel}</td>
    </tr>`;
  });
  html += '</tbody></table></div><p class="sub" style="margin-top:8px;">行をタップすると詳細（SpO2回復推移など）を確認できます</p>';
  container.innerHTML = html;
  container.querySelectorAll('.history-row').forEach(row => {
    row.addEventListener('click', () => openRecordDetail(state.historyRecords[Number(row.dataset.index)]));
  });
  showScreen('screen-history');
}

// ===================== 記録詳細オーバーレイ =====================
function openRecordDetail(r){
  if(!r) return;
  state.currentDetailRecord = r;
  document.getElementById('record-overlay-title').textContent = fmtDate(r.timestamp) + ' の記録';
  const typeLabel = (r.mode===6?'6分間':'2分間') + '歩行（' + (r.type==='resp'?'呼吸リハ':'心リハ') + '）';
  const durationLabel = (r.durationSec!=null) ? fmtMMSS(r.durationSec) + (r.completed===false ? '（途中終了）' : '（時間通り完了）') : '-';
  const borgObj = r.post.borg || {};
  const borgLabel = r.type === 'resp'
    ? `呼吸困難感 ${borgObj.dyspnea ?? '-'} ／ 全身の疲労感 ${borgObj.fatigue ?? '-'}`
    : `RPE ${borgObj.rpe ?? '-'}`;

  let html = '';
  html += `<div class="detail-row"><span>モード</span><span>${typeLabel}</span></div>`;
  html += `<div class="detail-row"><span>検査時間</span><span>${durationLabel}</span></div>`;
  html += `<div class="detail-row"><span>距離</span><span>${r.totalDistance}m（20m×${r.laps}周 + ${r.remainder}m）</span></div>`;
  html += `<div class="detail-row"><span>血圧（前→後）</span><span>${r.pre.sbp??'-'}/${r.pre.dbp??'-'} → ${r.post.sbp??'-'}/${r.post.dbp??'-'}</span></div>`;
  html += `<div class="detail-row"><span>心拍数（前→後）</span><span>${r.pre.hr??'-'} → ${r.post.hr??'-'}</span></div>`;
  html += `<div class="detail-row"><span>SpO2（前→後）</span><span>${r.pre.spo2??'-'} → ${r.post.spo2??'-'}</span></div>`;
  html += `<div class="detail-row"><span>検査後Borg</span><span>${borgLabel}</span></div>`;

  if(r.borgLog && r.borgLog.length){
    html += `<div class="detail-section">検査中のBorg推移</div>`;
    const detailTracks = r.type === 'resp'
      ? [{ label:'呼吸困難感', scale: CR10_SCALE }, { label:'全身の疲労感', scale: CR10_SCALE }]
      : [{ label:'自覚的運動強度（RPE）', scale: RPE_SCALE }];
    const entries = r.borgLog.map(e => ({ label: e.label, value: e.value, timeLabel: e.at }));
    html += buildBorgTableHTML(entries, detailTracks, true);
  }
  if(r.events && r.events.length){
    html += `<div class="detail-section">観察項目</div>`;
    r.events.forEach(e => { html += `<div class="detail-row"><span>${e.type}</span><span>${e.at}経過</span></div>`; });
  }
  if(r.recoveryLog && r.recoveryLog.length){
    html += `<div class="detail-section">SpO2回復モニタリング推移</div>`;
    r.recoveryLog.forEach(e => { html += `<div class="detail-row"><span>${e.at}経過</span><span>${e.spo2}%</span></div>`; });
  }
  if(r.memo){
    html += `<div class="detail-section">メモ</div><div class="detail-row" style="display:block;">${r.memo}</div>`;
  }

  document.getElementById('record-overlay-body').innerHTML = html;
  document.getElementById('record-overlay').classList.add('show');
}
document.getElementById('record-overlay-close').addEventListener('click', () => {
  document.getElementById('record-overlay').classList.remove('show');
});
document.getElementById('record-overlay').addEventListener('click', (e) => {
  if(e.target.id === 'record-overlay') document.getElementById('record-overlay').classList.remove('show');
});

// ===================== 印刷 =====================
function buildPrintHTML(r){
  const typeLabel = (r.mode===6?'6分間':'2分間') + '歩行試験（' + (r.type==='resp'?'呼吸リハビリテーション用':'心臓リハビリテーション用') + '）';
  const durationLabel = (r.durationSec!=null) ? fmtMMSS(r.durationSec) + (r.completed===false ? '（途中終了）' : '（時間通り完了）') : '-';
  const borgObj = r.post.borg || {};
  const borgLabel = r.type === 'resp'
    ? `呼吸困難感：${borgObj.dyspnea ?? '-'} ／ 全身の疲労感：${borgObj.fatigue ?? '-'}`
    : `RPE：${borgObj.rpe ?? '-'}`;

  let html = `
    <div class="print-title">${typeLabel}　結果</div>
    <div class="print-sub">実施日時：${fmtDate(r.timestamp)}　${new Date(r.timestamp).getFullYear()}年</div>

    <div class="print-section-title">検査結果サマリー</div>
    <div class="print-row"><span>検査時間</span><span>${durationLabel}</span></div>
    <div class="print-row"><span>歩行距離</span><span>${r.totalDistance} m（20m×${r.laps}周 + ${r.remainder}m）</span></div>
    <div class="print-row"><span>検査後Borg</span><span>${borgLabel}</span></div>

    <div class="print-section-title">バイタルサイン（検査前 → 検査後）</div>
    <table class="print-table">
      <tr><th></th><th>検査前</th><th>検査後</th></tr>
      <tr><td>血圧 (mmHg)</td><td>${r.pre.sbp ?? '-'}/${r.pre.dbp ?? '-'}</td><td>${r.post.sbp ?? '-'}/${r.post.dbp ?? '-'}</td></tr>
      <tr><td>心拍数 (bpm)</td><td>${r.pre.hr ?? '-'}</td><td>${r.post.hr ?? '-'}</td></tr>
      <tr><td>SpO2 (%)</td><td>${r.pre.spo2 ?? '-'}</td><td>${r.post.spo2 ?? '-'}</td></tr>
    </table>
  `;

  if(r.borgLog && r.borgLog.length){
    const tracks = r.type === 'resp' ? ['呼吸困難感','全身の疲労感'] : ['自覚的運動強度（RPE）'];
    const times = [...new Set(r.borgLog.map(e => e.at))];
    html += `<div class="print-section-title">検査中のBorg推移</div><table class="print-table"><tr><th>経過</th>${tracks.map(t=>`<th>${t}</th>`).join('')}</tr>`;
    times.forEach(t => {
      html += `<tr><td>${t}</td>` + tracks.map(track => {
        const e = r.borgLog.find(x => x.at === t && x.label === track);
        return `<td>${e ? e.value : 'ー'}</td>`;
      }).join('') + '</tr>';
    });
    html += '</table>';
  }

  if(r.events && r.events.length){
    html += `<div class="print-section-title">観察項目</div><table class="print-table"><tr><th>項目</th><th>発生時刻（経過）</th></tr>`;
    r.events.forEach(e => { html += `<tr><td>${e.type}</td><td>${e.at}</td></tr>`; });
    html += '</table>';
  }

  if(r.recoveryLog && r.recoveryLog.length){
    html += `<div class="print-section-title">SpO2回復モニタリング推移</div><table class="print-table"><tr><th>経過</th><th>SpO2</th></tr>`;
    r.recoveryLog.forEach(e => { html += `<tr><td>${e.at}</td><td>${e.spo2}%</td></tr>`; });
    html += '</table>';
  }

  html += `<div class="print-section-title">メモ</div><div class="print-memo">${r.memo ? r.memo : '（なし）'}</div>`;

  return html;
}

document.getElementById('record-print-btn').addEventListener('click', () => {
  const r = state.currentDetailRecord;
  if(!r) return;
  document.getElementById('print-area').innerHTML = buildPrintHTML(r);
  window.print();
});

// ===================== Service Worker 登録（オフライン対応） =====================
if('serviceWorker' in navigator){
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(()=>{});
  });
}
