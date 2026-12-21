/**
 * Board evaluation heuristic based on Sunfish Engine values & Piece-Square Tables
 * referenced in the project report.
 *
 * Score convention:
 *   Positive (+) = advantage for White
 *   Negative (-) = advantage for Black
 */

export const PIECE_VALUES = {
  p: 100,
  n: 280,
  b: 320,
  r: 479,
  q: 929,
  k: 60000,
};

// Piece-Square Tables from White's perspective (row 0 = rank 8, row 7 = rank 1)
export const PST_WHITE = {
  p: [
    [  0,   0,   0,   0,   0,   0,   0,   0],
    [ 78,  83,  86,  73, 102,  82,  85,  90],
    [  7,  29,  21,  44,  40,  31,  44,   7],
    [-17,  16,  -2,  15,  14,   0,  15, -13],
    [-26,   3,  10,   9,   6,   1,   0, -23],
    [-22,   9,   5, -11, -10,  -2,   3, -19],
    [-31,   8,  -7, -37, -36, -14,   3, -31],
    [  0,   0,   0,   0,   0,   0,   0,   0],
  ],
  n: [
    [-66, -53, -75, -75, -10, -55, -58, -70],
    [ -3,  -6, 100, -36,   4,  62,  -4, -14],
    [ 10,  67,   1,  74,  73,  27,  62,  -2],
    [ 24,  24,  45,  37,  33,  41,  25,  17],
    [ -1,   5,  31,  21,  22,  35,   2,   0],
    [-18,  10,  13,  22,  18,  15,  11, -14],
    [-23, -15,   2,   0,   2,   0, -23, -20],
    [-74, -23, -26, -24, -19, -35, -22, -69],
  ],
  b: [
    [-59, -78, -82, -76, -23,-107, -37, -50],
    [-11,  20,  35, -42, -39,  31,   2, -22],
    [ -9,  39, -32,  41,  52, -10,  28, -14],
    [ 25,  17,  20,  34,  26,  25,  15,  10],
    [ 13,  10,  17,  23,  17,  16,   0,   7],
    [ 14,  25,  24,  15,   8,  25,  20,  15],
    [ 19,  20,  11,   6,   7,   6,  20,  16],
    [ -7,   2, -15, -12, -14, -15, -10, -10],
  ],
  r: [
    [ 35,  29,  33,   4,  37,  33,  56,  50],
    [ 55,  29,  56,  67,  55,  62,  34,  60],
    [ 19,  35,  28,  33,  45,  27,  25,  15],
    [  0,   5,  16,  13,  18,  -4,  -9,  -6],
    [-28, -35, -16, -21, -13, -29, -46, -30],
    [-42, -28, -42, -25, -25, -35, -26, -46],
    [-53, -38, -31, -26, -29, -43, -44, -53],
    [-30, -24, -18,   5,  -2, -18, -31, -32],
  ],
  q: [
    [  6,   1,  -8,-104,  69,  24,  88,  26],
    [ 14,  32,  60, -10,  20,  76,  57,  24],
    [ -2,  43,  32,  60,  72,  63,  43,   2],
    [  1, -16,  22,  17,  25,  20, -13,  -6],
    [-14, -15,  -2,  -5,  -1, -10, -20, -22],
    [-30,  -6, -13, -11, -16, -11, -16, -27],
    [-36, -18,   0, -19, -15, -15, -21, -38],
    [-39, -30, -31, -13, -31, -36, -34, -42],
  ],
  k: [
    [  4,  54,  47, -99, -99,  60,  83, -62],
    [-32,  10,  55,  56,  56,  55,  10,   3],
    [-62,  12, -57,  44, -67,  28,  37, -31],
    [-55,  50,  11,  -4, -19,  13,   0, -49],
    [-55, -43, -52, -28, -51, -47,  -8, -50],
    [-47, -42, -43, -79, -64, -32, -29, -32],
    [ -4,   3, -14, -50, -57, -18,  13,   4],
    [ 17,  30,  -3, -14,   6,  -1,  40,  18],
  ],
};

