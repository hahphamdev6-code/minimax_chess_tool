import assert from 'node:assert/strict';
import { ChessEngine, STARTING_FEN } from '../js/chess-engine.js';
import { evaluateBoard } from '../js/evaluation.js';
import { findBestMove, evaluatePieceMoves, MATE_SCORE } from '../js/minimax.js';

function perft(game, depth) {
  if (depth === 0) return 1;
  const moves = game.generateLegalMoves(game.turn);
  if (depth === 1) return moves.length;
  let nodes = 0;
  for (const m of moves) {
    game.makeMove(m, false);
    nodes += perft(game, depth - 1);
    game.undoMove(false);
  }
  return nodes;
}

console.log('1. Testing ChessEngine Perft (Starting Position)...');
const startGame = new ChessEngine(STARTING_FEN);
assert.equal(perft(startGame, 1), 20, 'Start depth 1 must be 20');
assert.equal(perft(startGame, 2), 400, 'Start depth 2 must be 400');
assert.equal(perft(startGame, 3), 8902, 'Start depth 3 must be 8902');
assert.equal(startGame.toFen(), STARTING_FEN, 'Undo must restore exact starting FEN');

console.log('2. Testing ChessEngine Perft (Kiwipete - Castling, En Passant, Promotions)...');
const kiwipeteFen = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
const kiwipete = new ChessEngine(kiwipeteFen);
assert.equal(perft(kiwipete, 1), 48, 'Kiwipete depth 1 must be 48');
assert.equal(perft(kiwipete, 2), 2039, 'Kiwipete depth 2 must be 2039');
assert.equal(perft(kiwipete, 3), 97862, 'Kiwipete depth 3 must be 97862');
assert.equal(kiwipete.toFen(), kiwipeteFen, 'Undo must restore exact Kiwipete FEN');

console.log('3. Testing Evaluation symmetry on starting board...');
assert.equal(evaluateBoard(startGame), 0, 'Starting board evaluation must be 0');

console.log('4. Testing Alpha-Beta Pruning equivalence vs plain Minimax...');
const tacticalFen = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3';
const abGame = new ChessEngine(tacticalFen);
const plainResult = findBestMove(abGame, { depth: 3, useAlphaBeta: false, useMoveOrdering: false });
const abResult = findBestMove(abGame, { depth: 3, useAlphaBeta: true, useMoveOrdering: true });

assert.equal(
  abResult.bestScore,
  plainResult.bestScore,
  `Alpha-Beta score (${abResult.bestScore}) must match plain Minimax (${plainResult.bestScore})`
);
assert.ok(
  abResult.nodesVisited < plainResult.nodesVisited,
  `Alpha-Beta nodes (${abResult.nodesVisited}) must be < plain Minimax (${plainResult.nodesVisited})`
);
assert.ok(abResult.prunedBranches > 0, 'Alpha-Beta must prune at least 1 branch');
console.log(
  `   Plain nodes: ${plainResult.nodesVisited} (${plainResult.elapsedMs}ms) | ` +
  `Alpha-Beta nodes: ${abResult.nodesVisited} (${abResult.elapsedMs}ms, pruned: ${abResult.prunedBranches})`
);

console.log('5. Testing Mate-in-1 detection...');
const mateIn1Fen = '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1';
const mateGame = new ChessEngine(mateIn1Fen);
const mateResult = findBestMove(mateGame, { depth: 2, useAlphaBeta: true });
assert.equal(mateGame.moveToUci(mateResult.bestMove), 'e1e8', 'Bot must find Re8# mate in 1');
assert.ok(mateResult.bestScore >= MATE_SCORE - 5, 'Score must reflect mate in 1');

console.log('6. Testing Stalemate detection...');
const stalemateFen = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1';
const staleGame = new ChessEngine(stalemateFen);
const status = staleGame.getGameStatus();
assert.equal(status.over, true);
assert.equal(status.result, 'draw');
assert.equal(status.reason, 'stalemate');

console.log('7. Testing SAN formatting...');
const sanGame = new ChessEngine(STARTING_FEN);
const e4 = sanGame.generateLegalMoves('w').find((m) => sanGame.moveToUci(m) === 'e2e4');
assert.equal(sanGame.formatMoveSan(e4), 'e4');
const re8 = mateGame.generateLegalMoves('w').find((m) => mateGame.moveToUci(m) === 'e1e8');
assert.equal(mateGame.formatMoveSan(re8), 'Re8#');

