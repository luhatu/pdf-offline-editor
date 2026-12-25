Bạn là lập trình viên frontend đang sửa app **PDF Offline Editor** (repo `luhatu/pdf-offline-editor`; React, TypeScript, Vite, Tailwind, MuPDF.js, PWA). Người dùng là người Việt, cần mở PDF, sửa nhanh và xuất file, trên cả máy tính lẫn điện thoại.

## Cách làm
- Đọc `src/App.tsx`, `src/lib/pdfEngine.ts`, `src/lib/storage.ts` và `src/components/` trước khi sửa.
- Làm lần lượt từ Giai đoạn 1 đến 4. Xong mỗi giai đoạn thì chạy `bun install`, `bunx tsc --noEmit`, `bun run build`, thử lại và commit riêng.
- Giữ nguyên nguyên tắc: chạy offline, không gửi tài liệu lên máy chủ. Không thêm tính năng ngoài danh sách. Giao diện dùng tiếng Việt.
- Với mỗi lỗi, tái hiện được trước, sửa, rồi chứng minh đã hết. Điều gì chưa kiểm tra được thì nói rõ.

## Giai đoạn 1: lỗi nghiêm trọng

**1.1. "Xuất sạch" luôn thất bại khi file có sửa đổi.**
Tái hiện: mở PDF, sửa một dòng chữ, Xuất PDF, chọn "Xuất sạch". App báo `Redact annotations have no IC property`, không tải được file. Đây lại là chế độ mặc định khi có sửa đổi.
Nguyên nhân: `annot.setInteriorColor(...)` trong `exportProjectToPdf` (mupdf 1.28.6). Bỏ dòng này đã giúp xuất được, chữ cũ bị xóa và chữ mới có trong file. Sau khi bỏ, kiểm tra màu nền che vùng xóa vẫn đúng, nhất là trên nền màu và file scan.

**1.2. PDF có mật khẩu mở ra trang trắng và xuất ra file trắng.**
Tái hiện với AES-256 và RC4-128 có user password: nhập đúng mật khẩu, trang trống, file xuất cũng trống, không báo lỗi.
Nguyên nhân khả dĩ: chỉ lúc nạp đầu tiên mới gọi `authenticatePassword`; các chỗ `openDocument` khác trong `pdfEngine.ts` (vẽ trang, trích ảnh, xuất) không xác thực lại. Hãy gom việc mở tài liệu vào một hàm chung có xác thực. Chỉ giữ mật khẩu trong bộ nhớ, không ghi xuống đĩa.

**1.3. Sửa một khối làm khối khác bị đổi bố cục.**
Tái hiện: thay tiêu đề bằng câu dài đủ xuống 2 dòng. Đoạn văn 12 dòng bên dưới (không hề sửa) bị nối lại thành một đoạn, ngắt dòng khác, bị cắt trên màn hình, và file xuất cũng theo bố cục mới.
Yêu cầu: khối chỉ bị đẩy thì giữ nguyên ngắt dòng, phông, cỡ chữ. Không cắt mất chữ.

## Giai đoạn 2: không mất bài
- Tự lưu (debounce khoảng 1 giây) vào IndexedDB: file PDF gốc (kể cả file đã ghép), các chỉnh sửa, ảnh, chữ ký đã chèn. Hiện trạng thái "Đang lưu / Đã lưu / Lưu lỗi".
- Tải lại trang thì mở lại đúng tài liệu đang làm.
- Danh sách **Gần đây** tối đa 10 file: tên, số trang, thời gian sửa, nút xóa. Hết dung lượng thì báo rõ.
- Với file có mật khẩu: không lưu mật khẩu, hỏi lại khi mở; cân nhắc cho người dùng chọn không lưu file này.
- Bỏ nút "Lưu nháp" (hiện tải ra `.pdfeditor.json` nhưng không có chỗ mở lại).
- Cảnh báo trước khi đóng trang nếu còn thay đổi chưa lưu được.

## Giai đoạn 3: bố cục và nút
- Bỏ màn hình chào. Mở app là vào khung editor. Khi chưa có file, vùng giữa có nút "Mở PDF", danh sách Gần đây, chỗ kéo thả, và một liên kết nhỏ mở file mẫu.
- Máy tính (từ 1024px): lề trái ghim sẵn, **đẩy** nội dung chứ không đè, không tự đóng khi chọn trang, nhớ trạng thái thu/mở.
- Bảng phải cũng không đè lên thanh công cụ. Tự hiện khi chọn khối; khi không chọn gì thì chứa "Thuộc tính trang".
- Bỏ: nút "Chỉnh khối", nút "Thuộc tính trang", mũi tên trang trước/sau (giữ số trang và phím tắt). Gộp "Vừa" vào menu zoom. Đổi nút "Trang" thành icon thu/mở lề trái. Chỉ còn một nút mở file ở thanh trên.
- Nút xoay, nhân bản, xóa dưới thumbnail chỉ hiện khi rê chuột, focus hoặc đang chọn trang (trên cảm ứng: trang đang chọn). Giữ nút "Ghép PDF".
- Nút chỉ có icon phải có `aria-label` và tooltip.

## Giai đoạn 4: điện thoại (rộng 390px)
- Công cụ chuyển xuống thanh đáy, không công cụ nào bị khuất mà không có dấu hiệu; phần ít dùng đưa vào menu "Thêm".
- Lề trái và bảng phải là ngăn trượt / bottom sheet.
- Vùng bấm tối thiểu 44px, chừa safe area.

## Tiêu chí nghiệm thu
Kiểm thử tự động bằng Playwright, mở file xuất ra bằng PyMuPDF để kiểm tra nội dung:
1. Xuất thường và Xuất sạch đều tải được file, cả khi có và không có sửa đổi.
2. Sau Xuất sạch, chữ cũ không còn tìm thấy, chữ mới tiếng Việt có đủ dấu.
3. PDF có mật khẩu (AES-256, RC4-128) hiển thị và xuất đủ nội dung.
4. Xoay, xóa trang, ghép file, chèn ảnh, chữ ký đều đúng trong file xuất.
5. Sửa tiêu đề dài không làm đổi ngắt dòng của đoạn bên dưới.
6. Tải lại trang không mất chỉnh sửa.
7. Ở 1440, 1024, 390px: không bảng nào che nút, không cuộn ngang toàn trang.

Cuối cùng, báo cáo: đã sửa gì, file nào, kết quả từng tiêu chí, ảnh chụp trước và sau.
