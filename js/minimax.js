import { evaluateBoard, PIECE_VALUES } from './evaluation.js';

export const MATE_SCORE = 1000000;
const MAX_QUIESCENCE_PLY = 6;
const MAX_TT_ENTRIES = 120000;

const TT_EXACT = 0;
const TT_LOWER = 1;
const TT_UPPER = 2;

function getPositionKeyFast(game) {
  if (game.history.length > 0) {
    const lastKey = game.history[game.history.length - 1].positionKey;
    if (lastKey) return lastKey;
  }
  return game.getPositionKey();
}

function toTTScore(score, ply) {
  if (score >= MATE_SCORE - 1000) return score + ply;
  if (score <= -MATE_SCORE + 1000) return score - ply;
  return score;
}

function fromTTScore(score, ply) {
  if (score >= MATE_SCORE - 1000) return score - ply;
  if (score <= -MATE_SCORE + 1000) return score + ply;
  return score;
}

function moveKey(move) {
  return (move.fromRow << 9) | (move.fromCol << 6) | (move.toRow << 3) | move.toCol;
}

function getHistoryIndex(turn, move) {
  const colorOffset = turn === 'w' ? 0 : 4096;
  const fromSq = (move.fromRow << 3) | move.fromCol;
  const toSq = (move.toRow << 3) | move.toCol;
  return colorOffset + (fromSq << 6) + toSq;
}

function createSearchContext(useTT) {
  return {
    tt: useTT ? new Map() : null,
    killers: Array.from({ length: 64 }, () => [null, null]),
    history: new Int32Array(8192),
  };
}

function recordKiller(ctx, ply, move) {
  if (!ctx || ply >= 64 || move.captured || move.promotion) return;
  const key = moveKey(move);
  const slot = ctx.killers[ply];
  if (slot[0] !== key) {
    slot[1] = slot[0];
    slot[0] = key;
  }
}

function recordHistory(ctx, turn, move, depth) {
  if (!ctx || move.captured || move.promotion) return;
  const idx = getHistoryIndex(turn, move);
  ctx.history[idx] = Math.min(250000, ctx.history[idx] + depth * depth * 4);
}

function scoreMoveForOrdering(move, turn, ply, ctx, ttMoveKey) {
  const key = moveKey(move);
  if (ttMoveKey !== null && key === ttMoveKey) {
    return 2000000;
  }
  if (move.captured || move.enPassant) {
    const victim = move.captured || 'p';
    return 1000000 + 10 * PIECE_VALUES[victim] - PIECE_VALUES[move.piece];
  }
  if (move.promotion) {
    return 900000 + PIECE_VALUES[move.promotion];
  }
  if (ctx && ply < 64) {
    const slot = ctx.killers[ply];
    if (slot[0] === key) return 500000;
    if (slot[1] === key) return 400000;
  }
  if (move.castling) {
    return 100000;
  }
  if (ctx) {
    return ctx.history[getHistoryIndex(turn, move)];
  }
  return 0;
}

function orderMoves(moves, turn, ply = 0, ctx = null, ttMoveKey = null) {
  if (moves.length <= 1) return moves;
  const scored = moves.map((move) => ({
    move,
    priority: scoreMoveForOrdering(move, turn, ply, ctx, ttMoveKey),
  }));
  scored.sort((a, b) => b.priority - a.priority);
  return scored.map((item) => item.move);
}

