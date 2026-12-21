# Kế hoạch xây dựng Chess Bot Minimax (Phiên bản Web đơn giản)

## 1. Mục tiêu dự án
Xây dựng ứng dụng web nhẹ, chạy trực tiếp trên trình duyệt (**HTML / CSS / Vanilla JS**), cho phép người dùng đấu cờ vua với Bot AI sử dụng thuật toán **Minimax** kết hợp **Alpha-Beta Pruning**, đồng thời **mô phỏng trực quan các thông số ra quyết định của thuật toán** (điểm đánh giá thế cờ, số node đã duyệt, số nhánh cắt tỉa, thời gian tính toán, so sánh bật/tắt Alpha-Beta).

Tham chiếu lý thuyết từ báo cáo môn Trí tuệ nhân tạo (Nhóm 9):
- Hàm lượng giá quân cờ & bảng giá trị vị trí (**Piece-Square Tables - PST**) tham khảo từ Sunfish Engine.
- Thuật toán tìm kiếm cây trò chơi **Minimax** và tối ưu **Alpha-Beta Pruning**.
- Xử lý luật cờ vua chuẩn (di chuyển, chiếu, chiếu hết, hòa cờ, nhập thành, bắt tốt qua đường, phong cấp) bằng **module luật cờ vua thuần JS (`js/chess-engine.js`)** tự viết (không phụ thuộc thư viện ngoài, chạy hoàn toàn offline).

---

## 2. Kiến trúc & Công nghệ lựa chọn

| Thành phần | Lựa chọn | Lý do |
| :--- | :--- | :--- |
| **Giao diện (UI)** | HTML5 + CSS3 (Grid/Flexbox) | Không cần build tool, mở chạy ngay qua Live Server hoặc HTTP server tĩnh |
| **Logic & Điều phối** | Vanilla JavaScript (ES Modules) | Mã nguồn sạch, tách module rõ ràng, dễ đọc và bảo trì |
| **Luật cờ vua** | Module thuần JS (`js/chess-engine.js`) | Tự chủ 100% offline, hỗ trợ đầy đủ luật FIDE (FEN, castling, en passant, promotion, checkmate, stalemate, 50-move, threefold) và kiểm chứng bằng Perft |
| **Bàn cờ & Quân cờ** | Custom 8×8 CSS Grid + inline SVG quân cờ | Không phụ thuộc file ảnh ngoài hay jQuery, dễ highlight nước đi hợp lệ, nước vừa đi, ô vua bị chiếu |
| **Chạy AI bất đồng bộ** | Web Worker (`ai.worker.js`) | Giúp trình duyệt không bị đơ (freeze) khi Bot tính toán ở độ sâu `depth = 3, 4` hoặc khi tắt Alpha-Beta |

---

## 3. Cấu trúc thư mục dự kiến

```text
minimax_chess_tool/
├── index.html              # Giao diện chính: bàn cờ, bảng điều khiển, bảng thống kê Minimax
├── PLAN.md                 # File kế hoạch tổng thể (file này)
├── PROGRESS.md             # Hướng dẫn & nhật ký lưu tiến độ sau mỗi phiên làm việc
├── css/
│   └── style.css           # Style bàn cờ 8x8, panel thống kê, highlight ô, responsive
├── js/
│   ├── main.js             # Khởi tạo ứng dụng, kết nối UI <-> Game <-> AI Worker
│   ├── chess-engine.js     # Bộ luật cờ vua chuẩn FIDE thuần JS (make/undo, FEN, SAN, game status)
│   ├── board-ui.js         # Render bàn cờ, click chọn quân, highlight nước đi, modal phong cấp
│   ├── pieces-svg.js       # Bộ quân cờ SVG nội tuyến (offline 100%)
│   ├── evaluation.js       # Trọng số quân cờ + Piece-Square Tables (PST) + hàm evaluateBoard()
│   ├── minimax.js          # Thuật toán Minimax + Alpha-Beta Pruning + Move Ordering + metrics
│   └── ai.worker.js        # Web Worker chạy minimax ở luồng nền và trả kết quả về UI
└── tests/
    └── verify.mjs          # Bộ kiểm thử Node.js (Perft, đánh giá, Alpha-Beta vs Minimax, Mate-in-1)
```

---

## 4. Chi tiết thiết kế thuật toán & mô phỏng

### 4.1. Hàm đánh giá thế cờ (`evaluation.js`)
- **Giá trị cơ bản của quân cờ** (theo báo cáo):
  - Tốt (`p`): `100`
  - Mã (`n`): `280`
  - Tượng (`b`): `320`
  - Xe (`r`): `479`
  - Hậu (`q`): `929`
  - Vua (`k`): `60000`
- **Piece-Square Tables (PST)**: Ma trận 8×8 cho từng loại quân theo góc nhìn quân Trắng và đảo ngược cho quân Đen.
- **Quy ước dấu**: Điểm dương (`+`) có lợi cho Trắng (MAX hoặc tùy phe Bot), điểm âm (`-`) có lợi cho Đen (hoặc chuẩn hóa theo góc nhìn của Bot để thanh đánh giá dễ hiểu).
- **Trạng thái kết thúc**:
  - Chiếu hết (`isCheckmate`): trả về `±Infinity` (kèm ưu tiên `±(1000000 - ply)` để Bot chọn chiếu hết nhanh nhất và né bị chiếu hết lâu nhất).
  - Hòa cờ (`isDraw` / `isStalemate` / lặp 3 lần / thiếu quân): trả về `0`.