// Mirror vertically for Black so files a-h stay aligned (e.g. kingside g8 matches g1)
export const PST_BLACK = Object.fromEntries(
  Object.entries(PST_WHITE).map(([piece, table]) => [
    piece,
    [...table].reverse(),
  ])
);

const PST_KING_ENDGAME_WHITE = [
  [-50, -30, -20, -15, -15, -20, -30, -50],
  [-30, -10,   5,  15,  15,   5, -10, -30],
  [-20,   5,  20,  30,  30,  20,   5, -20],
  [-15,  10,  28,  40,  40,  28,  10, -15],
  [-15,  10,  28,  40,  40,  28,  10, -15],
  [-20,   5,  20,  28,  28,  20,   5, -20],
  [-30, -10,   5,  12,  12,   5, -10, -30],
  [-50, -35, -25, -20, -20, -25, -35, -50],
];

const PST_KING_ENDGAME_BLACK = [...PST_KING_ENDGAME_WHITE].reverse();

const PASSED_PAWN_BONUS_BY_ADVANCE = [0, 8, 12, 20, 34, 54, 85, 0];

const KNIGHT_OFFSETS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1],
];
const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const QUEEN_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];

const MOBILITY_WEIGHT = { n: 4, b: 5, r: 3, q: 2 };
const KING_ZONE_ATTACK_WEIGHT = { n: 2, b: 2, r: 3, q: 5 };
const KING_DANGER_TABLE = [
  0, 0, 10, 22, 40, 65, 95, 130, 170, 215, 260, 305, 350, 395, 440, 480,
];

// Reusable buffer for pawn-attack bitmask (bit 1 = White pawn, bit 2 = Black pawn)
const pawnAttacks = new Uint8Array(64);

/**
 * Evaluates the current board statically (in centipawns).
 * Combines material, tapered middlegame/endgame PST, pawn structure (passed/doubled/isolated/chain),
 * bishop pair, rook open/semi-open files & 7th rank, permanent knight outposts,
 * piece mobility, king safety (pawn shield, open files, king-zone attacks),
 * endgame mop-up (driving losing king to edge), and opposite-colored bishop scaling.
 * Positive = White ahead, Negative = Black ahead.
 */