function quiescence(game, alpha, beta, isMaximizing, ply, qPly, options, stats) {
  stats.nodesVisited++;

  if (
    game.halfmoveClock >= 100 ||
    game.isThreefoldRepetition() ||
    game.isInsufficientMaterial()
  ) {
    stats.leafEvaluations++;
    return 0;
  }

  const inCheck = game.isInCheck(game.turn);
  if (inCheck) {
    const evasions = game.generateLegalMoves(game.turn);
    if (evasions.length === 0) {
      stats.leafEvaluations++;
      return isMaximizing ? -MATE_SCORE + ply : MATE_SCORE - ply;
    }
    if (qPly >= MAX_QUIESCENCE_PLY) {
      stats.leafEvaluations++;
      return evaluateBoard(game);
    }

    const moves = options.useMoveOrdering ? orderMoves(evasions, game.turn, ply, null, null) : evasions;
    if (isMaximizing) {
      let best = -Infinity;
      for (let i = 0; i < moves.length; i++) {
        game.makeMove(moves[i], true);
        const val = quiescence(game, alpha, beta, false, ply + 1, qPly + 1, options, stats);
        game.undoMove(true);

        if (val > best) best = val;
        if (options.useAlphaBeta) {
          if (best > alpha) alpha = best;
          if (alpha >= beta) {
            stats.prunedBranches++;
            break;
          }
        }
      }
      return best;
    } else {
      let best = Infinity;
      for (let i = 0; i < moves.length; i++) {
        game.makeMove(moves[i], true);
        const val = quiescence(game, alpha, beta, true, ply + 1, qPly + 1, options, stats);
        game.undoMove(true);

        if (val < best) best = val;
        if (options.useAlphaBeta) {
          if (best < beta) beta = best;
          if (alpha >= beta) {
            stats.prunedBranches++;
            break;
          }
        }
      }
      return best;
    }
  }

  const standPat = evaluateBoard(game);
  stats.leafEvaluations++;

  if (qPly >= MAX_QUIESCENCE_PLY) {
    return standPat;
  }

  if (options.useAlphaBeta) {
    if (isMaximizing) {
      if (standPat >= beta) return standPat;
      if (standPat > alpha) alpha = standPat;
    } else {
      if (standPat <= alpha) return standPat;
      if (standPat < beta) beta = standPat;
    }
  }

  const rawMoves = game.generateLegalMoves(game.turn);
  const tacticalMoves = rawMoves.filter(
    (m) => m.captured || m.enPassant || m.promotion === 'q'
  );
  if (tacticalMoves.length === 0) {
    return standPat;
  }

  const moves = options.useMoveOrdering
    ? orderMoves(tacticalMoves, game.turn, ply, null, null)
    : tacticalMoves;

  if (isMaximizing) {
    let best = standPat;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      // Delta pruning: skip obviously hopeless captures
      if (options.useAlphaBeta && !m.promotion) {
        const gain = PIECE_VALUES[m.captured || 'p'];
        if (standPat + gain + 220 <= alpha) continue;
      }
      game.makeMove(m, true);
      const val = quiescence(game, alpha, beta, false, ply + 1, qPly + 1, options, stats);
      game.undoMove(true);

      if (val > best) best = val;
      if (options.useAlphaBeta) {
        if (best > alpha) alpha = best;
        if (alpha >= beta) {
          stats.prunedBranches++;
          break;
        }
      }
    }
    return best;
  } else {
    let best = standPat;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      if (options.useAlphaBeta && !m.promotion) {
        const gain = PIECE_VALUES[m.captured || 'p'];
        if (standPat - gain - 220 >= beta) continue;
      }
      game.makeMove(m, true);
      const val = quiescence(game, alpha, beta, true, ply + 1, qPly + 1, options, stats);
      game.undoMove(true);

      if (val < best) best = val;
      if (options.useAlphaBeta) {
        if (best < beta) beta = best;
        if (alpha >= beta) {
          stats.prunedBranches++;
          break;
        }
      }
    }
    return best;
  }
}

function createTreeTracker(treeOptions = {}) {
  return {
    nextId: 0,
    nodeCount: 0,
    maxNodes: treeOptions.maxNodes ?? 420,
    maxDepth: treeOptions.maxDepth ?? 4,
    maxRootChildren: treeOptions.maxRootChildren ?? 12,
    maxChildren: treeOptions.maxChildren ?? 6,
    maxPrunedPreview: treeOptions.maxPrunedPreview ?? 3,
    truncated: false,
  };
}