### 4.2. Thuật toán Minimax & Alpha-Beta (`minimax.js`)
- Tham số cấu hình từ người dùng:
  - `depth`: Độ sâu tìm kiếm (`1`, `2`, `3`, `4`).
  - `useAlphaBeta`: `true` / `false` (cho phép bật/tắt để quan sát hiệu quả cắt tỉa).
  - `useMoveOrdering`: (tùy chọn nâng cao) sắp xếp nước ăn quân lên trước (MVV-LVA đơn giản) để tăng tỷ lệ cắt tỉa Alpha-Beta.
- **Metrics thu thập sau mỗi lượt Bot tính toán**:
  - `bestMove`: Nước đi được chọn (ví dụ `e7e5`).
  - `bestScore`: Điểm đánh giá cuối cùng của nhánh tối ưu.
  - `nodesVisited`: Tổng số nút (trạng thái) đã duyệt.
  - `prunedBranches`: Số lần xảy ra cắt tỉa (`alpha >= beta`).
  - `elapsedMs`: Thời gian tính toán (ms).
  - `rootCandidates`: Danh sách các nước đi ở tầng gốc (root) kèm điểm Minimax của từng nước để hiển thị bảng so sánh (Top 5 nước tốt nhất Bot cân nhắc).

---

## 5. Lộ trình thực hiện (Milestones)

### Giai đoạn 1: Khởi tạo & Bàn cờ cơ bản (MVP UI + Rules)
- [x] Thiết lập cấu trúc thư mục (`index.html`, `css/`, `js/`, `tests/`).
- [x] Cài đặt module luật cờ vua thuần JS (`js/chess-engine.js`) và dựng bàn cờ 8×8 bằng CSS Grid + quân cờ SVG nội tuyến (`js/pieces-svg.js`, `js/board-ui.js`).
- [x] Hỗ trợ tương tác click chọn quân -> hiển thị các ô hợp lệ -> di chuyển quân.
- [x] Xử lý phong cấp (Promotion modal), nhập thành, bắt tốt qua đường, và thông báo Chiếu / Chiếu hết / Hòa.
- [x] Thêm các nút điều khiển cơ bản: Chơi lại (New Game), Đi lại (Undo), Xoay bàn cờ (Flip Board).

### Giai đoạn 2: Cài đặt Hàm đánh giá & Thuật toán Minimax
- [x] Cài đặt `evaluation.js` với trọng số quân cờ và 6 bảng Piece-Square Tables (PST).
- [x] Cài đặt `minimax.js` hỗ trợ cả Minimax thuần và Minimax + Alpha-Beta Pruning + Move Ordering.
- [x] Thu thập đầy đủ thống kê: `nodesVisited`, `prunedBranches`, `elapsedMs`, `rootCandidates`.
- [x] Tích hợp Web Worker (`ai.worker.js`) để chạy AI mượt mà không làm treo UI.

### Giai đoạn 3: Giao diện mô phỏng & Bảng thông số thuật toán
- [x] Tạo **Thanh đánh giá thế cờ (Evaluation Bar)** hiển thị trực quan lợi thế Trắng/Đen.
- [x] Tạo **Bảng cấu hình Bot**: chọn độ sâu (`Depth 1–4`), chế độ (`Người vs Bot` / `PvP`), chọn phe người chơi (Trắng/Đen), công tắc bật/tắt **Alpha-Beta Pruning** & **Move Ordering**.
- [x] Tạo **Bảng mô phỏng Minimax**:
  - Hiển thị số node đã duyệt, số nhánh cắt tỉa, thời gian xử lý (ms), tốc độ duyệt (n/s).
  - Hiển thị bảng **Top nước đi Bot đã cân nhắc** ở độ sâu hiện tại kèm điểm số.
  - Hiển thị **Lịch sử nước đi (Move History)** theo chuẩn ký hiệu cờ vua (SAN) và nạp/sao chép FEN.

### Giai đoạn 4: Kiểm thử & Tinh chỉnh
- [x] Viết bộ kiểm thử tự động (`tests/verify.mjs`) và chạy kiểm chứng với Node.js:
  - Perft bàn cờ khởi tạo & Kiwipete (nhập thành, bắt tốt qua đường, phong cấp).
  - Hàm đánh giá bàn cờ khởi tạo cho điểm cân bằng (`0`).
  - Minimax bật Alpha-Beta và tắt Alpha-Beta ở cùng thế cờ & `depth = 3` cho ra **cùng `bestScore`**, giảm số node từ 32,072 xuống 1,756.
  - Bot nhận diện được nước chiếu hết trong 1 nước (Mate in 1) và Stalemate.
- [ ] Chạy thử nghiệm thực tế trên trình duyệt (chơi 1 ván hoàn chỉnh, kiểm tra giao diện & Web Worker thực tế trên browser).

---

## 6. Tiêu chí hoàn thành (Definition of Done)
1. Chơi được một ván cờ hoàn chỉnh với Bot từ đầu đến khi Chiếu hết / Hòa mà không lỗi luật.
2. Bật/tắt Alpha-Beta cho thấy sự khác biệt rõ rệt về `nodesVisited` và `elapsedMs` ngay trên giao diện.
3. Giao diện không bị giật/đơ khi Bot đang tính toán.
4. Có thể mở chạy trực tiếp trên trình duyệt qua server tĩnh đơn giản (ví dụ `npx serve` hoặc `python -m http.server`).