console.log('8. Testing Piece Advisor (evaluatePieceMoves) Alpha-Beta equivalence & ranking...');
const advisorGame = new ChessEngine(tacticalFen); // Black to move; c6 knight is at row 2, col 2
const plainPieceRes = evaluatePieceMoves(advisorGame, 2, 2, {
  depth: 3,
  useAlphaBeta: false,
  useMoveOrdering: false,
});
const abPieceRes = evaluatePieceMoves(advisorGame, 2, 2, {
  depth: 3,
  useAlphaBeta: true,
  useMoveOrdering: true,
});

assert.ok(plainPieceRes.candidates.length >= 4, 'Knight on c6 must have multiple legal moves');
assert.equal(abPieceRes.candidates.length, plainPieceRes.candidates.length);
assert.ok(
  abPieceRes.nodesVisited < plainPieceRes.nodesVisited,
  `Piece Advisor Alpha-Beta nodes (${abPieceRes.nodesVisited}) must be < plain (${plainPieceRes.nodesVisited})`
);
assert.ok(abPieceRes.prunedBranches > 0, 'Piece Advisor Alpha-Beta must prune branches');

for (const abCand of abPieceRes.candidates) {
  const plainCand = plainPieceRes.candidates.find((c) => c.uci === abCand.uci);
  assert.ok(plainCand, `Candidate ${abCand.uci} must exist in plain result`);
  assert.equal(
    abCand.score,
    plainCand.score,
    `Exact score for ${abCand.uci} must match between Alpha-Beta (${abCand.score}) and plain (${plainCand.score})`
  );
}
// For Black's turn, rank 1 must have the minimum (most negative) score
for (let i = 1; i < abPieceRes.candidates.length; i++) {
  assert.ok(
    abPieceRes.candidates[i - 1].score <= abPieceRes.candidates[i].score,
    'Black piece candidates must be sorted ascending (best for Black first)'
  );
  assert.equal(abPieceRes.candidates[i].rank, i + 1);
}

console.log('9. Testing Piece Advisor Mate-in-1 and empty square handling...');
const rookHints = evaluatePieceMoves(mateGame, 7, 4, { depth: 2, useAlphaBeta: true });
assert.equal(rookHints.candidates[0].uci, 'e1e8');
assert.equal(rookHints.candidates[0].rank, 1);
assert.ok(rookHints.candidates[0].score >= MATE_SCORE - 5);

const emptyHints = evaluatePieceMoves(mateGame, 4, 4, { depth: 2, useAlphaBeta: true });
assert.equal(emptyHints.candidates.length, 0);

console.log('10. Testing Board-wide Top-5 Advisor (findBestMove with topK=5)...');
const top5Plain = findBestMove(abGame, {
  depth: 3,
  useAlphaBeta: false,
  useMoveOrdering: false,
  topK: 5,
});
const top5Ab = findBestMove(abGame, {
  depth: 3,
  useAlphaBeta: true,
  useMoveOrdering: true,
  topK: 5,
});

assert.ok(top5Ab.nodesVisited < top5Plain.nodesVisited, 'Top-5 Alpha-Beta must visit fewer nodes than plain Minimax');
assert.ok(top5Ab.prunedBranches > 0, 'Top-5 Alpha-Beta must prune branches');
assert.equal(top5Ab.bestScore, top5Plain.bestScore, 'Top-5 bestScore must match plain Minimax');

for (let i = 0; i < 5; i++) {
  const abCand = top5Ab.rootCandidates[i];
  const plainCand = top5Plain.rootCandidates.find((c) => c.uci === abCand.uci);
  assert.ok(plainCand, `Top-5 candidate ${abCand.uci} must exist`);
  assert.equal(
    abCand.score,
    plainCand.score,
    `Top-5 rank #${i + 1} (${abCand.uci}) score must be exact: ${abCand.score} === ${plainCand.score}`
  );
  assert.equal(
    abCand.score,
    top5Plain.rootCandidates[i].score,
    `Top-5 rank #${i + 1} score must match plain top-${i + 1} score`
  );
}

