/* ===================================================
   6分間/2分間歩行試験アプリ
   ・個人情報は入力/保存しません
   ・データは端末内 localStorage にのみ保存し、7日で自動削除
   =================================================== */

const STORAGE_KEY = '6mwt_records';
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

// ---- Borg CR10 スケール定義（数値と説明） ----
const BORG_SCALE = [
  {v:0,  label:'感じない'},
  {v:0.5,label:'非常に弱い'},
  {v:1,  label:''},
  {v:2,  label:'弱い'},
  {v:3,  label:''},
  {v:4,  label:'中等度'},
  {v:5,  label:''},
  {v:6,  label:'強い'},
  {v:7,  label:''},
  {v:8,  label:'非常に強い'},
  {v:9,  label:''},
  {v:10, label:'最大'},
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
  preBorg: null,
  postBorg: null,
  liveBorg: null,
  laps: 0,
  events: [],
  timerSeconds: 360,
  totalSeconds: 360,
  timerInterval: null,
  running: false,
};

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
  { id:'post-sbp', min:70, max:220, unit:'mmHg', initial:120 },
  { id:'post-dbp', min:40, max:140, unit:'mmHg', initial:70 },
  { id:'post-hr',  min:30, max:200, unit:'bpm',  initial:75 },
  { id:'post-spo2',min:60, max:100, unit:'%',    initial:97 },
];
const wheelPickers = {};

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

  function itemHeight(){
    const first = el.querySelector('.wheel-item:not(.spacer)');
    return first ? first.getBoundingClientRect().height : 44;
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
    highlight();
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      const h = itemHeight();
      const idx = Math.max(0, Math.min(values.length-1, Math.round(el.scrollTop / h)));
      picker.value = values[idx];
    }, 100);
  });

  requestAnimationFrame(() => { scrollToValue(picker.value, false); highlight(); });

  picker.setValue = (v) => { picker.value = v; scrollToValue(v, true); setTimeout(highlight, 250); };
  wheelPickers[cfg.id] = picker;
}

WHEEL_CONFIG.forEach(initWheelPicker);
// 画面切替後にレイアウトが確定してから位置合わせし直す（初回のズレ防止）
window.addEventListener('load', () => {
  setTimeout(() => WHEEL_CONFIG.forEach(cfg => wheelPickers[cfg.id].setValue(wheelPickers[cfg.id].value)), 150);
});

function wheelVal(id){ return wheelPickers[id].value; }
function resetWheel(id, initial){ wheelPickers[id].setValue(initial); }
function borgTitleBase(){
  return state.type === 'resp' ? '修正Borgスケール（呼吸困難感）' : '修正Borgスケール（自覚的なつらさ）';
}

function buildVerticalBorg(container, onSelect){
  container.innerHTML = '';
  for(let i = BORG_SCALE.length - 1; i >= 0; i--){
    const item = BORG_SCALE[i];
    const row = document.createElement('button');
    row.className = 'borg-row';
    const fontSize = 16 + item.v * 2; // 数値が大きいほど大きく表示＝縦スケール感
    row.innerHTML = `<span class="num" style="font-size:${fontSize}px">${item.v}</span><span class="label">${item.label || ''}</span>`;
    row.addEventListener('click', () => {
      onSelect(item.v);
      closeBorgOverlay();
    });
    container.appendChild(row);
  }
}

function openBorgOverlay(titleText, onSelect){
  document.getElementById('borg-overlay-title').textContent = titleText;
  buildVerticalBorg(document.getElementById('borg-vertical-list'), onSelect);
  document.getElementById('borg-overlay').classList.add('show');
}
function closeBorgOverlay(){
  document.getElementById('borg-overlay').classList.remove('show');
}
document.getElementById('borg-overlay-close').addEventListener('click', closeBorgOverlay);
document.getElementById('borg-overlay').addEventListener('click', (e) => {
  if(e.target.id === 'borg-overlay') closeBorgOverlay();
});

function setBorgButtonValue(btnId, value){
  document.getElementById(btnId).querySelector('.borg-open-value').textContent =
    (value === null || value === undefined) ? '未入力' : value;
}

function refreshBorgLabels(){
  document.getElementById('pre-borg-btn').querySelector('.borg-open-label').textContent = '検査前 ' + borgTitleBase();
  document.getElementById('live-borg-btn').querySelector('.borg-open-label').textContent = borgTitleBase();
  document.getElementById('post-borg-btn').querySelector('.borg-open-label').textContent = '検査後 ' + borgTitleBase();
}
refreshBorgLabels();

