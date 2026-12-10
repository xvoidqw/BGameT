(() => {
  'use strict';

  const STORAGE_KEY = 'bgamet.dice.v1';
  const CATALOG_KEY = 'bgamet.catalog.v1';
  const MAX_DICE = 9;
  const MIN_DICE = 1;
  const MIN_SIDES = 2;
  const MAX_SIDES = 64;
  const HISTORY_LIMIT = 20;
  const CATALOG_LIMIT = 200;

  const defaultState = {
    view: 'dice',
    count: 2,
    sides: 6,
    displayMode: 'dots', // 'dots' | 'numbers'
    allowZero: false,
    formula: '',
    dice: [], // { value, color, selected }
    history: [],
    players: [
      { id: 'p1', name: 'Гравець 1', counters: [{ id: 'c1', label: 'A', value: 0 }] },
      { id: 'p2', name: 'Гравець 2', counters: [{ id: 'c1', label: 'A', value: 0 }] }
    ],
    timerDuration: 30,
    timerLeft: 30,
    timerRunning: false,
    timerPenalty: 0,
    activePlayerIndex: 0,
    gameConfig: { dice: true, score: true, layout: 'split' },
    gameActive: false
  };

  // Схема 3x3 (позиції):
  // 1 2 3
  // 4 5 6
  // 7 8 9
  const PIP_MAP = {
    1: [5],
    2: [3, 7],
    3: [3, 5, 7],
    4: [1, 3, 7, 9],
    5: [1, 3, 5, 7, 9],
    6: [1, 3, 4, 6, 7, 9],
    7: [1, 2, 3, 5, 7, 8, 9],
    8: [1, 2, 3, 4, 6, 7, 8, 9],
    9: [1, 2, 3, 4, 5, 6, 7, 8, 9]
  };

  const state = loadState();
  ensureDiceCount();
  let opsPlayerId = null;
  let opsCounterId = null;
  let opsMode = 'add';
  let timerInterval = null;

  // Catalog
  let catalog = loadCatalog();
  let publicCatalog = [];
  let catalogMode = 'local'; // 'local' | 'public'
  let editingGameId = null;
  let editorStep = 1;
  let qrScanStream = null;
  let qrScanTimer = null;

  // Elements
  const diceCountValue = document.getElementById('diceCountValue');
  const decreaseBtn = document.getElementById('decreaseBtn');
  const increaseBtn = document.getElementById('increaseBtn');
  const sidesValue = document.getElementById('sidesValue');
  const decreaseSidesBtn = document.getElementById('decreaseSidesBtn');
  const increaseSidesBtn = document.getElementById('increaseSidesBtn');
  const modeDotsBtn = document.getElementById('modeDotsBtn');
  const modeNumbersBtn = document.getElementById('modeNumbersBtn');
  const zeroOffBtn = document.getElementById('zeroOffBtn');
  const zeroOnBtn = document.getElementById('zeroOnBtn');
  const rollBtn = document.getElementById('rollBtn');
  const diceArea = document.getElementById('diceArea');
  const historyList = document.getElementById('historyList');
  const clearHistoryBtn = document.getElementById('clearHistoryBtn');
  const selectAllBtn = document.getElementById('selectAllBtn');
  const rerollSelectedBtn = document.getElementById('rerollSelectedBtn');
  const resetBtn = document.getElementById('resetBtn');
  const formulaBtn = document.getElementById('formulaBtn');
  const selectionBar = document.getElementById('selectionBar');
  const selectionText = document.getElementById('selectionText');
  const colorRow = document.getElementById('colorRow');
  const resultValue = document.getElementById('resultValue');
  const formulaResultValue = document.getElementById('formulaResultValue');
  const formulaInput = document.getElementById('formulaInput');
  const clearFormulaBtn = document.getElementById('clearFormulaBtn');

  const settingsBtn = document.getElementById('settingsBtn');
  const historyBtn = document.getElementById('historyBtn');
  const settingsScreen = document.getElementById('settingsScreen');
  const historyScreen = document.getElementById('historyScreen');
  const formulaScreen = document.getElementById('formulaScreen');
  const closeSettingsBtn = document.getElementById('closeSettingsBtn');
  const closeHistoryBtn = document.getElementById('closeHistoryBtn');
  const closeFormulaBtn = document.getElementById('closeFormulaBtn');

  const tabDice = document.getElementById('tabDice');
  const tabScores = document.getElementById('tabScores');
  const diceView = document.getElementById('diceView');
  const scoresView = document.getElementById('scoresView');
  const playersList = document.getElementById('playersList');
  const addPlayerBtn = document.getElementById('addPlayerBtn');
  const resetScoresBtn = document.getElementById('resetScoresBtn');
  const globalCountersMinus = document.getElementById('globalCountersMinus');
  const globalCountersPlus = document.getElementById('globalCountersPlus');
  const globalCountersValue = document.getElementById('globalCountersValue');

  const navButtons = Array.from(document.querySelectorAll('.nav-btn[data-screen]'));
  const screens = {
    game: document.getElementById('screenGame'),
    catalog: document.getElementById('screenCatalog'),
    friends: document.getElementById('screenFriends'),
    account: document.getElementById('screenAccount')
  };

  const gameTools = document.getElementById('gameTools');
  const toolSwitch = document.getElementById('toolSwitch');
  const diceToolPanel = document.getElementById('diceToolPanel');
  const scoreToolPanel = document.getElementById('scoreToolPanel');
  const newGameBtn = document.getElementById('newGameBtn');
  const createGameBtn = document.getElementById('createGameBtn');
  const newGameSetupBtn = document.getElementById('newGameSetupBtn');
  const closeGameBtn = document.getElementById('closeGameBtn');
  const noGameCard = document.getElementById('noGameCard');
  const newGameScreen = document.getElementById('newGameScreen');
  const closeNewGameBtn = document.getElementById('closeNewGameBtn');
  const startGameBtn = document.getElementById('startGameBtn');
  const toolDiceCheck = document.getElementById('toolDiceCheck');
  const toolScoreCheck = document.getElementById('toolScoreCheck');
  const layoutSetupBlock = document.getElementById('layoutSetupBlock');
  const quickDiceBlock = document.getElementById('quickDiceBlock');
  const quickScoreBlock = document.getElementById('quickScoreBlock');
  const quickDiceCount = document.getElementById('quickDiceCount');
  const quickDiceSides = document.getElementById('quickDiceSides');
  const quickDiceZero = document.getElementById('quickDiceZero');
  const quickScoreCounters = document.getElementById('quickScoreCounters');
  const quickCounterNames = document.getElementById('quickCounterNames');
  const quickTimerEnabled = document.getElementById('quickTimerEnabled');
  const quickTimerRow = document.getElementById('quickTimerRow');
  const quickTimerSeconds = document.getElementById('quickTimerSeconds');
  const quickTimerPenalty = document.getElementById('quickTimerPenalty');

  // Catalog / editor
  const catalogList = document.getElementById('catalogList');
  const catalogEmpty = document.getElementById('catalogEmpty');
  const catalogSubtitle = document.getElementById('catalogSubtitle');
  const catalogTabLocal = document.getElementById('catalogTabLocal');
  const catalogTabPublic = document.getElementById('catalogTabPublic');
  const importGameBtn = document.getElementById('importGameBtn');
  const gameEditorScreen = document.getElementById('gameEditorScreen');
  const closeGameEditorBtn = document.getElementById('closeGameEditorBtn');
  const gameEditorTitle = document.getElementById('gameEditorTitle');
  const gameTitleInput = document.getElementById('gameTitleInput');
  const gameDescInput = document.getElementById('gameDescInput');
  const gameMinPlayers = document.getElementById('gameMinPlayers');
  const gameMaxPlayers = document.getElementById('gameMaxPlayers');
  const editorToolDice = document.getElementById('editorToolDice');
  const editorToolScore = document.getElementById('editorToolScore');
  const editorDiceBlock = document.getElementById('editorDiceBlock');
  const editorScoreBlock = document.getElementById('editorScoreBlock');
  const editorLayoutBlock = document.getElementById('editorLayoutBlock');
  const editorDiceCount = document.getElementById('editorDiceCount');
  const editorDiceSides = document.getElementById('editorDiceSides');
  const editorDiceZero = document.getElementById('editorDiceZero');
  const editorScoreCounters = document.getElementById('editorScoreCounters');
  const editorCounterNames = document.getElementById('editorCounterNames');
  const editorTimerEnabled = document.getElementById('editorTimerEnabled');
  const editorTimerRow = document.getElementById('editorTimerRow');
  const editorTimerSeconds = document.getElementById('editorTimerSeconds');
  const editorTimerPenalty = document.getElementById('editorTimerPenalty');
  const saveGameBtn = document.getElementById('saveGameBtn');
  const gameEditorError = document.getElementById('gameEditorError');
  const editorPrevBtn = document.getElementById('editorPrevBtn');
  const editorNextBtn = document.getElementById('editorNextBtn');
  const gameEditorSummary = document.getElementById('gameEditorSummary');

  const shareGameScreen = document.getElementById('shareGameScreen');
  const closeShareGameBtn = document.getElementById('closeShareGameBtn');
  const shareGameName = document.getElementById('shareGameName');
  const shareQrCanvas = document.getElementById('shareQrCanvas');
  const shareCodeText = document.getElementById('shareCodeText');
  const copyShareCodeBtn = document.getElementById('copyShareCodeBtn');
  const shareStatus = document.getElementById('shareStatus');

  const importGameScreen = document.getElementById('importGameScreen');
  const closeImportGameBtn = document.getElementById('closeImportGameBtn');
  const importCodeInput = document.getElementById('importCodeInput');
  const importGameError = document.getElementById('importGameError');
  const confirmImportBtn = document.getElementById('confirmImportBtn');
  const scanQrBtn = document.getElementById('scanQrBtn');
  const stopScanBtn = document.getElementById('stopScanBtn');
  const qrVideo = document.getElementById('qrVideo');

  const accountSettingsScreen = document.getElementById('accountSettingsScreen');
  const sbConfirmScreen = document.getElementById('sbConfirmScreen');
  const sbFriendQrScreen = document.getElementById('sbFriendQrScreen');

  const timerPlayerName = document.getElementById('timerPlayerName');
  const timerDisplay = document.getElementById('timerDisplay');
  const timerBarFill = document.getElementById('timerBarFill');
  const timerMinus10 = document.getElementById('timerMinus10');
  const timerToggleBtn = document.getElementById('timerToggleBtn');
  const timerPlus10 = document.getElementById('timerPlus10');
  const timerResetBtn = document.getElementById('timerResetBtn');
  const timerNextBtn = document.getElementById('timerNextBtn');
  const timerSettingsBtn = document.getElementById('timerSettingsBtn');
  const timerSettingsScreen = document.getElementById('timerSettingsScreen');
  const closeTimerSettingsBtn = document.getElementById('closeTimerSettingsBtn');
  const turnDurationInput = document.getElementById('turnDurationInput');
  const penaltyInput = document.getElementById('penaltyInput');

  const playerOpsScreen = document.getElementById('playerOpsScreen');
  const closePlayerOpsBtn = document.getElementById('closePlayerOpsBtn');
  const opsPlayerName = document.getElementById('opsPlayerName');
  const opValueInput = document.getElementById('opValueInput');
  const applyOpBtn = document.getElementById('applyOpBtn');
  const opAdd = document.getElementById('opAdd');
  const opMul = document.getElementById('opMul');
  const opDiv = document.getElementById('opDiv');
  const opSet = document.getElementById('opSet');
  const opsCounterSelect = document.getElementById('opsCounterSelect');

  init();

  function handleImportFromUrl() {
    try {
      const hash = window.location.hash || '';
      const m = hash.match(/[#&?]import=([^&]+)/);
      if (!m) return;
      const code = decodeURIComponent(m[1]);
      history.replaceState(null, '', window.location.pathname + window.location.search);
      openImportGame();
      if (importCodeInput) importCodeInput.value = code;
      confirmImportGame();
    } catch (err) {}
  }

  function init() {
    bindControls();
    renderSettings();
    renderHistory();
    renderDice();
    renderPlayers();
    renderTimer();
    applyGameConfig();
    renderCatalog();
    setScreen('catalog');
    startTimerLoop();
    window.BGameTUi = { openOverlay, closeOverlay, drawQr, setScreen };
    if (window.BGameTsb && typeof window.BGameTsb.init === 'function') {
      window.BGameTsb.init();
    }
    handleImportFromUrl();
  }

  function bindControls() {
    decreaseBtn.addEventListener('click', () => setCount(state.count - 1));
    increaseBtn.addEventListener('click', () => setCount(state.count + 1));
    decreaseSidesBtn.addEventListener('click', () => setSides(state.sides - 1));
    increaseSidesBtn.addEventListener('click', () => setSides(state.sides + 1));
    sidesValue.addEventListener('input', () => {
      const raw = Number(sidesValue.value);
      if (!Number.isFinite(raw)) return;
      setSides(raw);
    });
    sidesValue.addEventListener('blur', () => {
      sidesValue.value = String(state.sides);
    });

    modeDotsBtn.addEventListener('click', () => setDisplayMode('dots'));
    modeNumbersBtn.addEventListener('click', () => setDisplayMode('numbers'));
    zeroOffBtn.addEventListener('click', () => setAllowZero(false));
    zeroOnBtn.addEventListener('click', () => setAllowZero(true));

    rollBtn.addEventListener('click', rollAllDice);
    resetBtn.addEventListener('click', resetDice);
    selectAllBtn.addEventListener('click', toggleSelectAll);
    rerollSelectedBtn.addEventListener('click', rerollSelected);
    formulaBtn.addEventListener('click', () => {
      formulaInput.value = state.formula || '';
      updateFormulaResult();
      openOverlay(formulaScreen);
      formulaInput.focus({ preventScroll: true });
    });

    colorRow.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-color]');
      if (!btn) return;
      applyColorToSelected(btn.dataset.color || null);
    });

    clearHistoryBtn.addEventListener('click', () => {
      state.history = [];
      saveState();
      renderHistory();
    });

    formulaInput.addEventListener('input', () => {
      state.formula = formulaInput.value;
      saveState();
      updateFormulaResult();
    });

    clearFormulaBtn.addEventListener('click', () => {
      state.formula = '';
      formulaInput.value = '';
      saveState();
      updateFormulaResult();
    });

    if (settingsBtn) settingsBtn.addEventListener('click', () => openOverlay(settingsScreen));
    if (historyBtn) historyBtn.addEventListener('click', () => openOverlay(historyScreen));
    if (closeSettingsBtn) closeSettingsBtn.addEventListener('click', () => closeOverlay(settingsScreen));
    if (closeHistoryBtn) closeHistoryBtn.addEventListener('click', () => closeOverlay(historyScreen));
    if (closeFormulaBtn) closeFormulaBtn.addEventListener('click', () => closeOverlay(formulaScreen));

    tabDice.addEventListener('click', () => setView('dice'));
    tabScores.addEventListener('click', () => setView('scores'));
    addPlayerBtn.addEventListener('click', addPlayer);
    resetScoresBtn.addEventListener('click', resetScores);
    globalCountersMinus.addEventListener('click', () => setGlobalCounterCount(getGlobalCounterCount() - 1));
    globalCountersPlus.addEventListener('click', () => setGlobalCounterCount(getGlobalCounterCount() + 1));

    navButtons.forEach((btn) => {
      btn.addEventListener('click', () => setScreen(btn.dataset.screen));
    });

    if (newGameBtn) newGameBtn.addEventListener('click', openNewGameSetup);
    if (newGameSetupBtn) newGameSetupBtn.addEventListener('click', openNewGameSetup);
    if (closeGameBtn) closeGameBtn.addEventListener('click', closeActiveGame);
    if (closeNewGameBtn) closeNewGameBtn.addEventListener('click', () => { if (newGameScreen) newGameScreen.hidden = true; });
    if (startGameBtn) startGameBtn.addEventListener('click', startNewGame);
    if (createGameBtn) createGameBtn.addEventListener('click', () => openGameEditor());
    if (toolDiceCheck) toolDiceCheck.addEventListener('change', syncSetupUi);
    if (toolScoreCheck) toolScoreCheck.addEventListener('change', syncSetupUi);
    if (quickTimerEnabled) quickTimerEnabled.addEventListener('change', syncSetupUi);

    // Catalog
    if (catalogTabLocal) catalogTabLocal.addEventListener('click', () => setCatalogMode('local'));
    if (catalogTabPublic) catalogTabPublic.addEventListener('click', () => setCatalogMode('public'));
    if (importGameBtn) importGameBtn.addEventListener('click', openImportGame);
    if (closeGameEditorBtn) closeGameEditorBtn.addEventListener('click', () => closeOverlay(gameEditorScreen));
    if (saveGameBtn) saveGameBtn.addEventListener('click', saveGameFromEditor);
    if (editorToolDice) editorToolDice.addEventListener('change', syncEditorUi);
    if (editorToolScore) editorToolScore.addEventListener('change', syncEditorUi);
    if (editorTimerEnabled) editorTimerEnabled.addEventListener('change', syncEditorUi);
    if (editorDiceSides) editorDiceSides.addEventListener('input', syncEditorUi);
    if (editorPrevBtn) editorPrevBtn.addEventListener('click', () => setEditorStep(editorStep - 1));
    if (editorNextBtn) editorNextBtn.addEventListener('click', () => {
      if (editorStep === 1) {
        const title = (gameTitleInput ? gameTitleInput.value : '').trim();
        if (!title) {
          if (gameEditorError) { gameEditorError.hidden = false; gameEditorError.textContent = 'Введи назву гри.'; }
          setEditorStep(1);
          if (gameTitleInput) gameTitleInput.focus();
          return;
        }
        if (gameEditorError) { gameEditorError.hidden = true; gameEditorError.textContent = ''; }
      }
      if (editorStep === 2) {
        const diceEnabled = !!(editorToolDice && editorToolDice.checked);
        const scoreEnabled = !!(editorToolScore && editorToolScore.checked);
        if (!diceEnabled && !scoreEnabled) {
          if (gameEditorError) { gameEditorError.hidden = false; gameEditorError.textContent = 'Обери хоча б один інструмент.'; }
          return;
        }
        if (gameEditorError) { gameEditorError.hidden = true; gameEditorError.textContent = ''; }
      }
      setEditorStep(editorStep + 1);
    });
    if (closeShareGameBtn) closeShareGameBtn.addEventListener('click', () => closeOverlay(shareGameScreen));
    if (copyShareCodeBtn) copyShareCodeBtn.addEventListener('click', copyShareCode);
    if (closeImportGameBtn) closeImportGameBtn.addEventListener('click', () => { stopQrScan(); closeOverlay(importGameScreen); });
    if (confirmImportBtn) confirmImportBtn.addEventListener('click', confirmImportGame);
    if (scanQrBtn) scanQrBtn.addEventListener('click', startQrScan);
    if (stopScanBtn) stopScanBtn.addEventListener('click', stopQrScan);
    if (catalogList) catalogList.addEventListener('click', onCatalogClick);

    timerToggleBtn.addEventListener('click', toggleTimer);
    timerResetBtn.addEventListener('click', resetTimer);
    timerMinus10.addEventListener('click', () => adjustTimer(-10));
    timerPlus10.addEventListener('click', () => adjustTimer(10));
    timerNextBtn.addEventListener('click', nextTurn);
    timerSettingsBtn.addEventListener('click', () => {
      turnDurationInput.value = String(state.timerDuration);
      penaltyInput.value = String(state.timerPenalty);
      openOverlay(timerSettingsScreen);
    });
    closeTimerSettingsBtn.addEventListener('click', () => closeOverlay(timerSettingsScreen));
    turnDurationInput.addEventListener('input', onTurnDurationChange);
    penaltyInput.addEventListener('input', onPenaltyChange);

    closePlayerOpsBtn.addEventListener('click', () => closeOverlay(playerOpsScreen));
    opAdd.addEventListener('click', () => setOpsMode('add'));
    opMul.addEventListener('click', () => setOpsMode('mul'));
    opDiv.addEventListener('click', () => setOpsMode('div'));
    opSet.addEventListener('click', () => setOpsMode('set'));
    applyOpBtn.addEventListener('click', applyPlayerOp);

    [settingsScreen, historyScreen, formulaScreen, timerSettingsScreen, playerOpsScreen, gameEditorScreen, shareGameScreen, importGameScreen, accountSettingsScreen, sbConfirmScreen, sbFriendQrScreen].forEach((overlay) => {
      if (!overlay) return;
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeOverlay(overlay);
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeOverlay(settingsScreen);
        closeOverlay(historyScreen);
        closeOverlay(formulaScreen);
        closeOverlay(timerSettingsScreen);
        closeOverlay(playerOpsScreen);
        closeOverlay(gameEditorScreen);
        closeOverlay(shareGameScreen);
        closeOverlay(importGameScreen);
        closeOverlay(accountSettingsScreen);
        closeOverlay(sbConfirmScreen);
        closeOverlay(sbFriendQrScreen);
        if (newGameScreen) newGameScreen.hidden = true;
      }
    });
  }

  function openOverlay(overlay) {
    overlay.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeOverlay(overlay) {
    if (!overlay) return;
    if (overlay === importGameScreen) stopQrScan();
    overlay.hidden = true;
    const anyOpen = [
      settingsScreen, historyScreen, formulaScreen, timerSettingsScreen, playerOpsScreen,
      gameEditorScreen, shareGameScreen, importGameScreen, accountSettingsScreen, sbConfirmScreen, sbFriendQrScreen
    ].some((el) => el && !el.hidden);
    if (!anyOpen) {
      document.body.style.overflow = '';
    }
  }

  function ensureDiceCount() {
    const minVal = state.allowZero ? 0 : 1;
    while (state.dice.length < state.count) {
      state.dice.push({ value: minVal, color: null, selected: false });
    }
    if (state.dice.length > state.count) {
      state.dice.length = state.count;
    }
  }

  function setCount(next) {
    const clamped = Math.min(MAX_DICE, Math.max(MIN_DICE, next));
    if (clamped === state.count) return;
    state.count = clamped;
    ensureDiceCount();
    saveState();
    renderSettings();
    renderDice();
  }

  function setSides(next) {
    const clamped = Math.min(MAX_SIDES, Math.max(MIN_SIDES, next));
    if (clamped === state.sides) return;
    state.sides = clamped;
    if (state.sides > 9) state.displayMode = 'numbers';
    // clamp existing values
    const minVal = state.allowZero ? 0 : 1;
    state.dice.forEach((d) => {
      if (d.value > state.sides) d.value = state.sides;
      if (d.value < minVal) d.value = minVal;
    });
    saveState();
    renderSettings();
    renderDice();
  }

  function setDisplayMode(mode) {
    if (mode !== 'dots' && mode !== 'numbers') return;
    if (mode === 'dots' && state.sides > 9) return;
    state.displayMode = mode;
    saveState();
    renderSettings();
    renderDice();
  }

  function setAllowZero(value) {
    const next = Boolean(value);
    if (state.allowZero === next) return;
    state.allowZero = next;
    const minVal = state.allowZero ? 0 : 1;
    state.dice.forEach((d) => { if (d.value < minVal) d.value = minVal; });
    saveState();
    renderSettings();
    renderDice();
  }

  function rollAllDice() {
    const minVal = state.allowZero ? 0 : 1;
    state.dice.forEach((d) => { d.value = randomInt(minVal, state.sides); });
    pushHistory(state.dice.map((d) => d.value));
    saveState();
    renderDice(true);
    renderHistory();
  }

  function rerollSelected() {
    const selected = state.dice.filter((d) => d.selected);
    if (selected.length === 0) return;
    const minVal = state.allowZero ? 0 : 1;
    selected.forEach((d) => { d.value = randomInt(minVal, state.sides); });
    pushHistory(selected.map((d) => d.value), true);
    saveState();
    renderDice(true, true);
    renderHistory();
  }

  function resetDice() {
    const minVal = state.allowZero ? 0 : 1;
    state.dice.forEach((d) => {
      d.value = minVal;
      d.selected = false;
      d.color = null;
    });
    saveState();
    renderDice();
  }

  function toggleSelectAll() {
    const allSelected = state.dice.length > 0 && state.dice.every((d) => d.selected);
    state.dice.forEach((d) => { d.selected = !allSelected; });
    saveState();
    renderDice();
  }

  function toggleDieSelection(index) {
    const die = state.dice[index];
    if (!die) return;
    die.selected = !die.selected;
    saveState();
    renderDice();
  }

  function applyColorToSelected(color) {
    const selected = state.dice.filter((d) => d.selected);
    if (selected.length === 0) return;
    selected.forEach((d) => { d.color = color || null; });
    saveState();
    renderDice();
  }

  function setView(view) {
    const cfg = state.gameConfig || { dice: true, score: true, layout: 'split' };
    const diceOn = !!cfg.dice;
    const scoreOn = !!cfg.score;
    const two = diceOn && scoreOn;
    const layout = two ? (cfg.layout === 'switch' ? 'switch' : 'split') : 'switch';

    if (!two || layout === 'split') {
      // applyGameConfig handles visibility; just sync tabs
      const isDice = (diceOn && !scoreOn) ? true : (!diceOn && scoreOn) ? false : (state.view !== 'scores');
      if (tabDice) { tabDice.classList.toggle('active', isDice); tabDice.setAttribute('aria-selected', String(isDice)); }
      if (tabScores) { tabScores.classList.toggle('active', !isDice); tabScores.setAttribute('aria-selected', String(!isDice)); }
      return;
    }

    state.view = view === 'scores' ? 'scores' : 'dice';
    const isDice = state.view === 'dice';
    if (diceView) diceView.hidden = !isDice;
    if (scoresView) scoresView.hidden = isDice;
    if (tabDice) { tabDice.classList.toggle('active', isDice); tabDice.setAttribute('aria-selected', String(isDice)); }
    if (tabScores) { tabScores.classList.toggle('active', !isDice); tabScores.setAttribute('aria-selected', String(!isDice)); }
    saveState();
  }

  function setScreen(name) {
    const target = screens[name] ? name : 'catalog';
    Object.entries(screens).forEach(([key, el]) => {
      if (!el) return;
      el.hidden = key !== target;
    });
    navButtons.forEach((btn) => {
      const active = btn.dataset.screen === target;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-current', active ? 'page' : 'false');
    });
    if (target === 'catalog') renderCatalog();
  }

  /* =========================
     CATALOG
  ========================= */
  function uid(prefix) {
    return (prefix || 'g_') + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function clampInt(v, min, max, fallback) {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function normalizeGame(input, fallbackSource) {
    const src = input && typeof input === 'object' ? input : {};
    const title = String(src.title || '').trim().slice(0, 60) || 'Без назви';
    const desc = String(src.desc || '').trim().slice(0, 600);
    const minP = clampInt(src.players && src.players.min, 1, 20, 2);
    const maxP = clampInt(src.players && src.players.max, minP, 20, Math.max(minP, 4));
    const diceSrc = (src.tools && src.tools.dice) || {};
    const scoreSrc = (src.tools && src.tools.score) || {};
    const timerSrc = scoreSrc.timer || {};
    const diceEnabled = src.tools && src.tools.dice ? !!diceSrc.enabled : (src.gameConfig ? !!src.gameConfig.dice : true);
    const scoreEnabled = src.tools && src.tools.score ? !!scoreSrc.enabled : (src.gameConfig ? !!src.gameConfig.score : true);
    const dice = {
      enabled: diceEnabled,
      count: clampInt(diceSrc.count, MIN_DICE, MAX_DICE, 2),
      sides: clampInt(diceSrc.sides, MIN_SIDES, MAX_SIDES, 6),
      allowZero: !!diceSrc.allowZero,
      mode: diceSrc.mode === 'numbers' ? 'numbers' : 'dots'
    };
    if (dice.sides > 9) dice.mode = 'numbers';
    const counterNamesRaw = Array.isArray(scoreSrc.counterNames) ? scoreSrc.counterNames : String(scoreSrc.counterNames || '').split(',');
    const counterNames = counterNamesRaw.map((s) => String(s).trim().slice(0, 12)).filter(Boolean).slice(0, 12);
    const score = {
      enabled: scoreEnabled,
      counters: clampInt(scoreSrc.counters, 1, 12, counterNames.length || 1),
      counterNames,
      timer: {
        enabled: !!timerSrc.enabled,
        seconds: clampInt(timerSrc.seconds, 5, 9999, 30),
        penalty: clampInt(timerSrc.penalty, 0, 999, 0)
      }
    };
    const layout = src.layout === 'switch' ? 'switch' : 'split';
    if (!dice.enabled && !score.enabled) dice.enabled = true;
    return {
      id: typeof src.id === 'string' && src.id ? src.id.slice(0, 80) : uid('g_'),
      title,
      desc,
      players: { min: minP, max: maxP },
      tools: { dice, score },
      layout,
      source: src.source === 'public' ? 'public' : (fallbackSource || 'local'),
      createdAt: typeof src.createdAt === 'string' ? src.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  function loadCatalog() {
    try {
      const raw = localStorage.getItem(CATALOG_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.slice(0, CATALOG_LIMIT).map((g) => normalizeGame(g, 'local'));
    } catch (err) {
      return [];
    }
  }

  function saveCatalog() {
    try { localStorage.setItem(CATALOG_KEY, JSON.stringify(catalog.slice(0, CATALOG_LIMIT))); } catch (err) {}
  }

  function setCatalogMode(mode) {
    catalogMode = mode === 'public' ? 'public' : 'local';
    if (catalogTabLocal) {
      catalogTabLocal.classList.toggle('active', catalogMode === 'local');
      catalogTabLocal.setAttribute('aria-selected', String(catalogMode === 'local'));
    }
    if (catalogTabPublic) {
      catalogTabPublic.classList.toggle('active', catalogMode === 'public');
      catalogTabPublic.setAttribute('aria-selected', String(catalogMode === 'public'));
    }
    renderCatalog();
    if (catalogMode === 'public') loadPublicCatalog();
  }

  function gameSummaryText(game) {
    const parts = [];
    parts.push(`${game.players.min}–${game.players.max} гравців`);
    if (game.tools.dice.enabled) parts.push(`🎲 d${game.tools.dice.sides} ×${game.tools.dice.count}`);
    if (game.tools.score.enabled) {
      parts.push(`📊 ${game.tools.score.counters} ліч.`);
      if (game.tools.score.timer.enabled) parts.push(`⏱ ${game.tools.score.timer.seconds}с`);
    }
    return parts.join(' · ');
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderCatalog() {
    if (!catalogList) return;
    const list = catalogMode === 'public' ? publicCatalog : catalog;
    if (catalogSubtitle) {
      catalogSubtitle.textContent = catalogMode === 'public'
        ? 'Спільні ігри BGameT. Можна грати навіть без акаунта.'
        : 'Локальні ігри зберігаються на цьому пристрої.';
    }
    catalogList.innerHTML = '';
    if (!list.length) {
      if (catalogEmpty) {
        catalogEmpty.hidden = false;
        catalogEmpty.textContent = catalogMode === 'public'
          ? 'Поки немає спільних ігор або немає з’єднання.'
          : 'Ще немає збережених ігор. Натисни «Створити гру».';
      }
      return;
    }
    if (catalogEmpty) catalogEmpty.hidden = true;

    list.forEach((game) => {
      const card = document.createElement('article');
      card.className = 'catalog-card';
      card.dataset.gameId = game.id;
      card.dataset.source = catalogMode;

      const top = document.createElement('div');
      top.className = 'catalog-card-top';
      const title = document.createElement('h3');
      title.className = 'catalog-card-title';
      title.textContent = game.title;
      const badge = document.createElement('span');
      badge.className = 'catalog-badge ' + (catalogMode === 'public' ? '' : 'muted');
      badge.textContent = catalogMode === 'public' ? 'Спільна' : 'Локальна';
      top.appendChild(title);
      top.appendChild(badge);

      const meta = document.createElement('div');
      meta.className = 'catalog-card-meta';
      meta.textContent = gameSummaryText(game);

      card.appendChild(top);
      card.appendChild(meta);

      if (game.desc) {
        const desc = document.createElement('p');
        desc.className = 'catalog-card-desc';
        desc.textContent = game.desc;
        card.appendChild(desc);
      }

      const actions = document.createElement('div');
      actions.className = 'catalog-card-actions';
      actions.innerHTML = catalogMode === 'public'
        ? '<button type="button" class="mini-btn primary" data-action="play">Грати</button>' +
          '<button type="button" class="mini-btn" data-action="copy-local">Зберегти собі</button>' +
          '<button type="button" class="mini-btn" data-action="share">Код / QR</button>'
        : '<button type="button" class="mini-btn primary" data-action="play">Грати</button>' +
          '<button type="button" class="mini-btn" data-action="edit">Редагувати</button>' +
          '<button type="button" class="mini-btn" data-action="share">Код / QR</button>' +
          '<button type="button" class="mini-btn" data-action="publish">Опублікувати</button>' +
          '<button type="button" class="mini-btn danger" data-action="delete">Видалити</button>';
      card.appendChild(actions);
      catalogList.appendChild(card);
    });
  }

  function onCatalogClick(e) {
    const btn = e.target.closest('[data-action]');
    const card = e.target.closest('[data-game-id]');
    if (!btn || !card) return;
    const id = card.dataset.gameId;
    const source = card.dataset.source;
    const action = btn.dataset.action;
    const game = (source === 'public' ? publicCatalog : catalog).find((g) => g.id === id);
    if (!game) return;

    if (action === 'play') playTemplate(game);
    else if (action === 'edit') openGameEditor(game);
    else if (action === 'delete') deleteGame(id);
    else if (action === 'share') openShareGame(game);
    else if (action === 'copy-local') copyPublicToLocal(game);
    else if (action === 'publish') publishGame(game);
  }

  function getSelectedLayoutFromSetup() {
    const checked = document.querySelector('input[name="toolLayout"]:checked');
    return checked ? checked.value : 'split';
  }

  function setEditorStep(step) {
    editorStep = Math.min(3, Math.max(1, step));
    document.querySelectorAll('.wizard-pane[data-step]').forEach((pane) => {
      pane.hidden = pane.dataset.step !== String(editorStep);
    });
    document.querySelectorAll('.wizard-step[data-step]').forEach((el) => {
      const n = Number(el.dataset.step);
      el.classList.toggle('active', n === editorStep);
      el.classList.toggle('done', n < editorStep);
    });
    if (editorPrevBtn) editorPrevBtn.hidden = editorStep === 1;
    if (editorNextBtn) editorNextBtn.hidden = editorStep === 3;
    if (gameEditorError && editorStep !== 3) { gameEditorError.hidden = true; gameEditorError.textContent = ''; }
    if (editorStep === 3) updateEditorSummary();
    const body = gameEditorScreen ? gameEditorScreen.querySelector('.overlay-body') : null;
    if (body) body.scrollTop = 0;
  }

  function updateEditorSummary() {
    if (!gameEditorSummary) return;
    const g = readEditorGame();
    const lines = [];
    lines.push(`Назва: ${g.title || '—'}`);
    lines.push(`Гравці: ${g.players.min}–${g.players.max}`);
    if (g.desc) lines.push(`Опис: ${g.desc}`);
    if (g.tools.dice.enabled) lines.push(`Кубики: ${g.tools.dice.count} шт, d${g.tools.dice.sides}, ${g.tools.dice.allowZero ? 'з нулем' : 'без нуля'}, ${g.tools.dice.mode === 'numbers' ? 'числа' : 'крапки'}`);
    if (g.tools.score.enabled) {
      const names = (g.tools.score.counterNames || []).join(', ');
      lines.push(`Рахунок: ${g.tools.score.counters} ліч.` + (names ? ` (${names})` : ''));
      if (g.tools.score.timer.enabled) lines.push(`Таймер: ${g.tools.score.timer.seconds} с, штраф ${g.tools.score.timer.penalty}`);
      else lines.push('Таймер: вимкнено');
    }
    if (g.tools.dice.enabled && g.tools.score.enabled) lines.push(`Показ: ${g.layout === 'switch' ? 'перемикач' : 'одночасно'}`);
    gameEditorSummary.textContent = lines.join('\n');
  }

  function openGameEditor(game) {
    editingGameId = game && game.id ? game.id : null;
    if (gameEditorTitle) gameEditorTitle.textContent = editingGameId ? 'Редагувати гру' : 'Створити гру';
    if (gameEditorError) { gameEditorError.hidden = true; gameEditorError.textContent = ''; }
    const g = game ? normalizeGame(game, 'local') : normalizeGame({
      title: '', desc: '', players: { min: 2, max: 4 },
      tools: { dice: { enabled: true, count: 2, sides: 6, allowZero: false, mode: 'dots' }, score: { enabled: true, counters: 1, timer: { enabled: false, seconds: 30, penalty: 0 } } },
      layout: 'split'
    }, 'local');
    if (gameTitleInput) gameTitleInput.value = g.title === 'Без назви' && !editingGameId ? '' : g.title;
    if (gameDescInput) gameDescInput.value = g.desc;
    if (gameMinPlayers) gameMinPlayers.value = String(g.players.min);
    if (gameMaxPlayers) gameMaxPlayers.value = String(g.players.max);
    if (editorToolDice) editorToolDice.checked = !!g.tools.dice.enabled;
    if (editorToolScore) editorToolScore.checked = !!g.tools.score.enabled;
    if (editorDiceCount) editorDiceCount.value = String(g.tools.dice.count);
    if (editorDiceSides) editorDiceSides.value = String(g.tools.dice.sides);
    if (editorDiceZero) editorDiceZero.checked = !!g.tools.dice.allowZero;
    const modeRadio = document.querySelector(`input[name="editorDiceMode"][value="${g.tools.dice.mode}"]`);
    if (modeRadio) modeRadio.checked = true;
    if (editorScoreCounters) editorScoreCounters.value = String(g.tools.score.counters);
    if (editorCounterNames) editorCounterNames.value = (g.tools.score.counterNames || []).join(', ');
    if (editorTimerEnabled) editorTimerEnabled.checked = !!g.tools.score.timer.enabled;
    if (editorTimerSeconds) editorTimerSeconds.value = String(g.tools.score.timer.seconds);
    if (editorTimerPenalty) editorTimerPenalty.value = String(g.tools.score.timer.penalty);
    const layoutRadio = document.querySelector(`input[name="editorLayout"][value="${g.layout}"]`);
    if (layoutRadio) layoutRadio.checked = true;
    syncEditorUi();
    setEditorStep(1);
    openOverlay(gameEditorScreen);
  }

  function syncEditorUi() {
    const diceOn = !!(editorToolDice && editorToolDice.checked);
    const scoreOn = !!(editorToolScore && editorToolScore.checked);
    if (editorDiceBlock) editorDiceBlock.hidden = !diceOn;
    if (editorScoreBlock) editorScoreBlock.hidden = !scoreOn;
    if (editorLayoutBlock) editorLayoutBlock.hidden = !(diceOn && scoreOn);
    if (editorTimerRow) editorTimerRow.hidden = !(editorTimerEnabled && editorTimerEnabled.checked);
    // if sides > 9 force numbers
    const sides = clampInt(editorDiceSides && editorDiceSides.value, MIN_SIDES, MAX_SIDES, 6);
    const dots = document.querySelector('input[name="editorDiceMode"][value="dots"]');
    const nums = document.querySelector('input[name="editorDiceMode"][value="numbers"]');
    if (dots && nums) {
      dots.disabled = sides > 9;
      if (sides > 9) nums.checked = true;
    }
  }

  function readEditorGame() {
    const title = (gameTitleInput ? gameTitleInput.value : '').trim().slice(0, 60);
    const desc = (gameDescInput ? gameDescInput.value : '').trim().slice(0, 600);
    const minP = clampInt(gameMinPlayers && gameMinPlayers.value, 1, 20, 2);
    const maxP = clampInt(gameMaxPlayers && gameMaxPlayers.value, minP, 20, Math.max(minP, 4));
    const diceEnabled = !!(editorToolDice && editorToolDice.checked);
    const scoreEnabled = !!(editorToolScore && editorToolScore.checked);
    const mode = (document.querySelector('input[name="editorDiceMode"]:checked') || {}).value || 'dots';
    const layout = (document.querySelector('input[name="editorLayout"]:checked') || {}).value || 'split';
    return normalizeGame({
      id: editingGameId || undefined,
      title,
      desc,
      players: { min: minP, max: maxP },
      tools: {
        dice: {
          enabled: diceEnabled,
          count: clampInt(editorDiceCount && editorDiceCount.value, MIN_DICE, MAX_DICE, 2),
          sides: clampInt(editorDiceSides && editorDiceSides.value, MIN_SIDES, MAX_SIDES, 6),
          allowZero: !!(editorDiceZero && editorDiceZero.checked),
          mode
        },
        score: {
          enabled: scoreEnabled,
          counters: clampInt(editorScoreCounters && editorScoreCounters.value, 1, 12, 1),
          counterNames: (editorCounterNames ? editorCounterNames.value : '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 12),
          timer: {
            enabled: !!(editorTimerEnabled && editorTimerEnabled.checked),
            seconds: clampInt(editorTimerSeconds && editorTimerSeconds.value, 5, 9999, 30),
            penalty: clampInt(editorTimerPenalty && editorTimerPenalty.value, 0, 999, 0)
          }
        }
      },
      layout
    }, 'local');
  }

  function saveGameFromEditor() {
    if (gameEditorError) { gameEditorError.hidden = true; gameEditorError.textContent = ''; }
    const title = (gameTitleInput ? gameTitleInput.value : '').trim();
    if (!title) {
      if (gameEditorError) { gameEditorError.hidden = false; gameEditorError.textContent = 'Введи назву гри.'; }
      return;
    }
    const diceEnabled = !!(editorToolDice && editorToolDice.checked);
    const scoreEnabled = !!(editorToolScore && editorToolScore.checked);
    if (!diceEnabled && !scoreEnabled) {
      if (gameEditorError) { gameEditorError.hidden = false; gameEditorError.textContent = 'Обери хоча б один інструмент.'; }
      return;
    }
    const game = readEditorGame();
    game.title = title.slice(0, 60);
    const existingIdx = catalog.findIndex((g) => g.id === game.id);
    if (existingIdx >= 0) {
      game.createdAt = catalog[existingIdx].createdAt || game.createdAt;
      catalog[existingIdx] = game;
    } else {
      game.id = uid('g_');
      game.createdAt = new Date().toISOString();
      catalog.unshift(game);
    }
    saveCatalog();
    renderCatalog();
    closeOverlay(gameEditorScreen);
  }

  function deleteGame(id) {
    const game = catalog.find((g) => g.id === id);
    if (!game) return;
    const ok = window.confirm(`Видалити гру «${game.title}» з каталогу?`);
    if (!ok) return;
    catalog = catalog.filter((g) => g.id !== id);
    saveCatalog();
    renderCatalog();
  }

  function copyPublicToLocal(game) {
    const copy = normalizeGame(game, 'local');
    copy.id = uid('g_');
    copy.createdAt = new Date().toISOString();
    copy.source = 'local';
    catalog.unshift(copy);
    saveCatalog();
    setCatalogMode('local');
  }

  function playTemplate(game) {
    const g = normalizeGame(game, game.source || 'local');
    const diceOn = !!g.tools.dice.enabled;
    const scoreOn = !!g.tools.score.enabled;
    state.gameConfig = {
      dice: diceOn,
      score: scoreOn,
      layout: (diceOn && scoreOn) ? g.layout : 'switch'
    };

    // apply dice preset
    if (diceOn) {
      state.count = clampInt(g.tools.dice.count, MIN_DICE, MAX_DICE, 2);
      state.sides = clampInt(g.tools.dice.sides, MIN_SIDES, MAX_SIDES, 6);
      state.allowZero = !!g.tools.dice.allowZero;
      state.displayMode = g.tools.dice.mode === 'numbers' || state.sides > 9 ? 'numbers' : 'dots';
      ensureDiceCount();
      const minVal = state.allowZero ? 0 : 1;
      state.dice.forEach((d) => {
        d.value = clampInt(d.value, minVal, state.sides, minVal);
        d.selected = false;
      });
    }

    // apply score/timer preset
    if (scoreOn) {
      const names = Array.isArray(g.tools.score.counterNames) ? g.tools.score.counterNames.filter(Boolean).slice(0, 12) : [];
      const counterCount = clampInt(g.tools.score.counters, 1, 12, names.length || 1);
      state.players.forEach((p, i) => {
        ensurePlayerShape(p, i);
        while (p.counters.length < counterCount) {
          const nextIndex = p.counters.length;
          const nextLabel = names[nextIndex] || (nextIndex < 26 ? String.fromCharCode(65 + nextIndex) : `C${nextIndex + 1}`);
          p.counters.push({ id: makeId('c'), label: nextLabel, value: 0 });
        }
        if (p.counters.length > counterCount) p.counters.length = counterCount;
        p.counters.forEach((c, idx) => {
          c.value = 0;
          if (names[idx]) c.label = names[idx];
        });
        p.score = 0;
      });
      state.timerDuration = clampInt(g.tools.score.timer.seconds, 5, 9999, 30);
      state.timerLeft = state.timerDuration;
      state.timerPenalty = clampInt(g.tools.score.timer.penalty, 0, 999, 0);
      state.timerRunning = false;
      state.activePlayerIndex = 0;
    }

    state.gameActive = true;
    state.view = diceOn ? 'dice' : 'scores';
    saveState();
    if (newGameScreen) newGameScreen.hidden = true;
    applyGameConfig();
    renderSettings();
    renderDice();
    renderPlayers();
    renderTimer();
    setScreen('game');
  }

  /* ---- Share / import (local code, "шифрування" на пристрої) ---- */
  function xorBytes(str, key) {
    let out = '';
    for (let i = 0; i < str.length; i++) out += String.fromCharCode(str.charCodeAt(i) ^ key.charCodeAt(i % key.length));
    return out;
  }

  function encodeGameCode(game) {
    const payload = JSON.stringify({
      v: 1,
      title: game.title,
      desc: game.desc,
      players: game.players,
      tools: game.tools,
      layout: game.layout
    });
    const xored = xorBytes(unescape(encodeURIComponent(payload)), 'BGT1');
    return 'BGT1.' + btoa(xored).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function decodeGameCode(code) {
    try {
      const raw = String(code || '').trim();
      if (!raw) return { error: 'Встав код гри.' };
      const m = raw.match(/^BGT1\.(.+)$/);
      if (!m) return { error: 'Невірний код гри.' };
      const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '==='.slice((b64.length + 3) % 4);
      const xored = atob(padded);
      const json = decodeURIComponent(escape(xorBytes(xored, 'BGT1')));
      const obj = JSON.parse(json);
      return { game: normalizeGame(obj, 'local') };
    } catch (err) {
      return { error: 'Не вдалося прочитати код. Перевір, чи він повний.' };
    }
  }

  function drawQr(canvas, text) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    try {
      if (typeof qrcode !== 'function') throw new Error('no-lib');
      const qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      const count = qr.getModuleCount();
      const size = canvas.width;
      const cell = Math.floor(size / (count + 2));
      const margin = Math.floor((size - cell * count) / 2);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = '#111111';
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.isDark(r, c)) ctx.fillRect(margin + c * cell, margin + r * cell, cell, cell);
        }
      }
    } catch (err) {
      // fallback: just clear; code is still copyable
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#667377';
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('QR недоступний', canvas.width / 2, canvas.height / 2);
    }
  }

  function drawShareQr(text) {
    drawQr(shareQrCanvas, text);
  }

  function buildGameShareUrl(code) {
    const base = window.location.origin + window.location.pathname;
    return base + '#import=' + encodeURIComponent(code);
  }

  function openShareGame(game) {
    const g = normalizeGame(game, game.source || 'local');
    const code = encodeGameCode(g);
    const url = buildGameShareUrl(code);
    if (shareGameName) shareGameName.textContent = g.title;
    if (shareCodeText) shareCodeText.value = url;
    if (shareStatus) { shareStatus.hidden = true; shareStatus.textContent = ''; shareStatus.className = 'sb-status'; }
    drawShareQr(url);
    openOverlay(shareGameScreen);
  }

  async function copyShareCode() {
    const code = shareCodeText ? shareCodeText.value : '';
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      if (shareStatus) { shareStatus.hidden = false; shareStatus.className = 'sb-status ok'; shareStatus.textContent = 'Код скопійовано.'; }
    } catch (err) {
      if (shareCodeText) { shareCodeText.focus(); shareCodeText.select(); }
      if (shareStatus) { shareStatus.hidden = false; shareStatus.className = 'sb-status'; shareStatus.textContent = 'Не вдалося скопіювати автоматично — виділи код вручну.'; }
    }
  }

  async function startQrScan() {
    if (!qrVideo) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (importGameError) { importGameError.hidden = false; importGameError.textContent = 'Камера недоступна в цьому браузері. Встав код вручну.'; }
      return;
    }
    if (!('BarcodeDetector' in window)) {
      if (importGameError) { importGameError.hidden = false; importGameError.textContent = 'Сканування QR не підтримується цим браузером. Встав код вручну.'; }
      return;
    }
    let detector = null;
    try {
      detector = new BarcodeDetector({ formats: ['qr_code'] });
    } catch (err) {
      try { detector = new BarcodeDetector(); } catch (e2) {
        if (importGameError) { importGameError.hidden = false; importGameError.textContent = 'Сканер QR недоступний. Встав код вручну.'; }
        return;
      }
    }
    try {
      if (importGameError) { importGameError.hidden = true; importGameError.textContent = ''; }
      qrScanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      qrVideo.srcObject = qrScanStream;
      qrVideo.hidden = false;
      if (scanQrBtn) scanQrBtn.hidden = true;
      if (stopScanBtn) stopScanBtn.hidden = false;
      await qrVideo.play().catch(() => {});

      const tick = async () => {
        if (!qrScanStream || !qrVideo || qrVideo.readyState < 2) return;
        try {
          const codes = await detector.detect(qrVideo);
          if (codes && codes.length) {
            const value = (codes[0].rawValue || '').trim();
            if (value) {
              if (importCodeInput) importCodeInput.value = value;
              stopQrScan();
              confirmImportGame();
              return;
            }
          }
        } catch (err) {
          // ignore frame errors
        }
      };
      qrScanTimer = setInterval(tick, 350);
    } catch (err) {
      stopQrScan();
      if (importGameError) { importGameError.hidden = false; importGameError.textContent = 'Не вдалося відкрити камеру. Дозволь доступ до камери або встав код вручну.'; }
    }
  }

  function stopQrScan() {
    if (qrScanTimer) { clearInterval(qrScanTimer); qrScanTimer = null; }
    if (qrVideo) {
      qrVideo.pause();
      qrVideo.srcObject = null;
      qrVideo.hidden = true;
    }
    if (qrScanStream) {
      qrScanStream.getTracks().forEach((t) => t.stop());
      qrScanStream = null;
    }
    if (scanQrBtn) scanQrBtn.hidden = false;
    if (stopScanBtn) stopScanBtn.hidden = true;
  }

  function openImportGame() {
    stopQrScan();
    if (importCodeInput) importCodeInput.value = '';
    if (importGameError) { importGameError.hidden = true; importGameError.textContent = ''; }
    openOverlay(importGameScreen);
  }

  function extractImportCode(raw) {
    const text = String(raw || '').trim();
    if (!text) return '';
    // URL with #import=...
    const hashIdx = text.indexOf('#import=');
    if (hashIdx !== -1) return decodeURIComponent(text.slice(hashIdx + 8).trim());
    // URL with ?import=...
    const qIdx = text.indexOf('import=');
    if (qIdx !== -1 && (text.indexOf('?') !== -1 || text.startsWith('http'))) {
      try {
        const u = new URL(text);
        const v = u.searchParams.get('import') || '';
        if (v) return v;
      } catch (err) {
        return decodeURIComponent(text.slice(qIdx + 7).trim());
      }
    }
    return text;
  }

  function confirmImportGame() {
    if (importGameError) { importGameError.hidden = true; importGameError.textContent = ''; }
    const raw = extractImportCode(importCodeInput ? importCodeInput.value : '');
    const res = decodeGameCode(raw);
    if (res.error) {
      if (importGameError) { importGameError.hidden = false; importGameError.textContent = res.error; }
      return;
    }
    const g = res.game;
    g.id = uid('g_');
    g.createdAt = new Date().toISOString();
    g.source = 'local';
    catalog.unshift(g);
    saveCatalog();
    closeOverlay(importGameScreen);
    setCatalogMode('local');
    renderCatalog();
  }

  async function loadPublicCatalog() {
    if (catalogMode !== 'public') return;
    if (!catalogList) return;
    if (catalogEmpty) { catalogEmpty.hidden = false; catalogEmpty.textContent = 'Завантаження…'; }
    catalogList.innerHTML = '';
    try {
      const sb = window.BGameTsb && window.BGameTsb.getClient ? window.BGameTsb.getClient() : null;
      if (!sb) {
        publicCatalog = [];
        if (catalogEmpty) { catalogEmpty.hidden = false; catalogEmpty.textContent = 'Спільний каталог зараз недоступний. Перевірте інтернет.'; }
        return;
      }
      const { data, error } = await sb
        .from('public_games')
        .select('id,title,description,min_players,max_players,payload,created_at')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      publicCatalog = (data || []).map((row) => normalizeGame({
        id: row.id,
        title: row.title,
        desc: row.description,
        players: { min: row.min_players, max: row.max_players },
        tools: row.payload && row.payload.tools,
        layout: row.payload && row.payload.layout,
        source: 'public',
        createdAt: row.created_at
      }, 'public'));
      renderCatalog();
    } catch (err) {
      publicCatalog = [];
      if (catalogEmpty) { catalogEmpty.hidden = false; catalogEmpty.textContent = 'Не вдалося завантажити спільні ігри. Спробуйте пізніше.'; }
    }
  }

  async function publishGame(game) {
    const g = normalizeGame(game, 'local');
    const sb = window.BGameTsb && window.BGameTsb.getClient ? window.BGameTsb.getClient() : null;
    if (!sb) { window.alert('Публікація зараз недоступна. Перевірте інтернет.'); return; }
    const ok = window.confirm(`Опублікувати гру «${g.title}» у спільний каталог?`);
    if (!ok) return;
    try {
      const payload = { tools: g.tools, layout: g.layout, v: 1 };
      const row = {
        title: g.title,
        description: g.desc,
        min_players: g.players.min,
        max_players: g.players.max,
        payload
      };
      const { error } = await sb.from('public_games').insert(row);
      if (error) throw error;
      window.alert('Гру опубліковано.');
      if (catalogMode === 'public') loadPublicCatalog();
    } catch (err) {
      window.alert('Не вдалося опублікувати. Спробуйте пізніше.');
    }
  }

  function syncSetupUi() {
    if (!toolDiceCheck || !toolScoreCheck || !layoutSetupBlock) return;
    const diceOn = !!toolDiceCheck.checked;
    const scoreOn = !!toolScoreCheck.checked;
    const count = (diceOn ? 1 : 0) + (scoreOn ? 1 : 0);
    layoutSetupBlock.hidden = count < 2;
    if (quickDiceBlock) quickDiceBlock.hidden = !diceOn;
    if (quickScoreBlock) quickScoreBlock.hidden = !scoreOn;
    if (quickTimerRow) quickTimerRow.hidden = !(quickTimerEnabled && quickTimerEnabled.checked);
  }

  function openNewGameSetup() {
    if (!newGameScreen) return;
    if (toolDiceCheck) toolDiceCheck.checked = !!state.gameConfig.dice;
    if (toolScoreCheck) toolScoreCheck.checked = !!state.gameConfig.score;
    if (quickDiceCount) quickDiceCount.value = String(state.count || 2);
    if (quickDiceSides) quickDiceSides.value = String(state.sides || 6);
    if (quickDiceZero) quickDiceZero.checked = !!state.allowZero;
    if (quickScoreCounters) quickScoreCounters.value = String(getGlobalCounterCount());
    if (quickCounterNames) quickCounterNames.value = (state.players[0] && state.players[0].counters ? state.players[0].counters.map(c=>c.label).join(', ') : '');
    if (quickTimerEnabled) quickTimerEnabled.checked = !!state.timerDuration && state.timerDuration > 0;
    if (quickTimerSeconds) quickTimerSeconds.value = String(state.timerDuration || 30);
    if (quickTimerPenalty) quickTimerPenalty.value = String(state.timerPenalty || 0);
    const layout = state.gameConfig.layout === 'switch' ? 'switch' : 'split';
    const radio = document.querySelector(`input[name="toolLayout"][value="${layout}"]`);
    if (radio) radio.checked = true;
    syncSetupUi();
    newGameScreen.hidden = false;
  }

  function startNewGame() {
    const dice = !!(toolDiceCheck && toolDiceCheck.checked);
    const score = !!(toolScoreCheck && toolScoreCheck.checked);
    if (!dice && !score) {
      if (toolDiceCheck) toolDiceCheck.checked = true;
    }
    const finalDice = !!(toolDiceCheck && toolDiceCheck.checked);
    const finalScore = !!(toolScoreCheck && toolScoreCheck.checked);
    const layout = (finalDice && finalScore) ? getSelectedLayoutFromSetup() : 'switch';
    state.gameConfig = { dice: finalDice, score: finalScore, layout };

    if (finalDice) {
      state.count = clampInt(quickDiceCount && quickDiceCount.value, MIN_DICE, MAX_DICE, 2);
      state.sides = clampInt(quickDiceSides && quickDiceSides.value, MIN_SIDES, MAX_SIDES, 6);
      state.allowZero = !!(quickDiceZero && quickDiceZero.checked);
      if (state.sides > 9) state.displayMode = 'numbers';
      ensureDiceCount();
      const minVal = state.allowZero ? 0 : 1;
      state.dice.forEach((d) => { d.value = clampInt(d.value, minVal, state.sides, minVal); d.selected = false; });
    }

    if (finalScore) {
      const names = (quickCounterNames ? quickCounterNames.value : '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 12);
      const counterCount = clampInt(quickScoreCounters && quickScoreCounters.value, 1, 12, names.length || 1);
      state.players.forEach((p, i) => {
        ensurePlayerShape(p, i);
        while (p.counters.length < counterCount) {
          const nextIndex = p.counters.length;
          const nextLabel = names[nextIndex] || (nextIndex < 26 ? String.fromCharCode(65 + nextIndex) : `C${nextIndex + 1}`);
          p.counters.push({ id: makeId('c'), label: nextLabel, value: 0 });
        }
        if (p.counters.length > counterCount) p.counters.length = counterCount;
        p.counters.forEach((c, idx) => { c.value = 0; if (names[idx]) c.label = names[idx]; });
        p.score = 0;
      });
      const tEnabled = !!(quickTimerEnabled && quickTimerEnabled.checked);
      state.timerDuration = tEnabled ? clampInt(quickTimerSeconds && quickTimerSeconds.value, 5, 9999, 30) : clampInt(quickTimerSeconds && quickTimerSeconds.value, 5, 9999, 30);
      state.timerLeft = state.timerDuration;
      state.timerPenalty = tEnabled ? clampInt(quickTimerPenalty && quickTimerPenalty.value, 0, 999, 0) : 0;
      state.timerRunning = false;
      state.activePlayerIndex = 0;
    }

    state.gameActive = true;
    saveState();
    if (newGameScreen) newGameScreen.hidden = true;
    applyGameConfig();
    renderSettings();
    renderDice();
    renderPlayers();
    renderTimer();
    setScreen('game');
  }

  function closeActiveGame() {
    const summary = buildGameSummary();
    state.gameActive = false;
    saveState();
    applyGameConfig();
    setScreen('catalog');
    if (window.BGameTsb && typeof window.BGameTsb.gameEnded === 'function') {
      window.BGameTsb.gameEnded(summary);
    }
  }

  function buildGameSummary() {
    const cfg = state.gameConfig || { dice: true, score: true };
    const tools = [];
    if (cfg.dice) tools.push('dice');
    if (cfg.score) tools.push('score');
    return {
      tools,
      rolls: state.history.length,
      players: state.players.map((p) => ({
        name: p.name,
        total: (p.counters || []).reduce((sum, c) => sum + (Number(c.value) || 0), 0)
      })),
      finishedAt: new Date().toISOString()
    };
  }

  function applyGameConfig() {
    const cfg = state.gameConfig || { dice: true, score: true, layout: 'split' };
    const diceOn = !!cfg.dice;
    const scoreOn = !!cfg.score;
    const two = diceOn && scoreOn;
    const layout = two ? (cfg.layout === 'switch' ? 'switch' : 'split') : 'switch';
    const active = !!state.gameActive;

    if (noGameCard) noGameCard.hidden = active;
    if (gameTools) gameTools.hidden = !active;

    if (diceToolPanel) diceToolPanel.hidden = !active || !diceOn;
    if (scoreToolPanel) scoreToolPanel.hidden = !active || !scoreOn;
    if (gameTools) gameTools.dataset.layout = layout;

    if (toolSwitch) toolSwitch.hidden = !(active && two && layout === 'switch');

    if (!active) return;

    if (!two) {
      // one tool only
      if (diceView) diceView.hidden = !diceOn;
      if (scoresView) scoresView.hidden = !scoreOn;
      if (tabDice) { tabDice.classList.toggle('active', diceOn); tabDice.setAttribute('aria-selected', String(diceOn)); }
      if (tabScores) { tabScores.classList.toggle('active', scoreOn); tabScores.setAttribute('aria-selected', String(scoreOn)); }
      state.view = diceOn ? 'dice' : 'scores';
      return;
    }

    if (layout === 'split') {
      if (diceView) diceView.hidden = false;
      if (scoresView) scoresView.hidden = false;
    } else {
      // ensure one visible
      if (state.view !== 'scores' && state.view !== 'dice') state.view = 'dice';
      const isDice = state.view === 'dice';
      if (diceView) diceView.hidden = !isDice;
      if (scoresView) scoresView.hidden = isDice;
      if (tabDice) { tabDice.classList.toggle('active', isDice); tabDice.setAttribute('aria-selected', String(isDice)); }
      if (tabScores) { tabScores.classList.toggle('active', !isDice); tabScores.setAttribute('aria-selected', String(!isDice)); }
    }
  }

  function makeId(prefix) {
    return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function playerTotal(player) {
    if (!player || !Array.isArray(player.counters)) return 0;
    return player.counters.reduce((sum, c) => sum + (Number(c.value) || 0), 0);
  }

  function ensurePlayerShape(player, index) {
    if (!player.counters || !Array.isArray(player.counters) || player.counters.length === 0) {
      const score = Number.isFinite(Number(player.score)) ? Math.round(Number(player.score)) : 0;
      player.counters = [{ id: makeId('c'), label: 'A', value: score }];
    }
    player.counters = player.counters.map((c, i) => ({
      id: typeof c.id === 'string' ? c.id : makeId('c'),
      label: typeof c.label === 'string' && c.label.trim() ? c.label.trim().slice(0, 8) : String.fromCharCode(65 + i),
      value: Number.isFinite(Number(c.value)) ? Math.round(Number(c.value)) : 0
    }));
    player.score = playerTotal(player);
    return player;
  }

  function addPlayer() {
    const n = state.players.length + 1;
    state.players.push(ensurePlayerShape({ id: makeId('p'), name: `Гравець ${n}`, counters: [{ id: makeId('c'), label: 'A', value: 0 }] }, n - 1));
    saveState();
    renderPlayers();
    renderTimer();
  }

  function removePlayer(id) {
    // не видаляємо останнього гравця
    if (state.players.length <= 1) return;
    const idx = state.players.findIndex((p) => p.id === id);
    state.players = state.players.filter((p) => p.id !== id);
    if (state.activePlayerIndex >= state.players.length) state.activePlayerIndex = 0;
    if (idx >= 0 && idx < state.activePlayerIndex) state.activePlayerIndex = Math.max(0, state.activePlayerIndex - 1);
    saveState();
    renderPlayers();
    renderTimer();
  }

  function changeScore(playerId, counterId, delta) {
    const p = state.players.find((x) => x.id === playerId);
    if (!p) return;
    const c = p.counters.find((x) => x.id === counterId) || p.counters[0];
    if (!c) return;
    c.value += delta;
    p.score = playerTotal(p);
    saveState();
    renderPlayers();
  }

  function setCounterValue(playerId, counterId, value) {
    const p = state.players.find((x) => x.id === playerId);
    if (!p) return;
    const c = p.counters.find((x) => x.id === counterId);
    if (!c) return;
    const num = Math.round(Number(value));
    if (!Number.isFinite(num)) return;
    c.value = num;
    p.score = playerTotal(p);
    saveState();
    renderPlayers();
  }

  function renamePlayer(id, name) {
    const p = state.players.find((x) => x.id === id);
    if (!p) return;
    p.name = name.slice(0, 30);
    saveState();
    renderTimer();
  }

  function renameCounter(playerId, counterId, label) {
    const p = state.players.find((x) => x.id === playerId);
    if (!p) return;
    const c = p.counters.find((x) => x.id === counterId);
    if (!c) return;
    c.label = label.slice(0, 8) || c.label;
    saveState();
  }

  function addCounter(playerId) {
    const p = state.players.find((x) => x.id === playerId);
    if (!p) return;
    const nextIndex = p.counters.length;
    const nextLabel = nextIndex < 26 ? String.fromCharCode(65 + nextIndex) : `C${nextIndex + 1}`;
    p.counters.push({ id: makeId('c'), label: nextLabel, value: 0 });
    p.score = playerTotal(p);
    saveState();
    renderPlayers();
  }

  function removeCounter(playerId, counterId) {
    const p = state.players.find((x) => x.id === playerId);
    if (!p || p.counters.length <= 1) return;
    p.counters = p.counters.filter((c) => c.id !== counterId);
    p.score = playerTotal(p);
    saveState();
    renderPlayers();
  }

  function setCounterCount(playerId, count) {
    const p = state.players.find((x) => x.id === playerId);
    if (!p) return;
    const target = Math.min(12, Math.max(1, Math.round(count)));
    while (p.counters.length < target) {
      const nextIndex = p.counters.length;
      const nextLabel = nextIndex < 26 ? String.fromCharCode(65 + nextIndex) : `C${nextIndex + 1}`;
      p.counters.push({ id: makeId('c'), label: nextLabel, value: 0 });
    }
    if (p.counters.length > target) {
      p.counters.length = target;
    }
    p.score = playerTotal(p);
    saveState();
    renderPlayers();
  }

  function getGlobalCounterCount() {
    // беремо максимум серед гравців, щоб було видно
    return state.players.reduce((m, p) => Math.max(m, Array.isArray(p.counters) ? p.counters.length : 1), 1);
  }

  function setGlobalCounterCount(count) {
    const target = Math.min(12, Math.max(1, Math.round(count)));
    state.players.forEach((p) => {
      ensurePlayerShape(p);
      while (p.counters.length < target) {
        const nextIndex = p.counters.length;
        const nextLabel = nextIndex < 26 ? String.fromCharCode(65 + nextIndex) : `C${nextIndex + 1}`;
        p.counters.push({ id: makeId('c'), label: nextLabel, value: 0 });
      }
      if (p.counters.length > target) p.counters.length = target;
      p.score = playerTotal(p);
    });
    saveState();
    renderPlayers();
  }

  function resetScores() {
    state.players.forEach((p) => {
      p.counters.forEach((c) => { c.value = 0; });
      p.score = 0;
    });
    saveState();
    renderPlayers();
  }

  function setActivePlayer(index) {
    if (index < 0 || index >= state.players.length) return;
    state.activePlayerIndex = index;
    saveState();
    renderPlayers();
    renderTimer();
  }

  function renderPlayers() {
    playersList.innerHTML = '';
    if (state.activePlayerIndex >= state.players.length) state.activePlayerIndex = 0;
    if (globalCountersValue) globalCountersValue.textContent = String(getGlobalCounterCount());

    state.players.forEach((player, index) => {
      ensurePlayerShape(player, index);
      const card = document.createElement('div');
      card.className = 'player-card' + (index === state.activePlayerIndex ? ' active-turn' : '');
      card.dataset.playerId = player.id;

      const head = document.createElement('div');
      head.className = 'player-head';

      const name = document.createElement('input');
      name.className = 'player-name';
      name.type = 'text';
      name.value = player.name;
      name.maxLength = 30;
      name.placeholder = 'Ім’я гравця';
      name.addEventListener('input', () => renamePlayer(player.id, name.value));

      const headActions = document.createElement('div');
      headActions.className = 'row-inline';

      const turnBtn = document.createElement('button');
      turnBtn.type = 'button';
      turnBtn.className = 'mini-btn';
      turnBtn.textContent = index === state.activePlayerIndex ? 'Хід' : 'Обрати';
      turnBtn.addEventListener('click', () => setActivePlayer(index));

      if (state.players.length > 1) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'player-remove';
        remove.textContent = '✕';
        remove.setAttribute('aria-label', 'Видалити гравця');
        remove.addEventListener('click', () => removePlayer(player.id));
        headActions.appendChild(turnBtn);
        headActions.appendChild(remove);
      } else {
        headActions.appendChild(turnBtn);
      }
      head.appendChild(name);
      head.appendChild(headActions);

      const totalWrap = document.createElement('div');
      totalWrap.className = 'total-wrap';
      const totalLabel = document.createElement('span');
      totalLabel.className = 'counters-title';
      totalLabel.textContent = 'Сума';
      const total = document.createElement('button');
      total.type = 'button';
      total.className = 'player-score score-tap';
      total.textContent = String(playerTotal(player));
      total.title = 'Відкрити операції';
      total.addEventListener('click', () => openPlayerOps(player.id, player.counters[0] && player.counters[0].id));
      totalWrap.appendChild(totalLabel);
      totalWrap.appendChild(total);

      const countersHead = document.createElement('div');
      countersHead.className = 'counters-head';
      const countersTitle = document.createElement('span');
      countersTitle.className = 'counters-title';
      countersTitle.textContent = 'Рахунки';
      countersHead.appendChild(countersTitle);

      const countersWrap = document.createElement('div');
      countersWrap.className = 'counters-wrap';
      player.counters.forEach((counter, cIndex) => {
        const row = document.createElement('div');
        row.className = 'counter-row';

        const label = document.createElement('div');
        label.className = 'counter-label static';
        label.textContent = counter.label;
        label.title = `Лічильник ${counter.label}`;

        const controls = document.createElement('div');
        controls.className = 'counter-controls';

        [
          { label: '-5', delta: -5 },
          { label: '-1', delta: -1 }
        ].forEach((btn) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'score-btn';
          b.textContent = btn.label;
          b.addEventListener('click', () => changeScore(player.id, counter.id, btn.delta));
          controls.appendChild(b);
        });

        const value = document.createElement('input');
        value.className = 'counter-value';
        value.type = 'number';
        value.value = String(counter.value);
        value.addEventListener('change', () => setCounterValue(player.id, counter.id, value.value));
        controls.appendChild(value);

        [
          { label: '+1', delta: 1, primary: true },
          { label: '+5', delta: 5, primary: true }
        ].forEach((btn) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'score-btn' + (btn.primary ? ' primary' : '');
          b.textContent = btn.label;
          b.addEventListener('click', () => changeScore(player.id, counter.id, btn.delta));
          controls.appendChild(b);
        });

        row.appendChild(label);
        row.appendChild(controls);
        countersWrap.appendChild(row);
      });

      const opsRow = document.createElement('div');
      opsRow.className = 'ops-row multi';

      const opsBtn = document.createElement('button');
      opsBtn.type = 'button';
      opsBtn.className = 'score-btn primary';
      opsBtn.textContent = '± × ÷ = (операція)';
      opsBtn.addEventListener('click', () => openPlayerOps(player.id, player.counters[0] && player.counters[0].id));

      opsRow.appendChild(opsBtn);

      card.appendChild(head);
      card.appendChild(totalWrap);
      card.appendChild(countersHead);
      card.appendChild(countersWrap);
      card.appendChild(opsRow);
      playersList.appendChild(card);
    });
  }

  /* Timer */
  function isAnyOverlayOpen() {
    return [settingsScreen, historyScreen, formulaScreen, timerSettingsScreen, playerOpsScreen].some((el) => el && !el.hidden);
  }

  function startTimerLoop() {
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(() => {
      if (!state.timerRunning) return;
      if (isAnyOverlayOpen()) return;
      if (state.timerLeft > 1) {
        state.timerLeft -= 1;
        saveState();
        renderTimer();
      } else if (state.timerLeft === 1) {
        state.timerLeft = 0;
        state.timerRunning = false;
        applyTimeoutPenalty();
        renderTimer();
        saveState();
        // auto move to next turn and reset
        setTimeout(() => {
          nextTurn(true);
        }, 400);
      } else {
        state.timerRunning = false;
        saveState();
        renderTimer();
      }
    }, 1000);
  }

  function applyTimeoutPenalty() {
    const p = state.players[state.activePlayerIndex];
    if (!p) return;
    ensurePlayerShape(p);
    const penalty = Math.max(0, Number(state.timerPenalty) || 0);
    if (penalty > 0) {
      const c = p.counters[0];
      if (c) c.value -= penalty;
      p.score = playerTotal(p);
      renderPlayers();
    }
  }

  function renderTimer() {
    if (state.activePlayerIndex >= state.players.length) state.activePlayerIndex = 0;
    const active = state.players[state.activePlayerIndex];
    timerPlayerName.textContent = active ? active.name : '—';
    const mins = Math.floor(Math.max(0, state.timerLeft) / 60);
    const secs = Math.max(0, state.timerLeft) % 60;
    timerDisplay.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    const duration = Math.max(1, Number(state.timerDuration) || 1);
    const pct = Math.max(0, Math.min(100, (state.timerLeft / duration) * 100));
    timerBarFill.style.width = pct + '%';
    timerToggleBtn.textContent = state.timerRunning ? 'Пауза' : (state.timerLeft === 0 ? 'Старт' : 'Старт');
    if (turnDurationInput && document.activeElement !== turnDurationInput) turnDurationInput.value = String(state.timerDuration);
    if (penaltyInput && document.activeElement !== penaltyInput) penaltyInput.value = String(state.timerPenalty);
  }

  function toggleTimer() {
    if (state.timerLeft <= 0) state.timerLeft = Math.max(1, Number(state.timerDuration) || 30);
    state.timerRunning = !state.timerRunning;
    saveState();
    renderTimer();
  }

  function resetTimer() {
    state.timerRunning = false;
    state.timerLeft = Math.max(1, Number(state.timerDuration) || 30);
    saveState();
    renderTimer();
  }

  function adjustTimer(delta) {
    state.timerLeft = Math.max(0, (Number(state.timerLeft) || 0) + delta);
    saveState();
    renderTimer();
  }

  function nextTurn(fromTimeout) {
    if (state.players.length > 0) {
      state.activePlayerIndex = (state.activePlayerIndex + 1) % state.players.length;
    } else {
      state.activePlayerIndex = 0;
    }
    state.timerLeft = Math.max(1, Number(state.timerDuration) || 30);
    if (!fromTimeout) {
      // manual next keeps running state as-is? in old version passTurn reset time and kept flow; simpler: keep running
    } else {
      state.timerRunning = false;
    }
    saveState();
    renderPlayers();
    renderTimer();
  }

  function onTurnDurationChange() {
    const val = Math.round(Number(turnDurationInput.value));
    if (!Number.isFinite(val)) return;
    state.timerDuration = Math.min(9999, Math.max(5, val));
    if (!state.timerRunning) {
      state.timerLeft = state.timerDuration;
    }
    saveState();
    renderTimer();
  }

  function onPenaltyChange() {
    const val = Math.round(Number(penaltyInput.value));
    if (!Number.isFinite(val)) return;
    state.timerPenalty = Math.min(999, Math.max(0, val));
    saveState();
  }

  /* Player ops modal */
  function openPlayerOps(playerId, counterId) {
    const p = state.players.find((x) => x.id === playerId);
    if (!p) return;
    ensurePlayerShape(p);
    opsPlayerId = playerId;
    opsCounterId = counterId && p.counters.some((c) => c.id === counterId) ? counterId : (p.counters[0] && p.counters[0].id);
    opsPlayerName.textContent = p.name + ' (сума: ' + playerTotal(p) + ')';
    opsCounterSelect.innerHTML = '';
    p.counters.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.label} (${c.value})`;
      if (c.id === opsCounterId) opt.selected = true;
      opsCounterSelect.appendChild(opt);
    });
    opValueInput.value = '1';
    setOpsMode('add');
    openOverlay(playerOpsScreen);
    opValueInput.focus({ preventScroll: true });
  }

  function setOpsMode(mode) {
    opsMode = mode;
    const map = { add: opAdd, mul: opMul, div: opDiv, set: opSet };
    Object.entries(map).forEach(([k, btn]) => {
      btn.classList.toggle('active', k === mode);
    });
    if (mode === 'mul' || mode === 'div') {
      if (opValueInput.value === '0' || opValueInput.value === '1') opValueInput.value = '2';
    } else if (mode === 'add') {
      if (opValueInput.value === '0') opValueInput.value = '1';
    }
  }

  function applyPlayerOp() {
    const p = state.players.find((x) => x.id === opsPlayerId);
    if (!p) return;
    ensurePlayerShape(p);
    const counterId = opsCounterSelect.value || opsCounterId;
    const c = p.counters.find((x) => x.id === counterId) || p.counters[0];
    if (!c) return;
    const raw = Number(opValueInput.value);
    if (!Number.isFinite(raw)) return;

    let next = c.value;
    if (opsMode === 'add') next = c.value + raw;
    else if (opsMode === 'mul') next = Math.round(c.value * raw);
    else if (opsMode === 'div') {
      if (raw === 0) return; // check
      next = Math.round(c.value / raw);
    } else if (opsMode === 'set') next = Math.round(raw);

    c.value = next;
    p.score = playerTotal(p);
    saveState();
    renderPlayers();
    closeOverlay(playerOpsScreen);
  }

  function getFormulaScope() {
    const values = state.dice.map((d) => d.value);
    const scope = {
      M: state.dice.length,
      sum: () => values.reduce((a, b) => a + b, 0),
      avg: () => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0,
      min: () => values.length ? Math.min(...values) : 0,
      max: () => values.length ? Math.max(...values) : 0,
      count: () => values.length
    };
    // A-I for dice 1-9
    for (let i = 0; i < 9; i += 1) {
      scope[String.fromCharCode(65 + i)] = values[i] !== undefined ? values[i] : 0;
    }
    return { scope, values };
  }

  function evaluateFormula(expression) {
    const { scope, values } = getFormulaScope();
    const expr = String(expression || '').trim();
    if (!expr) return { value: values.reduce((a, b) => a + b, 0), error: null };

    if (!/^[0-9+\-*/%().,\sA-Za-z_]+$/.test(expr)) {
      return { value: null, error: 'Недопустимі символи' };
    }

    // Replace identifiers (functions/vars) with scope references safely
    const fnNames = ['sum', 'avg', 'min', 'max', 'count'];
    let js = expr.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (name) => {
      const upper = name.toUpperCase();
      if (Object.prototype.hasOwnProperty.call(scope, upper)) return `__s.${upper}`;
      const lower = name.toLowerCase();
      if (fnNames.includes(lower)) return `__s.${lower}`;
      return '__bad__';
    });

    if (js.includes('__bad__')) {
      return { value: null, error: 'Невідома змінна' };
    }

    try {
      // eslint-disable-next-line no-new-func
      const fn = new Function('__s', `"use strict"; return (${js});`);
      const out = fn(scope);
      if (typeof out !== 'number' || !Number.isFinite(out)) {
        return { value: null, error: 'Помилка' };
      }
      return { value: Math.round(out * 1000) / 1000, error: null };
    } catch (err) {
      return { value: null, error: 'Помилка у формулі' };
    }
  }

  function updateFormulaResult() {
    const res = evaluateFormula(state.formula);
    const text = res.error ? '—' : String(res.value);
    if (resultValue) resultValue.textContent = text;
    if (formulaResultValue) formulaResultValue.textContent = text;
    if (formulaInput && formulaInput.value !== (state.formula || '')) {
      // keep in sync when loaded
      formulaInput.value = state.formula || '';
    }
  }

  function pushHistory(values, partial) {
    const entry = {
      values: values.slice(),
      sides: state.sides,
      total: values.reduce((sum, n) => sum + n, 0),
      time: new Date().toISOString(),
      partial: Boolean(partial)
    };
    state.history.unshift(entry);
    if (state.history.length > HISTORY_LIMIT) state.history.length = HISTORY_LIMIT;
  }

  function renderSettings() {
    diceCountValue.textContent = String(state.count);
    decreaseBtn.disabled = state.count <= MIN_DICE;
    increaseBtn.disabled = state.count >= MAX_DICE;

    sidesValue.value = String(state.sides);
    decreaseSidesBtn.disabled = state.sides <= MIN_SIDES;
    increaseSidesBtn.disabled = state.sides >= MAX_SIDES;

    const dotsAvailable = state.sides <= 9;
    modeDotsBtn.disabled = !dotsAvailable;
    if (!dotsAvailable && state.displayMode === 'dots') state.displayMode = 'numbers';

    const dotsActive = state.displayMode === 'dots' && dotsAvailable;
    modeDotsBtn.classList.toggle('active', dotsActive);
    modeDotsBtn.setAttribute('aria-checked', String(dotsActive));
    modeNumbersBtn.classList.toggle('active', !dotsActive);
    modeNumbersBtn.setAttribute('aria-checked', String(!dotsActive));

    zeroOffBtn.classList.toggle('active', !state.allowZero);
    zeroOffBtn.setAttribute('aria-checked', String(!state.allowZero));
    zeroOnBtn.classList.toggle('active', state.allowZero);
    zeroOnBtn.setAttribute('aria-checked', String(state.allowZero));
  }

  function getLayoutPositions(count) {
    // Використовуємо ту саму 3x3 схему, що й для крапок на кубику
    if (count >= 1 && count <= 9 && PIP_MAP[count]) return PIP_MAP[count].slice();
    // fallback (не очікується)
    return Array.from({ length: Math.min(count, 9) }, (_, i) => i + 1);
  }

  function renderDice(animate, onlySelected) {
    diceArea.innerHTML = '';
    diceArea.dataset.count = String(state.dice.length);

    const showDots = state.displayMode === 'dots' && state.sides <= 9;
    const selectedCount = state.dice.filter((d) => d.selected).length;
    selectionBar.hidden = selectedCount === 0;
    selectionText.textContent = `Вибрано: ${selectedCount}`;
    rerollSelectedBtn.hidden = selectedCount === 0;

    const positions = getLayoutPositions(state.dice.length);
    const posToDieIndex = new Map();
    positions.forEach((pos, i) => { posToDieIndex.set(pos, i); });

    // Скільки рядків/стовпчиків реально займають кубики — щоб кубики
    // заповнювали майже все поле, а не 1/9 маленького прямокутника.
    const usedRows = [...new Set(positions.map((p) => Math.ceil(p / 3)))].sort((a, b) => a - b);
    const usedCols = [...new Set(positions.map((p) => ((p - 1) % 3) + 1))].sort((a, b) => a - b);
    const rowIndex = new Map(usedRows.map((r, i) => [r, i + 1]));
    const colIndex = new Map(usedCols.map((c, i) => [c, i + 1]));
    diceArea.style.setProperty('--rows', String(usedRows.length));
    diceArea.style.setProperty('--cols', String(usedCols.length));

    for (let pos = 1; pos <= 9; pos += 1) {
      const dieIndex = posToDieIndex.has(pos) ? posToDieIndex.get(pos) : -1;
      if (dieIndex === -1) continue; // пусті клітинки не займають місця
      const slot = document.createElement('div');
      slot.className = 'die-slot';
      slot.style.gridArea = `${rowIndex.get(Math.ceil(pos / 3))} / ${colIndex.get(((pos - 1) % 3) + 1)}`;

      const die = state.dice[dieIndex];
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'die' + (die.selected ? ' selected' : '') + (die.color ? ` color-${die.color}` : '');
      if (animate && (!onlySelected || die.selected)) {
        el.classList.add('rolling');
        el.style.animationDelay = `${Math.min(dieIndex * 35, 220)}ms`;
      }
      const letter = String.fromCharCode(65 + dieIndex);
      el.setAttribute('aria-label', `Кубик ${letter}: ${die.value}`);
      el.setAttribute('aria-pressed', String(Boolean(die.selected)));
      el.addEventListener('click', () => toggleDieSelection(dieIndex));

      const letterEl = document.createElement('span');
      letterEl.className = 'die-letter';
      letterEl.textContent = letter;
      el.appendChild(letterEl);

      const value = die.value;
      const canShowDots = showDots && value >= 0 && value <= 9;
      if (canShowDots) {
        el.classList.add('die-pips');
        const pips = document.createElement('div');
        pips.className = 'pips';
        const active = new Set(PIP_MAP[value] || []);
        for (let p = 1; p <= 9; p += 1) {
          const pip = document.createElement('span');
          pip.className = 'pip' + (active.has(p) ? ' on' : '');
          pips.appendChild(pip);
        }
        el.appendChild(pips);
      } else if (value === 0) {
        el.classList.add('die-zero');
      } else {
        const valueEl = document.createElement('span');
        valueEl.className = 'die-value';
        valueEl.textContent = String(value);
        el.appendChild(valueEl);
      }

      slot.appendChild(el);
      diceArea.appendChild(slot);
    }

    updateFormulaResult();
  }

  function renderHistory() {
    historyList.innerHTML = '';

    if (state.history.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'history-empty';
      empty.textContent = 'Історія порожня';
      historyList.appendChild(empty);
      return;
    }

    state.history.forEach((entry) => {
      const item = document.createElement('li');
      item.className = 'history-item';

      const main = document.createElement('div');
      main.className = 'history-main';

      const values = document.createElement('p');
      values.className = 'history-values';
      const prefix = entry.partial ? 'Перекид: ' : '';
      values.textContent = `${prefix}${entry.values.join(' + ')} (d${entry.sides})`;

      const time = document.createElement('p');
      time.className = 'history-time';
      time.textContent = formatTime(entry.time);

      main.appendChild(values);
      main.appendChild(time);

      const sum = document.createElement('div');
      sum.className = 'history-sum';
      sum.textContent = String(entry.total);

      item.appendChild(main);
      item.appendChild(sum);
      historyList.appendChild(item);
    });
  }

  function formatTime(isoString) {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return 'щойно';
    return date.toLocaleTimeString('uk-UA', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }

  function randomInt(min, max) {
    const range = max - min + 1;
    if (window.crypto && window.crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      const limit = Math.floor(0xFFFFFFFF / range) * range;
      let value = 0;
      do {
        window.crypto.getRandomValues(buf);
        value = buf[0];
      } while (value >= limit);
      return min + (value % range);
    }
    return Math.floor(Math.random() * range) + min;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return cloneDefault();
      const parsed = JSON.parse(raw);
      return normalizeState(parsed);
    } catch (err) {
      return cloneDefault();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      // storage unavailable
    }
  }

  function normalizeState(input) {
    const next = cloneDefault();
    if (input && typeof input === 'object') {
      if (input.view === 'dice' || input.view === 'scores') next.view = input.view;
      if (Number.isFinite(input.count)) next.count = Math.min(MAX_DICE, Math.max(MIN_DICE, Math.round(input.count)));
      if (Number.isFinite(input.sides)) next.sides = Math.min(MAX_SIDES, Math.max(MIN_SIDES, Math.round(Number(input.sides))));
      if (input.displayMode === 'dots' || input.displayMode === 'numbers') next.displayMode = input.displayMode;
      if (typeof input.allowZero === 'boolean') next.allowZero = input.allowZero;
      if (typeof input.formula === 'string') next.formula = input.formula.slice(0, 200);
      if (next.sides > 9) next.displayMode = 'numbers';

      if (Number.isFinite(input.timerDuration)) next.timerDuration = Math.min(9999, Math.max(5, Math.round(input.timerDuration)));
      if (Number.isFinite(input.timerLeft)) next.timerLeft = Math.min(9999, Math.max(0, Math.round(input.timerLeft)));
      if (typeof input.timerRunning === 'boolean') next.timerRunning = input.timerRunning;
      if (Number.isFinite(input.timerPenalty)) next.timerPenalty = Math.min(999, Math.max(0, Math.round(input.timerPenalty)));
      if (Number.isFinite(input.activePlayerIndex)) next.activePlayerIndex = Math.max(0, Math.round(input.activePlayerIndex));

      if (Array.isArray(input.players)) {
        const players = input.players.slice(0, 20).map((p, i) => {
          const base = {
            id: typeof (p && p.id) === 'string' ? p.id : ('p' + i + Date.now()),
            name: typeof (p && p.name) === 'string' && p.name.trim() ? p.name.trim().slice(0, 30) : `Гравець ${i + 1}`,
            score: Number.isFinite(Number(p && p.score)) ? Math.round(Number(p.score)) : 0,
            counters: Array.isArray(p && p.counters) ? p.counters : null
          };
          return ensurePlayerShape(base, i);
        });
        if (players.length > 0) next.players = players;
      }

      if (input.gameConfig && typeof input.gameConfig === 'object') {
        next.gameConfig = {
          dice: input.gameConfig.dice !== false,
          score: input.gameConfig.score !== false,
          layout: input.gameConfig.layout === 'switch' ? 'switch' : 'split'
        };
        if (!next.gameConfig.dice && !next.gameConfig.score) next.gameConfig.dice = true;
      }
      // gameActive не відновлюємо автоматично при вході

      if (Array.isArray(input.dice)) {
        next.dice = input.dice.slice(0, MAX_DICE).map((d) => {
          const minVal = next.allowZero ? 0 : 1;
          const value = Number.isFinite(Number(d && d.value)) ? Math.round(Number(d.value)) : minVal;
          return {
            value: Math.min(next.sides, Math.max(minVal, value)),
            color: typeof (d && d.color) === 'string' ? d.color : null,
            selected: Boolean(d && d.selected)
          };
        });
      } else if (Array.isArray(input.history) && input.history[0] && Array.isArray(input.history[0].values)) {
        // migrate old shape
        next.dice = input.history[0].values.slice(0, next.count).map((v) => ({ value: Math.round(Number(v)) || 1, color: null, selected: false }));
      }

      if (Array.isArray(input.history)) {
        next.history = input.history
          .filter((item) => item && Array.isArray(item.values))
          .slice(0, HISTORY_LIMIT)
          .map((item) => {
            const sidesRaw = Number(item.sides);
            const sides = Number.isFinite(sidesRaw) ? Math.min(MAX_SIDES, Math.max(MIN_SIDES, Math.round(sidesRaw))) : next.sides;
            const values = item.values
              .map((v) => Math.round(Number(v)))
              .filter((v) => Number.isFinite(v) && v >= 0 && v <= sides)
              .slice(0, MAX_DICE);
            const safeValues = values.length > 0 ? values : [1];
            return {
              values: safeValues,
              sides,
              total: safeValues.reduce((sum, n) => sum + n, 0),
              time: typeof item.time === 'string' ? item.time : new Date().toISOString(),
              partial: Boolean(item.partial)
            };
          });
      }
    }

    while (next.dice.length < next.count) next.dice.push({ value: next.allowZero ? 0 : 1, color: null, selected: false });
    if (next.dice.length > next.count) next.dice.length = next.count;
    return next;
  }

  function cloneDefault() {
    return {
      view: defaultState.view,
      count: defaultState.count,
      sides: defaultState.sides,
      displayMode: defaultState.displayMode,
      allowZero: defaultState.allowZero,
      formula: defaultState.formula,
      dice: [],
      history: [],
      players: defaultState.players.map((p) => ({
        id: p.id,
        name: p.name,
        counters: p.counters.map((c) => ({ ...c })),
        score: p.counters.reduce((s, c) => s + (Number(c.value) || 0), 0)
      })),
      timerDuration: defaultState.timerDuration,
      timerLeft: defaultState.timerLeft,
      timerRunning: false,
      timerPenalty: defaultState.timerPenalty,
      activePlayerIndex: defaultState.activePlayerIndex,
      gameConfig: { ...defaultState.gameConfig },
      gameActive: false
    };
  }
})();