function allocTreeNode(tree, {
  ply,
  role,
  turn,
  san,
  uci = null,
  fromRow = null,
  fromCol = null,
  toRow = null,
  toCol = null,
  fen = null,
  score = null,
  alphaIn = -Infinity,
  betaIn = Infinity,
  alphaOut = alphaIn,
  betaOut = betaIn,
  status = 'exact',
  isBest = false,
  nodes = 0,
  pruned = 0,
  quiescence = false,
  ttFlag = null,
} = {}) {
  const id = `n${tree.nextId++}`;
  tree.nodeCount++;
  return {
    id,
    ply,
    role,
    turn,
    san,
    uci,
    fromRow,
    fromCol,
    toRow,
    toCol,
    fen,
    score,
    alphaIn,
    betaIn,
    alphaOut,
    betaOut,
    status,
    isBest,
    isPV: false,
    nodes,
    pruned,
    quiescence,
    ttFlag,
    omittedChildren: 0,
    omittedPruned: 0,
    children: [],
  };
}

function markPrincipalVariation(rootNode) {
  if (!rootNode) return;
  let curr = rootNode;
  while (curr) {
    curr.isPV = true;
    if (!curr.children || curr.children.length === 0) break;
    const bestChild = curr.children.find((c) => c.isBest && c.status !== 'pruned');
    if (!bestChild) break;
    curr = bestChild;
  }
}