export function evaluateBoard(game) {
  let score = 0;
  let phase = 0;
  let materialDiff = 0;

  pawnAttacks.fill(0);

  const bishopCount = { w: 0, b: 0 };
  const bishopSqColor = { w: -1, b: -1 };
  const nonPawnMaterial = { w: 0, b: 0 };
  const pawnsByFile = { w: [0, 0, 0, 0, 0, 0, 0, 0], b: [0, 0, 0, 0, 0, 0, 0, 0] };
  const wBottommostRow = [-1, -1, -1, -1, -1, -1, -1, -1];
  const bTopmostRow = [8, 8, 8, 8, 8, 8, 8, 8];

  const pawns = [];
  const knights = [];
  const bishops = [];
  const rooks = [];
  const queens = [];
  const kings = { w: null, b: null };

  for (let r = 0; r < 8; r++) {
    const row = game.board[r];
    for (let c = 0; c < 8; c++) {
      const piece = row[c];
      if (!piece) continue;

      const { type, color } = piece;
      if (type === 'k') {
        kings[color] = { r, c };
        score += color === 'w' ? PIECE_VALUES.k : -PIECE_VALUES.k;
        continue;
      }

      const base = PIECE_VALUES[type];
      if (color === 'w') {
        score += base + PST_WHITE[type][r][c];
        materialDiff += base;
      } else {
        score -= base + PST_BLACK[type][r][c];
        materialDiff -= base;
      }

      if (type !== 'p') {
        nonPawnMaterial[color] += base;
      }

      if (type === 'n') {
        phase += 1;
        knights.push({ r, c, color });
      } else if (type === 'b') {
        phase += 1;
        bishopCount[color]++;
        bishopSqColor[color] = (r + c) & 1;
        bishops.push({ r, c, color });
      } else if (type === 'r') {
        phase += 2;
        rooks.push({ r, c, color });
      } else if (type === 'q') {
        phase += 4;
        queens.push({ r, c, color });
      } else if (type === 'p') {
        pawnsByFile[color][c]++;
        pawns.push({ r, c, color });
        if (color === 'w') {
          if (r > wBottommostRow[c]) wBottommostRow[c] = r;
          if (r > 0) {
            if (c > 0) pawnAttacks[((r - 1) << 3) | (c - 1)] |= 1;
            if (c < 7) pawnAttacks[((r - 1) << 3) | (c + 1)] |= 1;
          }
        } else {
          if (r < bTopmostRow[c]) bTopmostRow[c] = r;
          if (r < 7) {
            if (c > 0) pawnAttacks[((r + 1) << 3) | (c - 1)] |= 2;
            if (c < 7) pawnAttacks[((r + 1) << 3) | (c + 1)] |= 2;
          }
        }
      }
    }
  }

  const clampedPhase = Math.min(24, phase);
  const mgWeight = clampedPhase / 24;
  const egWeight = 1 - mgWeight;

  // Tapered King PST + King Pawn Shield + Open/Semi-open files near King
  if (kings.w) {
    const { r, c } = kings.w;
    score += Math.round(mgWeight * PST_WHITE.k[r][c] + egWeight * PST_KING_ENDGAME_WHITE[r][c]);
    if (mgWeight > 0.15 && r >= 5) {
      let shield = 0;
      for (let fc = Math.max(0, c - 1); fc <= Math.min(7, c + 1); fc++) {
        const p1 = game.board[r - 1]?.[fc];
        if (p1 && p1.color === 'w' && p1.type === 'p') shield += 12;
        const p2 = game.board[r - 2]?.[fc];
        if (p2 && p2.color === 'w' && p2.type === 'p') shield += 6;
        if (pawnsByFile.w[fc] === 0) {
          shield -= pawnsByFile.b[fc] === 0 ? 18 : 9;
        }
      }
      score += Math.round(shield * mgWeight);
    }
  }

  if (kings.b) {
    const { r, c } = kings.b;
    score -= Math.round(mgWeight * PST_BLACK.k[r][c] + egWeight * PST_KING_ENDGAME_BLACK[r][c]);
    if (mgWeight > 0.15 && r <= 2) {
      let shield = 0;
      for (let fc = Math.max(0, c - 1); fc <= Math.min(7, c + 1); fc++) {
        const p1 = game.board[r + 1]?.[fc];
        if (p1 && p1.color === 'b' && p1.type === 'p') shield += 12;
        const p2 = game.board[r + 2]?.[fc];
        if (p2 && p2.color === 'b' && p2.type === 'p') shield += 6;
        if (pawnsByFile.b[fc] === 0) {
          shield -= pawnsByFile.w[fc] === 0 ? 18 : 9;
        }
      }
      score -= Math.round(shield * mgWeight);
    }
  }

  // Bishop pair bonus
  if (bishopCount.w >= 2) score += 35;
  if (bishopCount.b >= 2) score -= 35;

  // Doubled pawns penalty
  for (let c = 0; c < 8; c++) {
    if (pawnsByFile.w[c] > 1) score -= 14 * (pawnsByFile.w[c] - 1);
    if (pawnsByFile.b[c] > 1) score += 14 * (pawnsByFile.b[c] - 1);
  }

  // Passed, isolated, and connected pawns
  for (const pawn of pawns) {
    const { r, c, color } = pawn;
    const isWhite = color === 'w';
    const fileCounts = pawnsByFile[color];
    const hasLeft = c > 0 && fileCounts[c - 1] > 0;
    const hasRight = c < 7 && fileCounts[c + 1] > 0;

    if (!hasLeft && !hasRight) {
      score += isWhite ? -14 : 14;
    }

    // Check passed pawn
    let passed = true;
    for (let fc = Math.max(0, c - 1); fc <= Math.min(7, c + 1); fc++) {
      if (isWhite) {
        if (bTopmostRow[fc] < r) {
          passed = false;
          break;
        }
      } else {
        if (wBottommostRow[fc] > r) {
          passed = false;
          break;
        }
      }
    }

    if (passed) {
      const advance = isWhite ? 7 - r : r;
      const bonus = Math.round(PASSED_PAWN_BONUS_BY_ADVANCE[advance] * (0.75 + 0.55 * egWeight));
      score += isWhite ? bonus : -bonus;
    }

    // Connected / supported pawn
    const supportRow = isWhite ? r + 1 : r - 1;
    if (supportRow >= 0 && supportRow < 8) {
      const leftSup = c > 0 ? game.board[supportRow][c - 1] : null;
      const rightSup = c < 7 ? game.board[supportRow][c + 1] : null;
      if (
        (leftSup && leftSup.color === color && leftSup.type === 'p') ||
        (rightSup && rightSup.color === color && rightSup.type === 'p')
      ) {
        score += isWhite ? 7 : -7;
      }
    }
  }

  // King zone attack tracking (index = defending king color)
  const kingAttackers = { w: 0, b: 0 };
  const kingAttackUnits = { w: 0, b: 0 };

  const evaluatePieceMobility = (r, c, color, type, dirs, isSlider) => {
    const isWhite = color === 'w';
    const enemyColor = isWhite ? 'b' : 'w';
    const enemyPawnBit = isWhite ? 2 : 1;
    const enemyKing = kings[enemyColor];
    let safeMobility = 0;
    let touchesKingZone = false;

    if (!isSlider) {
      for (let i = 0; i < dirs.length; i++) {
        const nr = r + dirs[i][0];
        const nc = c + dirs[i][1];
        if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
        const target = game.board[nr][nc];
        if (target && target.color === color) continue;
        if ((pawnAttacks[(nr << 3) | nc] & enemyPawnBit) === 0) {
          safeMobility++;
        }
        if (enemyKing && Math.abs(nr - enemyKing.r) <= 1 && Math.abs(nc - enemyKing.c) <= 1) {
          touchesKingZone = true;
        }
      }
    } else {
      for (let i = 0; i < dirs.length; i++) {
        const dr = dirs[i][0];
        const dc = dirs[i][1];
        let nr = r + dr;
        let nc = c + dc;
        while (nr >= 0 && nr <= 7 && nc >= 0 && nc <= 7) {
          const target = game.board[nr][nc];
          if (target && target.color === color) break;
          if ((pawnAttacks[(nr << 3) | nc] & enemyPawnBit) === 0) {
            safeMobility++;
          }
          if (enemyKing && Math.abs(nr - enemyKing.r) <= 1 && Math.abs(nc - enemyKing.c) <= 1) {
            touchesKingZone = true;
          }
          if (target) break;
          nr += dr;
          nc += dc;
        }
      }
    }

    const mobBonus = safeMobility * MOBILITY_WEIGHT[type];
    score += isWhite ? mobBonus : -mobBonus;

    if (touchesKingZone) {
      kingAttackers[enemyColor]++;
      kingAttackUnits[enemyColor] += KING_ZONE_ATTACK_WEIGHT[type];
    }
  };

  // Rook open/semi-open files, 7th rank & mobility
  for (const rook of rooks) {
    const { r, c, color } = rook;
    const isWhite = color === 'w';
    const ownPawns = pawnsByFile[color][c];
    const oppPawns = pawnsByFile[isWhite ? 'b' : 'w'][c];

    let rookBonus = 0;
    if (ownPawns === 0) {
      rookBonus += oppPawns === 0 ? 22 : 12;
    }
    if ((isWhite && r === 1) || (!isWhite && r === 6)) {
      rookBonus += 20;
    }
    score += isWhite ? rookBonus : -rookBonus;
    evaluatePieceMobility(r, c, color, 'r', ROOK_DIRS, true);
  }

  // Knight outposts (verified against enemy pawn attacks) & mobility
  for (const knight of knights) {
    const { r, c, color } = knight;
    const isWhite = color === 'w';
    if ((isWhite && r >= 2 && r <= 4) || (!isWhite && r >= 3 && r <= 5)) {
      const supportRow = isWhite ? r + 1 : r - 1;
      const leftSup = c > 0 ? game.board[supportRow][c - 1] : null;
      const rightSup = c < 7 ? game.board[supportRow][c + 1] : null;
      if (
        (leftSup && leftSup.color === color && leftSup.type === 'p') ||
        (rightSup && rightSup.color === color && rightSup.type === 'p')
      ) {
        const canBeChasedByPawn = isWhite
          ? (c > 0 && bTopmostRow[c - 1] < r) || (c < 7 && bTopmostRow[c + 1] < r)
          : (c > 0 && wBottommostRow[c - 1] > r) || (c < 7 && wBottommostRow[c + 1] > r);
        const isRim = c === 0 || c === 7;
        const outpostBonus = !canBeChasedByPawn ? (isRim ? 16 : 26) : 10;
        score += isWhite ? outpostBonus : -outpostBonus;
      }
    }
    evaluatePieceMobility(r, c, color, 'n', KNIGHT_OFFSETS, false);
  }

  // Bishop & Queen mobility
  for (const bishop of bishops) {
    evaluatePieceMobility(bishop.r, bishop.c, bishop.color, 'b', BISHOP_DIRS, true);
  }
  for (const queen of queens) {
    evaluatePieceMobility(queen.r, queen.c, queen.color, 'q', QUEEN_DIRS, true);
  }

  // King zone danger penalty (only when at least 2 enemy pieces attack the king zone)
  if (mgWeight > 0.1) {
    if (kingAttackers.w >= 2) {
      const idx = Math.min(KING_DANGER_TABLE.length - 1, kingAttackUnits.w);
      score -= Math.round(KING_DANGER_TABLE[idx] * mgWeight);
    }
    if (kingAttackers.b >= 2) {
      const idx = Math.min(KING_DANGER_TABLE.length - 1, kingAttackUnits.b);
      score += Math.round(KING_DANGER_TABLE[idx] * mgWeight);
    }
  }

  // Endgame mop-up: when decisively ahead in endgame, push enemy king to edge & bring own king closer
  if (kings.w && kings.b && egWeight > 0.4) {
    if (materialDiff >= 250 && nonPawnMaterial.b <= 500) {
      const enemyCenterDist = Math.abs(kings.b.r - 3.5) + Math.abs(kings.b.c - 3.5);
      const kingDist = Math.abs(kings.w.r - kings.b.r) + Math.abs(kings.w.c - kings.b.c);
      score += Math.round((enemyCenterDist * 10 + (14 - kingDist) * 5) * egWeight);
    } else if (materialDiff <= -250 && nonPawnMaterial.w <= 500) {
      const enemyCenterDist = Math.abs(kings.w.r - 3.5) + Math.abs(kings.w.c - 3.5);
      const kingDist = Math.abs(kings.w.r - kings.b.r) + Math.abs(kings.w.c - kings.b.c);
      score -= Math.round((enemyCenterDist * 10 + (14 - kingDist) * 5) * egWeight);
    }
  }

  // Opposite-colored bishop pure endgame scaling (drawish tendency)
  if (
    phase === 2 &&
    bishopCount.w === 1 &&
    bishopCount.b === 1 &&
    bishopSqColor.w !== bishopSqColor.b &&
    Math.abs(materialDiff) <= 250
  ) {
    score = Math.round(score * 0.55);
  }

  return score;
}
