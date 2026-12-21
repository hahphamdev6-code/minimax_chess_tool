import { ChessEngine, STARTING_FEN, toAlgebraic, oppositeColor } from './chess-engine.js';
import { evaluateBoard } from './evaluation.js';
import { MATE_SCORE } from './minimax.js';
import { BoardUI } from './board-ui.js';
import { SoundManager } from './sound.js';
import { createPieceSvg } from './pieces-svg.js';
import { TreeVisualizer } from './tree-ui.js';

const START_PIECE_COUNTS = { q: 1, r: 2, b: 2, n: 2, p: 8 };
const CAPTURE_ORDER = ['q', 'r', 'b', 'n', 'p'];
const MATERIAL_POINTS = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const MIN_BOT_THINK_MS = 450;

const PIECE_NAMES_VI = {
  p: 'Tốt',
  n: 'Mã',
  b: 'Tượng',
  r: 'Xe',
  q: 'Hậu',
  k: 'Vua',
};

const dom = {
  board: document.getElementById('chess-board'),
  arrowLayer: document.getElementById('board-arrow-layer'),
  playerBarTop: document.getElementById('player-bar-top'),
  playerBarBottom: document.getElementById('player-bar-bottom'),
  promoModal: document.getElementById('promo-modal'),
  promoOptions: document.getElementById('promo-options'),
  promoCancel: document.getElementById('promo-cancel'),

  statusBadge: document.getElementById('status-badge'),
  thinkingIndicator: document.getElementById('thinking-indicator'),
  evalFill: document.getElementById('eval-fill'),
  evalText: document.getElementById('eval-text'),
  advantageSummary: document.getElementById('advantage-summary'),
  advantageWhiteFill: document.getElementById('advantage-white-fill'),
  advantageMaterial: document.getElementById('advantage-material'),
  advantageEval: document.getElementById('advantage-eval'),

  modeSelect: document.getElementById('game-mode'),
  playerColorSelect: document.getElementById('player-color'),
  playerColorGroup: document.getElementById('player-color-group'),
  depthSelect: document.getElementById('search-depth'),
  alphaBetaToggle: document.getElementById('toggle-alphabeta'),
  moveOrderingToggle: document.getElementById('toggle-ordering'),
  quiescenceToggle: document.getElementById('toggle-quiescence'),
  ttToggle: document.getElementById('toggle-tt'),
  advisorToggle: document.getElementById('toggle-advisor'),
  depthWarning: document.getElementById('depth-warning'),
  advisorLegend: document.getElementById('advisor-legend'),
  advisorCard: document.getElementById('advisor-card'),

  btnNewGame: document.getElementById('btn-new-game'),
  btnUndo: document.getElementById('btn-undo'),
  btnFlip: document.getElementById('btn-flip'),
  btnBestHint: document.getElementById('btn-best-hint'),
  btnSound: document.getElementById('btn-sound'),

  advisorPieceBadge: document.getElementById('advisor-piece-badge'),
  advisorNodes: document.getElementById('advisor-nodes'),
  advisorPruned: document.getElementById('advisor-pruned'),
  advisorTime: document.getElementById('advisor-time'),
  advisorSpeed: document.getElementById('advisor-speed'),
  advisorBody: document.getElementById('advisor-body'),

  statMove: document.getElementById('stat-move'),
  statScore: document.getElementById('stat-score'),
  statNodes: document.getElementById('stat-nodes'),
  statPruned: document.getElementById('stat-pruned'),
  statTime: document.getElementById('stat-time'),
  statSpeed: document.getElementById('stat-speed'),

  candidatesBody: document.getElementById('candidates-body'),
  historyList: document.getElementById('move-history'),

  fenInput: document.getElementById('fen-input'),
  btnLoadFen: document.getElementById('btn-load-fen'),
  btnCopyFen: document.getElementById('btn-copy-fen'),

  treeSummary: document.getElementById('tree-summary'),
  treeCanvasWrap: document.getElementById('tree-canvas-wrap'),
  treeSvg: document.getElementById('search-tree-svg'),
  treeZoomLabel: document.getElementById('tree-zoom-label'),
  treeInspector: document.getElementById('tree-inspector'),
  btnTreeSourceBot: document.getElementById('btn-tree-source-bot'),
  btnTreeSourceAdvisor: document.getElementById('btn-tree-source-advisor'),
  btnTreeAnalyze: document.getElementById('btn-tree-analyze'),
  btnTreePv: document.getElementById('btn-tree-pv'),
  btnTreeExpand: document.getElementById('btn-tree-expand'),
  btnTreeCollapse: document.getElementById('btn-tree-collapse'),
  btnTreeZoomOut: document.getElementById('btn-tree-zoom-out'),
  btnTreeZoomIn: document.getElementById('btn-tree-zoom-in'),
  btnTreeFit: document.getElementById('btn-tree-fit'),
};

const game = new ChessEngine(STARTING_FEN);
const sound = new SoundManager();
let moveHistorySan = [];
let worker = null;
let hintWorker = null;
let activeSearchId = 0;
let activeHintId = 0;
let isBotThinking = false;
let isHintSearching = false;
let botThinkStartTime = 0;
let botReplyTimer = null;
let currentAdvisorCandidates = [];
let lastDisplayedScore = 0;
const boardHintCache = new Map();
let botTreeState = null;
let advisorTreeState = null;
let activeTreeSource = 'advisor';

const boardUI = new BoardUI({
  boardEl: dom.board,
  arrowLayerEl: dom.arrowLayer,
  promoModalEl: dom.promoModal,
  promoOptionsEl: dom.promoOptions,
  onMoveSelected: handleUserMove,
  onPieceSelected: handlePieceSelected,
  onSelectionCleared: handleSelectionCleared,
  onInvalidDrop: () => sound.play('illegal'),
});