function minimaxNode(game, depth, alpha, beta, isMaximizing, ply, options, stats, ctx, tree = null, treeNode = null) {
  stats.nodesVisited++;
  if (treeNode) {
    treeNode.alphaIn = alpha;
    treeNode.betaIn = beta;
  }

  if (
    game.halfmoveClock >= 100 ||
    game.isThreefoldRepetition() ||
    game.isInsufficientMaterial()
  ) {
    stats.leafEvaluations++;
    if (treeNode) {
      treeNode.role = 'LEAF';
      treeNode.status = 'terminal';
      treeNode.score = 0;
      treeNode.alphaOut = alpha;
      treeNode.betaOut = beta;
    }
    return 0;
  }

  const posKey = getPositionKeyFast(game);
  const isNearRepetition = (game.positionCounts.get(posKey) || 0) >= 2;
  const origAlpha = alpha;
  const origBeta = beta;
  let ttMoveKey = null;

  if (options.useAlphaBeta && ctx?.tt && !isNearRepetition) {
    const entry = ctx.tt.get(posKey);
    if (entry) {
      ttMoveKey = entry.bestMoveKey;
      if (entry.depth >= depth) {
        const ttScore = fromTTScore(entry.value, ply);
        if (entry.flag === TT_EXACT) {
          if (treeNode) {
            treeNode.status = 'tt';
            treeNode.ttFlag = 'EXACT';
            treeNode.score = ttScore;
            treeNode.alphaOut = alpha;
            treeNode.betaOut = beta;
          }
          return ttScore;
        }
        if (entry.flag === TT_LOWER && ttScore > alpha) {
          alpha = ttScore;
        } else if (entry.flag === TT_UPPER && ttScore < beta) {
          beta = ttScore;
        }
        if (alpha >= beta) {
          stats.prunedBranches++;
          if (treeNode) {
            treeNode.status = 'tt';
            treeNode.ttFlag = entry.flag === TT_LOWER ? 'LOWER_CUT' : 'UPPER_CUT';
            treeNode.score = ttScore;
            treeNode.alphaOut = alpha;
            treeNode.betaOut = beta;
          }
          return ttScore;
        }
      }
    }
  }

  const legalMoves = game.generateLegalMoves(game.turn);
  if (legalMoves.length === 0) {
    stats.leafEvaluations++;
    const terminalScore = game.isInCheck(game.turn)
      ? (isMaximizing ? -MATE_SCORE + ply : MATE_SCORE - ply)
      : 0;
    if (treeNode) {
      treeNode.role = 'LEAF';
      treeNode.status = 'terminal';
      treeNode.score = terminalScore;
      treeNode.alphaOut = alpha;
      treeNode.betaOut = beta;
    }
    return terminalScore;
  }

  if (depth === 0) {
    if (options.useQuiescence) {
      const qScore = quiescence(game, alpha, beta, isMaximizing, ply, 0, options, stats);
      if (treeNode) {
        treeNode.role = 'LEAF';
        treeNode.status = 'leaf';
        treeNode.quiescence = true;
        treeNode.score = qScore;
        treeNode.alphaOut = alpha;
        treeNode.betaOut = beta;
      }
      return qScore;
    }
    stats.leafEvaluations++;
    const leafScore = evaluateBoard(game);
    if (treeNode) {
      treeNode.role = 'LEAF';
      treeNode.status = 'leaf';
      treeNode.score = leafScore;
      treeNode.alphaOut = alpha;
      treeNode.betaOut = beta;
    }
    return leafScore;
  }

  const moves = options.useMoveOrdering
    ? orderMoves(legalMoves, game.turn, ply, ctx, ttMoveKey)
    : legalMoves;

  let bestMoveObj = moves[0];
  let best = isMaximizing ? -Infinity : Infinity;
  const canExpandChildren = Boolean(tree && treeNode && ply < tree.maxDepth);
  const childLimit = tree ? tree.maxChildren : 0;
  let searchedCount = 0;
  let attachedSearchedCount = 0;
  let bestChildNode = null;
  let cutoffOccurred = false;

  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    searchedCount++;
    const childNodesBefore = stats.nodesVisited;
    const childPrunedBefore = stats.prunedBranches;

    let childNode = null;
    if (canExpandChildren && attachedSearchedCount < childLimit) {
      if (tree.nodeCount < tree.maxNodes) {
        childNode = allocTreeNode(tree, {
          ply: ply + 1,
          role: !isMaximizing ? 'MAX' : 'MIN',
          turn: game.turn === 'w' ? 'b' : 'w',
          san: game.formatMoveSan(m, legalMoves),
          uci: game.moveToUci(m),
          fromRow: m.fromRow,
          fromCol: m.fromCol,
          toRow: m.toRow,
          toCol: m.toCol,
          alphaIn: alpha,
          betaIn: beta,
          status: 'exact',
        });
        treeNode.children.push(childNode);
        attachedSearchedCount++;
      } else {
        tree.truncated = true;
      }
    }

    game.makeMove(m, true);
    if (childNode) {
      childNode.fen = game.toFen();
    }
    const val = minimaxNode(
      game,
      depth - 1,
      alpha,
      beta,
      !isMaximizing,
      ply + 1,
      options,
      stats,
      ctx,
      childNode ? tree : null,
      childNode
    );
    game.undoMove(true);

    if (childNode) {
      childNode.score = val;
      childNode.nodes = stats.nodesVisited - childNodesBefore;
      childNode.pruned = stats.prunedBranches - childPrunedBefore;
    }

    const improved = isMaximizing ? val > best : val < best;
    if (improved) {
      best = val;
      bestMoveObj = m;
      if (childNode) {
        bestChildNode = childNode;
      } else if (canExpandChildren) {
        // Ensure the best move is represented in the tree even if move ordering wasn't used
        bestChildNode = allocTreeNode(tree, {
          ply: ply + 1,
          role: depth - 1 === 0 ? 'LEAF' : (!isMaximizing ? 'MAX' : 'MIN'),
          turn: game.turn === 'w' ? 'b' : 'w',
          san: game.formatMoveSan(m, legalMoves),
          uci: game.moveToUci(m),
          fromRow: m.fromRow,
          fromCol: m.fromCol,
          toRow: m.toRow,
          toCol: m.toCol,
          score: val,
          alphaIn: alpha,
          betaIn: beta,
          alphaOut: alpha,
          betaOut: beta,
          status: depth - 1 === 0 ? 'leaf' : 'exact',
          nodes: stats.nodesVisited - childNodesBefore,
          pruned: stats.prunedBranches - childPrunedBefore,
        });
        game.makeMove(m, true);
        bestChildNode.fen = game.toFen();
        game.undoMove(true);
        treeNode.children.push(bestChildNode);
        attachedSearchedCount++;
      }
    } else if (i === 0 && childNode) {
      bestChildNode = childNode;
    }

    if (options.useAlphaBeta) {
      if (isMaximizing) {
        if (best > alpha) alpha = best;
      } else {
        if (best < beta) beta = best;
      }

      if (alpha >= beta) {
        stats.prunedBranches++;
        recordKiller(ctx, ply, m);
        recordHistory(ctx, game.turn, m, depth);
        cutoffOccurred = true;
        if (childNode) {
          childNode.status = 'cutoff';
        }

        if (treeNode && tree) {
          let prunedPreviewCount = 0;
          for (let j = i + 1; j < moves.length; j++) {
            if (prunedPreviewCount < tree.maxPrunedPreview && tree.nodeCount < tree.maxNodes) {
              const pm = moves[j];
              const prunedNode = allocTreeNode(tree, {
                ply: ply + 1,
                role: 'PRUNED',
                turn: game.turn === 'w' ? 'b' : 'w',
                san: game.formatMoveSan(pm, legalMoves),
                uci: game.moveToUci(pm),
                fromRow: pm.fromRow,
                fromCol: pm.fromCol,
                toRow: pm.toRow,
                toCol: pm.toCol,
                score: null,
                alphaIn: alpha,
                betaIn: beta,
                status: 'pruned',
              });
              treeNode.children.push(prunedNode);
              prunedPreviewCount++;
            } else {
              treeNode.omittedPruned++;
            }
          }
        }
        break;
      }
    }
  }

  if (treeNode) {
    treeNode.score = best;
    treeNode.alphaOut = alpha;
    treeNode.betaOut = beta;
    if (cutoffOccurred && treeNode.status === 'exact') {
      // Keep parent status 'exact' unless it itself was a cutoff for its parent
    }
    if (bestChildNode) {
      bestChildNode.isBest = true;
    }
    treeNode.omittedChildren = Math.max(0, searchedCount - attachedSearchedCount);
  }

  if (options.useAlphaBeta && ctx?.tt && !isNearRepetition && ctx.tt.size < MAX_TT_ENTRIES) {
    let flag = TT_EXACT;
    if (best <= origAlpha) flag = TT_UPPER;
    else if (best >= origBeta) flag = TT_LOWER;

    ctx.tt.set(posKey, {
      depth,
      value: toTTScore(best, ply),
      flag,
      bestMoveKey: bestMoveObj ? moveKey(bestMoveObj) : null,
    });
  }

  return best;
}

