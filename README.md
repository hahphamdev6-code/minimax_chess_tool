# Chess Bot Minimax & Alpha-Beta — Mô phỏng cây tìm kiếm

Ứng dụng web chơi cờ vua và mô phỏng trực quan thuật toán **Minimax**, **cắt tỉa Alpha-Beta**, **Bảng lượng giá Sunfish PST** cùng **đồ thị cây tìm kiếm tương tác** ngay bên cạnh bàn cờ. Chạy hoàn toàn offline trên trình duyệt, không cần cài đặt thư viện hay backend.

---

## Lưu ý quan trọng trước khi mở

**Không nháy đúp mở trực tiếp file `index.html` (`file://`)** vì trình duyệt hiện đại chặn **ES Modules** và **Web Worker** (`js/ai.worker.js`) khi mở trực tiếp từ ổ đĩa. Hãy chạy qua một HTTP server cục bộ theo một trong các cách bên dưới.

---

## Cách chạy nhanh (Khuyên dùng)

### Cách 1: Chạy bằng 1 cú nháy đúp trên Windows (`START_WEB.bat`)
1. Giải nén toàn bộ thư mục này ra một nơi bất kỳ trên máy.
2. Nháy đúp file **`START_WEB.bat`**.
3. Trình duyệt sẽ tự mở tại địa chỉ `http://localhost:8080`.
   *(Yêu cầu máy có sẵn **Python** hoặc **Node.js**; giữ cửa sổ dòng lệnh mở trong khi chơi).*

### Cách 2: Mở bằng VS Code (Extension Live Server)
1. Mở thư mục dự án bằng **Visual Studio Code**.
2. Cài extension **Live Server** (của Ritwick Dey) nếu chưa có.
3. Mở file `index.html` và bấm nút **Go Live** ở góc dưới bên phải.

### Cách 3: Chạy bằng dòng lệnh (Windows / macOS / Linux)
Mở Terminal / PowerShell tại thư mục dự án và chạy một trong hai lệnh sau:

- **Dùng Python 3:**
  ```bash
  python -m http.server 8080
  ```
- **Dùng Node.js:**
  ```bash
  npx serve -l 8080 .
  ```

Sau đó mở trình duyệt và truy cập: **`http://localhost:8080`**

### Cách 4: Đưa lên web miễn phí để gửi link cho người khác
1. Truy cập [Netlify Drop](https://app.netlify.com/drop).
2. Kéo thả toàn bộ thư mục đã giải nén vào trang web.
3. Nhận link `https://...netlify.app` và chia sẻ cho bạn bè mở ngay trên điện thoại hoặc máy tính.

---

## Hướng dẫn sử dụng nhanh

- **Bàn cờ (bên trái):** Kéo thả hoặc bấm chọn quân để đi nước; hỗ trợ nhập thành, bắt tốt qua đường, phong cấp, xoay bàn cờ, đi lại (Undo) và nạp/sao chép FEN.
- **Mô phỏng cây tìm kiếm (bên phải bàn cờ):**
  - Tự động vẽ cây quyết định **MAX (Trắng)** / **MIN (Đen)** mỗi khi Bot tính nước hoặc khi bạn bấm chọn quân / bấm **Phân tích cây thế cờ**.
  - Đường màu xanh lá là nhánh tối ưu (**PV**); nhánh viền đỏ đứt nét là các nhánh bị **cắt tỉa Alpha-Beta**.
  - Kéo chuột để di chuyển cây, cuộn chuột để zoom, bấm **`+` / `−`** trên nút để đóng/mở nhánh, bấm vào từng nút để xem **bàn cờ mini** và khoảng `[α, β]` tại nút đó.
- **Cấu hình & Thống kê (bên dưới):** Chuyển chế độ **Người vs Bot** / **2 Người chơi (PvP)**, đổi độ sâu (`Depth 1–5`), bật/tắt **Alpha-Beta Pruning**, **Move Ordering**, **Quiescence Search**, **TT + ID** và **Advisor**.
