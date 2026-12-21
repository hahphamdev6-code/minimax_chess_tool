import { ChessEngine } from './chess-engine.js';
import { findBestMove, evaluatePieceMoves } from './minimax.js';

self.onmessage = (event) => {
  const {
    id,
    type = 'bot_move',
    fen,
    positionEntries,
    depth,
    useAlphaBeta,
    useMoveOrdering,
    useQuiescence = false,
    useTT = true,
    fromRow,
    fromCol,
    topK = 1,
    captureTree = false,
    treeOptions = {},
  } = event.data;

  try {
    const game = new ChessEngine(fen);
    if (Array.isArray(positionEntries)) {
      game.positionCounts = new Map(positionEntries);
    }

    const result =
      type === 'piece_hints'
        ? evaluatePieceMoves(game, fromRow, fromCol, {
            depth,
            useAlphaBeta,
            useMoveOrdering,
            useQuiescence,
            useTT,
            captureTree,
            treeOptions,
          })
        : findBestMove(game, {
            depth,
            useAlphaBeta,
            useMoveOrdering,
            useQuiescence,
            useTT,
            topK: type === 'board_hints' ? Math.max(5, topK) : topK,
            captureTree,
            treeOptions,
          });

    self.postMessage({ id, type, ok: true, result });
  } catch (error) {
    self.postMessage({
      id,
      type,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