function searchRootMoves(game, rawMoves, moves, depth, topK, options, stats, ctx, tree = null) {
  const isMaximizing = game.turn === 'w';
  let alpha = -Infinity;
  let beta = Infinity;
  let bestMove = moves[0];
  let bestScore = isMaximizing ? -Infinity : Infinity;
  const topExactScores = [];
  const rootCandidates = [];

  const rootTreeNode = tree
    ? allocTreeNode(tree, {
        ply: 0,
        role: isMaximizing ? 'MAX' : 'MIN',
        turn: game.turn,
        san: 'Thế cờ hiện tại',
        uci: null,
        fen: game.toFen(),
        alphaIn: alpha,
        betaIn: beta,
        status: 'root',
      })
    : null;

  let bestChildNode = null;
  let attachedRootCount = 0;

  for (let i = 0; i < moves.length; i++) {
    const move = moves[i];
    const san = game.formatMoveSan(move, rawMoves);
    const uci = game.moveToUci(move);

    const nodesBefore = stats.nodesVisited;
    const prunedBefore = stats.prunedBranches;
    const rootAlpha = alpha;
    const rootBeta = beta;

    let childNode = null;
    if (rootTreeNode && tree && attachedRootCount < tree.maxRootChildren) {
      if (tree.nodeCount < tree.maxNodes) {
        childNode = allocTreeNode(tree, {
          ply: 1,
          role: depth <= 1 ? 'LEAF' : (!isMaximizing ? 'MAX' : 'MIN'),
          turn: game.turn === 'w' ? 'b' : 'w',
          san,
          uci,
          fromRow: move.fromRow,
          fromCol: move.fromCol,
          toRow: move.toRow,
          toCol: move.toCol,
          alphaIn: rootAlpha,
          betaIn: rootBeta,
          status: 'exact',
        });
        rootTreeNode.children.push(childNode);
        attachedRootCount++;
      } else {
        tree.truncated = true;
      }
    }

    game.makeMove(move, true);
    if (childNode) {
      childNode.fen = game.toFen();
    }
    const score = minimaxNode(
      game,
      Math.max(0, depth - 1),
      rootAlpha,
      rootBeta,
      !isMaximizing,
      1,
      options,
      stats,
      ctx,
      childNode ? tree : null,
      childNode
    );
    game.undoMove(true);

    const subNodes = stats.nodesVisited - nodesBefore;
    const subPruned = stats.prunedBranches - prunedBefore;
    const exact = !options.useAlphaBeta || (isMaximizing ? score > rootAlpha : score < rootBeta);

    if (childNode) {
      childNode.score = score;
      childNode.nodes = subNodes;
      childNode.pruned = subPruned;
      if (!exact && childNode.status === 'exact') {
        childNode.status = isMaximizing ? 'fail-low' : 'fail-high';
      }
    }

    rootCandidates.push({
      move,
      san,
      uci,
      score,
      exact,
      nodes: subNodes,
      pruned: subPruned,
    });

    const improved = isMaximizing ? score > bestScore : score < bestScore;
    if (improved) {
      bestScore = score;
      bestMove = move;
      if (childNode) {
        bestChildNode = childNode;
      } else if (rootTreeNode && tree) {
        bestChildNode = allocTreeNode(tree, {
          ply: 1,
          role: depth <= 1 ? 'LEAF' : (!isMaximizing ? 'MAX' : 'MIN'),
          turn: game.turn === 'w' ? 'b' : 'w',
          san,
          uci,
          fromRow: move.fromRow,
          fromCol: move.fromCol,
          toRow: move.toRow,
          toCol: move.toCol,
          score,
          alphaIn: rootAlpha,
          betaIn: rootBeta,
          alphaOut: rootAlpha,
          betaOut: rootBeta,
          status: depth <= 1 ? 'leaf' : 'exact',
          nodes: subNodes,
          pruned: subPruned,
        });
        game.makeMove(move, true);
        bestChildNode.fen = game.toFen();
        game.undoMove(true);
        rootTreeNode.children.push(bestChildNode);
        attachedRootCount++;
      }
    } else if (i === 0 && childNode) {
      bestChildNode = childNode;
    }

    if (options.useAlphaBeta && exact) {
      topExactScores.push(score);
      topExactScores.sort((a, b) => (isMaximizing ? b - a : a - b));
      if (topExactScores.length > topK) {
        topExactScores.length = topK;
      }
      if (topExactScores.length === topK) {
        if (isMaximizing) {
          alpha = topExactScores[topK - 1];
        } else {
          beta = topExactScores[topK - 1];
        }
      }
    }
  }

  if (rootTreeNode) {
    rootTreeNode.score = bestScore;
    rootTreeNode.alphaOut = alpha;
    rootTreeNode.betaOut = beta;
    rootTreeNode.nodes = stats.nodesVisited;
    rootTreeNode.pruned = stats.prunedBranches;
    rootTreeNode.omittedChildren = Math.max(0, moves.length - attachedRootCount);
    if (bestChildNode) {
      bestChildNode.isBest = true;
    }
    markPrincipalVariation(rootTreeNode);
  }

  rootCandidates.sort((a, b) => {
    const diff = isMaximizing ? b.score - a.score : a.score - b.score;
    if (diff !== 0) return diff;
    return (b.exact ? 1 : 0) - (a.exact ? 1 : 0);
  });
  rootCandidates.forEach((c, idx) => {
    c.rank = idx + 1;
  });

  return { bestMove, bestScore, rootCandidates, rootTreeNode };
}

