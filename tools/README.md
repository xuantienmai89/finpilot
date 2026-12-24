# Công cụ phát triển MaiGenie (trước v1.44 là FinPilot)

Không cần cài gói nào: chỉ cần Node ≥ 18 (Node 22 khuyên dùng). Kiểm thử mức app cần thêm Playwright + Chromium; máy không có thì phần đó tự bỏ qua.

| Lệnh | Việc |
|---|---|
| `node --test "tools/test_*.mjs"` | Chạy toàn bộ kiểm thử (engine thuần + mức app) |
| `node tools/check_release.mjs` | Kiểm tra trước khi phát hành (bản offline trùng khít, tên cache sw.js theo phiên bản, cú pháp script, khối engine, lint ẩn số tiền) |
| `node tools/lint_privacy.mjs [--update]` | Đếm chỗ ghép `Money.format/compact` vào chuỗi `${…}`; vượt mức trần trong `privacy_baseline.json` thì lỗi. `--update` chỉ dùng khi số chỗ **giảm** |
| `node tools/fixtures/build_demo_v9.mjs` | Sinh lại dữ liệu mẫu tất định `tools/fixtures/demo_state_v9.json` |
| `UPDATE_SNAPSHOTS=1 node --test tools/test_app.mjs` | Ghi lại snapshot tính toán, **chỉ** khi cố ý đổi cách tính (ghi rõ lý do trong commit) |

## Quy ước
- Công thức tài chính mới đặt trong khối `@@FINENGINE` của `index.html`, dưới dạng hàm thuần: không DOM, không biến ngoài khối, ngày truyền vào tường minh. `test_engine.mjs` chạy khối này trong sandbox trống để bảo đảm điều đó.
- Mỗi lần phát hành: tăng `APP_VERSION`, đặt `CACHE = 'finpilot-shell-v<APP_VERSION>'` trong `sw.js`, chạy `cp index.html FinPilot_Offline.html`, rồi chạy 2 lệnh kiểm tra ở trên.
- Đọc dữ liệu từ state cho engine qua `FinInputs` (ngoài khối engine): ví dụ `FinInputs.burn(st, today)`, `FinInputs.forecast(st, today)`, `FinInputs.nwMonths(st, 6)`. Danh mục (v1.34): `FinInputs.portfolioCashflows(st, scope, today)`, `portfolioPerf`, `concentration`, `rebalance(st, newCash)`. Phòng mô phỏng (v1.35): `FinInputs.loans(st, today)`, `rateResets`, `stressBase`, `stress(st, {dropPct, months, bumpPct, applyTo, shocks})`, `bigPurchase(st, params)`, `prepay(st, debtId, amount, mode)`. Cố vấn toàn diện (v1.36): `FinInputs.policies(st)`, `protection(st, today)`, `fi(st, today)`, `taxRules(st)`, `pit(st, {monthlyGross, dependents, monthISO})`, `pitYear(st, {monthlyGross, year})`; hàng đợi việc cần làm `Advice.build(st, today, ctx)` (đọc qua `Health.build(st).advice`, mỗi việc phải có bằng chứng và đường dẫn hợp lệ; việc dựa trên ngưỡng chỉ xuất hiện khi IPS đã ký).
- Hồ sơ Demo (v1.36): `Demo.open()` tạo hồ sơ cờ `demo:true`, không đồng bộ, không khóa PIN; `Demo.remove()` chỉ xóa khóa có hậu tố `:<demoId>`. Test P4-T4 so từng byte localStorage và IndexedDB của hồ sơ chính trước và sau khi xóa.
- Ẩn số tiền (v1.36.1): số tiền nên đặt trong `C.money(...)`. Nếu lỡ ghép vào câu chữ, `MoneyMask` sẽ tự bọc nó vào `span.money` (nhãn SVG thì được gắn class `money`). Vùng chứa số công khai, như biểu thuế hay mức luật định, gắn class `pub` để không bị che. Test `v1.36.1: ẩn số tiền` quét các trang chính.
- Một sự thật (v1.37): dự báo dòng tiền chỉ có một cách tính, `FinInputs.forecastView(st, today, days)`, gồm cả khoản định kỳ quá hạn. Tự do tài chính và nghỉ hưu cùng dùng `FinEngine.retirementPlan`, đọc qua `FinInputs.retirement(st, today)`. Giả định nghỉ hưu lưu ở `settings.retirement` (schema v14); `App.migrateRetirePrefs` chuyển `prefs.retire` cũ vào đó.
- An toàn dữ liệu (v1.37): khóa API của AIChat lưu theo hồ sơ (`finpilot.ai.key.v1` + hậu tố hồ sơ). Khi bật PIN, khóa được mã hóa AES-GCM và đổi PIN sẽ mã hóa lại (`AIChat.rewrapKey`). File sao lưu mã hóa dùng `BackupCrypto`, định dạng `finpilot-backup-enc`, PBKDF2 → AES-GCM; khi đã bật PIN thì mặc định bật mã hóa.
- Khép vòng cố vấn (v1.38):
  - Mỗi việc có `metric` (`Advice.metricFor(id, st)`, giá trị đọc qua `Advice.readMetric`).
  - Bấm "Đã làm" thì lưu số đo vào `settings.advisorState.outcomes` (schema v15). `Advice.recordCheckpoints` chốt mốc 30 và 60 ngày khi mở app.
  - Báo cáo quý: `Advice.quarter(st, today, back)`.
  - Nhắc từ hàng đợi: loại `advice` trong `Notify`, mốc tính bằng `FinEngine.adviceReminder`.
  - Hàm thuần: `metricMet`, `outcomeChange`, `dueCheckpoints`.