const treeVisualizer = new TreeVisualizer({
  canvasWrapEl: dom.treeCanvasWrap,
  svgEl: dom.treeSvg,
  summaryEl: dom.treeSummary,
  zoomLabelEl: dom.treeZoomLabel,
  inspectorEl: dom.treeInspector,
  onPreviewMove: (info) => {
    if (info && info.rootFen === game.toFen()) {
      boardUI.setHoveredSquare(info.toRow, info.toCol, {
        fromRow: info.fromRow,
        fromCol: info.fromCol,
        toRow: info.toRow,
        toCol: info.toCol,
        rank: 2,
      });
    } else {
      boardUI.clearHoveredSquare();
    }
  },
});

function syncTreeTabs() {
  dom.btnTreeSourceBot.disabled = !botTreeState;
  dom.btnTreeSourceAdvisor.disabled = !advisorTreeState;
  dom.btnTreeSourceBot.classList.toggle('active', activeTreeSource === 'bot' && Boolean(botTreeState));
  dom.btnTreeSourceAdvisor.classList.toggle('active', activeTreeSource === 'advisor' && Boolean(advisorTreeState));
  dom.btnTreeSourceBot.setAttribute('aria-selected', String(activeTreeSource === 'bot' && Boolean(botTreeState)));
  dom.btnTreeSourceAdvisor.setAttribute('aria-selected', String(activeTreeSource === 'advisor' && Boolean(advisorTreeState)));
}

function renderActiveTree() {
  syncTreeTabs();
  const state = activeTreeSource === 'bot' ? (botTreeState || advisorTreeState) : (advisorTreeState || botTreeState);
  if (!state) {
    treeVisualizer.setTree(null, '');
    return;
  }
  treeVisualizer.setTree(state.tree, state.title);
}

function updateBotTree(searchTree, title) {
  if (!searchTree) return;
  botTreeState = { tree: searchTree, title };
  activeTreeSource = 'bot';
  renderActiveTree();
}

function updateAdvisorTree(searchTree, title, forceSwitch = false) {
  if (!searchTree) return;
  advisorTreeState = { tree: searchTree, title };
  if (forceSwitch || activeTreeSource === 'advisor' || !botTreeState) {
    activeTreeSource = 'advisor';
    renderActiveTree();
  } else {
    syncTreeTabs();
  }
}

function createWorker() {
  if (worker) {
    worker.terminate();
  }
  worker = new Worker('./js/ai.worker.js', { type: 'module' });
  worker.onmessage = handleWorkerMessage;
  worker.onerror = (err) => {
    console.error('AI Worker error:', err);
    isBotThinking = false;
    updateThinkingUI(false);
    updateInteractivity();
  };
}

function createHintWorker() {
  if (hintWorker) {
    hintWorker.terminate();
  }
  hintWorker = new Worker('./js/ai.worker.js', { type: 'module' });
  hintWorker.onmessage = handleHintWorkerMessage;
  hintWorker.onerror = (err) => {
    console.error('Hint Worker error:', err);
    isHintSearching = false;
    boardUI.setHintLoading(false);
    boardUI.render(game);
  };
}

function getConfig() {
  return {
    mode: dom.modeSelect.value, // 'ai' | 'pvp'
    playerColor: dom.playerColorSelect.value, // 'w' | 'b'
    depth: parseInt(dom.depthSelect.value, 10),
    useAlphaBeta: dom.alphaBetaToggle.checked,
    useMoveOrdering: dom.moveOrderingToggle.checked,
    useQuiescence: dom.quiescenceToggle.checked,
    useTT: dom.ttToggle.checked,
    useAdvisor: dom.advisorToggle.checked,
  };
}

function formatScore(scoreCp) {
  if (Math.abs(scoreCp) >= MATE_SCORE - 1000) {
    const pliesToMate = MATE_SCORE - Math.abs(scoreCp);
    const movesToMate = Math.ceil(pliesToMate / 2);
    const sign = scoreCp > 0 ? '+' : '-';
    return `${sign}M${Math.max(1, movesToMate)}`;
  }
  const pawns = scoreCp / 100;
  return (pawns >= 0 ? '+' : '') + pawns.toFixed(2);
}

function formatCompactScore(scoreCp) {
  if (Math.abs(scoreCp) >= MATE_SCORE - 1000) {
    const pliesToMate = MATE_SCORE - Math.abs(scoreCp);
    const movesToMate = Math.ceil(pliesToMate / 2);
    const sign = scoreCp > 0 ? '+' : '-';
    return `${sign}M${Math.max(1, movesToMate)}`;
  }
  const pawns = scoreCp / 100;
  const normalized = Math.abs(pawns) < 0.005 ? 0 : pawns;
  const sign = normalized >= 0 ? '+' : '';
  return Math.abs(normalized) >= 10 ? `${sign}${normalized.toFixed(1)}` : `${sign}${normalized.toFixed(2)}`;
}

function computeMaterialAndCaptures(board) {
  const counts = {
    w: { q: 0, r: 0, b: 0, n: 0, p: 0 },
    b: { q: 0, r: 0, b: 0, n: 0, p: 0 },
  };
  const material = { w: 0, b: 0 };

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece || piece.type === 'k') continue;
      counts[piece.color][piece.type]++;
      material[piece.color] += MATERIAL_POINTS[piece.type] || 0;
    }
  }

  const capturedBy = { w: [], b: [] };
  for (const lostColor of ['w', 'b']) {
    const capturer = oppositeColor(lostColor);
    let extraPromoted = 0;
    for (const type of ['q', 'r', 'b', 'n']) {
      extraPromoted += Math.max(0, counts[lostColor][type] - START_PIECE_COUNTS[type]);
    }

    for (const type of CAPTURE_ORDER) {
      let missing = Math.max(0, START_PIECE_COUNTS[type] - counts[lostColor][type]);
      if (type === 'p') {
        missing = Math.max(0, missing - extraPromoted);
      }
      for (let i = 0; i < missing; i++) {
        capturedBy[capturer].push({ type, color: lostColor });
      }
    }
  }

  return {
    material,
    diff: material.w - material.b,
    capturedBy,
  };
}

