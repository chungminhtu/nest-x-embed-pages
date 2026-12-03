# nest-x-embed-pages

Thẻ bài X (Twitter) kiểu Nest, chạy trên GitHub Pages: https://chungminhtu.github.io/nest-x-embed-pages/

- `index.html` — trang xem công khai, chỉ đọc `content.json`.
- `edit.html` — trình soạn: dán link x.com → thẻ bài (FxTwitter + dịch tiếng Việt Google gtx, gọi thẳng từ trình duyệt); thêm/sắp xếp/xoá khối bài X và văn bản.
- **Lưu** = commit `site/content.json` qua GitHub REST API bằng fine-grained PAT của người dùng (Repository access: repo này; Permissions → Contents: Read and write). Token chỉ nằm trong `localStorage` của trình duyệt, không bao giờ vào repo.
- **Đăng** = workflow `.github/workflows/pages.yml` deploy Pages sau mỗi push lên `main` (~1 phút).

## Giới hạn
- Video: phát trực tiếp từ `video.twimg.com` (trang gửi `no-referrer`). Nếu X chặn (403) hoặc trình duyệt thiếu codec, khung video đổi thành link xem trên X. Không có proxy.
- CORS: phụ thuộc `api.fxtwitter.com` và `translate.googleapis.com` cho phép `*` (kiểm 2026-12-03). Nếu FxTwitter lỗi, khối lưu dạng link thường.
- Dữ liệu bài được lưu dạng ảnh chụp trong `content.json` lúc thêm; không tự cập nhật theo bài gốc.
- Ai có PAT ghi được repo thì sửa được trang. Hai người lưu cùng lúc: người sau ghi đè.
- Pages CDN cache ~10 phút; trang xem tự thêm `?t=` để lấy bản mới.

## Kiểm
`node tests/pages-check.mjs` (`CLEANUP=1` = mở lại, xoá hết khối, dán lại bài bằng sự kiện paste, lưu) (headless, quay video thời gian thật vào `artifacts/videos/`). Token đọc từ biến môi trường `GH_TOKEN`, không ghi ra file/log.