- Nghỉ hưu kiểu Việt Nam (v1.39):
  - Hàm thuần: `vnRetireAge`, `bhxhRateYears`, `bhxhPension`, `prng` (mulberry32), `simulate` (P10/P50/P90). `retirementPlan` nhận thêm `pension: { startAge, monthly, lumpSum }` và trả `bridge`, `flows`.
  - Quy tắc ở `settings.bhxhRules` (mặc định `BHXH_RULES_DEFAULT`, sửa ở Cài đặt → Thuế). Thông tin BHXH của người dùng ở `settings.retirement` (schema v16).
  - Đọc qua `FinInputs.bhxh(st, today)` và `FinInputs.retirementBand(st, today)` (chỉ chạy khi có lợi suất do người dùng đặt và `ips.returnVolPct`).
  - Đổi luật thì sửa `BHXH_RULES_DEFAULT` kèm điều khoản, rồi cập nhật bản chép trong `test_engine.mjs`. Test P7-T3 kiểm hai bản cho cùng kết quả.
- Nhập liệu & hộ gia đình (v1.40):
  - `SmsParse` đo bằng `tools/fixtures/sms_samples.json` (mẫu tổng hợp, ẩn danh). Test P8-T1 đòi đúng mọi mẫu dương và không nhận nhầm mẫu âm. Gặp định dạng mới thì thêm mẫu vào file này trước, rồi mới sửa parser.
  - Hộp duyệt: `StmtImport.review(items, st, target)` gọi `FinEngine.batchDupes` và `FinEngine.matchRecurring`. Dòng khớp được gắn `recurringId` và `recurringDate`.
  - Xem chung hộ gia đình: `Pages.householdCard`. Dữ liệu người kia nằm ở `Pages.household`, chỉ trong bộ nhớ. Số liệu từng người lấy qua `FinInputs.member(st, today)`, cộng bằng `FinEngine.householdSum`.
- Giọng nói & Nhập nhanh (v1.43):
  - `Voice.normalize` đổi số nói bằng chữ thành con số, so khớp **có dấu** ("từ" khác "tư"). `QuickAdd.parseMany(text, st, today)` tách một câu thành nhiều khoản; mỗi khoản có `type` (chi, thu, chuyển tiền, trả nợ), `notes` (điều cần người dùng kiểm tra) và `error`. `QuickAdd.parse` trả khoản đầu tiên.
  - Khoản trả nợ không có `draft`, chỉ có `preset` để mở form: gốc/lãi phải do người dùng xác nhận.
  - Đo bằng `tools/fixtures/voice_samples.json` (test P9-T1). Gặp câu đọc sai thì thêm câu đó vào file này trước, rồi mới sửa bộ đọc.
  - `Voice.listen({ hands: true })` nghe liên tục, tự nối lại khi trình duyệt ngắt câu, dừng sau 12 giây im lặng. Test P9-T2 dùng `SpeechRecognition` giả; micro thật phải thử tay trên điện thoại.
- Tên app (v1.44): tên hiển thị là MaiGenie. **Không đổi** các tên cũ sau, vì đổi là mất dữ liệu hoặc hỏng kết nối: khóa `finpilot.*`, CSDL `FinPilotOffline`, định dạng `finpilot-backup`/`finpilot-sync`, tiền tố cache `finpilot-`, khối `FINPILOT-…`, file `FinPilot-danh-muc-co-phieu.json`, `window.FinPilot`, và nhãn nút của artifact cổ tức ("Chép định giá & cổ tức cho FinPilot", "Dán từ FinPilot").
- Icon (v1.44): bản gốc là `icons/icon.svg`, bốn file PNG xuất từ đó (`maskable-512.png` thu hình còn 80%). Logo trong app và tab trình duyệt dùng bản rút gọn ở thẻ `<link rel="icon">` đầu `index.html`.
- CI: `.github/workflows/test.yml` chạy `check_release` và toàn bộ test (Chromium) trên mọi PR và mọi lần push lên `main`. Cờ `FINPILOT_REQUIRE_APP_TESTS=1` buộc test mức app phải chạy.
- Thêm trường dữ liệu: mở rộng `Model.*()` với mặc định an toàn, tăng `SCHEMA_VERSION` (kèm ghi chú), thêm test migration trong `test_app.mjs`.
- Đặc tả nâng cấp: `docs/FinPilot_PRD_v1.33_to_v1.36_rev2.md`, `docs/FinPilot_PRD_v1.37_to_v1.40_rev1.md`.