function getPlayerLabel(color) {
  const { mode, playerColor } = getConfig();
  const colorName = color === 'w' ? 'Trắng' : 'Đen';
  if (mode === 'pvp') {
    return `Người chơi ${colorName}`;
  }
  return color === playerColor ? `${colorName} (Bạn)` : `${colorName} (Bot Minimax)`;
}

function renderSinglePlayerBar(el, color, status, info) {
  if (!el) return;
  const isTurn = !status.over && game.turn === color;
  el.classList.toggle('is-turn', isTurn);

  const captured = info.capturedBy[color];
  const adv = color === 'w' ? info.diff : -info.diff;

  let capturedHtml = '';
  if (captured.length === 0) {
    capturedHtml = '<span class="captured-empty">Chưa ăn quân</span>';
  } else {
    let prevType = null;
    capturedHtml = `<div class="captured-list">${captured
      .map((piece) => {
        const isGroupStart = prevType !== null && prevType !== piece.type;
        prevType = piece.type;
        return `<span class="captured-piece ${isGroupStart ? 'group-start' : ''}" title="${PIECE_NAMES_VI[piece.type]}">${createPieceSvg(piece)}</span>`;
      })
      .join('')}</div>`;
  }

  const advHtml = adv > 0 ? `<span class="material-adv">+${adv}</span>` : '';

  el.innerHTML = `
    <div class="player-info">
      <span class="player-swatch swatch-${color}" aria-hidden="true"></span>
      <span class="player-name">${getPlayerLabel(color)}</span>
      ${isTurn ? '<span class="player-turn-pill">Đang đi</span>' : ''}
    </div>
    <div class="captured-area">
      ${capturedHtml}
      ${advHtml}
    </div>
  `;
}

function renderPlayerBarsAndAdvantage(scoreCp, status) {
  const info = computeMaterialAndCaptures(game.board);
  const topColor = boardUI.flipped ? 'w' : 'b';
  const bottomColor = boardUI.flipped ? 'b' : 'w';

  renderSinglePlayerBar(dom.playerBarTop, topColor, status, info);
  renderSinglePlayerBar(dom.playerBarBottom, bottomColor, status, info);

  if (!dom.advantageSummary) return;

  // Material text
  if (info.diff === 0) {
    dom.advantageMaterial.textContent = `Chất quân: Trắng ${info.material.w} — ${info.material.b} Đen (Cân bằng)`;
  } else if (info.diff > 0) {
    dom.advantageMaterial.textContent = `Chất quân: Trắng ${info.material.w} — ${info.material.b} Đen (Trắng +${info.diff})`;
  } else {
    dom.advantageMaterial.textContent = `Chất quân: Trắng ${info.material.w} — ${info.material.b} Đen (Đen +${Math.abs(info.diff)})`;
  }

  // Eval & summary
  dom.advantageEval.textContent = `Thế cờ: ${formatScore(scoreCp)}`;
  dom.advantageSummary.className = 'advantage-summary';

  if (status.over) {
    if (status.result === 'checkmate') {
      const wWin = status.winner === 'w';
      dom.advantageSummary.textContent = wWin ? 'Trắng chiếu hết' : 'Đen chiếu hết';
      dom.advantageSummary.classList.add(wWin ? 'adv-white' : 'adv-black');
    } else {
      dom.advantageSummary.textContent = 'Thế cờ hòa';
    }
    return;
  }

  if (Math.abs(scoreCp) >= MATE_SCORE - 1000) {
    const wMate = scoreCp > 0;
    const movesToMate = Math.max(1, Math.ceil((MATE_SCORE - Math.abs(scoreCp)) / 2));
    dom.advantageSummary.textContent = `${wMate ? 'Trắng' : 'Đen'} chiếu hết trong ${movesToMate} nước`;
    dom.advantageSummary.classList.add(wMate ? 'adv-white' : 'adv-black');
  } else if (Math.abs(scoreCp) < 35) {
    dom.advantageSummary.textContent = 'Thế cờ cân bằng';
  } else {
    const side = scoreCp > 0 ? 'Trắng' : 'Đen';
    const absCp = Math.abs(scoreCp);
    const level = absCp >= 400 ? 'thắng thế lớn' : absCp >= 150 ? 'ưu thế rõ' : 'ưu thế nhẹ';
    dom.advantageSummary.textContent = `${side} ${level}`;
    dom.advantageSummary.classList.add(scoreCp > 0 ? 'adv-white' : 'adv-black');
  }
}

function updateEvalBar(scoreCp) {
  lastDisplayedScore = scoreCp;
  // Logistic-style squash around +/- 1000cp (10 pawns)
  let whitePercent = 50;
  if (Math.abs(scoreCp) >= MATE_SCORE - 1000) {
    whitePercent = scoreCp > 0 ? 100 : 0;
  } else {
    const clamped = Math.max(-1200, Math.min(1200, scoreCp));
    whitePercent = 50 + (50 * (2 / (1 + Math.exp(-0.004 * clamped)) - 1));
  }

  dom.evalFill.style.height = `${whitePercent.toFixed(1)}%`;
  dom.evalText.textContent = formatScore(scoreCp);
  if (dom.advantageWhiteFill) {
    dom.advantageWhiteFill.style.width = `${whitePercent.toFixed(1)}%`;
  }
}