document.getElementById('pre-borg-btn').addEventListener('click', () => {
  openBorgOverlay('検査前 ' + borgTitleBase(), v => { state.preBorg = v; setBorgButtonValue('pre-borg-btn', v); });
});
document.getElementById('live-borg-btn').addEventListener('click', () => {
  openBorgOverlay(borgTitleBase(), v => { state.liveBorg = v; setBorgButtonValue('live-borg-btn', v); });
});
document.getElementById('post-borg-btn').addEventListener('click', () => {
  openBorgOverlay('検査後 ' + borgTitleBase(), v => { state.postBorg = v; setBorgButtonValue('post-borg-btn', v); });
});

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
    refreshBorgLabels();
  });
});

// ===================== 検査開始 =====================
document.getElementById('start-test-btn').addEventListener('click', () => {
  state.totalSeconds = state.mode * 60;
  state.timerSeconds = state.totalSeconds;
  state.laps = 0;
  state.liveBorg = null;
  state.events = [];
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
  setBorgButtonValue('live-borg-btn', null);
  renderEvents();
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

// ===================== 検査終了 → 検査後画面 =====================
document.getElementById('finish-btn').addEventListener('click', () => {
  stopTimer();
  clearInterval(state.timerInterval);
  goToPostScreen();
});

function goToPostScreen(){
  document.getElementById('post-laps').value = state.laps;
  document.getElementById('post-remainder').value = 0;
  updatePostDistance();
  state.postBorg = null;
  setBorgButtonValue('post-borg-btn', null);
  ['post-sbp','post-dbp','post-hr','post-spo2'].forEach(id => {
    const cfg = WHEEL_CONFIG.find(c => c.id === id);
    if(cfg) resetWheel(id, cfg.initial);
  });
  showScreen('screen-post');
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
      borg: state.preBorg,
    },
    post: {
      sbp: wheelVal('post-sbp'),
      dbp: wheelVal('post-dbp'),
      hr: wheelVal('post-hr'),
      spo2: wheelVal('post-spo2'),
      borg: state.postBorg,
    },
    laps, remainder,
    totalDistance: laps * 20 + remainder,
    events: state.events.map(e => ({ type: e.type, at: fmtMMSS(e.elapsed) })),
    memo: document.getElementById('post-memo').value,
  };

  const records = loadRecords();
  records.push(record);
  saveRecords(records);

  // フォームをリセットして設定画面へ
  resetSettingsForm();
  showScreen('screen-settings');
});

function resetSettingsForm(){
  ['post-memo'].forEach(id=>{
    document.getElementById(id).value = '';
  });
  WHEEL_CONFIG.forEach(cfg => resetWheel(cfg.id, cfg.initial));
  state.preBorg = null;
  setBorgButtonValue('pre-borg-btn', null);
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
  const container = document.getElementById('history-list');
  if(records.length === 0){
    container.innerHTML = '<div class="card empty">まだ記録がありません</div>';
    showScreen('screen-history');
    return;
  }
  let html = '<div class="card"><table><thead><tr>' +
    '<th>日時</th><th>種別</th><th>距離</th><th>HR前→後</th><th>SpO2前→後</th><th>Borg前→後</th><th>観察</th>' +
    '</tr></thead><tbody>';
  records.forEach(r => {
    const typeLabel = (r.mode===6?'6分':'2分') + '/' + (r.type==='resp'?'呼吸':'心リハ');
    const fura = (r.events||[]).filter(e=>e.type==='ふらつき').length;
    const tsuma = (r.events||[]).filter(e=>e.type==='つまずき').length;
    const eventsLabel = (fura===0 && tsuma===0) ? '-' : `ふら${fura}/つま${tsuma}`;
    html += `<tr>
      <td>${fmtDate(r.timestamp)}</td>
      <td>${typeLabel}</td>
      <td>${r.totalDistance}m</td>
      <td>${r.pre.hr||'-'}→${r.post.hr||'-'}</td>
      <td>${r.pre.spo2||'-'}→${r.post.spo2||'-'}</td>
      <td>${r.pre.borg??'-'}→${r.post.borg??'-'}</td>
      <td>${eventsLabel}</td>
    </tr>`;
  });
  html += '</tbody></table></div>';
  container.innerHTML = html;
  showScreen('screen-history');
}

// ===================== Service Worker 登録（オフライン対応） =====================
if('serviceWorker' in navigator){
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(()=>{});
  });
}
