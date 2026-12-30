// Synchronous pre-paint Title Bench hydration (W6-S6-02).
// Runs immediately after #screen-title parses (inlined by shared/tools/inline.mjs)
// so returning players with a resumable run see #btn-continue-game on Frame 1 (CLS === 0.000).
// Safely no-ops when localStorage is blocked, empty, corrupt, or holds a newer schemaVersion (OD-1).
(function () {
  try {
    var raw = localStorage.getItem('hsg_word_grid_save_v1');
    if (!raw) return;
    var d = JSON.parse(raw);
    if (!d || typeof d !== 'object' || (typeof d.schemaVersion === 'number' && d.schemaVersion > 1)) return;
    var n = new Date();
    var now = n.getTime();
    var td = n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
    var ar = d.activeRun;
    var arOk = Boolean(
      ar && typeof ar === 'object'
      && (ar.mode === 'solo' || ar.mode === 'rival' || ar.mode === 'relaxed' || ar.mode === 'daily')
      && Array.isArray(ar.faces) && ar.faces.length === (ar.gridSize === 5 ? 25 : 16)
      && (ar.mode === 'relaxed' || Number(ar.remainingMs) > 0)
      && (ar.mode !== 'daily' || ar.dailyDate === td)
    );
    var doneToday = Boolean((d.daily_official && d.daily_official[td]) || (d.daily_classic && d.daily_classic[td]));
    var dp = d.dailyInProgress;
    var dpOk = Boolean(dp && typeof dp === 'object' && dp.startDate === td && d.spentDate !== td && !doneToday);
    if (arOk || dpOk) {
      var b = document.getElementById('btn-continue-game');
      var s = document.getElementById('screen-title');
      var cm = document.getElementById('continue-cta-meta');
      if (b) b.removeAttribute('hidden');
      if (s) s.classList.add('has-continue-btn');
      if (cm) {
        var rn = arOk ? ar : {
          mode: 'daily',
          isPracticeDaily: false,
          gridSize: 4,
          remainingMs: dp.remainingMs,
          paused: dp.paused,
          lastSavedEpochMs: dp.lastSavedEpochMs,
          foundWords: dp.foundWords,
        };
        var rem = Math.max(0, Number(rn.remainingMs) || 0);
        if (rn.mode !== 'relaxed' && !rn.paused && Number(rn.lastSavedEpochMs) > 0 && now > Number(rn.lastSavedEpochMs)) {
          rem = Math.max(0, rem - (now - Number(rn.lastSavedEpochMs)));
        }
        var sec = Math.ceil(rem / 1000);
        var mm = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
        var g = rn.gridSize === 5 ? '5×5' : '4×4';
        var w = Array.isArray(rn.foundWords) ? rn.foundWords.length : 0;
        var rv = { boone: 'Caleb', holloway: 'Nora', vance: 'Evelyn', mercer: 'Arthur' };
        cm.textContent = rn.mode === 'daily'
          ? ((rn.isPracticeDaily ? 'Practice Daily' : 'Daily Dig') + ' · ' + mm + ' left')
          : rn.mode === 'relaxed'
            ? (g + ' Relaxed · ' + w + (w === 1 ? ' word' : ' words'))
            : rn.mode === 'rival'
              ? (g + ' vs ' + (rv[rn.rivalId] || 'Caleb') + ' · ' + mm + ' left')
              : (g + ' Solo · ' + mm + ' left');
      }
    }
    if (d.onboarding && Number(d.onboarding.roundsCompleted) > 0 && !doneToday) {
      var db = document.getElementById('btn-daily-dig');
      if (db) db.classList.add('is-co-hero');
    }
  } catch (_) {
    // Blocked or corrupt storage: fall back cleanly to default Title Bench state.
  }
})();