function updateStatusBanner() {
  const status = game.getGameStatus();
  dom.statusBadge.className = 'status-badge';

  if (status.over) {
    if (status.result === 'checkmate') {
      const winnerLabel = status.winner === 'w' ? 'Trắng thắng' : 'Đen thắng';
      dom.statusBadge.textContent = `Chiếu hết! ${winnerLabel}`;
      dom.statusBadge.classList.add('status-gameover');
    } else {
      const reasonMap = {
        stalemate: 'Hòa (Hết nước đi)',
        repetition: 'Hòa (Lặp lại thế cờ 3 lần)',
        '50-move': 'Hòa (Luật 50 nước)',
        insufficient: 'Hòa (Không đủ quân chiếu hết)',
      };
      dom.statusBadge.textContent = reasonMap[status.reason] || 'Hòa cờ';
      dom.statusBadge.classList.add('status-draw');
    }
    return status;
  }

  const turnLabel = game.turn === 'w' ? 'Lượt Trắng' : 'Lượt Đen';
  if (status.inCheck) {
    dom.statusBadge.textContent = `${turnLabel} — Đang bị chiếu!`;
    dom.statusBadge.classList.add('status-check');
  } else {
    dom.statusBadge.textContent = turnLabel;
    dom.statusBadge.classList.add(game.turn === 'w' ? 'status-white' : 'status-black');
  }

  return status;
}

function updateThinkingUI(thinking) {
  dom.thinkingIndicator.classList.toggle('hidden', !thinking);
}

function updateInteractivity() {
  const { mode, playerColor } = getConfig();
  const status = game.getGameStatus();
  const canHumanAct = !status.over && !isBotThinking && !(mode === 'ai' && game.turn !== playerColor);
  boardUI.setInteractive(canHumanAct);
  dom.btnBestHint.disabled = !canHumanAct;
  dom.btnTreeAnalyze.disabled = status.over || isBotThinking;
}

function renderMoveHistory() {
  if (moveHistorySan.length === 0) {
    dom.historyList.innerHTML = '<div class="empty-hint">Chưa có nước đi nào.</div>';
    return;
  }

  let html = '';
  for (let i = 0; i < moveHistorySan.length; i += 2) {
    const moveNo = Math.floor(i / 2) + 1;
    const whiteMove = moveHistorySan[i] || '';
    const blackMove = moveHistorySan[i + 1] || '';
    html += `
      <div class="history-row">
        <span class="history-num">${moveNo}.</span>
        <span class="history-move">${whiteMove}</span>
        <span class="history-move">${blackMove}</span>
      </div>
    `;
  }
  dom.historyList.innerHTML = html;
  dom.historyList.scrollTop = dom.historyList.scrollHeight;
}

function clearAdvisorStats(message = 'Ấn vào một quân cờ hoặc đợi phân tích nước đi tốt nhất toàn bàn.') {
  currentAdvisorCandidates = [];
  dom.advisorPieceBadge.textContent = 'Toàn bàn cờ';
  dom.advisorPieceBadge.classList.remove('is-active');
  dom.advisorNodes.textContent = '—';
  dom.advisorPruned.textContent = '—';
  dom.advisorTime.textContent = '—';
  dom.advisorSpeed.textContent = '—';
  dom.advisorBody.innerHTML = `<tr><td colspan="5" class="empty-hint">${message}</td></tr>`;
}

function renderAdvisorTable(candidates, useAlphaBeta) {
  currentAdvisorCandidates = candidates;
  dom.advisorBody.innerHTML = candidates
    .map((c, idx) => {
      const rankClass = c.rank <= 5 ? `hint-rank-${c.rank}` : 'hint-rank-other';
      return `
        <tr class="advisor-row ${idx === 0 ? 'candidate-best' : ''}" data-index="${idx}">
          <td><span class="rank-pill ${rankClass}">#${c.rank}</span></td>
          <td><strong>${c.san}</strong> <span class="muted">(${c.uci})</span></td>
          <td>${formatScore(c.score)}</td>
          <td>${c.nodes.toLocaleString('vi-VN')}</td>
          <td>${useAlphaBeta ? c.pruned.toLocaleString('vi-VN') : '—'}</td>
        </tr>
      `;
    })
    .join('');

  dom.advisorBody.querySelectorAll('.advisor-row').forEach((rowEl) => {
    const idx = parseInt(rowEl.dataset.index, 10);
    const candidate = currentAdvisorCandidates[idx];
    if (!candidate) return;

    rowEl.addEventListener('mouseenter', () => {
      boardUI.setHoveredSquare(candidate.move.toRow, candidate.move.toCol, {
        fromRow: candidate.move.fromRow,
        fromCol: candidate.move.fromCol,
        toRow: candidate.move.toRow,
        toCol: candidate.move.toCol,
        rank: candidate.rank,
      });
    });
    rowEl.addEventListener('mouseleave', () => {
      boardUI.clearHoveredSquare();
    });
    rowEl.addEventListener('click', () => {
      if (!boardUI.interactive) return;
      const legal = game.generateLegalMoves(game.turn);
      const chosen = legal.find((m) => game.moveToUci(m) === candidate.uci);
      if (chosen) {
        boardUI.clearSelection();
        handleUserMove(chosen);
      }
    });
  });
}

