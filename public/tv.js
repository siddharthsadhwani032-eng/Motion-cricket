/**
 * MOTION CRICKET 3D — Smart TV UI & Socket.IO Orchestrator
 * Handles QR pairing, real-time controller bridge, IPL-style broadcast scoreboard,
 * Match Intro/Results screens, Settings persistence, and Pause controls.
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'mc3d_settings_v1';
  const defaultSettings = {
    overs: 5,
    mode: 'match',
    handedness: 'right',
    graphics: 'high',
    timeOfDay: 'night',
    fieldPreset: 'balanced',
    sensitivity: 1.0,
    powerScale: 1.0,
    cameraShake: true,
    crowdVol: 0.65,
    sfxVol: 0.85,
    annVol: 0.75,
  };

  let settings = { ...defaultSettings };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    settings = { ...settings, ...saved };
  } catch (_e) {}

  function saveSettings() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (_e) {}
  }

  const $ = (id) => document.getElementById(id);

  let socket = null;
  let roomId = null;
  let currentMatch = null;
  let feedbackTimeout = null;

  // Initialize 3D Engine
  const canvas = $('gameCanvas');
  const engine = new window.MotionCricketEngine(canvas, {
    onBowlerChange: (bowler) => {
      $('bowlerNameHud').textContent = bowler.name;
      $('bowlerStyleHud').textContent = bowler.style;
    },
    onDeliveryStart: (info) => {
      $('bowlerNameHud').textContent = info.bowlerName;
      $('bowlerStyleHud').textContent = `${info.bowlerStyle} • ${info.deliveryType}`;
      $('ballSpeedHud').textContent = '-- km/h';
      $('deliveryResultHud').textContent = 'RUN-UP';
    },
    onBallReleased: ({ speedKmh }) => {
      $('ballSpeedHud').textContent = `${speedKmh} km/h`;
      $('deliveryResultHud').textContent = 'IN FLIGHT';
    },
    onShotFeedback: (fb) => {
      const box = $('shotFeedback');
      $('fbTiming').textContent = fb.timing;
      $('fbShot').textContent = fb.shotName + (fb.exitSpeedKmh ? ` • ${fb.exitSpeedKmh} km/h` : '');
      box.className = 'shot-feedback show ' + (fb.timing.includes('PERFECT') || fb.timing.includes('CLEAN') ? 'fb-perfect' : fb.timing.includes('MISS') ? 'fb-miss' : 'fb-good');
      clearTimeout(feedbackTimeout);
      feedbackTimeout = setTimeout(() => box.classList.remove('show'), 1800);
    },
    onReplayState: ({ active, label }) => {
      const badge = $('replayBadge');
      badge.classList.toggle('hidden', !active);
      if (active) $('replayLabel').textContent = label || 'CINEMATIC REPLAY';
    },
    onOutcome: (outcome) => {
      $('deliveryResultHud').textContent = outcome.isWicket
        ? `WICKET: ${outcome.wicketType}`
        : outcome.extraType
          ? outcome.extraType.toUpperCase()
          : outcome.runsOffBat === 6
            ? 'SIX!'
            : outcome.runsOffBat === 4
              ? 'FOUR!'
              : `${outcome.runsOffBat} RUN${outcome.runsOffBat === 1 ? '' : 'S'}`;

      if (socket && socket.connected && roomId) {
        socket.emit('match:outcome', outcome);
      } else {
        // Offline local fallback scoring
        applyLocalOutcome(outcome);
      }
    },
    isMatchOver: () => Boolean(currentMatch && currentMatch.mode !== 'practice' && currentMatch.isMatchOver),
  });

  engine.applySettings(settings);
  if (window.MC_SOUND) {
    window.MC_SOUND.setVolumes({
      crowd: settings.crowdVol,
      sfx: settings.sfxVol,
      announcements: settings.annVol,
    });
  }

  // -------------------------------------------------------------------------
  // Socket.IO & QR Pairing
  // -------------------------------------------------------------------------
  async function initRoomAndSocket() {
    try {
      const resp = await fetch('/api/room/create', { method: 'POST' });
      const data = await resp.json();
      roomId = data.roomId;
      $('roomCodeText').textContent = roomId;

      const qrResp = await fetch(`/api/room/${encodeURIComponent(roomId)}/qr`);
      const qrData = await qrResp.json();
      if (qrData.qrDataUrl) {
        $('qrImage').src = qrData.qrDataUrl;
        $('pairingUrlText').textContent = qrData.pairingUrl;
      }

      socket = io({ reconnection: true, reconnectionAttempts: Infinity });
      socket.on('connect', () => {
        socket.emit('tv:join', { roomId }, (ack) => {
          if (ack && ack.ok) updateMatchUI(ack.match);
        });
      });

      socket.on('room:status', (snap) => {
        const connected = Boolean(snap && snap.phoneConnected);
        $('phoneStatusPill').textContent = connected ? 'Phone Connected ✓' : 'Waiting for Phone…';
        $('phoneStatusPill').className = `status-pill ${connected ? 'connected' : ''}`;
        $('qrStatusBadge').textContent = connected ? 'PHONE PAIRED & READY' : 'SCAN TO PAIR SMARTPHONE';
        $('qrStatusBadge').classList.toggle('paired', connected);
      });

      socket.on('phone:connected', () => {
        if (window.MC_SOUND) window.MC_SOUND.playAnnouncement('over');
      });

      socket.on('phone:disconnected', () => {
        $('phoneStatusPill').textContent = 'Phone Disconnected';
        $('phoneStatusPill').className = 'status-pill';
      });

      socket.on('controller:orientation', (data) => engine.updateOrientation(data));
      socket.on('controller:swing', (data) => engine.handleSwing(data));
      socket.on('controller:calibration', (data) => {
        if (data.calibrated) {
          $('phoneStatusPill').textContent = 'Phone Calibrated ✓';
        }
      });

      socket.on('match:state', (snap) => {
        if (snap && snap.match) updateMatchUI(snap.match);
      });
    } catch (err) {
      console.warn('Pairing server unavailable, running in local TV mode.', err.message);
      $('phoneStatusPill').textContent = 'Local Keyboard Mode';
    }
  }

  // Fallback local scoring if server is temporarily unreachable
  function applyLocalOutcome(outcome) {
    if (!currentMatch) {
      currentMatch = {
        mode: settings.mode, teamName: 'SIDDHARTH XI', batterName: 'SIDDHARTH',
        totalOvers: settings.overs, target: settings.mode === 'challenge' ? settings.overs * 12 : null,
        runs: 0, wickets: 0, legalBalls: 0, fours: 0, sixes: 0, ballsFaced: 0, lastBalls: [],
        isMatchOver: false, resultText: '', stats: { oversText: '0.0', runRate: 0, strikeRate: 0, requiredRunRate: null },
      };
    }
    const m = currentMatch;
    if (!outcome.extraType) {
      m.legalBalls += 1;
      m.ballsFaced += 1;
      if (outcome.isWicket) {
        m.wickets += 1;
        m.lastBalls.push('W');
      } else {
        m.runs += outcome.runsOffBat;
        if (outcome.runsOffBat === 4) m.fours += 1;
        if (outcome.runsOffBat === 6) m.sixes += 1;
        m.lastBalls.push(String(outcome.runsOffBat));
      }
    } else {
      m.runs += 1 + (outcome.extraRuns || 0);
      m.lastBalls.push(outcome.extraType === 'wide' ? 'Wd' : 'Nb');
    }
    if (m.lastBalls.length > 10) m.lastBalls.shift();
    const ov = m.legalBalls / 6;
    m.stats = {
      oversText: `${Math.floor(m.legalBalls / 6)}.${m.legalBalls % 6}`,
      runRate: ov > 0 ? Number((m.runs / ov).toFixed(2)) : 0,
      strikeRate: m.ballsFaced > 0 ? Number(((m.runs / m.ballsFaced) * 100).toFixed(1)) : 0,
      requiredRunRate: null,
    };
    if (m.mode !== 'practice' && (m.wickets >= 10 || m.legalBalls >= m.totalOvers * 6)) {
      m.isMatchOver = true;
      m.resultText = `INNINGS COMPLETE — ${m.runs}/${m.wickets}`;
    }
    updateMatchUI(m);
  }

  function updateMatchUI(m) {
    currentMatch = m;
    const stats = m.stats || { oversText: '0.0', runRate: 0, strikeRate: 0, requiredRunRate: null };
    $('sbTeam').textContent = m.teamName || 'SIDDHARTH XI';
    $('sbScore').textContent = `${m.runs}/${m.wickets}`;
    $('sbOvers').textContent = m.mode === 'practice' ? `${stats.oversText} OVERS (PRACTICE)` : `${stats.oversText} / ${m.totalOvers}.0 OVERS`;
    $('sbRR').textContent = Number(stats.runRate).toFixed(2);
    $('sbSR').textContent = Number(stats.strikeRate).toFixed(1);
    $('sb4s6s').textContent = `${m.fours} / ${m.sixes}`;

    if (stats.requiredRunRate !== null && m.target) {
      $('sbReqWrap').classList.remove('hidden');
      $('sbRRR').textContent = `${stats.requiredRunRate.toFixed(2)} (Target ${m.target})`;
    } else {
      $('sbReqWrap').classList.add('hidden');
    }

    const ballsWrap = $('sbLastBalls');
    ballsWrap.innerHTML = '';
    (m.lastBalls || []).slice(-8).forEach((b) => {
      const chip = document.createElement('span');
      chip.className = 'ball-chip' + (b === '6' ? ' six' : b === '4' ? ' four' : b === 'W' ? ' wkt' : '');
      chip.textContent = b;
      ballsWrap.appendChild(chip);
    });

    if (m.mode !== 'practice' && m.isMatchOver) {
      showMatchResults(m);
    }
  }

  // -------------------------------------------------------------------------
  // Overlay Navigation
  // -------------------------------------------------------------------------
  function hideAllModals() {
    document.querySelectorAll('.modal-overlay').forEach((el) => el.classList.add('hidden'));
  }

  function openModal(id) {
    hideAllModals();
    $(id).classList.remove('hidden');
  }

  function launchMode(mode) {
    settings.mode = mode;
    saveSettings();
    hideAllModals();
    $('mainMenu').classList.add('hidden');
    $('hudLayer').classList.remove('hidden');

    // Match Intro banner
    $('introModeTitle').textContent = mode === 'practice' ? 'UNLIMITED PRACTICE NETS' : mode === 'challenge' ? 'TARGET CHASE CHALLENGE' : `${settings.overs}-OVER PROFESSIONAL MATCH`;
    $('introDetails').textContent = `${settings.handedness.toUpperCase()}-HANDED • ${settings.timeOfDay.toUpperCase()} CONDITIONS • ${window.MC_CONSTANTS.BOWLERS[0].name} OPENING BOWLING`;
    $('matchIntro').classList.remove('hidden');

    if (socket && socket.connected && roomId) {
      socket.emit('match:start', {
        mode,
        overs: settings.overs,
        handedness: settings.handedness,
      });
    } else {
      currentMatch = null;
      applyLocalOutcome({ extraType: null, runsOffBat: 0, isWicket: false });
      currentMatch.legalBalls = 0;
      currentMatch.ballsFaced = 0;
      currentMatch.lastBalls = [];
      currentMatch.stats.oversText = '0.0';
      updateMatchUI(currentMatch);
    }

    setTimeout(() => {
      $('matchIntro').classList.add('hidden');
      engine.startSession(mode);
    }, 2400);
  }

  function showMatchResults(m) {
    $('hudLayer').classList.add('hidden');
    $('resScore').textContent = `${m.runs}/${m.wickets}`;
    $('resOvers').textContent = `${m.stats?.oversText || '0.0'} Overs`;
    $('resText').textContent = m.resultText || 'INNINGS COMPLETE';
    $('resFours').textContent = m.fours;
    $('resSixes').textContent = m.sixes;
    $('resSR').textContent = m.stats?.strikeRate ?? 0;
    $('resBestShot').textContent = m.bestShot ? `${m.bestShot.shotName} (${m.bestShot.runsOffBat} runs)` : '—';
    openModal('resultsModal');
  }

  function returnToMenu() {
    engine.stopToMenu();
    hideAllModals();
    $('hudLayer').classList.add('hidden');
    $('mainMenu').classList.remove('hidden');
  }

  // Bind UI Inputs
  function syncSettingsUI() {
    $('optOvers').value = String(settings.overs);
    $('optHand').value = settings.handedness;
    $('optGraphics').value = settings.graphics;
    $('optTime').value = settings.timeOfDay;
    $('optField').value = settings.fieldPreset;
    $('optSens').value = String(settings.sensitivity);
    $('optShake').checked = settings.cameraShake;
    $('optCrowdVol').value = String(settings.crowdVol);
    $('optSfxVol').value = String(settings.sfxVol);
    $('optAnnVol').value = String(settings.annVol);
  }

  syncSettingsUI();

  // Main Menu buttons
  $('btnPlay').addEventListener('click', () => launchMode('match'));
  $('btnPractice').addEventListener('click', () => launchMode('practice'));
  $('btnChallenge').addEventListener('click', () => launchMode('challenge'));
  $('btnController').addEventListener('click', () => openModal('qrModal'));
  $('btnSettings').addEventListener('click', () => openModal('settingsModal'));
  $('btnHowTo').addEventListener('click', () => openModal('howToModal'));
  $('btnAbout').addEventListener('click', () => openModal('aboutModal'));

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => hideAllModals());
  });

  // Pause & Resume
  $('btnPause').addEventListener('click', () => {
    engine.togglePause(true);
    openModal('pauseModal');
  });
  $('btnResume').addEventListener('click', () => {
    hideAllModals();
    engine.togglePause(false);
  });
  $('btnRestart').addEventListener('click', () => launchMode(settings.mode));
  $('btnMainMenu').addEventListener('click', returnToMenu);
  $('btnPlayAgain').addEventListener('click', () => launchMode(settings.mode));
  $('btnResMenu').addEventListener('click', returnToMenu);
  $('btnRecalib').addEventListener('click', () => {
    if (socket && socket.connected) socket.emit('tv:request_recalibrate');
  });

  // Apply Settings Live
  $('btnSaveSettings').addEventListener('click', () => {
    settings.overs = Math.max(1, Math.min(50, Number($('optOvers').value) || 5));
    settings.handedness = $('optHand').value;
    settings.graphics = $('optGraphics').value;
    settings.timeOfDay = $('optTime').value;
    settings.fieldPreset = $('optField').value;
    settings.sensitivity = Number($('optSens').value) || 1.0;
    settings.cameraShake = $('optShake').checked;
    settings.crowdVol = Number($('optCrowdVol').value);
    settings.sfxVol = Number($('optSfxVol').value);
    settings.annVol = Number($('optAnnVol').value);
    saveSettings();

    engine.applySettings(settings);
    if (window.MC_SOUND) {
      window.MC_SOUND.setVolumes({
        crowd: settings.crowdVol,
        sfx: settings.sfxVol,
        announcements: settings.annVol,
      });
    }
    if (socket && socket.connected) {
      socket.emit('tv:settings', { handedness: settings.handedness });
    }
    hideAllModals();
  });

  initRoomAndSocket();
})();
