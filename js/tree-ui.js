import { MATE_SCORE } from './minimax.js';
import { createPieceSvg } from './pieces-svg.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const NODE_W = 148;
const NODE_H = 72;
const SUMMARY_W = 112;
const SUMMARY_H = 34;
const H_GAP = 18;
const V_GAP = 56;
const PADDING = 32;

function parseFenBoard(fen) {
  const board = Array.from({ length: 8 }, () => Array(8).fill(null));
  if (!fen) return board;
  const placement = fen.split(' ')[0];
  const rows = placement.split('/');
  for (let r = 0; r < 8 && r < rows.length; r++) {
    let c = 0;
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '8') {
        c += parseInt(ch, 10);
      } else if (c < 8) {
        const isWhite = ch === ch.toUpperCase();
        board[r][c] = {
          color: isWhite ? 'w' : 'b',
          type: ch.toLowerCase(),
        };
        c++;
      }
    }
  }
  return board;
}

function formatScoreText(score) {
  if (score === null || score === undefined) return 'Bị cắt tỉa';
  if (Math.abs(score) >= MATE_SCORE - 1000) {
    const pliesToMate = MATE_SCORE - Math.abs(score);
    const movesToMate = Math.max(1, Math.ceil(pliesToMate / 2));
    return `${score > 0 ? '+' : '-'}M${Math.max(1, movesToMate)}`;
  }
  const pawns = score / 100;
  const norm = Math.abs(pawns) < 0.005 ? 0 : pawns;
  return (norm >= 0 ? '+' : '') + norm.toFixed(2);
}

function formatBound(val) {
  if (val === Infinity) return '+∞';
  if (val === -Infinity) return '-∞';
  if (val === null || val === undefined) return '—';
  return formatScoreText(val);
}

function createSvgEl(tag, attrs = {}, textContent = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  if (textContent !== null) {
    el.textContent = textContent;
  }
  return el;
}

function getStatusBadgeLabel(node) {
  if (node.status === 'root') return node.role;
  if (node.status === 'pruned') return 'CẮT TỈA';
  if (node.status === 'cutoff') return 'CUTOFF';
  if (node.status === 'tt') return `TT·${node.ttFlag === 'EXACT' ? 'EX' : 'CUT'}`;
  if (node.status === 'terminal') return 'KẾT THÚC';
  if (node.status === 'leaf') return node.quiescence ? 'Q-LÁ' : 'LÁ';
  return node.role;
}

function describeNodeVietnamese(node) {
  if (node.status === 'root') {
    return node.role === 'MAX'
      ? 'Nút gốc (MAX — Trắng đi): chọn nhánh có điểm đánh giá cao nhất.'
      : 'Nút gốc (MIN — Đen đi): chọn nhánh có điểm đánh giá thấp nhất (có lợi cho Đen).';
  }
  if (node.status === 'pruned') {
    return 'Nhánh bị cắt tỉa Alpha-Beta: không cần duyệt vì nút anh em trước đó đã chứng minh α ≥ β (đối thủ sẽ không chọn nhánh này).';
  }
  if (node.status === 'cutoff') {
    return 'Gây cắt tỉa (α ≥ β): giá trị nhánh này vượt ngưỡng cửa sổ tìm kiếm, nên các nước đi tiếp theo cùng tầng bị bỏ qua.';
  }
  if (node.status === 'tt') {
    return 'Trúng Bảng băm (Transposition Table): thế cờ này đã được tính trước đó, tái sử dụng kết quả ngay lập tức.';
  }
  if (node.status === 'terminal') {
    if (node.score === 0) return 'Thế cờ hòa (hết nước đi / lặp lại 3 lần / không đủ quân).';
    return 'Thế cờ chiếu hết (Checkmate)!';
  }
  if (node.status === 'leaf') {
    return node.quiescence
      ? 'Nút lá có Tìm kiếm tĩnh (Quiescence): tiếp tục duyệt các nước ăn quân/chiếu để tránh sai lầm chân trời.'
      : 'Nút lá ở độ sâu tối đa: chấm điểm trực tiếp bằng hàm lượng giá (chất quân + PST + cấu trúc).';
  }
  const roleDesc =
    node.role === 'MAX'
      ? 'Tầng MAX (lượt Trắng): lấy giá trị lớn nhất từ các nhánh con.'
      : 'Tầng MIN (lượt Đen): lấy giá trị nhỏ nhất từ các nhánh con.';
  return node.isPV
    ? `${roleDesc} Thuộc đường đi tối ưu (Principal Variation).`
    : roleDesc;
}