function renderAdvisorStats(result, piece = null, isBoardWide = false) {
  const abLabel = result.useAlphaBeta ? 'Alpha-Beta Bật' : 'Alpha-Beta Tắt';
  if (isBoardWide) {
    const turnLabel = result.turn === 'w' ? 'Trắng' : 'Đen';
    dom.advisorPieceBadge.textContent = `Toàn bàn (${turnLabel}) · D${result.depth} · ${abLabel}`;
  } else {
    const squareName = toAlgebraic(result.fromRow, result.fromCol);
    const pieceLabel = piece ? `${PIECE_NAMES_VI[piece.type]} ${squareName}` : squareName;
    dom.advisorPieceBadge.textContent = `${pieceLabel} · D${result.depth} · ${abLabel}`;
  }
  dom.advisorPieceBadge.classList.add('is-active');

  const candidates = isBoardWide ? result.rootCandidates.slice(0, 8) : result.candidates;

  if (candidates.length === 0) {
    currentAdvisorCandidates = [];
    dom.advisorNodes.textContent = '0';
    dom.advisorPruned.textContent = result.useAlphaBeta ? '0' : '0 (Đã tắt)';
    dom.advisorTime.textContent = '0 ms';
    dom.advisorSpeed.textContent = '—';
    dom.advisorBody.innerHTML =
      '<tr><td colspan="5" class="empty-hint">Không có nước đi hợp lệ.</td></tr>';
    return;
  }

  const speed = result.elapsedMs > 0
    ? Math.round((result.nodesVisited / result.elapsedMs) * 1000)
    : result.nodesVisited;

  dom.advisorNodes.textContent = result.nodesVisited.toLocaleString('vi-VN');
  dom.advisorPruned.textContent = result.useAlphaBeta
    ? result.prunedBranches.toLocaleString('vi-VN')
    : '0 (Đã tắt)';
  dom.advisorTime.textContent = `${result.elapsedMs} ms`;
  dom.advisorSpeed.textContent = `${speed.toLocaleString('vi-VN')} n/s`;

  renderAdvisorTable(candidates, result.useAlphaBeta);
}

function toBoardHintItems(candidates) {
  return candidates.map((c) => ({
    fromRow: c.move.fromRow,
    fromCol: c.move.fromCol,
    toRow: c.move.toRow,
    toCol: c.move.toCol,
    rank: c.rank,
    score: c.score,
    label: formatCompactScore(c.score),
    fullLabel: formatScore(c.score),
    san: c.san,
    uci: c.uci,
  }));
}

function applyBoardHintResult(result) {
  if (boardUI.selectedSquare) return;

  const topFive = result.rootCandidates.slice(0, 5);
  const hints = toBoardHintItems(topFive);
  const best = topFive[0];
  const bestArrow = best
    ? {
        fromRow: best.move.fromRow,
        fromCol: best.move.fromCol,
        toRow: best.move.toRow,
        toCol: best.move.toCol,
        rank: 1,
      }
    : null;

  boardUI.setMoveHints(hints, { showSourcePips: true, bestArrow });
  boardUI.updateHintsInPlace();
  renderAdvisorStats(result, null, true);

  if (typeof result.bestScore === 'number') {
    updateEvalBar(result.bestScore);
    renderPlayerBarsAndAdvantage(result.bestScore, game.getGameStatus());
  }

  if (result.searchTree) {
    const turnLabel = result.turn === 'w' ? 'Trắng' : 'Đen';
    updateAdvisorTree(result.searchTree, `Phân tích toàn bàn (${turnLabel})`, false);
  }
}

function applyPieceHintResult(result) {
  const sel = boardUI.selectedSquare;
  if (!sel || sel.row !== result.fromRow || sel.col !== result.fromCol) {
    return;
  }

  const hints = toBoardHintItems(result.candidates);
  const best = result.candidates[0];
  const bestArrow = best
    ? {
        fromRow: best.move.fromRow,
        fromCol: best.move.fromCol,
        toRow: best.move.toRow,
        toCol: best.move.toCol,
        rank: 1,
      }
    : null;

  boardUI.setMoveHints(hints, { showSourcePips: false, bestArrow });
  boardUI.updateHintsInPlace();
  const piece = game.getPiece(result.fromRow, result.fromCol);
  renderAdvisorStats(result, piece, false);

  if (result.searchTree) {
    const squareName = toAlgebraic(result.fromRow, result.fromCol);
    const pieceLabel = piece ? `${PIECE_NAMES_VI[piece.type]} ${squareName}` : squareName;
    updateAdvisorTree(result.searchTree, `Quân ${pieceLabel}`, true);
  }
}

function cancelHintSearch() {
  activeHintId++;
  if (isHintSearching) {
    isHintSearching = false;
    boardUI.setHintLoading(false);
    createHintWorker();
  }
}

function maybeTriggerBoardHints(force = false) {
  const {
    mode,
    playerColor,
    depth,
    useAlphaBeta,
    useMoveOrdering,
    useQuiescence,
    useTT,
    useAdvisor,
  } = getConfig();
  if (!useAdvisor && !force) return;
  if (boardUI.selectedSquare) return;

  const status = game.getGameStatus();
  if (status.over) return;
  if (mode === 'ai' && game.turn !== playerColor) return;

  const fen = game.toFen();
  const cacheKey = `${fen}|${depth}|${useAlphaBeta}|${useMoveOrdering}|${useQuiescence}|${useTT}`;
  if (boardHintCache.has(cacheKey)) {
    applyBoardHintResult(boardHintCache.get(cacheKey));
    return;
  }

  cancelHintSearch();
  isHintSearching = true;
  dom.advisorPieceBadge.textContent = `Toàn bàn · D${depth} (Đang tính...)`;
  dom.advisorPieceBadge.classList.add('is-active');
  dom.advisorBody.innerHTML = `<tr><td colspan="5" class="empty-hint">Đang tìm nước đi tốt nhất toàn bàn ở Depth ${depth}...</td></tr>`;

  const requestId = ++activeHintId;
  hintWorker.postMessage({
    id: requestId,
    type: 'board_hints',
    fen,
    positionEntries: Array.from(game.positionCounts.entries()),
    depth,
    useAlphaBeta,
    useMoveOrdering,
    useQuiescence,
    useTT,
    topK: 5,
    captureTree: true,
  });
}

function handleSelectionCleared() {
  cancelHintSearch();
  if (getConfig().useAdvisor) {
    maybeTriggerBoardHints();
  } else {
    boardUI.clearMoveHints();
    clearAdvisorStats('Chế độ gợi ý (Advisor) đang tắt.');
  }
}

