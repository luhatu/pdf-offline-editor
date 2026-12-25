# PDF Offline Editor — Trình sửa PDF Offline theo khối

Ứng dụng chỉnh sửa PDF chạy **100% trên trình duyệt** (offline-first, không tải tài liệu lên máy chủ), dùng **MuPDF.js (AGPL-3.0)** + **pdf-lib** + **@pdf-lib/fontkit**.

## Tính năng chính

- Mở PDF (kéo thả hoặc chọn file, hỗ trợ PDF có mật khẩu) và tự nhận diện từng trang: **Chữ / Hỗn hợp / Scan**.
- Hiển thị khung viền từng khối chữ, nhấp đúp để sửa tiếng Việt có dấu trực tiếp (kèm sẵn font local `Noto Sans`, `Noto Serif`, `JetBrains Mono` đủ dấu tiếng Việt).
- **3 chế độ dời & giãn khung**: Chỉ khối · Đẩy cột · Đẩy trang (tự dừng ở giới hạn Header/Footer đang khóa).
- **Xử lý khi chữ tràn**: Tự giảm cỡ chữ · Giãn khung & đẩy · Giữ nguyên & báo đỏ.
- **Công cụ hút màu nền**, **Chép kiểu (Match style)**, **Gộp / Tách dòng**, **Chọn nhiều khối (Shift+Click / kéo khung)**.
- **Cắt vùng thành hình (~250 DPI)** để dời công thức, chữ trong file scan hoặc nền phức tạp.
- **Chữ ký offline (IndexedDB)**: vẽ tay hoặc tải ảnh chữ ký giấy (tự khử nền trắng/xám thành trong suốt).
- **Sắp xếp trang**: kéo thả đổi thứ tự, xoay 90°, nhân bản, xóa, ghép thêm PDF khác.
- **Xuất sạch — Xóa cũ hoàn toàn**: dùng MuPDF `applyRedactions()` xóa vĩnh viễn chữ/ảnh cũ khỏi cấu trúc PDF, kèm xem trước vùng xóa & tùy chọn dọn sạch metadata ẩn (`Author`, `Producer`, `Creator`, `XMP`).
- **Không watermark** trên trang in ra.
- **Hoạt động offline (PWA)**: mở link GitHub Pages 1 lần khi có mạng để cache toàn bộ app, WASM và font Việt; từ lần sau rút mạng vẫn dùng bình thường.

## Cách đưa lên GitHub Pages

1. Đẩy code lên repo GitHub (nhánh `main` hoặc `master`).
2. Vào **Settings → Pages → Build and deployment → Source** chọn **GitHub Actions**.
3. Workflow `.github/workflows/deploy.yml` sẽ tự build và phát hành tại `https://<ten-ban>.github.io/<ten-repo>/`.
4. Mở đường link đó 1 lần khi có mạng, chờ thông báo **“Đã lưu cache — sẵn sàng dùng offline!”** là xong.

## Chạy thử trên máy

```bash
npm install
npm run dev
```

## Bản quyền

Phát hành theo **AGPL-3.0** (do sử dụng MuPDF.js). Xem file `LICENSE` để biết chi tiết giấy phép các thành phần.
