import { FILES } from './chess-engine.js';
import { createPieceSvg } from './pieces-svg.js';

const RANK_COLORS = {
  1: '#ef4444',
  2: '#f97316',
  3: '#facc15',
  4: '#22c55e',
  5: '#06b6d4',
  other: '#64748b',
};

export class BoardUI {
  constructor({
    boardEl,
    arrowLayerEl,
    promoModalEl,
    promoOptionsEl,
    onMoveSelected,
    onPieceSelected,
    onSelectionCleared,
    onPiecePickup,
    onInvalidDrop,
  }) {
    this.boardEl = boardEl;
    this.arrowLayerEl = arrowLayerEl;
    this.promoModalEl = promoModalEl;
    this.promoOptionsEl = promoOptionsEl;
    this.onMoveSelected = onMoveSelected;
    this.onPieceSelected = onPieceSelected;
    this.onSelectionCleared = onSelectionCleared;
    this.onPiecePickup = onPiecePickup;
    this.onInvalidDrop = onInvalidDrop;

    this.currentGame = null;
    this.flipped = false;
    this.selectedSquare = null;
    this.legalTargets = [];
    this.moveHints = new Map();
    this.sourceHints = new Map();
    this.bestMoveArrow = null;
    this.previewArrow = null;
    this.hintLoading = false;
    this.lastMove = null;
    this.interactive = true;
    this.pendingPromotionMoves = null;
    this.pendingPromotionViaDrag = false;
    this.pendingAnimation = null;

    this.dragState = null;
    this.pendingClickTarget = null;

    this.handlePointerMove = this.handlePointerMove.bind(this);
    this.handlePointerUp = this.handlePointerUp.bind(this);
    this.handlePointerCancel = this.handlePointerCancel.bind(this);

    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerCancel);
  }

  setFlipped(flipped) {
    this.flipped = flipped;
  }

  setInteractive(interactive) {
    this.interactive = interactive;
    this.boardEl.classList.toggle('board-locked', !interactive);
    if (!interactive) {
      this.cancelActiveDrag();
    }
  }

  setPendingAnimation(animation) {
    this.pendingAnimation = animation;
  }

  clearSelection() {
    this.cancelActiveDrag();
    this.selectedSquare = null;
    this.legalTargets = [];
    this.moveHints.clear();
    this.sourceHints.clear();
    this.bestMoveArrow = null;
    this.previewArrow = null;
    this.hintLoading = false;
  }

  clearMoveHints() {
    this.moveHints.clear();
    this.sourceHints.clear();
    this.bestMoveArrow = null;
    this.previewArrow = null;
    this.hintLoading = false;
    this.renderArrows();
  }

  setHintLoading(loading) {
    this.hintLoading = loading;
  }

  setMoveHints(hints, { showSourcePips = false, bestArrow = null } = {}) {
    this.moveHints.clear();
    this.sourceHints.clear();
    this.bestMoveArrow = bestArrow;
    this.previewArrow = null;
    this.hintLoading = false;
    if (!Array.isArray(hints)) {
      this.renderArrows();
      return;
    }

    for (const hint of hints) {
      const destKey = `${hint.toRow},${hint.toCol}`;
      // Keep the best-ranked move when multiple promotions share the same target square
      if (!this.moveHints.has(destKey) || hint.rank < this.moveHints.get(destKey).rank) {
        this.moveHints.set(destKey, hint);
      }

      if (showSourcePips && hint.fromRow !== undefined && hint.fromCol !== undefined) {
        const srcKey = `${hint.fromRow},${hint.fromCol}`;
        if (!this.sourceHints.has(srcKey)) {
          this.sourceHints.set(srcKey, []);
        }
        const list = this.sourceHints.get(srcKey);
        if (!list.some((item) => item.rank === hint.rank)) {
          list.push(hint);
        }
      }
    }

    this.renderArrows();
  }

  setHoveredSquare(row, col, previewMove = null) {
    this.clearHoveredSquare();
    const el = this.boardEl.querySelector(`[data-row="${row}"][data-col="${col}"]`);
    if (el) {
      el.classList.add('square-hint-hover');
    }
    this.previewArrow = previewMove;
    this.renderArrows();
  }

  clearHoveredSquare() {
    const prev = this.boardEl.querySelector('.square-hint-hover');
    if (prev) {
      prev.classList.remove('square-hint-hover');
    }
    if (this.previewArrow) {
      this.previewArrow = null;
      this.renderArrows();
    }
  }

  renderArrows() {
    if (!this.arrowLayerEl) return;
    const arrows = [];
    if (this.bestMoveArrow) {
      arrows.push({ ...this.bestMoveArrow, isPreview: false });
    }
    if (
      this.previewArrow &&
      (!this.bestMoveArrow ||
        this.previewArrow.fromRow !== this.bestMoveArrow.fromRow ||
        this.previewArrow.fromCol !== this.bestMoveArrow.fromCol ||
        this.previewArrow.toRow !== this.bestMoveArrow.toRow ||
        this.previewArrow.toCol !== this.bestMoveArrow.toCol)
    ) {
      arrows.push({ ...this.previewArrow, isPreview: true });
    }

    if (arrows.length === 0) {
      this.arrowLayerEl.innerHTML = '';
      return;
    }

    const defs = Object.entries(RANK_COLORS)
      .map(
        ([key, color]) => `
        <marker id="arrow-head-${key}" markerWidth="4" markerHeight="4" refX="2.2" refY="2" orient="auto">
          <polygon points="0 0.4, 3.6 2, 0 3.6" fill="${color}" />
        </marker>
      `
      )
      .join('');

    const lines = arrows
      .map((arrow) => {
        const vr1 = this.flipped ? 7 - arrow.fromRow : arrow.fromRow;
        const vc1 = this.flipped ? 7 - arrow.fromCol : arrow.fromCol;
        const vr2 = this.flipped ? 7 - arrow.toRow : arrow.toRow;
        const vc2 = this.flipped ? 7 - arrow.toCol : arrow.toCol;

        const x1 = vc1 * 100 + 50;
        const y1 = vr1 * 100 + 50;
        const x2 = vc2 * 100 + 50;
        const y2 = vr2 * 100 + 50;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy);
        if (len < 1) return '';

        const sx = x1 + (dx / len) * 16;
        const sy = y1 + (dy / len) * 16;
        const ex = x2 - (dx / len) * 22;
        const ey = y2 - (dy / len) * 22;

        const rankKey = arrow.rank <= 5 ? String(arrow.rank) : 'other';
        const color = RANK_COLORS[rankKey];
        const opacity = arrow.isPreview ? '0.92' : '0.78';
        const dash = arrow.isPreview ? 'stroke-dasharray="22 14"' : '';

        return `
          <line
            x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}"
            x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}"
            stroke="${color}"
            stroke-width="${arrow.isPreview ? '14' : '16'}"
            stroke-linecap="round"
            opacity="${opacity}"
            ${dash}
            marker-end="url(#arrow-head-${rankKey})"
          />
        `;
      })
      .join('');

    this.arrowLayerEl.innerHTML = `<defs>${defs}</defs>${lines}`;
  }

  setLastMove(move) {
    this.lastMove = move
      ? {
          fromRow: move.fromRow,
          fromCol: move.fromCol,
          toRow: move.toRow,
          toCol: move.toCol,
        }
      : null;
  }

  applySquareHintVisuals(sqEl, r, c, isLegalTarget) {
    sqEl.classList.remove(
      'square-hint-loading',
      'square-hint-target',
      'hint-rank-1',
      'hint-rank-2',
      'hint-rank-3',
      'hint-rank-4',
      'hint-rank-5',
      'hint-rank-other'
    );
    sqEl.querySelectorAll('.move-hint-badge, .source-hint-pips').forEach((el) => el.remove());

    if (
      this.hintLoading &&
      this.selectedSquare &&
      this.selectedSquare.row === r &&
      this.selectedSquare.col === c
    ) {
      sqEl.classList.add('square-hint-loading');
    }

    const hint = (!this.selectedSquare || isLegalTarget) ? this.moveHints.get(`${r},${c}`) : null;
    if (hint) {
      const rankClass = hint.rank <= 5 ? `hint-rank-${hint.rank}` : 'hint-rank-other';
      sqEl.classList.add('square-hint-target', rankClass);
      const badge = document.createElement('span');
      badge.className = `move-hint-badge ${rankClass}`;
      badge.textContent = hint.label;
      badge.title = `#${hint.rank} ${hint.san}: ${hint.fullLabel}`;
      sqEl.appendChild(badge);
    }

    const sourceList = this.sourceHints.get(`${r},${c}`);
    if (sourceList && sourceList.length > 0) {
      const pipsEl = document.createElement('span');
      pipsEl.className = 'source-hint-pips';
      for (const srcHint of sourceList) {
        const rankClass = srcHint.rank <= 5 ? `hint-rank-${srcHint.rank}` : 'hint-rank-other';
        const pip = document.createElement('span');
        pip.className = `source-hint-pip ${rankClass}`;
        pip.title = `#${srcHint.rank} ${srcHint.san}: ${srcHint.fullLabel}`;
        pipsEl.appendChild(pip);
      }
      sqEl.appendChild(pipsEl);
    } else if (
      this.selectedSquare &&
      this.selectedSquare.row === r &&
      this.selectedSquare.col === c &&
      this.moveHints.size > 0
    ) {
      const pipsEl = document.createElement('span');
      pipsEl.className = 'source-hint-pips';
      const pip = document.createElement('span');
      pip.className = 'source-hint-pip hint-rank-1';
      pip.title = 'Quân cờ đang được phân tích gợi ý nước đi';
      pipsEl.appendChild(pip);
      sqEl.appendChild(pipsEl);
    }
  }

  updateHintsInPlace() {
    if (this.boardEl.children.length !== 64) {
      if (this.currentGame) this.render(this.currentGame);
      return;
    }

    for (const sqEl of this.boardEl.children) {
      const r = parseInt(sqEl.dataset.row, 10);
      const c = parseInt(sqEl.dataset.col, 10);
      const isLegalTarget = this.legalTargets.some((m) => m.toRow === r && m.toCol === c);
      this.applySquareHintVisuals(sqEl, r, c, isLegalTarget);
    }
    this.renderArrows();
  }

  render(game) {
    this.currentGame = game;
    this.boardEl.innerHTML = '';

    const inCheck = game.isInCheck(game.turn);
    const kingInCheck = inCheck ? game.kingPos[game.turn] : null;

    for (let vr = 0; vr < 8; vr++) {
      for (let vc = 0; vc < 8; vc++) {
        const r = this.flipped ? 7 - vr : vr;
        const c = this.flipped ? 7 - vc : vc;

        const sqEl = document.createElement('button');
        sqEl.type = 'button';
        sqEl.className = 'square ' + ((r + c) % 2 === 0 ? 'square-light' : 'square-dark');
        sqEl.dataset.row = String(r);
        sqEl.dataset.col = String(c);
        sqEl.setAttribute('aria-label', `${FILES[c]}${8 - r}`);

        if (
          this.lastMove &&
          ((this.lastMove.fromRow === r && this.lastMove.fromCol === c) ||
            (this.lastMove.toRow === r && this.lastMove.toCol === c))
        ) {
          sqEl.classList.add('square-last-move');
        }

        if (this.selectedSquare && this.selectedSquare.row === r && this.selectedSquare.col === c) {
          sqEl.classList.add('square-selected');
        }

        if (
          this.dragState?.isDragging &&
          this.dragState.fromRow === r &&
          this.dragState.fromCol === c
        ) {
          sqEl.classList.add('is-dragging-source');
        }

        if (kingInCheck && kingInCheck.row === r && kingInCheck.col === c) {
          sqEl.classList.add('square-check');
        }

        const isLegalTarget = this.legalTargets.some((m) => m.toRow === r && m.toCol === c);
        const piece = game.getPiece(r, c);

        if (this.interactive && piece && piece.color === game.turn) {
          sqEl.classList.add('square-draggable');
        }
        if (isLegalTarget) {
          sqEl.classList.add(piece ? 'square-capture-target' : 'square-move-target');
        }

        // Coordinate labels on outer edges
        if (vc === 0) {
          const rankLabel = document.createElement('span');
          rankLabel.className = 'coord-label coord-rank';
          rankLabel.textContent = String(8 - r);
          sqEl.appendChild(rankLabel);
        }
        if (vr === 7) {
          const fileLabel = document.createElement('span');
          fileLabel.className = 'coord-label coord-file';
          fileLabel.textContent = FILES[c];
          sqEl.appendChild(fileLabel);
        }

        if (piece) {
          const pieceWrapper = document.createElement('span');
          pieceWrapper.className = 'piece-wrapper';
          pieceWrapper.innerHTML = createPieceSvg(piece);
          sqEl.appendChild(pieceWrapper);
        }

        this.applySquareHintVisuals(sqEl, r, c, isLegalTarget);

        sqEl.addEventListener('pointerdown', (e) => this.handleSquarePointerDown(e, game, r, c));
        sqEl.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            this.handleSquareClick(game, r, c);
          }
        });
        this.boardEl.appendChild(sqEl);
      }
    }

    this.renderArrows();
    this.runPendingAnimation();
  }

  runPendingAnimation() {
    if (!this.pendingAnimation) return;
    const { move, viaDrag, capturedPiece } = this.pendingAnimation;
    this.pendingAnimation = null;

    if (!move) return;

    const destSq = this.boardEl.querySelector(
      `[data-row="${move.toRow}"][data-col="${move.toCol}"]`
    );
    if (!destSq) return;

    // Fade-out animation for captured piece (including en passant square)
    if (capturedPiece) {
      const capRow = move.enPassant ? move.fromRow : move.toRow;
      const capCol = move.toCol;
      const capSq = this.boardEl.querySelector(
        `[data-row="${capRow}"][data-col="${capCol}"]`
      );
      if (capSq) {
        const capGhost = document.createElement('span');
        capGhost.className = 'captured-piece-ghost';
        capGhost.innerHTML = createPieceSvg(capturedPiece);
        capSq.appendChild(capGhost);
        capGhost.addEventListener('animationend', () => capGhost.remove(), { once: true });
        setTimeout(() => capGhost.remove(), 280);
      }
    }

    const destPiece = destSq.querySelector('.piece-wrapper');
    if (viaDrag) {
      if (destPiece) {
        destPiece.classList.add('piece-drop-settle');
        destPiece.addEventListener(
          'animationend',
          () => destPiece.classList.remove('piece-drop-settle'),
          { once: true }
        );
      }
      return;
    }

    const boardRect = this.boardEl.getBoundingClientRect();
    const sqW = boardRect.width / 8;
    const sqH = boardRect.height / 8;
    if (sqW <= 0 || sqH <= 0) return;

    const slidePiece = (fromR, fromC, toR, toC) => {
      const sq = this.boardEl.querySelector(`[data-row="${toR}"][data-col="${toC}"]`);
      const pieceEl = sq?.querySelector('.piece-wrapper');
      if (!pieceEl) return;

      const dCol = this.flipped ? fromC - toC : toC - fromC;
      const dRow = this.flipped ? fromR - toR : toR - fromR;
      const startX = -dCol * sqW;
      const startY = -dRow * sqH;
      const dist = Math.hypot(dCol, dRow);
      const duration = Math.min(370, Math.round(250 + dist * 22));

      pieceEl.classList.add('piece-animating');
      const anim = pieceEl.animate(
        [
          { transform: `translate3d(${startX.toFixed(1)}px, ${startY.toFixed(1)}px, 0) scale(1.04)` },
          { transform: 'translate3d(0, 0, 0) scale(1)' },
        ],
        {
          duration,
          easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
          fill: 'none',
        }
      );

      anim.onfinish = () => {
        pieceEl.classList.remove('piece-animating');
      };
      anim.oncancel = () => {
        pieceEl.classList.remove('piece-animating');
      };
    };

    slidePiece(move.fromRow, move.fromCol, move.toRow, move.toCol);

    if (move.castling) {
      const rookFromCol = move.castling === 'K' ? 7 : 0;
      const rookToCol = move.castling === 'K' ? 5 : 3;
      slidePiece(move.toRow, rookFromCol, move.toRow, rookToCol);
    }
  }

  getSquareAtPoint(clientX, clientY) {
    const rect = this.boardEl.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX >= rect.right ||
      clientY < rect.top ||
      clientY >= rect.bottom
    ) {
      return null;
    }
    const vc = Math.floor(((clientX - rect.left) / rect.width) * 8);
    const vr = Math.floor(((clientY - rect.top) / rect.height) * 8);
    if (vc < 0 || vc > 7 || vr < 0 || vr > 7) return null;
    return {
      row: this.flipped ? 7 - vr : vr,
      col: this.flipped ? 7 - vc : vc,
    };
  }

  getSquareCenter(row, col) {
    const rect = this.boardEl.getBoundingClientRect();
    const sqW = rect.width / 8;
    const sqH = rect.height / 8;
    const vr = this.flipped ? 7 - row : row;
    const vc = this.flipped ? 7 - col : col;
    return {
      x: rect.left + vc * sqW + sqW / 2,
      y: rect.top + vr * sqH + sqH / 2,
    };
  }

  clearDragHighlight() {
    const prev = this.boardEl.querySelector('.square-drag-over');
    if (prev) {
      prev.classList.remove('square-drag-over', 'square-drag-legal');
    }
  }

  cancelActiveDrag() {
    this.pendingClickTarget = null;
    if (!this.dragState) return;
    if (this.dragState.ghostEl) {
      this.dragState.ghostEl.remove();
    }
    this.dragState = null;
    this.boardEl.classList.remove('board-dragging');
    this.clearDragHighlight();
    const src = this.boardEl.querySelector('.is-dragging-source');
    if (src) src.classList.remove('is-dragging-source');
  }

  handleSquarePointerDown(e, game, row, col) {
    if (!this.interactive) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    // Clicking a highlighted legal destination square executes on pointerup
    const isLegalTarget = this.legalTargets.some((m) => m.toRow === row && m.toCol === col);
    if (isLegalTarget) {
      this.pendingClickTarget = { row, col, pointerId: e.pointerId };
      return;
    }

    const clickedPiece = game.getPiece(row, col);
    if (clickedPiece && clickedPiece.color === game.turn) {
      const wasAlreadySelected = Boolean(
        this.selectedSquare && this.selectedSquare.row === row && this.selectedSquare.col === col
      );

      if (!wasAlreadySelected) {
        this.selectedSquare = { row, col };
        this.legalTargets = game.getLegalMovesFrom(row, col);
        this.clearMoveHints();
        this.render(game);
        this.onPiecePickup?.();
        this.onPieceSelected?.({
          row,
          col,
          piece: clickedPiece,
          moves: this.legalTargets,
        });
      }

      this.dragState = {
        pointerId: e.pointerId,
        fromRow: row,
        fromCol: col,
        piece: clickedPiece,
        startX: e.clientX,
        startY: e.clientY,
        isDragging: false,
        wasAlreadySelected,
        ghostEl: null,
        sqSize: 0,
      };
      return;
    }

    // Clicked empty or opponent square that isn't a legal target
    if (this.selectedSquare) {
      this.clearSelection();
      this.render(game);
      this.onSelectionCleared?.();
    }
  }

  handlePointerMove(e) {
    if (!this.dragState || e.pointerId !== this.dragState.pointerId) return;

    const drag = this.dragState;
    if (!drag.isDragging) {
      const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
      if (dist < 5) return;

      drag.isDragging = true;
      const rect = this.boardEl.getBoundingClientRect();
      drag.sqSize = rect.width / 8;
      const ghostSize = drag.sqSize * 1.14;

      const ghost = document.createElement('div');
      ghost.className = 'drag-ghost';
      ghost.style.width = `${ghostSize}px`;
      ghost.style.height = `${ghostSize}px`;
      ghost.innerHTML = createPieceSvg(drag.piece);
      document.body.appendChild(ghost);
      drag.ghostEl = ghost;

      this.boardEl.classList.add('board-dragging');
      const srcEl = this.boardEl.querySelector(
        `[data-row="${drag.fromRow}"][data-col="${drag.fromCol}"]`
      );
      if (srcEl) srcEl.classList.add('is-dragging-source');
    }

    if (drag.ghostEl) {
      const half = (drag.sqSize * 1.14) / 2;
      drag.ghostEl.style.transform = `translate3d(${(e.clientX - half).toFixed(1)}px, ${(e.clientY - half).toFixed(1)}px, 0)`;
    }

    this.clearDragHighlight();
    const hit = this.getSquareAtPoint(e.clientX, e.clientY);
    if (hit) {
      const hoverEl = this.boardEl.querySelector(
        `[data-row="${hit.row}"][data-col="${hit.col}"]`
      );
      if (hoverEl) {
        hoverEl.classList.add('square-drag-over');
        if (this.legalTargets.some((m) => m.toRow === hit.row && m.toCol === hit.col)) {
          hoverEl.classList.add('square-drag-legal');
        }
      }
    }
  }

  handlePointerUp(e) {
    if (this.pendingClickTarget && e.pointerId === this.pendingClickTarget.pointerId) {
      const { row, col } = this.pendingClickTarget;
      this.pendingClickTarget = null;
      const hit = this.getSquareAtPoint(e.clientX, e.clientY);
      if (hit && hit.row === row && hit.col === col && this.currentGame) {
        this.executeTargetMove(this.currentGame, row, col, { viaDrag: false });
      }
      return;
    }

    if (!this.dragState || e.pointerId !== this.dragState.pointerId) return;

    const drag = this.dragState;
    this.dragState = null;
    this.boardEl.classList.remove('board-dragging');
    this.clearDragHighlight();

    if (drag.isDragging) {
      const hit = this.getSquareAtPoint(e.clientX, e.clientY);
      const matchingMoves = hit
        ? this.legalTargets.filter((m) => m.toRow === hit.row && m.toCol === hit.col)
        : [];

      if (matchingMoves.length > 0 && this.currentGame) {
        drag.ghostEl?.remove();
        this.executeTargetMove(this.currentGame, hit.row, hit.col, { viaDrag: true });
        return;
      }

      // Snap ghost smoothly back to source square
      const ghost = drag.ghostEl;
      if (ghost) {
        const half = (drag.sqSize * 1.14) / 2;
        const center = this.getSquareCenter(drag.fromRow, drag.fromCol);
        ghost.style.transition = 'transform 220ms cubic-bezier(0.22, 0.61, 0.36, 1)';
        ghost.style.transform = `translate3d(${(center.x - half).toFixed(1)}px, ${(center.y - half).toFixed(1)}px, 0)`;
        setTimeout(() => {
          ghost.remove();
          const srcEl = this.boardEl.querySelector(
            `[data-row="${drag.fromRow}"][data-col="${drag.fromCol}"]`
          );
          if (srcEl) srcEl.classList.remove('is-dragging-source');
        }, 230);
      } else {
        const srcEl = this.boardEl.querySelector(
          `[data-row="${drag.fromRow}"][data-col="${drag.fromCol}"]`
        );
        if (srcEl) srcEl.classList.remove('is-dragging-source');
      }

      if (hit && !(hit.row === drag.fromRow && hit.col === drag.fromCol)) {
        this.onInvalidDrop?.();
      }
      return;
    }

    // Simple click without dragging
    if (drag.wasAlreadySelected && this.currentGame) {
      this.clearSelection();
      this.render(this.currentGame);
      this.onSelectionCleared?.();
    }
  }

  handlePointerCancel(e) {
    if (this.pendingClickTarget && e.pointerId === this.pendingClickTarget.pointerId) {
      this.pendingClickTarget = null;
    }
    if (this.dragState && e.pointerId === this.dragState.pointerId) {
      this.cancelActiveDrag();
    }
  }

  executeTargetMove(game, row, col, { viaDrag = false } = {}) {
    const matchingMoves = this.legalTargets.filter((m) => m.toRow === row && m.toCol === col);
    if (matchingMoves.length === 0) return false;

    if (matchingMoves.length > 1 && matchingMoves[0].promotion) {
      this.showPromotionPicker(game.turn, matchingMoves, { viaDrag });
    } else {
      this.clearSelection();
      this.onMoveSelected(matchingMoves[0], { viaDrag });
    }
    return true;
  }

  handleSquareClick(game, row, col) {
    if (!this.interactive) return;

    if (this.executeTargetMove(game, row, col, { viaDrag: false })) {
      return;
    }

    const clickedPiece = game.getPiece(row, col);

    // Toggle off if clicking already selected piece
    if (this.selectedSquare && this.selectedSquare.row === row && this.selectedSquare.col === col) {
      this.clearSelection();
      this.render(game);
      this.onSelectionCleared?.();
      return;
    }

    // Select a piece of the current side to move
    if (clickedPiece && clickedPiece.color === game.turn) {
      this.selectedSquare = { row, col };
      this.legalTargets = game.getLegalMovesFrom(row, col);
      this.clearMoveHints();
      this.render(game);
      this.onPiecePickup?.();
      this.onPieceSelected?.({
        row,
        col,
        piece: clickedPiece,
        moves: this.legalTargets,
      });
      return;
    }

    // Clicked empty or opponent square that isn't a legal target
    if (this.selectedSquare) {
      this.clearSelection();
      this.render(game);
      this.onSelectionCleared?.();
    }
  }

  showPromotionPicker(color, promotionMoves, { viaDrag = false } = {}) {
    this.pendingPromotionMoves = promotionMoves;
    this.pendingPromotionViaDrag = viaDrag;
    this.promoOptionsEl.innerHTML = '';

    for (const move of promotionMoves) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'promo-btn';
      btn.innerHTML = createPieceSvg({ type: move.promotion, color });
      btn.title = move.promotion.toUpperCase();
      btn.addEventListener('click', () => {
        const dragFlag = this.pendingPromotionViaDrag;
        this.hidePromotionPicker();
        this.clearSelection();
        this.onMoveSelected(move, { viaDrag: dragFlag });
      });
      this.promoOptionsEl.appendChild(btn);
    }

    this.promoModalEl.classList.remove('hidden');
  }

  hidePromotionPicker() {
    this.pendingPromotionMoves = null;
    this.pendingPromotionViaDrag = false;
    this.promoModalEl.classList.add('hidden');
  }
}