/**
 * Finds the best legal move for the current turn using Minimax
 * (with optional Alpha-Beta pruning, Transposition Table, Iterative Deepening, and Quiescence Search).
 */
export function findBestMove(game, {
  depth = 3,
  useAlphaBeta = true,
  useMoveOrdering = true,
  useQuiescence = false,
  useTT = true,
  topK = 1,
  captureTree = false,
  treeOptions = {},
} = {}) {
  const startTime = performance.now();
  const rawMoves = game.generateLegalMoves(game.turn);

  if (rawMoves.length === 0) {
    const terminalScore = evaluateBoard(game);
    const tree = captureTree ? createTreeTracker(treeOptions) : null;
    const rootTreeNode = tree
      ? allocTreeNode(tree, {
          ply: 0,
          role: 'LEAF',
          turn: game.turn,
          san: 'Thế cờ kết thúc',
          fen: game.toFen(),
          score: terminalScore,
          status: 'terminal',
          nodes: 1,
        })
      : null;
    if (rootTreeNode) {
      rootTreeNode.isPV = true;
    }

    return {
      bestMove: null,
      bestScore: terminalScore,
      turn: game.turn,
      depth,
      useAlphaBeta,
      useMoveOrdering,
      useQuiescence,
      nodesVisited: 1,
      leafEvaluations: 1,
      prunedBranches: 0,
      elapsedMs: 0,
      rootCandidates: [],
      searchTree: rootTreeNode
        ? {
            root: rootTreeNode,
            capturedNodes: tree.nodeCount,
            truncated: false,
            depth,
            useAlphaBeta,
          }
        : null,
    };
  }

  const options = { useAlphaBeta, useMoveOrdering, useQuiescence };
  const useEngineEnhancements = useAlphaBeta && useTT;
  const ctx = createSearchContext(useEngineEnhancements);
  const stats = {
    nodesVisited: 1, // root node
    leafEvaluations: 0,
    prunedBranches: 0,
  };

  let orderedMoves = useMoveOrdering ? orderMoves(rawMoves, game.turn, 0, ctx, null) : rawMoves;
  let searchOut;

  if (useEngineEnhancements && useMoveOrdering && depth >= 2) {
    // Iterative deepening: shallow passes populate TT, killer & history tables for strong move ordering
    for (let d = 1; d < depth; d++) {
      const iterOut = searchRootMoves(game, rawMoves, orderedMoves, d, topK, options, stats, ctx, null);
      orderedMoves = iterOut.rootCandidates.map((c) => c.move);
      stats.nodesVisited++;
    }
  }

  const tree = captureTree
    ? createTreeTracker({
        maxDepth: Math.min(depth, treeOptions.maxDepth ?? 4),
        ...treeOptions,
      })
    : null;

  searchOut = searchRootMoves(game, rawMoves, orderedMoves, depth, topK, options, stats, ctx, tree);
  const elapsedMs = Math.round((performance.now() - startTime) * 100) / 100;

  return {
    bestMove: searchOut.bestMove,
    bestScore: searchOut.bestScore,
    turn: game.turn,
    depth,
    useAlphaBeta,
    useMoveOrdering,
    useQuiescence,
    nodesVisited: stats.nodesVisited,
    leafEvaluations: stats.leafEvaluations,
    prunedBranches: stats.prunedBranches,
    elapsedMs,
    rootCandidates: searchOut.rootCandidates,
    searchTree: tree && searchOut.rootTreeNode
      ? {
          root: searchOut.rootTreeNode,
          capturedNodes: tree.nodeCount,
          truncated: tree.truncated,
          depth,
          useAlphaBeta,
        }
      : null,
  };
}

