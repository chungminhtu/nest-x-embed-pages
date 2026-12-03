# nest-x-embed-pages

Thẻ bài X (Twitter) kiểu Nest, chạy trên GitHub Pages: https://chungminhtu.github.io/nest-x-embed-pages/

- `index.html` — trang xem công khai: menu cây bên trái (thu/mở nhánh, trình duyệt nhớ nhánh đã thu), mỗi mục là một trang có link riêng `#/<id>` (nút **Sao chép link**). Trên điện thoại menu mở bằng nút ☰.
- `edit.html` — trình soạn: sửa cây tự do (thêm mục con / cùng cấp, đổi tên, xoá có xác nhận, kéo thả để đổi chỗ hoặc lồng nhánh — thả vào giữa dòng = thành mục con, mép trên/dưới = đặt trước/sau; trên điện thoại dùng nút ↑ ↓ ← →). Mỗi trang có khối bài X (dán link x.com → thẻ bài, FxTwitter + dịch tiếng Việt Google gtx) và khối văn bản.
- **Lưu** = commit `site/content.json` qua GitHub REST API bằng token GitHub của chính người sửa. Token chỉ nằm trong `localStorage` của trình duyệt, không bao giờ vào repo.
- **Đăng** = workflow `.github/workflows/pages.yml` (kiểm `content.json` rồi deploy Pages) sau mỗi push lên `main` (~1 phút).

## Dữ liệu
`site/content.json` = `{ version: 2, title, updatedAt, tree: [nút] }`, nút = `{ id, title, children: [nút], blocks: [khối] }`. `id` ngẫu nhiên, không đổi khi đổi tên nên link chia sẻ không gãy. File cũ dạng phẳng `{ title, blocks }` được đọc thành một nút gốc `home` (“Trang chủ”) và lưu sang dạng cây ở lần Lưu sau.

## Cộng tác
Nhiều người cùng sửa được; không có backend, không có secret trong repo.

- Mỗi lần Lưu gửi kèm SHA của bản đã mở. Nếu có người khác vừa lưu (GitHub trả 409), trình soạn tải bản mới và **gộp theo từng trang (id)**: sửa ở các trang khác nhau, thêm trang mới, đổi thứ tự ở một bên đều tự gộp rồi lưu lại.
- Nếu hai người sửa **cùng một trang** khác nhau (tên, nội dung, vị trí), xoá trang người kia vừa sửa, chuyển chéo nhánh vào nhau, hoặc cùng đổi thứ tự một danh sách: hiện hộp thoại liệt kê từng chỗ, chọn **bản của tôi** hoặc **bản trên GitHub** cho từng chỗ; bấm Huỷ thì không lưu gì. Không ghi đè mù.

### Mời người cộng tác (chủ repo làm)
1. Repo → **Settings → Collaborators → Add people** → nhập tài khoản GitHub của người đó. Họ nhận email mời và bấm chấp nhận.
2. Gửi họ link `https://chungminhtu.github.io/nest-x-embed-pages/edit.html`.

### Tạo token (mỗi người một token riêng)
- **Chủ repo** — fine-grained token: GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token** → *Repository access*: **Only select repositories** → `nest-x-embed-pages` → *Permissions → Repository permissions* → **Contents: Read and write** (Metadata: Read tự bật), không cần quyền nào khác, đặt hạn ngắn.
- **Người cộng tác** (repo thuộc tài khoản khác): fine-grained token chỉ chọn được repo của *resource owner* đã chọn, và GitHub có ghi giới hạn với repo mà mình chỉ là collaborator — nếu ô chọn repo không có `chungminhtu/nest-x-embed-pages`, dùng **classic token** (Tokens (classic) → Generate new token → chỉ tick scope `public_repo`, đặt hạn ngắn). *(Chưa thử thực tế với tài khoản collaborator.)*
- Mở `edit.html`, dán token vào ô *GitHub token* → **Ghi nhớ**. Nút **Xoá** gỡ token khỏi trình duyệt.

### Người không có quyền ghi
Trình soạn báo rõ “không có quyền ghi” khi Lưu. Cách đóng góp: sửa trong `edit.html`, bấm **Tải content.json**, rồi mở `https://github.com/chungminhtu/nest-x-embed-pages/edit/main/site/content.json` (GitHub tự fork repo), dán nội dung, **Propose changes** → tạo Pull Request. Chủ repo merge là trang tự đăng.

## Giới hạn
- Video: phát trực tiếp từ `video.twimg.com` (trang gửi `no-referrer`). Nếu X chặn (403) hoặc trình duyệt thiếu codec, khung video đổi thành link xem trên X. Không có proxy.
- CORS: phụ thuộc `api.fxtwitter.com` và `translate.googleapis.com` cho phép `*` (kiểm 2026-12-03). Nếu FxTwitter lỗi, khối lưu dạng link thường.
- Dữ liệu bài được lưu dạng ảnh chụp trong `content.json` lúc thêm; không tự cập nhật theo bài gốc.
- Ai có token ghi được repo thì sửa được mọi trang (không phân quyền theo trang). Mọi thay đổi có lịch sử commit để khôi phục.
- Gộp tính theo trang: hai người sửa khối khác nhau trong **cùng một trang** vẫn tính là xung đột và phải chọn một bản.
- Pages CDN cache ~10 phút; trang xem tự thêm `?t=` để lấy `content.json` mới. Nhiều lần Lưu liên tiếp làm Actions huỷ các lượt deploy đang chờ; chỉ lượt cuối cần xanh.

## Kiểm
- `node --test tests/tree-merge.test.mjs` — gộp 3 chiều (sửa rời, sửa trùng, xoá vs sửa, chuyển hai nơi, chuyển chéo tạo vòng, thêm con vào trang bị xoá, hai bên cùng thêm, đổi thứ tự).
- `node tests/tree-check.mjs` — trên trang thật: dựng cây 3 cấp, kéo thả, lưu; hai phiên lưu cùng lúc (tự gộp); hai phiên đổi tên cùng trang (hộp thoại xung đột); điện thoại dùng nút ↑/←; đợi deploy; mở link sâu `#/<id>`, sao chép link, nhớ nhánh thu gọn.
- `node tests/no-write-sim.mjs` — MÔ PHỎNG (chặn API bằng route): PUT 403 + `permissions.push=false` → editor báo không có quyền ghi, link fork/PR, nút Tải content.json. Cần server tĩnh `site/` ở `BASE` (mặc định http://localhost:8765/).
- `node tests/pages-check.mjs` (`CLEANUP=1` = mở lại, xoá hết khối, dán lại bài bằng sự kiện paste, lưu).

Tất cả chạy headless, quay video thời gian thật vào `artifacts/videos/` (không commit). Token đọc từ biến môi trường `GH_TOKEN`, không ghi ra file/log. `PLAYWRIGHT=<đường dẫn gói playwright>` nếu không cài cục bộ.
