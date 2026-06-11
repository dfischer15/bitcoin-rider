// Bitcoin Rider — app shell: landing page, screen flow, input, results, leaderboard UI
(function () {
  const $ = (sel) => document.querySelector(sel);

  const state = {
    prices: null,   // {daily, weekly}
    periodKey: '1Y',
    smooth: false,
    game: null,
    lastResult: null,
  };

  const input = { up: false, down: false, left: false, right: false, space: false, shift: false };

  // ---- boot ---------------------------------------------------------------
  async function boot() {
    BR.leaderboard.init();
    bindLanding();
    bindKeys();
    bindTouch();
    try {
      state.prices = await BR.data.fetchAll();
      $('#data-status').hidden = true;
      renderTrackCard();
      renderLeaderboard($('#lb-landing'));
    } catch (err) {
      const el = $('#data-status');
      el.hidden = false;
      el.innerHTML = 'Couldn’t load BTC price data (' + err.message +
        '). <button id="retry-data" class="btn-ghost">Retry</button>';
      $('#retry-data').addEventListener('click', boot, { once: true });
    }
  }

  // ---- landing ------------------------------------------------------------
  function bindLanding() {
    document.querySelectorAll('.period-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.periodKey = btn.dataset.period;
        document.querySelectorAll('.period-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderTrackCard();
        renderLeaderboard($('#lb-landing'));
      });
    });
    $('#smooth-toggle').addEventListener('click', () => {
      state.smooth = !state.smooth;
      $('#smooth-toggle').classList.toggle('active', state.smooth);
      renderTrackCard();
    });
    $('#ride-btn').addEventListener('click', startRide);
  }

  function currentSeries() {
    return BR.data.seriesForPeriod(state.prices, state.periodKey);
  }

  function renderTrackCard() {
    if (!state.prices) return;
    const series = currentSeries();
    const shown = state.smooth ? BR.data.movingAverage(series, 3) : series;
    const change = BR.data.changePct(series);
    const vol = BR.data.volatilityPct(series, state.periodKey === 'ALL' ? 52 : 365);
    const diff = BR.data.difficulty(vol);

    const chg = $('#track-change');
    chg.textContent = (change >= 0 ? '+' : '') + change.toFixed(1) + '%';
    chg.className = 'track-change ' + (change >= 0 ? 'pos' : 'neg');
    const badge = $('#track-difficulty');
    badge.textContent = diff.label;
    badge.className = 'badge ' + diff.cls;

    $('#stat-points').textContent = series.length;
    $('#stat-vol').textContent = vol < 30 ? 'low' : vol < 50 ? 'medium' : vol < 80 ? 'high' : 'insane';
    $('#stat-period').textContent = state.periodKey;
    $('#track-price').textContent = BR.data.fmtUSD(series[series.length - 1][1]);

    // preview sparkline + max slope (mirrors the in-game terrain mapping)
    const cv = $('#preview-canvas');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = cv.clientWidth * dpr, h = cv.clientHeight * dpr;
    cv.width = w; cv.height = h;
    const c = cv.getContext('2d');
    const prices = shown.map(p => p[1]);
    const useLog = Math.max(...prices) / Math.min(...prices) > 3;
    const f = useLog ? Math.log : (v) => v;
    const vals = prices.map(f);
    const vmin = Math.min(...vals), vmax = Math.max(...vals);
    const px = (i) => (i / (shown.length - 1)) * (w - 20) + 10;
    const py = (v) => h - 14 - ((v - vmin) / (vmax - vmin || 1)) * (h - 28);
    c.strokeStyle = BR.BRAND.orange;
    c.lineWidth = 2 * dpr;
    c.lineJoin = 'round';
    c.shadowColor = BR.BRAND.orange;
    c.shadowBlur = 8 * dpr;
    c.beginPath();
    vals.forEach((v, i) => i ? c.lineTo(px(i), py(v)) : c.moveTo(px(i), py(v)));
    c.stroke();
    c.shadowBlur = 0;
    c.fillStyle = BR.BRAND.blue;
    c.beginPath();
    c.arc(px(0), py(vals[0]), 4 * dpr, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#7E8893';
    c.font = `${10 * dpr}px Inter, sans-serif`;
    c.fillText('START', px(0) - 14 * dpr, py(vals[0]) - 8 * dpr);

    // max slope after amplitude scaling, same math as the game
    const cfg = BR.PERIODS[state.periodKey];
    const norm = vals.map(v => (v - vmin) / (vmax - vmin || 1));
    let maxD = 0;
    for (let i = 1; i < norm.length; i++) maxD = Math.max(maxD, Math.abs(norm[i] - norm[i - 1]));
    const slopeCap = cfg.pxPerPoint * Math.tan(BR.PHYSICS.maxSlopeDeg * Math.PI / 180);
    const amplitude = Math.min(BR.PHYSICS.ampTarget, slopeCap / (maxD || 0.001));
    const deg = Math.round(Math.atan(maxD * amplitude / cfg.pxPerPoint) * 180 / Math.PI);
    $('#stat-slope').textContent = deg + '°';
  }

  // ---- game flow ------------------------------------------------------------
  function startRide() {
    if (!state.prices) return;
    BR.audio.ensureCtx();
    $('#screen-landing').hidden = true;
    $('#screen-game').hidden = false;
    $('#results-modal').hidden = true;
    $('#hud-track').textContent = 'BTC-USD · ' + state.periodKey;
    newGame();
  }

  function newGame() {
    if (state.game) state.game.destroy();
    state.game = new BR.Game({
      canvas: $('#game-canvas'),
      minimap: $('#minimap'),
      hud: {
        pts: $('#hud-pts'), air: $('#hud-air'), timer: $('#hud-timer'),
        nitroFill: $('#nitro-fill'), combo: $('#hud-combo'),
      },
      series: currentSeries(),
      periodKey: state.periodKey,
      smooth: state.smooth,
      input,
      onEnd: showResults,
    });
    $('#results-modal').hidden = true;
    window.__game = state.game; // debug/tuning handle
    state.game.start();
  }

  function goHome() {
    if (state.game) { state.game.destroy(); state.game = null; }
    $('#screen-game').hidden = true;
    $('#screen-landing').hidden = false;
    $('#results-modal').hidden = true;
    renderLeaderboard($('#lb-landing'));
  }

  // ---- results ------------------------------------------------------------
  const REKT_TITLES = ['REKT', 'LIQUIDATED', 'MARGIN CALLED', 'PAPER HANDS', 'STOPPED OUT', 'DUMPED ON'];
  const REKT_SUBS = [
    'Wiped out at {p}% of the chart.',
    'Should have HODLed. Down at {p}%.',
    'The chart giveth, the chart taketh. {p}% ridden.',
    'Sold the bottom of your own run — {p}%.',
    'Leverage was a mistake. {p}% of the chart.',
  ];

  function showResults(result) {
    state.lastResult = result;
    const modal = $('#results-modal');
    modal.hidden = false;
    const rekt = result.type === 'rekt';
    $('#results-title').textContent = rekt
      ? REKT_TITLES[Math.floor(Math.random() * REKT_TITLES.length)]
      : 'RODE IT OUT';
    $('#results-title').className = rekt ? 'rekt' : 'win';
    $('#results-sub').textContent = rekt
      ? REKT_SUBS[Math.floor(Math.random() * REKT_SUBS.length)].replace('{p}', result.progressPct)
      : 'You rode the whole chart. Diamond hands.';
    $('#res-score').textContent = result.score;
    $('#res-time').textContent = (result.timeMs / 1000).toFixed(1) + 's';
    $('#res-flips').textContent = result.flips;
    $('#res-sats').textContent = result.sats || 0;
    $('#res-air').textContent = result.maxAirSec.toFixed(1) + 's';

    const form = $('#submit-form');
    form.hidden = false;
    $('#initials-input').value = localStorage.getItem('br_initials') || '';
    $('#submit-status').textContent = '';
    $('#submit-score-btn').disabled = false;
    renderLeaderboard($('#lb-results'));
  }

  async function submitScore() {
    const r = state.lastResult;
    if (!r) return;
    const initials = $('#initials-input').value;
    if (!/^[A-Za-z0-9]{3}$/.test(initials)) {
      $('#submit-status').textContent = 'Enter exactly 3 letters/numbers.';
      return;
    }
    localStorage.setItem('br_initials', initials.toUpperCase());
    $('#submit-score-btn').disabled = true;
    $('#submit-status').textContent = 'Submitting…';
    try {
      await BR.leaderboard.submit({
        initials,
        score: r.score,
        period: r.periodKey,
        time_ms: Math.max(1, r.timeMs),
        flips: r.flips,
        finished: r.type === 'finish',
      });
      $('#submit-status').textContent = BR.leaderboard.isShared() ? 'On the board!' : 'Saved locally.';
      $('#submit-form').hidden = true;
      renderLeaderboard($('#lb-results'));
      renderLeaderboard($('#lb-landing'));
    } catch (err) {
      $('#submit-status').textContent = 'Failed: ' + (err.message || err);
      $('#submit-score-btn').disabled = false;
    }
  }

  async function renderLeaderboard(el) {
    if (!el) return;
    const label = BR.leaderboard.isShared() ? 'GLOBAL TOP 10' : 'LOCAL TOP 10';
    el.querySelector('.lb-title').textContent = label + ' · ' + state.periodKey;
    const list = el.querySelector('.lb-rows');
    try {
      const rows = await BR.leaderboard.top(state.periodKey, 10);
      list.innerHTML = rows.length
        ? rows.map((r, i) =>
            `<div class="lb-row"><span class="lb-rank">${i + 1}</span>` +
            `<span class="lb-initials">${r.initials}</span>` +
            `<span class="lb-flips">${r.flips || 0} flips</span>` +
            `<span class="lb-score">${r.score}</span></div>`).join('')
        : '<div class="lb-empty">No rides yet — be the first.</div>';
    } catch (err) {
      list.innerHTML = '<div class="lb-empty">Leaderboard unavailable.</div>';
    }
  }

  // ---- input ---------------------------------------------------------------
  const KEYMAP = {
    ArrowUp: 'up', KeyW: 'up',
    ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    Space: 'space',
    ShiftLeft: 'shift', ShiftRight: 'shift',
  };

  function bindKeys() {
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      const k = KEYMAP[e.code];
      if (k) { input[k] = true; e.preventDefault(); }
      if (!state.game) return;
      if (e.code === 'KeyR') newGame();
      if (e.code === 'KeyM') $('#mute-btn').textContent = BR.audio.toggleMute() ? '🔇' : '🔊';
      if (e.code === 'Escape') goHome();
    });
    window.addEventListener('keyup', (e) => {
      const k = KEYMAP[e.code];
      if (k) input[k] = false;
    });
    $('#mute-btn').addEventListener('click', () => {
      $('#mute-btn').textContent = BR.audio.toggleMute() ? '🔇' : '🔊';
    });
    $('#home-btn').addEventListener('click', goHome);
    $('#submit-score-btn').addEventListener('click', submitScore);
    $('#again-btn').addEventListener('click', newGame);
    $('#results-home-btn').addEventListener('click', goHome);
  }

  function bindTouch() {
    if (!('ontouchstart' in window)) return;
    $('#touch-controls').hidden = false;
    document.querySelectorAll('[data-touch]').forEach(btn => {
      const key = btn.dataset.touch;
      const on = (e) => { e.preventDefault(); input[key] = true; };
      const off = (e) => { e.preventDefault(); input[key] = false; };
      btn.addEventListener('touchstart', on, { passive: false });
      btn.addEventListener('touchend', off, { passive: false });
      btn.addEventListener('touchcancel', off, { passive: false });
    });
  }

  boot();
})();