/**
 * Evaluates every legal move of a single selected piece using Minimax
 * (with optional Alpha-Beta pruning, TT, and Quiescence Search).
 * Each root move is evaluated with a full (-Infinity, +Infinity) window so that
 * all moves receive accurate, comparable scores rather than fail-low bounds.
 */
export function evaluatePieceMoves(game, fromRow, fromCol, {
  depth = 3,
  useAlphaBeta = true,
  useMoveOrdering = true,
  useQuiescence = false,
  useTT = true,
  captureTree = false,
  treeOptions = {},
} = {}) {
  const startTime = performance.now();
  const isMaximizing = game.turn === 'w';
  const rawMoves = game.generateLegalMoves(game.turn);
  const pieceMoves = rawMoves.filter((m) => m.fromRow === fromRow && m.fromCol === fromCol);

  if (pieceMoves.length === 0) {
    return {
      fromRow,
      fromCol,
      turn: game.turn,
      depth,
      useAlphaBeta,
      useMoveOrdering,
      useQuiescence,
      nodesVisited: 1,
      leafEvaluations: 0,
      prunedBranches: 0,
      elapsedMs: 0,
      candidates: [],
      searchTree: null,
    };
  }

  const options = { useAlphaBeta, useMoveOrdering, useQuiescence };
  const ctx = createSearchContext(useAlphaBeta && useTT);
  const moves = useMoveOrdering ? orderMoves(pieceMoves, game.turn, 0, ctx, null) : pieceMoves;
  const stats = {
    nodesVisited: 1, // root node
    leafEvaluations: 0,
    prunedBranches: 0,
  };

  const tree = captureTree
    ? createTreeTracker({
        maxDepth: Math.min(depth, treeOptions.maxDepth ?? 4),
        ...treeOptions,
      })
    : null;
  const rootTreeNode = tree
    ? allocTreeNode(tree, {
        ply: 0,
        role: isMaximizing ? 'MAX' : 'MIN',
        turn: game.turn,
        san: 'Quân đang chọn',
        fen: game.toFen(),
        alphaIn: -Infinity,
        betaIn: Infinity,
        status: 'root',
      })
    : null;

  const candidates = [];
  let bestScore = isMaximizing ? -Infinity : Infinity;
  let bestChildNode = null;

  for (let i = 0; i < moves.length; i++) {
    const move = moves[i];
    const san = game.formatMoveSan(move, rawMoves);
    const uci = game.moveToUci(move);

    const nodesBefore = stats.nodesVisited;
    const prunedBefore = stats.prunedBranches;

    let childNode = null;
    if (rootTreeNode && tree && i < tree.maxRootChildren && tree.nodeCount < tree.maxNodes) {
      childNode = allocTreeNode(tree, {
        ply: 1,
        role: depth <= 1 ? 'LEAF' : (!isMaximizing ? 'MAX' : 'MIN'),
        turn: game.turn === 'w' ? 'b' : 'w',
        san,
        uci,
        fromRow: move.fromRow,
        fromCol: move.fromCol,
        toRow: move.toRow,
        toCol: move.toCol,
        alphaIn: -Infinity,
        betaIn: Infinity,
        status: 'exact',
      });
      rootTreeNode.children.push(childNode);
    }

    game.makeMove(move, true);
    if (childNode) {
      childNode.fen = game.toFen();
    }
    const score = minimaxNode(
      game,
      Math.max(0, depth - 1),
      -Infinity,
      Infinity,
      !isMaximizing,
      1,
      options,
      stats,
      ctx,
      childNode ? tree : null,
      childNode
    );
    game.undoMove(true);

    const subNodes = stats.nodesVisited - nodesBefore;
    const subPruned = stats.prunedBranches - prunedBefore;

    if (childNode) {
      childNode.score = score;
      childNode.nodes = subNodes;
      childNode.pruned = subPruned;
    }

    const improved = isMaximizing ? score > bestScore : score < bestScore;
    if (improved) {
      bestScore = score;
      if (childNode) {
        bestChildNode = childNode;
      }
    } else if (i === 0 && childNode) {
      bestChildNode = childNode;
    }

    candidates.push({
      move,
      san,
      uci,
      score,
      nodes: subNodes,
      pruned: subPruned,
    });
  }

  if (rootTreeNode) {
    rootTreeNode.score = bestScore;
    rootTreeNode.nodes = stats.nodesVisited;
    rootTreeNode.pruned = stats.prunedBranches;
    rootTreeNode.omittedChildren = Math.max(0, moves.length - rootTreeNode.children.length);
    if (bestChildNode) {
      bestChildNode.isBest = true;
    }
    markPrincipalVariation(rootTreeNode);
  }

  candidates.sort((a, b) => (isMaximizing ? b.score - a.score : a.score - b.score));
  candidates.forEach((c, index) => {
    c.rank = index + 1;
  });

  const elapsedMs = Math.round((performance.now() - startTime) * 100) / 100;

  return {
    fromRow,
    fromCol,
    turn: game.turn,
    depth,
    useAlphaBeta,
    useMoveOrdering,
    useQuiescence,
    nodesVisited: stats.nodesVisited,
    leafEvaluations: stats.leafEvaluations,
    prunedBranches: stats.prunedBranches,
    elapsedMs,
    candidates,
    searchTree: tree && rootTreeNode
      ? {
          root: rootTreeNode,
          capturedNodes: tree.nodeCount,
          truncated: tree.truncated,
          depth,
          useAlphaBeta,
        }
      : null,
  };
}