console.log('11. Testing Quiescence Search avoids horizon blunder...');
// Black Rook on d6 is defended by c7 pawn. At depth 1 without Quiescence, White Queen captures d6 (+479)!
// With Quiescence Search enabled, White sees cxd6 and avoids losing the Queen.
const horizonFen = '4k3/2p5/3r4/8/8/8/3Q4/4K3 w - - 0 1';
const horizonGame = new ChessEngine(horizonFen);
const noQ = findBestMove(horizonGame, { depth: 1, useAlphaBeta: true, useQuiescence: false });
const withQ = findBestMove(horizonGame, { depth: 1, useAlphaBeta: true, useQuiescence: true });
assert.equal(horizonGame.moveToUci(noQ.bestMove), 'd2d6', 'Depth 1 without Quiescence falls for Qxd6 trap');
assert.notEqual(horizonGame.moveToUci(withQ.bestMove), 'd2d6', 'Quiescence Search must avoid Qxd6 blunder');

console.log('12. Testing Upgraded Evaluation (Endgame King Activity & Passed Pawns)...');
const egCenterKing = new ChessEngine('4k3/8/8/8/4K3/8/8/8 w - - 0 1');
const egCornerKing = new ChessEngine('4k3/8/8/8/8/8/8/K7 w - - 0 1');
assert.ok(
  evaluateBoard(egCenterKing) > evaluateBoard(egCornerKing),
  'Endgame evaluation must reward centralizing the King'
);

const passedPawnGame = new ChessEngine('4k3/8/4P3/8/8/8/8/4K3 w - - 0 1');
const blockedPawnGame = new ChessEngine('4k3/4p3/4P3/8/8/8/8/4K3 w - - 0 1');
assert.ok(
  evaluateBoard(passedPawnGame) > evaluateBoard(blockedPawnGame) + 100,
  'Evaluation must value an advanced passed pawn'
);

console.log('13. Testing Depth 4 with TT + Iterative Deepening vs no TT...');
const d4NoTT = findBestMove(abGame, {
  depth: 4,
  useAlphaBeta: true,
  useMoveOrdering: true,
  useTT: false,
});
const d4WithTT = findBestMove(abGame, {
  depth: 4,
  useAlphaBeta: true,
  useMoveOrdering: true,
  useTT: true,
});
assert.equal(d4WithTT.bestScore, d4NoTT.bestScore, 'Depth 4 TT+ID bestScore must match Depth 4 without TT');
assert.ok(
  d4WithTT.nodesVisited < d4NoTT.nodesVisited,
  `Depth 4 TT+ID nodes (${d4WithTT.nodesVisited}) must be < without TT (${d4NoTT.nodesVisited})`
);
console.log(
  `   Depth 4 no-TT: ${d4NoTT.nodesVisited} (${d4NoTT.elapsedMs}ms) | ` +
  `Depth 4 TT+ID: ${d4WithTT.nodesVisited} (${d4WithTT.elapsedMs}ms)`
);

console.log('14. Testing Enhanced Evaluation (Mop-up, Mobility, King Safety, Outposts, Opposite Bishops)...');
// Endgame mop-up: White K+Q vs Black K — cornered enemy king & closer friendly king must score higher
const mopCenterEnemy = new ChessEngine('8/8/8/4k3/8/8/3Q4/K7 w - - 0 1');
const mopCornerEnemy = new ChessEngine('k7/8/8/8/8/8/3Q4/K7 w - - 0 1');
const mopCloseKings = new ChessEngine('k7/8/2K5/8/8/8/3Q4/8 w - - 0 1');
assert.ok(
  evaluateBoard(mopCornerEnemy) > evaluateBoard(mopCenterEnemy),
  'Endgame mop-up must reward pushing the losing King toward the edge/corner'
);
assert.ok(
  evaluateBoard(mopCloseKings) > evaluateBoard(mopCornerEnemy),
  'Endgame mop-up must reward bringing the winning King closer to the losing King'
);

// Mobility: active bishop vs trapped bishop behind own pawns
const activeBishop = new ChessEngine('4k3/8/8/8/3B4/8/PPPPPPPP/4K3 w - - 0 1');
const trappedBishop = new ChessEngine('4k3/8/8/8/8/8/PPPPPPPP/2B1K3 w - - 0 1');
assert.ok(
  evaluateBoard(activeBishop) > evaluateBoard(trappedBishop) + 40,
  'Evaluation must reward piece mobility over trapped pieces'
);