export class TreeVisualizer {
  constructor({
    canvasWrapEl,
    svgEl,
    summaryEl,
    zoomLabelEl,
    inspectorEl,
    onPreviewMove,
  }) {
    this.canvasWrapEl = canvasWrapEl;
    this.svgEl = svgEl;
    this.summaryEl = summaryEl;
    this.zoomLabelEl = zoomLabelEl;
    this.inspectorEl = inspectorEl;
    this.onPreviewMove = onPreviewMove;

    this.treeData = null;
    this.sourceTitle = '';
    this.flipped = false;
    this.expandedIds = new Set();
    this.selectedNodeId = null;
    this.nodeIndex = new Map();
    this.parentIndex = new Map();

    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.contentBounds = { width: 800, height: 400 };

    this.panState = null;
    this._bindInteractions();
  }

  _bindInteractions() {
    this.canvasWrapEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('.tree-toggle-btn')) return;

      this.panState = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        origTx: this.tx,
        origTy: this.ty,
        moved: false,
      };
      this.canvasWrapEl.classList.add('is-panning');
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.panState || e.pointerId !== this.panState.pointerId) return;
      const dx = e.clientX - this.panState.startX;
      const dy = e.clientY - this.panState.startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        this.panState.moved = true;
      }
      if (this.panState.moved) {
        this.tx = this.panState.origTx + dx;
        this.ty = this.panState.origTy + dy;
        this._applyTransform();
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (!this.panState || e.pointerId !== this.panState.pointerId) return;
      const wasMoved = this.panState.moved;
      this.panState = null;
      this.canvasWrapEl.classList.remove('is-panning');

      if (!wasMoved) {
        const nodeGroup = e.target.closest('[data-node-id]');
        if (nodeGroup) {
          const nodeId = nodeGroup.getAttribute('data-node-id');
          this.selectNode(nodeId);
        }
      }
    });

    this.canvasWrapEl.addEventListener(
      'wheel',
      (e) => {
        if (!this.treeData) return;
        e.preventDefault();
        const rect = this.canvasWrapEl.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        this.zoomAt(factor, mx, my);
      },
      { passive: false }
    );
  }

  setFlipped(flipped) {
    this.flipped = flipped;
    this._renderInspector();
  }

  setTree(searchTree, title = '') {
    this.treeData = searchTree;
    this.sourceTitle = title;
    this.nodeIndex.clear();
    this.parentIndex.clear();
    this.expandedIds.clear();

    if (!searchTree || !searchTree.root) {
      this.selectedNodeId = null;
      this.render();
      return;
    }

    const indexWalk = (node, parent) => {
      this.nodeIndex.set(node.id, node);
      if (parent) this.parentIndex.set(node.id, parent);
      if (Array.isArray(node.children)) {
        for (const child of node.children) {
          indexWalk(child, node);
        }
      }
    };
    indexWalk(searchTree.root, null);

    this.expandPrincipalVariation({ renderNow: false });
    this.selectedNodeId = this._findDefaultSelectedId(searchTree.root);
    this.render();
    this.fitToView();
  }

  _findDefaultSelectedId(root) {
    if (!root) return null;
    if (root.children && root.children.length > 0) {
      const pvChild = root.children.find((c) => c.isPV);
      if (pvChild) return pvChild.id;
      return root.children[0].id;
    }
    return root.id;
  }

  expandPrincipalVariation({ renderNow = true } = {}) {
    if (!this.treeData?.root) return;
    this.expandedIds.clear();

    const walk = (node) => {
      if (!node || !node.children || node.children.length === 0) return;
      if (node.ply === 0 || node.isPV) {
        this.expandedIds.add(node.id);
        for (const child of node.children) {
          if (child.isPV) {
            walk(child);
          }
        }
      }
    };
    walk(this.treeData.root);

    if (renderNow) {
      this.render();
      this.fitToView();
    }
  }

  expandAll() {
    if (!this.treeData?.root) return;
    this.expandedIds.clear();
    for (const node of this.nodeIndex.values()) {
      if (node.children && node.children.length > 0) {
        this.expandedIds.add(node.id);
      }
    }
    this.render();
    this.fitToView();
  }

  collapseToRoot() {
    if (!this.treeData?.root) return;
    this.expandedIds.clear();
    this.expandedIds.add(this.treeData.root.id);
    this.selectedNodeId = this.treeData.root.id;
    this.render();
    this.fitToView();
  }

  toggleNodeExpand(nodeId) {
    if (this.expandedIds.has(nodeId)) {
      this.expandedIds.delete(nodeId);
    } else {
      this.expandedIds.add(nodeId);
    }
    this.render();
  }

  selectNode(nodeId) {
    if (!this.nodeIndex.has(nodeId)) return;
    this.selectedNodeId = nodeId;
    this._updateSelectionHighlight();
    this._renderInspector();

    const node = this.nodeIndex.get(nodeId);
    if (this.onPreviewMove) {
      if (node && node.ply === 1 && node.fromRow !== null) {
        this.onPreviewMove({
          fromRow: node.fromRow,
          fromCol: node.fromCol,
          toRow: node.toRow,
          toCol: node.toCol,
          rootFen: this.treeData?.root?.fen || null,
        });
      } else {
        this.onPreviewMove(null);
      }
    }
  }

  zoomAt(factor, cx = null, cy = null) {
    const rect = this.canvasWrapEl.getBoundingClientRect();
    const anchorX = cx !== null ? cx : rect.width / 2;
    const anchorY = cy !== null ? cy : rect.height / 2;

    const nextScale = Math.max(0.22, Math.min(2.4, this.scale * factor));
    const ratio = nextScale / this.scale;
    this.tx = anchorX - (anchorX - this.tx) * ratio;
    this.ty = anchorY - (anchorY - this.ty) * ratio;
    this.scale = nextScale;
    this._applyTransform();
  }

  resetZoom() {
    const rect = this.canvasWrapEl.getBoundingClientRect();
    this.scale = 1;
    this.tx = Math.max(16, (rect.width - this.contentBounds.width) / 2);
    this.ty = 20;
    this._applyTransform();
  }

  fitToView() {
    if (!this.treeData?.root) return;
    const rect = this.canvasWrapEl.getBoundingClientRect();
    const w = Math.max(320, rect.width || 800);
    const h = Math.max(260, rect.height || 440);
    const bw = Math.max(1, this.contentBounds.width);
    const bh = Math.max(1, this.contentBounds.height);

    const fitScale = Math.min((w - 24) / bw, (h - 24) / bh, 1.05);
    this.scale = Math.max(0.24, fitScale);
    this.tx = (w - bw * this.scale) / 2;
    this.ty = Math.max(16, (h - bh * this.scale) / 2);
    this._applyTransform();
  }

  _applyTransform() {
    const viewport = this.svgEl.querySelector('#tree-viewport');
    if (viewport) {
      viewport.setAttribute('transform', `translate(${this.tx.toFixed(1)}, ${this.ty.toFixed(1)}) scale(${this.scale.toFixed(3)})`);
    }
    if (this.zoomLabelEl) {
      this.zoomLabelEl.textContent = `${Math.round(this.scale * 100)}%`;
    }
  }

  _buildVisibleSubtree(node) {
    const isExpanded = this.expandedIds.has(node.id);
    const visibleChildren = [];

    if (isExpanded && Array.isArray(node.children) && node.children.length > 0) {
      for (const child of node.children) {
        visibleChildren.push(this._buildVisibleSubtree(child));
      }
      if (node.omittedChildren > 0) {
        visibleChildren.push({
          isSummary: true,
          summaryType: 'omitted',
          id: `${node.id}-omit`,
          label: `+${node.omittedChildren} nhánh khác`,
          width: SUMMARY_W,
          height: SUMMARY_H,
          children: [],
        });
      }
      if (node.omittedPruned > 0) {
        visibleChildren.push({
          isSummary: true,
          summaryType: 'pruned',
          id: `${node.id}-prune-omit`,
          label: `+${node.omittedPruned} cắt tỉa`,
          width: SUMMARY_W,
          height: SUMMARY_H,
          children: [],
        });
      }
    }

    return {
      isSummary: false,
      node,
      width: NODE_W,
      height: NODE_H,
      children: visibleChildren,
      subtreeWidth: NODE_W,
      x: 0,
      y: 0,
    };
  }

  _computeLayout(layoutNode, depth = 0) {
    if (!layoutNode.children || layoutNode.children.length === 0) {
      layoutNode.subtreeWidth = layoutNode.width;
      return;
    }
    let total = 0;
    for (let i = 0; i < layoutNode.children.length; i++) {
      const child = layoutNode.children[i];
      this._computeLayout(child, depth + 1);
      total += child.subtreeWidth;
      if (i > 0) total += H_GAP;
    }
    layoutNode.subtreeWidth = Math.max(layoutNode.width, total);
  }

  _assignCoords(layoutNode, leftX, depth = 0) {
    layoutNode.y = PADDING + depth * (NODE_H + V_GAP);
    if (!layoutNode.children || layoutNode.children.length === 0) {
      layoutNode.x = leftX + (layoutNode.subtreeWidth - layoutNode.width) / 2;
      return;
    }

    let cursorX = leftX;
    for (const child of layoutNode.children) {
      this._assignCoords(child, cursorX, depth + 1);
      cursorX += child.subtreeWidth + H_GAP;
    }

    const first = layoutNode.children[0];
    const last = layoutNode.children[layoutNode.children.length - 1];
    const firstCenter = first.x + first.width / 2;
    const lastCenter = last.x + last.width / 2;
    layoutNode.x = (firstCenter + lastCenter) / 2 - layoutNode.width / 2;
  }

  render() {
    this.svgEl.innerHTML = '';

    if (!this.treeData || !this.treeData.root) {
      if (this.summaryEl) {
        this.summaryEl.textContent = 'Chưa có dữ liệu cây tìm kiếm';
      }
      this._renderInspector();
      return;
    }

    const visibleRoot = this._buildVisibleSubtree(this.treeData.root);
    this._computeLayout(visibleRoot, 0);
    this._assignCoords(visibleRoot, PADDING, 0);

    // Measure content bounds
    let maxX = 0;
    let maxY = 0;
    let visibleCount = 0;
    const flatNodes = [];
    const flatEdges = [];

    const collect = (item) => {
      flatNodes.push(item);
      if (!item.isSummary) visibleCount++;
      maxX = Math.max(maxX, item.x + item.width);
      maxY = Math.max(maxY, item.y + item.height);
      for (const child of item.children) {
        flatEdges.push({ parent: item, child });
        collect(child);
      }
    };
    collect(visibleRoot);

    this.contentBounds = {
      width: maxX + PADDING,
      height: maxY + PADDING + 14,
    };

    if (this.summaryEl) {
      const totalReal = this.treeData.root.nodes || this.treeData.capturedNodes;
      const prefix = this.sourceTitle ? `${this.sourceTitle} · ` : '';
      const truncNote = this.treeData.truncated ? ' (đã rút gọn nhánh phụ)' : '';
      this.summaryEl.textContent = `${prefix}Hiển thị ${visibleCount}/${this.treeData.capturedNodes} nút mẫu · Tổng duyệt: ${totalReal.toLocaleString('vi-VN')} (Depth ${this.treeData.depth})${truncNote}`;
    }

    const viewport = createSvgEl('g', { id: 'tree-viewport' });
    const edgesLayer = createSvgEl('g', { class: 'tree-edges-layer' });
    const nodesLayer = createSvgEl('g', { class: 'tree-nodes-layer' });

    for (const { parent, child } of flatEdges) {
      const x1 = parent.x + parent.width / 2;
      const y1 = parent.y + parent.height;
      const x2 = child.x + child.width / 2;
      const y2 = child.y;
      const midY = (y1 + y2) / 2;

      let edgeClass = 'tree-edge';
      if (child.isSummary) {
        edgeClass += child.summaryType === 'pruned' ? ' edge-pruned' : ' edge-summary';
      } else if (child.node.status === 'pruned') {
        edgeClass += ' edge-pruned';
      } else if (child.node.isPV && parent.node.isPV) {
        edgeClass += ' edge-pv';
      } else if (child.node.status === 'cutoff') {
        edgeClass += ' edge-cutoff';
      }

      const path = createSvgEl('path', {
        d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`,
        class: edgeClass,
      });
      edgesLayer.appendChild(path);
    }

    for (const item of flatNodes) {
      if (item.isSummary) {
        const g = createSvgEl('g', {
          class: `tree-summary-pill ${item.summaryType === 'pruned' ? 'summary-pruned' : ''}`,
          transform: `translate(${item.x}, ${item.y})`,
        });
        g.appendChild(
          createSvgEl('rect', {
            width: item.width,
            height: item.height,
            rx: 8,
            ry: 8,
          })
        );
        g.appendChild(
          createSvgEl(
            'text',
            {
              x: item.width / 2,
              y: item.height / 2 + 4,
              'text-anchor': 'middle',
              class: 'tree-summary-text',
            },
            item.label
          )
        );
        nodesLayer.appendChild(g);
        continue;
      }

      const node = item.node;
      const isSelected = node.id === this.selectedNodeId;
      const hasChildren = Array.isArray(node.children) && node.children.length > 0;
      const isExpanded = this.expandedIds.has(node.id);

      const classes = ['tree-node', `status-${node.status}`, `role-${node.role.toLowerCase()}`];
      if (node.isPV) classes.push('is-pv');
      if (isSelected) classes.push('is-selected');

      const g = createSvgEl('g', {
        class: classes.join(' '),
        transform: `translate(${item.x}, ${item.y})`,
        'data-node-id': node.id,
      });

      g.appendChild(
        createSvgEl('rect', {
          width: NODE_W,
          height: NODE_H,
          rx: 10,
          ry: 10,
          class: 'tree-node-bg',
        })
      );

      // Header band
      g.appendChild(
        createSvgEl('rect', {
          width: NODE_W,
          height: 22,
          rx: 10,
          ry: 10,
          class: 'tree-node-header',
        })
      );
      g.appendChild(
        createSvgEl('rect', {
          x: 0,
          y: 12,
          width: NODE_W,
          height: 10,
          class: 'tree-node-header',
        })
      );

      // Role / Status pill on header left
      g.appendChild(
        createSvgEl(
          'text',
          {
            x: 8,
            y: 15,
            class: 'tree-node-badge-text',
          },
          getStatusBadgeLabel(node)
        )
      );

      // Move SAN on header right
      const moveLabel = node.ply === 0 ? 'GỐC' : node.san;
      g.appendChild(
        createSvgEl(
          'text',
          {
            x: NODE_W - 8,
            y: 15,
            'text-anchor': 'end',
            class: 'tree-node-move-text',
          },
          moveLabel.length > 10 ? moveLabel.slice(0, 9) + '…' : moveLabel
        )
      );

      // Score center
      const scoreLabel = node.status === 'pruned' ? 'Cắt tỉa α-β' : formatScoreText(node.score);
      g.appendChild(
        createSvgEl(
          'text',
          {
            x: NODE_W / 2,
            y: 44,
            'text-anchor': 'middle',
            class: 'tree-node-score-text',
          },
          scoreLabel
        )
      );

      // Bottom meta line: [α, β] or nodes count
      let metaText = '';
      if (node.status === 'pruned') {
        metaText = `α:${formatBound(node.alphaIn)} β:${formatBound(node.betaIn)}`;
      } else if (node.nodes > 0) {
        metaText = `${node.nodes.toLocaleString('vi-VN')} n · α:${formatBound(node.alphaIn)}`;
      } else {
        metaText = `α:${formatBound(node.alphaIn)} β:${formatBound(node.betaIn)}`;
      }
      g.appendChild(
        createSvgEl(
          'text',
          {
            x: NODE_W / 2,
            y: 62,
            'text-anchor': 'middle',
            class: 'tree-node-meta-text',
          },
          metaText.length > 22 ? metaText.slice(0, 21) + '…' : metaText
        )
      );

      // Expand / Collapse toggle button if node has children
      if (hasChildren) {
        const toggleG = createSvgEl('g', {
          class: 'tree-toggle-btn',
          transform: `translate(${NODE_W / 2}, ${NODE_H})`,
        });
        toggleG.appendChild(
          createSvgEl('circle', {
            r: 10,
            class: 'tree-toggle-circle',
          })
        );
        toggleG.appendChild(
          createSvgEl(
            'text',
            {
              x: 0,
              y: 3.5,
              'text-anchor': 'middle',
              class: 'tree-toggle-text',
            },
            isExpanded ? '−' : `+${node.children.length}`
          )
        );
        toggleG.addEventListener('click', (e) => {
          e.stopPropagation();
          this.toggleNodeExpand(node.id);
        });
        g.appendChild(toggleG);
      }

      nodesLayer.appendChild(g);
    }

    viewport.appendChild(edgesLayer);
    viewport.appendChild(nodesLayer);
    this.svgEl.appendChild(viewport);
    this._applyTransform();
    this._renderInspector();
  }

  _updateSelectionHighlight() {
    this.svgEl.querySelectorAll('.tree-node').forEach((el) => {
      el.classList.toggle('is-selected', el.getAttribute('data-node-id') === this.selectedNodeId);
    });
  }

  _getPathToNode(nodeId) {
    const path = [];
    let curr = this.nodeIndex.get(nodeId);
    while (curr) {
      path.push(curr);
      curr = this.parentIndex.get(curr.id) || null;
    }
    return path.reverse();
  }

  _renderMiniBoardHtml(node) {
    const fenToRender = node.fen || this.parentIndex.get(node.id)?.fen;
    if (!fenToRender) {
      return '<div class="mini-board-empty">Không có thế cờ cho nhánh bị cắt tỉa.</div>';
    }
    const board = parseFenBoard(fenToRender);
    const cells = [];

    for (let vr = 0; vr < 8; vr++) {
      for (let vc = 0; vc < 8; vc++) {
        const r = this.flipped ? 7 - vr : vr;
        const c = this.flipped ? 7 - vc : vc;
        const isLight = (r + c) % 2 === 0;
        const isFrom = node.fromRow === r && node.fromCol === c;
        const isTo = node.toRow === r && node.toCol === c;
        const piece = board[r][c];
        const cls = [
          'mini-sq',
          isLight ? 'mini-light' : 'mini-dark',
          isFrom || isTo ? 'mini-highlight' : '',
        ]
          .filter(Boolean)
          .join(' ');
        cells.push(`<div class="${cls}">${piece ? createPieceSvg(piece) : ''}</div>`);
      }
    }

    return `<div class="mini-board" aria-label="Thế cờ tại nút đang chọn">${cells.join('')}</div>`;
  }

  _renderInspector() {
    if (!this.inspectorEl) return;
    if (!this.treeData || !this.treeData.root) {
      this.inspectorEl.innerHTML =
        '<div class="empty-hint">Hãy đi một nước, chọn quân cờ hoặc bấm "Phân tích cây thế cờ" để xem đồ thị Minimax.</div>';
      return;
    }

    const node = this.nodeIndex.get(this.selectedNodeId) || this.treeData.root;
    const path = this._getPathToNode(node.id);
    const breadcrumbHtml = path
      .map((p, idx) => {
        const label = p.ply === 0 ? 'Gốc' : p.san;
        return `<button type="button" class="crumb-btn ${p.id === node.id ? 'is-active' : ''}" data-crumb-id="${p.id}">${label}</button>${idx < path.length - 1 ? '<span class="crumb-sep">→</span>' : ''}`;
      })
      .join('');

    const turnLabel = node.turn === 'w' ? 'Trắng' : 'Đen';
    const moveDesc =
      node.ply === 0
        ? 'Thế cờ gốc'
        : `${node.san}${node.uci ? ` (${node.uci})` : ''}`;

    this.inspectorEl.innerHTML = `
      <div class="inspector-header">
        <div>
          <span class="inspector-kicker">Chi tiết nút (Tầng ${node.ply})</span>
          <h3 class="inspector-title">${moveDesc}</h3>
        </div>
        <span class="inspector-badge badge-${node.status}">${getStatusBadgeLabel(node)}</span>
      </div>

      <div class="inspector-body-grid">
        <div class="inspector-board-col">
          ${this._renderMiniBoardHtml(node)}
        </div>

        <div class="inspector-info-col">
          <div class="inspector-crumbs" aria-label="Đường đi từ gốc">${breadcrumbHtml}</div>

          <div class="inspector-metrics">
            <div class="inspector-kv"><span>Điểm đánh giá</span><strong>${formatScoreText(node.score)}</strong></div>
            <div class="inspector-kv"><span>Lượt tại nút</span><strong>${turnLabel} (${node.role})</strong></div>
            <div class="inspector-kv"><span>Vào [α, β]</span><strong>[${formatBound(node.alphaIn)}, ${formatBound(node.betaIn)}]</strong></div>
            <div class="inspector-kv"><span>Ra [α, β]</span><strong>[${formatBound(node.alphaOut)}, ${formatBound(node.betaOut)}]</strong></div>
            <div class="inspector-kv"><span>Nút con duyệt</span><strong>${(node.nodes || 0).toLocaleString('vi-VN')}</strong></div>
            <div class="inspector-kv"><span>Nhánh cắt tỉa</span><strong>${(node.pruned || 0).toLocaleString('vi-VN')}</strong></div>
          </div>

          <p class="inspector-note">${describeNodeVietnamese(node)}</p>
        </div>
      </div>
    `;

    this.inspectorEl.querySelectorAll('.crumb-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-crumb-id');
        // Ensure ancestors are expanded so the clicked node is visible
        for (const p of this._getPathToNode(id)) {
          if (p.id !== id) this.expandedIds.add(p.id);
        }
        this.render();
        this.selectNode(id);
      });
    });
  }
}
