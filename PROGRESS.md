# Hướng dẫn & Nhật ký lưu tiến độ làm việc (`PROGRESS.md`)

File này dùng để **theo dõi trạng thái dự án** và **lưu bàn giao sau mỗi phiên làm việc** (dù bạn làm việc trực tiếp hay làm việc cùng AI coding assistant ở các phiên sau).

---

## 1. Hướng dẫn quy trình cập nhật sau mỗi lần làm việc

Cuối mỗi buổi/phiên làm việc, hãy dành 2–3 phút cập nhật file này theo 4 bước sau:

1. **Cập nhật trạng thái tổng quan (Mục 2)**: Đổi trạng thái giai đoạn hiện tại (`Chưa bắt đầu` / `Đang làm` / `Hoàn thành`) và tick `[x]` các đầu việc đã xong trong [PLAN.md](./PLAN.md).
2. **Ghi một mục mới vào Nhật ký phiên làm việc (Mục 3)** theo mẫu:
   - **Ngày & Phiên số**: Ví dụ `2026-11-11 — Phiên #1`.
   - **Mục tiêu phiên**: Đã định làm gì.
   - **Đã hoàn thành**: Liệt kê các file đã tạo/sửa và tính năng đã chạy được.
   - **Kết quả kiểm thử**: Đã test gì, chạy ra sao (hoặc lỗi còn tồn đọng nếu có).
   - **Việc cần làm tiếp theo (Next Step)**: Ghi rõ 1–3 gạch đầu dòng cụ thể để phiên sau bắt tay vào làm ngay mà không cần đọc lại toàn bộ code.
3. **Cập nhật Các quyết định kỹ thuật / Lưu ý (Mục 4)** nếu trong lúc code có thay đổi so với `PLAN.md` (ví dụ: đổi cách load `chess.js`, thêm file mới, đổi cấu trúc dữ liệu).
4. *(Nếu dùng AI Assistant ở phiên mới)*: Chỉ cần nhắc AI đọc `@PLAN.md` và `@PROGRESS.md` trước khi tiếp tục code.

---

## 2. Tổng quan tiến độ các giai đoạn

| Giai đoạn | Nội dung chính | Trạng thái | Ghi chú |
| :--- | :--- | :--- | :--- |
| **Giai đoạn 0** | Lập kế hoạch & chốt phạm vi kỹ thuật | Hoàn thành | Đã chốt HTML/CSS/Vanilla JS + module luật thuần JS |
| **Giai đoạn 1** | Khởi tạo dự án & Bàn cờ cơ bản (UI + Luật) | Hoàn thành | `chess-engine.js`, `board-ui.js`, `pieces-svg.js`, `index.html`, `style.css` |
| **Giai đoạn 2** | Hàm đánh giá (PST) & Thuật toán Minimax + Worker | Hoàn thành | `evaluation.js`, `minimax.js`, `ai.worker.js` |
| **Giai đoạn 3** | Giao diện mô phỏng thông số & Bảng điều khiển | Hoàn thành | Eval bar, thông số node/cắt tỉa/thời gian, Top ứng viên, lịch sử SAN, nạp/chép FEN |
| **Giai đoạn 4** | Kiểm thử (White-box/Black-box) & Tinh chỉnh UX | Đang làm | Đã pass toàn bộ unit test Node (`tests/verify.mjs`); còn kiểm thử thực tế trên trình duyệt |

---

## 3. Nhật ký các phiên làm việc (Work Log)

> **Quy tắc**: Phiên mới nhất đặt ở **trên cùng** để dễ đọc ngay khi mở file.

### 2026-11-11 — Phiên #1: Triển khai toàn bộ ứng dụng Web Chess Bot Minimax (Offline 100%)
- **Mục tiêu**: Tự viết module luật cờ vua thuần JS và hoàn thiện giao diện web chơi cờ + mô phỏng thuật toán Minimax & Alpha-Beta Pruning.
- **Đã hoàn thành**:
  - `js/chess-engine.js`: Bộ luật cờ vua chuẩn FIDE (di chuyển, chiếu, chiếu hết, hòa cờ/stalemate/lặp 3 lần/50 nước/thiếu quân, nhập thành, bắt tốt qua đường, phong cấp, FEN, SAN, make/undo in-place).
  - `js/evaluation.js`: Hàm lượng giá quân cờ + 6 bảng Piece-Square Tables (PST) tham khảo từ Sunfish Engine trong báo cáo.
  - `js/minimax.js`: Thuật toán Minimax hỗ trợ bật/tắt Alpha-Beta Pruning & Move Ordering (MVV-LVA), thu thập `nodesVisited`, `prunedBranches`, `elapsedMs`, `rootCandidates`.
  - `js/ai.worker.js`: Web Worker chạy Minimax ở luồng nền.
  - `js/pieces-svg.js`, `js/board-ui.js`, `js/main.js`, `index.html`, `css/style.css`: Giao diện bàn cờ 8×8, thanh đánh giá thế cờ, modal phong cấp, chế độ PvAI & PvP, bảng thông số mô phỏng Minimax, lịch sử nước đi và nạp/sao chép FEN.
  - `tests/verify.mjs`: Bộ kiểm thử tự động Node.js cho Perft, đánh giá đối xứng, tương đương Alpha-Beta vs Minimax thuần, Mate-in-1, Stalemate, SAN.