function handlePieceSelected({ row, col, piece, moves }) {
  const {
    depth,
    useAlphaBeta,
    useMoveOrdering,
    useQuiescence,
    useTT,
    useAdvisor,
  } = getConfig();
  if (!useAdvisor) {
    cancelHintSearch();
    boardUI.clearMoveHints();
    clearAdvisorStats('Chế độ gợi ý (Advisor) đang tắt.');
    return;
  }

  cancelHintSearch();

  const squareName = toAlgebraic(row, col);
  dom.advisorPieceBadge.textContent = `${PIECE_NAMES_VI[piece.type]} ${squareName}`;
  dom.advisorPieceBadge.classList.add('is-active');

  if (moves.length === 0) {
    boardUI.clearMoveHints();
    renderAdvisorStats(
      {
        fromRow: row,
        fromCol: col,
        depth,
        useAlphaBeta,
        nodesVisited: 0,
        prunedBranches: 0,
        elapsedMs: 0,
        candidates: [],
      },
      piece,
      false
    );
    return;
  }

  isHintSearching = true;
  boardUI.setHintLoading(true);
  boardUI.updateHintsInPlace();
  dom.advisorBody.innerHTML = `<tr><td colspan="5" class="empty-hint">Đang phân tích ${moves.length} nước đi ở Depth ${depth}...</td></tr>`;

  const requestId = ++activeHintId;
  hintWorker.postMessage({
    id: requestId,
    type: 'piece_hints',
    fen: game.toFen(),
    positionEntries: Array.from(game.positionCounts.entries()),
    depth,
    useAlphaBeta,
    useMoveOrdering,
    useQuiescence,
    useTT,
    fromRow: row,
    fromCol: col,
    captureTree: true,
  });
}

function triggerTreeAnalysisOnly() {
  const status = game.getGameStatus();
  if (status.over) return;

  const { depth, useAlphaBeta, useMoveOrdering, useQuiescence, useTT } = getConfig();
  cancelHintSearch();
  isHintSearching = true;
  dom.treeSummary.textContent = `Đang tính cây tìm kiếm Minimax (Depth ${depth})...`;

  const requestId = ++activeHintId;
  hintWorker.postMessage({
    id: requestId,
    type: 'tree_analyze',
    fen: game.toFen(),
    positionEntries: Array.from(game.positionCounts.entries()),
    depth,
    useAlphaBeta,
    useMoveOrdering,
    useQuiescence,
    useTT,
    topK: 5,
    captureTree: true,
  });
}

function handleHintWorkerMessage(event) {
  const { id, type, ok, result, error } = event.data;
  if (id !== activeHintId) return;

  isHintSearching = false;
  boardUI.setHintLoading(false);

  if (!ok) {
    console.error('Hint search failed:', error);
    boardUI.updateHintsInPlace();
    if (type !== 'tree_analyze') {
      clearAdvisorStats('Không thể phân tích nước đi.');
    } else {
      dom.treeSummary.textContent = 'Không thể phân tích cây tìm kiếm.';
    }
    return;
  }

  if (type === 'tree_analyze') {
    if (result.searchTree) {
      const turnLabel = result.turn === 'w' ? 'Trắng' : 'Đen';
      updateAdvisorTree(result.searchTree, `Phân tích thế cờ (${turnLabel})`, true);
    }
    return;
  }

  if (type === 'board_hints') {
    const { useTT } = getConfig();
    const cacheKey = `${game.toFen()}|${result.depth}|${result.useAlphaBeta}|${result.useMoveOrdering}|${Boolean(result.useQuiescence)}|${useTT}`;
    if (boardHintCache.size > 40) {
      boardHintCache.clear();
    }
    boardHintCache.set(cacheKey, result);
    applyBoardHintResult(result);
    return;
  }

  applyPieceHintResult(result);
}

function refreshHints() {
  const sel = boardUI.selectedSquare;
  if (sel) {
    const piece = game.getPiece(sel.row, sel.col);
    if (piece && piece.color === game.turn) {
      handlePieceSelected({
        row: sel.row,
        col: sel.col,
        piece,
        moves: boardUI.legalTargets,
      });
      return;
    }
  }
  maybeTriggerBoardHints();
}

function clearBotStats() {
  dom.statMove.textContent = '—';
  dom.statScore.textContent = '—';
  dom.statNodes.textContent = '—';
  dom.statPruned.textContent = '—';
  dom.statTime.textContent = '—';
  dom.statSpeed.textContent = '—';
  dom.candidatesBody.innerHTML = '<tr><td colspan="4" class="empty-hint">Chưa có dữ liệu tính toán của Bot.</td></tr>';
}

function renderBotStats(result) {
  if (!result || !result.bestMove) return;

  const bestCandidate = result.rootCandidates[0];
  const speed = result.elapsedMs > 0
    ? Math.round((result.nodesVisited / result.elapsedMs) * 1000)
    : result.nodesVisited;

  dom.statMove.textContent = bestCandidate ? `${bestCandidate.san} (${bestCandidate.uci})` : '—';
  dom.statScore.textContent = formatScore(result.bestScore);
  dom.statNodes.textContent = result.nodesVisited.toLocaleString('vi-VN');
  dom.statPruned.textContent = result.useAlphaBeta
    ? result.prunedBranches.toLocaleString('vi-VN')
    : '0 (Đã tắt)';
  dom.statTime.textContent = `${result.elapsedMs} ms`;
  dom.statSpeed.textContent = `${speed.toLocaleString('vi-VN')} n/s`;

  const topCandidates = result.rootCandidates.slice(0, 6);
  dom.candidatesBody.innerHTML = topCandidates
    .map((c, idx) => `
      <tr class="${idx === 0 ? 'candidate-best' : ''}">
        <td><strong>${c.san}</strong> <span class="muted">(${c.uci})</span></td>
        <td>${formatScore(c.score)}</td>
        <td>${c.nodes.toLocaleString('vi-VN')}</td>
        <td>${result.useAlphaBeta ? c.pruned.toLocaleString('vi-VN') : '—'}</td>
      </tr>
    `)
    .join('');
}

