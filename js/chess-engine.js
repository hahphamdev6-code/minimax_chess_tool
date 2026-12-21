/**
 * Pure JavaScript Chess Rules Engine (FIDE standard).
 * Coordinates: row 0..7 (rank 8..1), col 0..7 (file a..h).
 */

export const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
export const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const KNIGHT_OFFSETS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1],
];

const KING_OFFSETS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1],           [0, 1],
  [1, -1],  [1, 0],  [1, 1],
];

const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const QUEEN_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];
const PROMOTION_PIECES = ['q', 'r', 'b', 'n'];

export function toAlgebraic(row, col) {
  return FILES[col] + String(8 - row);
}

export function fromAlgebraic(sq) {
  return {
    row: 8 - parseInt(sq[1], 10),
    col: FILES.indexOf(sq[0]),
  };
}

export function inBounds(row, col) {
  return row >= 0 && row < 8 && col >= 0 && col < 8;
}

export function oppositeColor(color) {
  return color === 'w' ? 'b' : 'w';
}

export class ChessEngine {
  constructor(fen = STARTING_FEN) {
    this.loadFen(fen);
  }

  loadFen(fen) {
    const parts = fen.trim().split(/\s+/);
    const [boardPart, turnPart = 'w', castlingPart = '-', epPart = '-', halfPart = '0', fullPart = '1'] = parts;

    this.board = Array.from({ length: 8 }, () => Array(8).fill(null));
    this.kingPos = { w: null, b: null };

    const rows = boardPart.split('/');
    if (rows.length !== 8) {
      throw new Error(`Invalid FEN board: ${fen}`);
    }

    for (let r = 0; r < 8; r++) {
      let c = 0;
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') {
          c += parseInt(ch, 10);
        } else {
          const color = ch === ch.toUpperCase() ? 'w' : 'b';
          const type = ch.toLowerCase();
          this.board[r][c] = { type, color };
          if (type === 'k') {
            this.kingPos[color] = { row: r, col: c };
          }
          c++;
        }
      }
      if (c !== 8) {
        throw new Error(`Invalid FEN row ${r}: ${rows[r]}`);
      }
    }

    this.turn = turnPart === 'b' ? 'b' : 'w';
    this.castling = {
      wK: castlingPart.includes('K'),
      wQ: castlingPart.includes('Q'),
      bK: castlingPart.includes('k'),
      bQ: castlingPart.includes('q'),
    };
    this.enPassant = epPart === '-' ? null : fromAlgebraic(epPart);
    this.halfmoveClock = parseInt(halfPart, 10) || 0;
    this.fullmoveNumber = parseInt(fullPart, 10) || 1;
    this.history = [];
    this.positionCounts = new Map();

    const key = this.getPositionKey();
    this.positionCounts.set(key, 1);
  }

  toFen() {
    let boardStr = '';
    for (let r = 0; r < 8; r++) {
      let empty = 0;
      for (let c = 0; c < 8; c++) {
        const piece = this.board[r][c];
        if (!piece) {
          empty++;
        } else {
          if (empty > 0) {
            boardStr += empty;
            empty = 0;
          }
          boardStr += piece.color === 'w' ? piece.type.toUpperCase() : piece.type;
        }
      }
      if (empty > 0) boardStr += empty;
      if (r < 7) boardStr += '/';
    }

    let castlingStr = '';
    if (this.castling.wK) castlingStr += 'K';
    if (this.castling.wQ) castlingStr += 'Q';
    if (this.castling.bK) castlingStr += 'k';
    if (this.castling.bQ) castlingStr += 'q';
    if (!castlingStr) castlingStr = '-';

    const epStr = this.enPassant ? toAlgebraic(this.enPassant.row, this.enPassant.col) : '-';
    return `${boardStr} ${this.turn} ${castlingStr} ${epStr} ${this.halfmoveClock} ${this.fullmoveNumber}`;
  }

  getPositionKey() {
    let key = '';
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = this.board[r][c];
        key += p ? (p.color === 'w' ? p.type.toUpperCase() : p.type) : '.';
      }
    }
    key += `|${this.turn}|`;
    key += (this.castling.wK ? 'K' : '') + (this.castling.wQ ? 'Q' : '') +
           (this.castling.bK ? 'k' : '') + (this.castling.bQ ? 'q' : '');
    // Include ep square only if an enemy pawn can actually capture on it
    let epKey = '-';
    if (this.enPassant) {
      const pawnRow = this.turn === 'w' ? this.enPassant.row + 1 : this.enPassant.row - 1;
      for (const dc of [-1, 1]) {
        const pc = this.enPassant.col + dc;
        if (inBounds(pawnRow, pc)) {
          const adj = this.board[pawnRow][pc];
          if (adj && adj.color === this.turn && adj.type === 'p') {
            epKey = `${this.enPassant.row},${this.enPassant.col}`;
            break;
          }
        }
      }
    }
    return `${key}|${epKey}`;
  }

  getPiece(row, col) {
    return this.board[row][col];
  }

  isSquareAttacked(row, col, attackerColor) {
    // Pawn attacks
    const pawnDir = attackerColor === 'w' ? 1 : -1; // attacker sits 1 row behind target
    const pr = row + pawnDir;
    if (pr >= 0 && pr < 8) {
      for (const dc of [-1, 1]) {
        const pc = col + dc;
        if (pc >= 0 && pc < 8) {
          const p = this.board[pr][pc];
          if (p && p.color === attackerColor && p.type === 'p') return true;
        }
      }
    }

    // Knight attacks
    for (const [dr, dc] of KNIGHT_OFFSETS) {
      const nr = row + dr;
      const nc = col + dc;
      if (inBounds(nr, nc)) {
        const p = this.board[nr][nc];
        if (p && p.color === attackerColor && p.type === 'n') return true;
      }
    }

    // King attacks
    for (const [dr, dc] of KING_OFFSETS) {
      const kr = row + dr;
      const kc = col + dc;
      if (inBounds(kr, kc)) {
        const p = this.board[kr][kc];
        if (p && p.color === attackerColor && p.type === 'k') return true;
      }
    }

    // Diagonal rays (Bishop / Queen)
    for (const [dr, dc] of BISHOP_DIRS) {
      let r = row + dr;
      let c = col + dc;
      while (inBounds(r, c)) {
        const p = this.board[r][c];
        if (p) {
          if (p.color === attackerColor && (p.type === 'b' || p.type === 'q')) return true;
          break;
        }
        r += dr;
        c += dc;
      }
    }

    // Orthogonal rays (Rook / Queen)
    for (const [dr, dc] of ROOK_DIRS) {
      let r = row + dr;
      let c = col + dc;
      while (inBounds(r, c)) {
        const p = this.board[r][c];
        if (p) {
          if (p.color === attackerColor && (p.type === 'r' || p.type === 'q')) return true;
          break;
        }
        r += dr;
        c += dc;
      }
    }

    return false;
  }

  isInCheck(color = this.turn) {
    const kp = this.kingPos[color];
    if (!kp) return false;
    return this.isSquareAttacked(kp.row, kp.col, oppositeColor(color));
  }

  generatePseudoLegalMoves(color = this.turn) {
    const moves = [];
    const enemy = oppositeColor(color);

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = this.board[r][c];
        if (!piece || piece.color !== color) continue;

        if (piece.type === 'p') {
          const dir = color === 'w' ? -1 : 1;
          const startRow = color === 'w' ? 6 : 1;
          const promoRow = color === 'w' ? 0 : 7;

          // Single step
          const r1 = r + dir;
          if (inBounds(r1, c) && !this.board[r1][c]) {
            if (r1 === promoRow) {
              for (const promo of PROMOTION_PIECES) {
                moves.push({ fromRow: r, fromCol: c, toRow: r1, toCol: c, piece: 'p', promotion: promo });
              }
            } else {
              moves.push({ fromRow: r, fromCol: c, toRow: r1, toCol: c, piece: 'p' });
              // Double step
              const r2 = r + dir * 2;
              if (r === startRow && !this.board[r2][c]) {
                moves.push({ fromRow: r, fromCol: c, toRow: r2, toCol: c, piece: 'p', isDoublePush: true });
              }
            }
          }

          // Diagonal captures & en passant
          for (const dc of [-1, 1]) {
            const nc = c + dc;
            if (!inBounds(r1, nc)) continue;
            const target = this.board[r1][nc];
            if (target && target.color === enemy) {
              if (r1 === promoRow) {
                for (const promo of PROMOTION_PIECES) {
                  moves.push({
                    fromRow: r, fromCol: c, toRow: r1, toCol: nc,
                    piece: 'p', captured: target.type, promotion: promo,
                  });
                }
              } else {
                moves.push({
                  fromRow: r, fromCol: c, toRow: r1, toCol: nc,
                  piece: 'p', captured: target.type,
                });
              }
            } else if (this.enPassant && this.enPassant.row === r1 && this.enPassant.col === nc) {
              moves.push({
                fromRow: r, fromCol: c, toRow: r1, toCol: nc,
                piece: 'p', captured: 'p', isEnPassant: true,
              });
            }
          }
        } else if (piece.type === 'n') {
          for (const [dr, dc] of KNIGHT_OFFSETS) {
            const nr = r + dr;
            const nc = c + dc;
            if (!inBounds(nr, nc)) continue;
            const target = this.board[nr][nc];
            if (!target) {
              moves.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc, piece: 'n' });
            } else if (target.color === enemy) {
              moves.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc, piece: 'n', captured: target.type });
            }
          }
        } else if (piece.type === 'b' || piece.type === 'r' || piece.type === 'q') {
          const dirs = piece.type === 'b' ? BISHOP_DIRS : piece.type === 'r' ? ROOK_DIRS : QUEEN_DIRS;
          for (const [dr, dc] of dirs) {
            let nr = r + dr;
            let nc = c + dc;
            while (inBounds(nr, nc)) {
              const target = this.board[nr][nc];
              if (!target) {
                moves.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc, piece: piece.type });
              } else {
                if (target.color === enemy) {
                  moves.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc, piece: piece.type, captured: target.type });
                }
                break;
              }
              nr += dr;
              nc += dc;
            }
          }
        } else if (piece.type === 'k') {
          for (const [dr, dc] of KING_OFFSETS) {
            const nr = r + dr;
            const nc = c + dc;
            if (!inBounds(nr, nc)) continue;
            const target = this.board[nr][nc];
            if (!target) {
              moves.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc, piece: 'k' });
            } else if (target.color === enemy) {
              moves.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc, piece: 'k', captured: target.type });
            }
          }

          // Castling
          const homeRow = color === 'w' ? 7 : 0;
          if (r === homeRow && c === 4 && !this.isSquareAttacked(homeRow, 4, enemy)) {
            const canK = color === 'w' ? this.castling.wK : this.castling.bK;
            const canQ = color === 'w' ? this.castling.wQ : this.castling.bQ;

            if (
              canK &&
              !this.board[homeRow][5] &&
              !this.board[homeRow][6] &&
              this.board[homeRow][7]?.type === 'r' &&
              this.board[homeRow][7]?.color === color &&
              !this.isSquareAttacked(homeRow, 5, enemy) &&
              !this.isSquareAttacked(homeRow, 6, enemy)
            ) {
              moves.push({ fromRow: r, fromCol: 4, toRow: homeRow, toCol: 6, piece: 'k', castling: 'K' });
            }

            if (
              canQ &&
              !this.board[homeRow][3] &&
              !this.board[homeRow][2] &&
              !this.board[homeRow][1] &&
              this.board[homeRow][0]?.type === 'r' &&
              this.board[homeRow][0]?.color === color &&
              !this.isSquareAttacked(homeRow, 3, enemy) &&
              !this.isSquareAttacked(homeRow, 2, enemy)
            ) {
              moves.push({ fromRow: r, fromCol: 4, toRow: homeRow, toCol: 2, piece: 'k', castling: 'Q' });
            }
          }
        }
      }
    }

    return moves;
  }

  generateLegalMoves(color = this.turn) {
    const pseudo = this.generatePseudoLegalMoves(color);
    const legal = [];
    for (const move of pseudo) {
      this._applyRawMove(move, false);
      if (!this.isInCheck(color)) {
        legal.push(move);
      }
      this._undoRawMove(false);
    }
    return legal;
  }

  getLegalMovesFrom(row, col) {
    const piece = this.board[row][col];
    if (!piece || piece.color !== this.turn) return [];
    return this.generateLegalMoves(this.turn).filter(
      (m) => m.fromRow === row && m.fromCol === col
    );
  }

  /**
   * Executes a move in-place. Set trackHistory=false inside high-speed tree search
   * if repetition checking inside search is not needed, or true for full fidelity.
   */
  makeMove(move, trackRepetition = true) {
    this._applyRawMove(move, trackRepetition);
  }

  undoMove(trackRepetition = true) {
    return this._undoRawMove(trackRepetition);
  }

  _applyRawMove(move, trackRepetition) {
    const color = this.turn;
    const movingPiece = this.board[move.fromRow][move.fromCol];

    const snapshot = {
      move,
      prevTurn: color,
      prevCastling: { ...this.castling },
      prevEnPassant: this.enPassant ? { ...this.enPassant } : null,
      prevHalfmove: this.halfmoveClock,
      prevFullmove: this.fullmoveNumber,
      prevKingPos: { ...this.kingPos[color] },
      capturedPiece: null,
      capturedPos: null,
      rookMove: null,
      positionKey: null,
    };

    // Capture handling
    if (move.isEnPassant) {
      const capRow = move.fromRow;
      const capCol = move.toCol;
      snapshot.capturedPiece = this.board[capRow][capCol];
      snapshot.capturedPos = { row: capRow, col: capCol };
      this.board[capRow][capCol] = null;
    } else if (this.board[move.toRow][move.toCol]) {
      snapshot.capturedPiece = this.board[move.toRow][move.toCol];
      snapshot.capturedPos = { row: move.toRow, col: move.toCol };
    }

    // Move main piece (handle promotion)
    this.board[move.fromRow][move.fromCol] = null;
    this.board[move.toRow][move.toCol] = move.promotion
      ? { type: move.promotion, color }
      : movingPiece;

    if (movingPiece.type === 'k') {
      this.kingPos[color] = { row: move.toRow, col: move.toCol };
    }

    // Castling rook move
    if (move.castling) {
      const homeRow = move.fromRow;
      const rookFromCol = move.castling === 'K' ? 7 : 0;
      const rookToCol = move.castling === 'K' ? 5 : 3;
      const rook = this.board[homeRow][rookFromCol];
      this.board[homeRow][rookFromCol] = null;
      this.board[homeRow][rookToCol] = rook;
      snapshot.rookMove = { row: homeRow, fromCol: rookFromCol, toCol: rookToCol };
    }

    // Update castling rights when king/rook moves or corner rook is captured
    if (movingPiece.type === 'k') {
      if (color === 'w') {
        this.castling.wK = false;
        this.castling.wQ = false;
      } else {
        this.castling.bK = false;
        this.castling.bQ = false;
      }
    }
    if (movingPiece.type === 'r') {
      if (move.fromRow === 7 && move.fromCol === 7) this.castling.wK = false;
      if (move.fromRow === 7 && move.fromCol === 0) this.castling.wQ = false;
      if (move.fromRow === 0 && move.fromCol === 7) this.castling.bK = false;
      if (move.fromRow === 0 && move.fromCol === 0) this.castling.bQ = false;
    }
    if (snapshot.capturedPiece && snapshot.capturedPos) {
      const { row: cr, col: cc } = snapshot.capturedPos;
      if (cr === 7 && cc === 7) this.castling.wK = false;
      if (cr === 7 && cc === 0) this.castling.wQ = false;
      if (cr === 0 && cc === 7) this.castling.bK = false;
      if (cr === 0 && cc === 0) this.castling.bQ = false;
    }

    // Update en passant target
    if (move.isDoublePush) {
      this.enPassant = {
        row: (move.fromRow + move.toRow) / 2,
        col: move.fromCol,
      };
    } else {
      this.enPassant = null;
    }

    // Halfmove & fullmove clocks
    if (movingPiece.type === 'p' || snapshot.capturedPiece) {
      this.halfmoveClock = 0;
    } else {
      this.halfmoveClock++;
    }
    if (color === 'b') {
      this.fullmoveNumber++;
    }

    this.turn = oppositeColor(color);

    if (trackRepetition) {
      const key = this.getPositionKey();
      snapshot.positionKey = key;
      this.positionCounts.set(key, (this.positionCounts.get(key) || 0) + 1);
    }

    this.history.push(snapshot);
  }

  _undoRawMove(trackRepetition) {
    const snapshot = this.history.pop();
    if (!snapshot) return null;

    if (trackRepetition && snapshot.positionKey) {
      const count = this.positionCounts.get(snapshot.positionKey) || 0;
      if (count <= 1) {
        this.positionCounts.delete(snapshot.positionKey);
      } else {
        this.positionCounts.set(snapshot.positionKey, count - 1);
      }
    }

    const { move, prevTurn } = snapshot;
    const movedPiece = this.board[move.toRow][move.toCol];

    // Restore moved piece (revert promotion if any)
    this.board[move.fromRow][move.fromCol] = move.promotion
      ? { type: 'p', color: prevTurn }
      : movedPiece;
    this.board[move.toRow][move.toCol] = null;

    // Restore captured piece
    if (snapshot.capturedPiece && snapshot.capturedPos) {
      this.board[snapshot.capturedPos.row][snapshot.capturedPos.col] = snapshot.capturedPiece;
    }

    // Restore castling rook
    if (snapshot.rookMove) {
      const { row, fromCol, toCol } = snapshot.rookMove;
      const rook = this.board[row][toCol];
      this.board[row][toCol] = null;
      this.board[row][fromCol] = rook;
    }

    this.turn = prevTurn;
    this.castling = snapshot.prevCastling;
    this.enPassant = snapshot.prevEnPassant;
    this.halfmoveClock = snapshot.prevHalfmove;
    this.fullmoveNumber = snapshot.prevFullmove;
    this.kingPos[prevTurn] = snapshot.prevKingPos;

    return snapshot;
  }

  isThreefoldRepetition() {
    const key = this.getPositionKey();
    return (this.positionCounts.get(key) || 0) >= 3;
  }

  isInsufficientMaterial() {
    const pieces = { w: [], b: [] };
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = this.board[r][c];
        if (!p || p.type === 'k') continue;
        pieces[p.color].push({ type: p.type, squareColor: (r + c) % 2 });
      }
    }
    const wLen = pieces.w.length;
    const bLen = pieces.b.length;

    if (wLen === 0 && bLen === 0) return true;
    if (wLen === 1 && bLen === 0 && (pieces.w[0].type === 'n' || pieces.w[0].type === 'b')) return true;
    if (bLen === 1 && wLen === 0 && (pieces.b[0].type === 'n' || pieces.b[0].type === 'b')) return true;
    if (
      wLen === 1 && bLen === 1 &&
      pieces.w[0].type === 'b' && pieces.b[0].type === 'b' &&
      pieces.w[0].squareColor === pieces.b[0].squareColor
    ) {
      return true;
    }
    return false;
  }

  getGameStatus() {
    if (this.halfmoveClock >= 100) {
      return { over: true, result: 'draw', reason: '50-move', winner: null };
    }
    if (this.isThreefoldRepetition()) {
      return { over: true, result: 'draw', reason: 'repetition', winner: null };
    }
    if (this.isInsufficientMaterial()) {
      return { over: true, result: 'draw', reason: 'insufficient', winner: null };
    }

    const legal = this.generateLegalMoves(this.turn);
    if (legal.length === 0) {
      if (this.isInCheck(this.turn)) {
        return {
          over: true,
          result: 'checkmate',
          reason: 'checkmate',
          winner: oppositeColor(this.turn),
        };
      }
      return { over: true, result: 'draw', reason: 'stalemate', winner: null };
    }

    return { over: false, result: 'ongoing', reason: null, winner: null, inCheck: this.isInCheck(this.turn) };
  }

  moveToUci(move) {
    return (
      toAlgebraic(move.fromRow, move.fromCol) +
      toAlgebraic(move.toRow, move.toCol) +
      (move.promotion || '')
    );
  }

  /**
   * Formats a legal move to Standard Algebraic Notation (SAN) BEFORE making it,
   * then tests check/checkmate suffix cleanly.
   */
  formatMoveSan(move, legalMovesBefore = null) {
    if (move.castling === 'K') {
      return this._withCheckSuffix(move, 'O-O');
    }
    if (move.castling === 'Q') {
      return this._withCheckSuffix(move, 'O-O-O');
    }

    const pieceType = move.piece;
    const isCapture = Boolean(move.captured);
    const dest = toAlgebraic(move.toRow, move.toCol);
    let san = '';

    if (pieceType === 'p') {
      if (isCapture) {
        san += FILES[move.fromCol] + 'x';
      }
      san += dest;
      if (move.promotion) {
        san += '=' + move.promotion.toUpperCase();
      }
    } else {
      san += pieceType.toUpperCase();
      const allMoves = legalMovesBefore || this.generateLegalMoves(this.turn);
      const ambiguous = allMoves.filter(
        (m) =>
          m.piece === pieceType &&
          m.toRow === move.toRow &&
          m.toCol === move.toCol &&
          (m.fromRow !== move.fromRow || m.fromCol !== move.fromCol)
      );
      if (ambiguous.length > 0) {
        const sameFile = ambiguous.some((m) => m.fromCol === move.fromCol);
        const sameRank = ambiguous.some((m) => m.fromRow === move.fromRow);
        if (!sameFile) {
          san += FILES[move.fromCol];
        } else if (!sameRank) {
          san += String(8 - move.fromRow);
        } else {
          san += toAlgebraic(move.fromRow, move.fromCol);
        }
      }
      if (isCapture) san += 'x';
      san += dest;
    }

    return this._withCheckSuffix(move, san);
  }

  _withCheckSuffix(move, baseSan) {
    this.makeMove(move, false);
    const inCheck = this.isInCheck(this.turn);
    let suffix = '';
    if (inCheck) {
      const hasReply = this.generateLegalMoves(this.turn).length > 0;
      suffix = hasReply ? '+' : '#';
    }
    this.undoMove(false);
    return baseSan + suffix;
  }
}