- **Kiểm thử / Xác minh**:
  - [x] `node tests/verify.mjs`: Pass toàn bộ 7 nhóm kiểm thử (Perft Start depth 1–3: `20 / 400 / 8902`; Perft Kiwipete depth 1–3: `48 / 2039 / 97862`; ở Depth 3 thế cờ mẫu, Minimax thuần duyệt `32,072` nodes / `1851.41 ms`, Alpha-Beta + Move Ordering duyệt `1,756` nodes / `110.83 ms`, cắt tỉa `107` nhánh với cùng `bestScore`).
  - [x] `node --check` cho toàn bộ 7 file JS: Pass không lỗi cú pháp.
  - [ ] Chưa mở chạy thực tế trên trình duyệt của người dùng (do sandbox không bind loopback port cho server tĩnh).
- **Bước tiếp theo (Next Step)**:
  1. Chạy HTTP server tĩnh tại thư mục dự án (`python -m http.server 8000` hoặc Live Server trên VS Code) và mở `http://localhost:8000` trên trình duyệt.
  2. Chơi thử 1 ván hoàn chỉnh ở các mức Depth 1–4, thử bật/tắt Alpha-Beta và kiểm tra các nước đặc biệt (nhập thành, phong cấp, undo khi Bot đang nghĩ).

### Mẫu ghi cho phiên tiếp theo (Sao chép khi kết thúc phiên)
```markdown
### YYYY-MM-DD — Phiên #X: [Tên ngắn gọn công việc]
- **Mục tiêu**: ...
- **Đã hoàn thành**:
  - `path/to/file`: mô tả ngắn gọn thay đổi.
- **Kiểm thử / Xác minh**:
  - [ ] Đã chạy thử trên trình duyệt / test case ...
- **Vấn đề / Ghi chú**: (nếu có)
- **Bước tiếp theo (Next Step)**:
  1. ...
  2. ...
```

---

### 2026-11-11 — Phiên #0: Khởi tạo kế hoạch dự án
- **Mục tiêu**: Chốt công nghệ, phạm vi mô phỏng Minimax và lập kế hoạch triển khai cho phiên bản web đơn giản.
- **Đã hoàn thành**:
  - Chốt stack: HTML/CSS/Vanilla JS thuần + `chess.js` + Web Worker.
  - Tạo [PLAN.md](./PLAN.md) với kiến trúc thư mục, hàm đánh giá Sunfish PST, thông số mô phỏng Minimax/Alpha-Beta và lộ trình 4 giai đoạn.
  - Tạo [PROGRESS.md](./PROGRESS.md) làm quy trình và nhật ký lưu tiến độ.
- **Kiểm thử / Xác minh**:
  - Workspace hiện chỉ có `PLAN.md` và `PROGRESS.md`, chưa có mã nguồn web.
- **Bước tiếp theo (Next Step)**:
  1. Bắt đầu **Giai đoạn 1**: Tạo cấu trúc thư mục (`css/`, `js/`, `vendor/`), file `index.html`, `css/style.css`.
  2. Tải/tích hợp `chess.js` và dựng bàn cờ 8×8 có thể click chọn quân và di chuyển hợp lệ.

---

## 4. Các quyết định kỹ thuật & Thay đổi so với kế hoạch
- **2026-11-11 (Phiên #1)**: Chuyển sang tự viết module luật cờ vua thuần JS ([js/chess-engine.js](file:///d:/Project/minimax_chess_tool/js/chess-engine.js)) và quân cờ SVG nội tuyến ([js/pieces-svg.js](file:///d:/Project/minimax_chess_tool/js/pieces-svg.js)) thay cho `chess.js`, giúp dự án chạy 100% offline không phụ thuộc thư viện ngoài và kiểm chứng độ chính xác bằng Perft.
- **2026-11-11 (Phiên #0)**: Dùng HTML/CSS/Vanilla JS thuần (không dùng React/Vite hay Python backend) để mở chạy nhanh và đơn giản nhất.