function syncAllUI(overrideScore = null) {
  dom.fenInput.value = game.toFen();
  const status = updateStatusBanner();
  const lastSnap = game.history[game.history.length - 1];
  boardUI.setLastMove(lastSnap ? lastSnap.move : null);
  boardUI.render(game);
  renderMoveHistory();

  const displayScore = overrideScore !== null ? overrideScore : evaluateBoard(game);
  updateEvalBar(displayScore);
  renderPlayerBarsAndAdvantage(displayScore, status);

  updateInteractivity();
  dom.btnUndo.disabled = game.history.length === 0;
  return status;
}

function playMoveSound(move, status, { isOpponent = false } = {}) {
  const isCapture = Boolean(move.captured || move.enPassant);
  if (status.over) {
    sound.play(status.result === 'checkmate' ? 'gameEnd' : 'draw', { isCapture, isOpponent });
  } else if (status.inCheck) {
    sound.play('check', { isCapture, isOpponent });
  } else if (move.promotion) {
    sound.play('promote', { isOpponent });
  } else if (move.castling) {
    sound.play('castle', { isOpponent });
  } else if (isCapture) {
    sound.play('capture', { isOpponent });
  } else {
    sound.play('move', { isOpponent });
  }
}

function getCapturedPieceBeforeMove(move) {
  if (!move.captured && !move.enPassant) return null;
  if (move.enPassant) {
    return { type: 'p', color: oppositeColor(game.turn) };
  }
  return game.getPiece(move.toRow, move.toCol);
}

function handleUserMove(move, { viaDrag = false } = {}) {
  cancelHintSearch();
  clearAdvisorStats();
  boardUI.clearHoveredSquare();
  const capturedPiece = getCapturedPieceBeforeMove(move);
  const san = game.formatMoveSan(move);
  game.makeMove(move, true);
  moveHistorySan.push(san);

  boardUI.setPendingAnimation({ move, viaDrag, capturedPiece });
  const status = syncAllUI();
  playMoveSound(move, status);

  if (!status.over) {
    maybeTriggerBot();
    maybeTriggerBoardHints();
  }
}

function maybeTriggerBot() {
  const { mode, playerColor, depth, useAlphaBeta, useMoveOrdering, useQuiescence, useTT } = getConfig();
  if (mode !== 'ai') return;
  if (game.turn === playerColor) return;

  const status = game.getGameStatus();
  if (status.over) return;

  cancelBotSearch();
  isBotThinking = true;
  botThinkStartTime = performance.now();
  updateThinkingUI(true);
  updateInteractivity();

  const requestId = ++activeSearchId;
  worker.postMessage({
    id: requestId,
    fen: game.toFen(),
    positionEntries: Array.from(game.positionCounts.entries()),
    depth,
    useAlphaBeta,
    useMoveOrdering,
    useQuiescence,
    useTT,
    captureTree: true,
  });
}

function applyBotSearchResult(id, ok, result, error) {
  if (id !== activeSearchId) return;
  botReplyTimer = null;
  isBotThinking = false;
  updateThinkingUI(false);

  if (!ok) {
    console.error('Bot search failed:', error);
    updateInteractivity();
    return;
  }

  renderBotStats(result);

  let botMove = null;
  let botSan = '';
  if (result.bestMove) {
    // Match move against current legal moves on main game instance
    const legal = game.generateLegalMoves(game.turn);
    const chosen = legal.find((m) => game.moveToUci(m) === game.moveToUci(result.bestMove));
    if (chosen) {
      botMove = chosen;
      const capturedPiece = getCapturedPieceBeforeMove(chosen);
      const san = game.formatMoveSan(chosen, legal);
      botSan = san;
      game.makeMove(chosen, true);
      moveHistorySan.push(san);
      boardUI.setPendingAnimation({ move: chosen, viaDrag: false, capturedPiece });
    }
  }

  if (result.searchTree) {
    const label = botSan ? `Lượt Bot: ${botSan}` : 'Lượt Bot';
    updateBotTree(result.searchTree, label);
  }

  const status = syncAllUI(result.bestScore);
  if (botMove) {
    playMoveSound(botMove, status, { isOpponent: true });
  }
  maybeTriggerBoardHints();
}

function handleWorkerMessage(event) {
  const { id, ok, result, error } = event.data;
  if (id !== activeSearchId) return; // stale response

  const elapsed = performance.now() - botThinkStartTime;
  const remainingDelay = Math.max(0, MIN_BOT_THINK_MS - elapsed);

  if (remainingDelay > 15 && ok) {
    botReplyTimer = setTimeout(() => {
      applyBotSearchResult(id, ok, result, error);
    }, remainingDelay);
  } else {
    applyBotSearchResult(id, ok, result, error);
  }
}

function cancelBotSearch() {
  activeSearchId++;
  if (botReplyTimer !== null) {
    clearTimeout(botReplyTimer);
    botReplyTimer = null;
  }
  if (isBotThinking) {
    isBotThinking = false;
    updateThinkingUI(false);
    createWorker(); // Terminate slow search immediately
  }
}

function startNewGame(fen = STARTING_FEN) {
  cancelBotSearch();
  cancelHintSearch();
  boardUI.hidePromotionPicker();
  boardUI.clearSelection();
  game.loadFen(fen);
  moveHistorySan = [];
  clearBotStats();
  clearAdvisorStats();
  botTreeState = null;
  advisorTreeState = null;
  activeTreeSource = 'advisor';
  renderActiveTree();

  const { mode, playerColor } = getConfig();
  if (mode === 'ai') {
    boardUI.setFlipped(playerColor === 'b');
  }
  treeVisualizer.setFlipped(boardUI.flipped);

  const status = syncAllUI();
  if (!status.over) {
    maybeTriggerBot();
    maybeTriggerBoardHints();
  }
}