// Permanent knight outpost (Black pawn on a7 cannot chase d5) vs chasable outpost (Black pawn on e7 can push e6)
const permanentOutpost = new ChessEngine('4k3/p7/8/3N4/2P5/8/8/4K3 w - - 0 1');
const chasableOutpost = new ChessEngine('4k3/4p3/8/3N4/2P5/8/8/4K3 w - - 0 1');
assert.ok(
  evaluateBoard(permanentOutpost) > evaluateBoard(chasableOutpost),
  'Evaluation must value a permanent knight outpost higher than one chasable by an enemy pawn'
);

// King safety: intact pawn shield vs open/semi-open file + coordinated attackers near White King (equal material)
const safeKing = new ChessEngine('r5k1/3q1ppp/8/8/8/8/P4PPP/2Q2RK1 w - - 0 1');
const unsafeKing = new ChessEngine('6k1/5ppp/6r1/8/7q/8/PP3P1P/2Q2RK1 w - - 0 1');
assert.ok(
  evaluateBoard(safeKing) > evaluateBoard(unsafeKing) + 50,
  'King safety must penalize missing pawn shield, open files, and coordinated king-zone attacks'
);

// Opposite-colored bishops scaling in pure endgame (e2=light, d5=light -> same; c5=dark -> opposite)
const sameColorBishops = new ChessEngine('4k3/8/8/3b4/8/4P3/4B3/4K3 w - - 0 1');
const oppColorBishops = new ChessEngine('4k3/8/8/2b5/8/4P3/4B3/4K3 w - - 0 1');
assert.ok(
  evaluateBoard(oppColorBishops) < evaluateBoard(sameColorBishops),
  'Opposite-colored bishop endgame with small material edge must scale down toward draw'
);

console.log('15. Testing Search Tree Capture (zero search interference, PV path, and Alpha-Beta pruned nodes)...');
const treeRef = findBestMove(abGame, {
  depth: 3,
  useAlphaBeta: true,
  useMoveOrdering: true,
  useTT: true,
  captureTree: false,
});
const treeCaptured = findBestMove(abGame, {
  depth: 3,
  useAlphaBeta: true,
  useMoveOrdering: true,
  useTT: true,
  captureTree: true,
});

assert.equal(treeCaptured.bestScore, treeRef.bestScore, 'captureTree must not change bestScore');
assert.equal(
  abGame.moveToUci(treeCaptured.bestMove),
  abGame.moveToUci(treeRef.bestMove),
  'captureTree must not change bestMove'
);
assert.equal(treeCaptured.nodesVisited, treeRef.nodesVisited, 'captureTree must not change nodesVisited');
assert.equal(treeCaptured.prunedBranches, treeRef.prunedBranches, 'captureTree must not change prunedBranches');
assert.ok(treeCaptured.searchTree && treeCaptured.searchTree.root, 'searchTree.root must be present');

const rootNode = treeCaptured.searchTree.root;
assert.equal(rootNode.ply, 0);
assert.equal(rootNode.isPV, true);
assert.equal(rootNode.role, 'MIN', 'Black to move at root must have role MIN');
assert.ok(rootNode.children.length > 0, 'Root must have captured children');

const pvRootChild = rootNode.children.find((c) => c.isPV);
assert.ok(pvRootChild, 'Root must have a PV child');
assert.equal(pvRootChild.uci, abGame.moveToUci(treeCaptured.bestMove), 'Root PV child must match bestMove');

let sawPrunedOrCutoff = false;
function walkTree(node) {
  if (node.status === 'pruned' || node.status === 'cutoff') {
    sawPrunedOrCutoff = true;
  }
  for (const child of node.children || []) {
    walkTree(child);
  }
}
walkTree(rootNode);
assert.ok(sawPrunedOrCutoff, 'Alpha-Beta captured tree must include pruned/cutoff nodes');

const pieceTreeRes = evaluatePieceMoves(advisorGame, 2, 2, {
  depth: 2,
  useAlphaBeta: true,
  captureTree: true,
});
assert.ok(pieceTreeRes.searchTree && pieceTreeRes.searchTree.root.children.length >= 4, 'Piece Advisor tree must capture piece moves');

console.log('\nALL VERIFICATION TESTS PASSED!');