function handleUndo() {
  if (game.history.length === 0) return;

  const wasBotThinking = isBotThinking;
  cancelBotSearch();
  cancelHintSearch();
  boardUI.hidePromotionPicker();
  boardUI.clearSelection();
  clearAdvisorStats();

  const { mode, playerColor } = getConfig();

  if (mode === 'pvp' || wasBotThinking || game.turn !== playerColor) {
    // Undo 1 ply
    game.undoMove(true);
    moveHistorySan.pop();
  } else {
    // Undo Bot's reply + Player's last move (2 plies if available)
    if (game.history.length >= 2) {
      game.undoMove(true);
      moveHistorySan.pop();
      game.undoMove(true);
      moveHistorySan.pop();
    } else {
      game.undoMove(true);
      moveHistorySan.pop();
    }
  }

  syncAllUI();
  sound.play('move');
  if (mode === 'ai' && game.turn !== playerColor) {
    maybeTriggerBot();
  } else {
    maybeTriggerBoardHints();
  }
}

function updateConfigVisibility() {
  const { mode, depth, useAlphaBeta, useAdvisor } = getConfig();
  dom.playerColorGroup.classList.toggle('hidden', mode !== 'ai');
  dom.depthWarning.classList.toggle('hidden', !(depth >= 4 && !useAlphaBeta));
  dom.ttToggle.disabled = !useAlphaBeta;
  dom.advisorLegend.classList.toggle('hidden', !useAdvisor);
  dom.advisorCard.classList.toggle('hidden', !useAdvisor);
}

// Event Listeners
dom.btnNewGame.addEventListener('click', () => {
  startNewGame(STARTING_FEN);
  sound.play('gameStart');
});
dom.btnUndo.addEventListener('click', handleUndo);
dom.btnFlip.addEventListener('click', () => {
  boardUI.setFlipped(!boardUI.flipped);
  treeVisualizer.setFlipped(boardUI.flipped);
  boardUI.render(game);
  renderPlayerBarsAndAdvantage(lastDisplayedScore, game.getGameStatus());
});

dom.btnSound.addEventListener('click', () => {
  const nextEnabled = !sound.enabled;
  sound.setEnabled(nextEnabled);
  dom.btnSound.setAttribute('aria-pressed', String(nextEnabled));
  dom.btnSound.classList.toggle('btn-sound-muted', !nextEnabled);
  dom.btnSound.textContent = nextEnabled ? '🔊 Âm thanh' : '🔇 Tắt tiếng';
  if (nextEnabled) {
    sound.play('move');
  }
});

dom.btnBestHint.addEventListener('click', () => {
  if (dom.btnBestHint.disabled) return;
  if (!dom.advisorToggle.checked) {
    dom.advisorToggle.checked = true;
    updateConfigVisibility();
  }
  cancelHintSearch();
  boardUI.clearSelection();
  boardUI.render(game);
  maybeTriggerBoardHints(true);
});

dom.promoCancel.addEventListener('click', () => {
  boardUI.hidePromotionPicker();
  boardUI.clearSelection();
  boardUI.render(game);
  handleSelectionCleared();
});

dom.modeSelect.addEventListener('change', () => {
  updateConfigVisibility();
  startNewGame(STARTING_FEN);
});

dom.playerColorSelect.addEventListener('change', () => {
  startNewGame(STARTING_FEN);
});

dom.depthSelect.addEventListener('change', () => {
  updateConfigVisibility();
  refreshHints();
});
dom.alphaBetaToggle.addEventListener('change', () => {
  updateConfigVisibility();
  refreshHints();
});
dom.moveOrderingToggle.addEventListener('change', refreshHints);
dom.quiescenceToggle.addEventListener('change', refreshHints);
dom.ttToggle.addEventListener('change', refreshHints);
dom.advisorToggle.addEventListener('change', () => {
  updateConfigVisibility();
  if (!getConfig().useAdvisor) {
    cancelHintSearch();
    boardUI.clearMoveHints();
    boardUI.updateHintsInPlace();
    clearAdvisorStats();
  } else {
    refreshHints();
  }
});

dom.btnLoadFen.addEventListener('click', () => {
  const fen = dom.fenInput.value.trim();
  if (!fen) return;
  try {
    startNewGame(fen);
  } catch (err) {
    alert(`FEN không hợp lệ: ${err.message}`);
  }
});

dom.btnCopyFen.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(game.toFen());
    dom.btnCopyFen.textContent = 'Đã chép!';
    setTimeout(() => {
      dom.btnCopyFen.textContent = 'Sao chép FEN';
    }, 1200);
  } catch {
    dom.fenInput.select();
  }
});

// Search Tree Controls
dom.btnTreeSourceBot.addEventListener('click', () => {
  if (!botTreeState) return;
  activeTreeSource = 'bot';
  renderActiveTree();
});

dom.btnTreeSourceAdvisor.addEventListener('click', () => {
  if (!advisorTreeState) return;
  activeTreeSource = 'advisor';
  renderActiveTree();
});

dom.btnTreeAnalyze.addEventListener('click', triggerTreeAnalysisOnly);
dom.btnTreePv.addEventListener('click', () => treeVisualizer.expandPrincipalVariation());
dom.btnTreeExpand.addEventListener('click', () => treeVisualizer.expandAll());
dom.btnTreeCollapse.addEventListener('click', () => treeVisualizer.collapseToRoot());
dom.btnTreeZoomIn.addEventListener('click', () => treeVisualizer.zoomAt(1.2));
dom.btnTreeZoomOut.addEventListener('click', () => treeVisualizer.zoomAt(1 / 1.2));
dom.btnTreeFit.addEventListener('click', () => treeVisualizer.fitToView());

// Initialize
createWorker();
createHintWorker();
updateConfigVisibility();
syncTreeTabs();
syncAllUI();
maybeTriggerBoardHints();
