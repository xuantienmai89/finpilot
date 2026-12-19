# FinPilot — Phản biện bản v1.36.1 và đề xuất v1.37 → v1.40

> Bản rev1, viết ngày 19/12/2026, sau khi gộp PR #18 (Phase 0–4) vào `main`.
> Mọi nhận định ở Phần A đều đã **đo trên mã và trên fixture** `tools/fixtures/demo_state_v9.json` (đồng hồ cố định 19/12/2026). Chỗ nào chưa kiểm chứng được thì ghi rõ.
> Mục tiêu vẫn như PRD trước: **nâng vai trò cố vấn tài chính**. Nguyên tắc giữ nguyên: không phán xét khi chưa có ngưỡng người dùng tự ký, không có backend, mọi phép tính tài chính là hàm thuần trong `@@FINENGINE`.

---

## PHẦN A — PHẢN BIỆN BẢN HIỆN TẠI

Các mục xếp theo mức hại tới niềm tin của người dùng vào lời khuyên, nặng nhất trước.

### A1. Hai câu trả lời khác nhau cho cùng một câu hỏi 🔴

Một cố vấn mà mỗi trang nói một số thì người dùng sẽ không tin số nào.

**a) Dự báo dòng tiền có hai bộ máy tính riêng.**

| | `Planner.forecast` (thẻ "Dự báo dòng tiền 30 ngày", trang Cố vấn → Tổng quan; gói Claude của AIChat) | `FinInputs.forecast` → `FinEngine` (thẻ "90 ngày tới" ở Tổng quan, hàng đợi Việc cần làm, Khám sức khỏe) |
|---|---|---|
| Số dư đầu (fixture) | 148.283.311 đ | 148.283.311 đ |
| Ngày 30 (17–18/01/2027) | **167.723.784 đ** | **123.840.222 đ** |
| Điểm thấp nhất | 138.703.311 đ ngày 04/01 | 106.670.085 đ ngày 04/02 (trong 90 ngày) |

Cùng số dư đầu mà sau 30 ngày lệch **43,9 triệu**. Hai hàm khác nhau ở cách chọn tài khoản (`spendAccs` so với `LIQUID_TYPES` trừ tài khoản mục tiêu), ở cách tính thẻ tín dụng, ở cách chọn khoản định kỳ và ở chi biến đổi. Nguyên nhân chính xác cần truy nguyên khi gộp. Dù nguyên nhân là gì, **chỉ được tồn tại một con số**.

**b) "Tự do tài chính" và "Dự phóng nghỉ hưu" là hai mô hình tách rời.**
- `fiCard` (v1.36): mục tiêu = chi năm ÷ SWR từ IPS. Trên fixture: cần 8,68 tỷ, còn 26,3 năm.
- "Dự phóng nghỉ hưu" (v1.30, `Planner`) có các vấn đề sau:
  - Tham số lưu ở `App.prefs.retire`, tức **tùy chọn của thiết bị**: không đồng bộ, không nằm trong bản sao lưu dữ liệu, không thuộc IPS.
  - Tuổi nghỉ mặc định là **55**.
  - Lương hưu phải nhập tay và được trừ ngay từ năm nghỉ việc (`need0 = chi − pension`).
- Hai thẻ trả lời cùng câu hỏi "bao giờ tôi không cần đi làm nữa" bằng hai giả định khác nhau và không dẫn chiếu sang nhau.

### A2. Trợ lý AI gắn sẵn trong app biết ít hơn gói copy tay 🔴

`AIChat` (gọi thẳng API) dựng ngữ cảnh bằng `BriefData.build` + `extra()`. Còn khối **"Kế hoạch tài chính của tôi (IPS)"** và hàng đợi **Việc cần làm** chỉ được chèn trong `TopicBrief.build`. Hệ quả:
- Gói copy dán vào Claude biết ngưỡng người dùng đã ký; trợ lý ngay trong app thì không. Lời dặn hệ thống của AIChat chỉ nhắc "Nguyên tắc viết tay", không nhắc ngưỡng IPS.
- AIChat dùng `Planner.forecast`, nên kế thừa luôn con số lệch ở A1.
- Khóa API lưu ở `localStorage['finpilot.ai.key.v1']` dạng văn bản rõ:
  - **không theo hồ sơ**: hồ sơ Demo dùng chung khóa của hồ sơ chính;
  - **không nằm dưới lớp mã hóa PIN** (AES-GCM chỉ áp cho state).

### A3. File sao lưu không được mã hóa, kể cả khi đã bật PIN 🔴

`Pages.exportBackup` ghi `JSON.stringify(buildBackup(state))` ra file rõ. Người bật Khóa PIN thường nghĩ dữ liệu của mình đã được mã hóa. Thực tế dữ liệu chỉ được mã hóa **trên máy**, còn file `.json` trong thư mục Tải xuống, file gửi qua Zalo hay để trong ổ đám mây đều đọc được hết: số dư, nợ, giao dịch, ghi chú, giấy tờ bảo hiểm. Đây đang là chỗ lộ dữ liệu lớn nhất của app.

### A4. Cố vấn chưa khép vòng 🟠

- **"Đã làm" chỉ là dấu tick.** App không ghi lại chỉ số liên quan trước và sau, nên không biết lời khuyên có tác dụng không. Ví dụ: quỹ dự phòng từ 2,9 tháng lên bao nhiêu, đã tránh được bao nhiêu tiền lãi.
- **Họp CFO** ghi kết quả bằng ba trạng thái chữ (Đã làm / Chưa làm / Không còn), không có số. Nhiều việc có thể tự kiểm từ dữ liệu, ví dụ việc "trả hết thẻ" thì dư nợ thẻ phải về 0. Hiện người dùng phải tự bấm.
- **Không nhắc chủ động.** `Notify` có 7 loại nhắc (hóa đơn, quỹ năm, ngân sách, bất thường, cho vay, giấy tờ, ghi chép) nhưng **không đọc hàng đợi `Advice`**. Việc quan trọng nhất của hồ sơ Demo ("hết ưu đãi lãi suất sau 44 ngày, mỗi tháng trả thêm 1.658.067 đ") không bao giờ thành thông báo; người dùng chỉ thấy nếu tự mở app.

### A5. Nghỉ hưu chưa theo đặc thù Việt Nam 🟠

- Không ước tính **lương hưu BHXH**, nguồn thu lớn nhất khi về già của người làm công ăn lương. Tỷ lệ hưởng tính theo số năm đóng (Luật BHXH 2024, hiệu lực 01/7/2025). *Cần đối chiếu văn bản trước khi đưa vào bộ quy tắc mặc định.*
- **Tuổi nghỉ mặc định 55** thấp hơn tuổi nghỉ hưu theo lộ trình của Bộ luật Lao động 2019 (nam tăng dần lên 62 vào 2028, nữ lên 60 vào 2035). Người chọn nghỉ sớm sẽ có **giai đoạn bắc cầu**: đã thôi việc nhưng chưa nhận lương hưu. Mô hình hiện tại không thấy giai đoạn này và trừ lương hưu ngay từ năm nghỉ, nên đánh giá quá lạc quan.

### A6. Mọi dự phóng đều là một đường thẳng 🟡

Tự do tài chính, nghỉ hưu, mục tiêu và dự phóng các lớp tài sản 5 năm đều tất định: một lợi suất, một kết quả. Người dùng không thấy rằng cùng giả định trung bình, thứ tự lãi lỗ của từng năm có thể làm kết quả chênh nhau rất xa. `FinEngine` cấm `Math.random`, đúng để giữ tính tái lập; nhưng một bộ sinh số ngẫu nhiên **có seed** vẫn thuần và vẫn tái lập được.

### A7. Kỹ thuật và quy trình 🟡

| Vấn đề | Bằng chứng | Hệ quả |
|---|---|---|
| **Không có CI** | Repo không có `.github/workflows` | 74 test chỉ chạy khi có người nhớ chạy; PR #18 gộp vào `main` mà không có kiểm tra tự động |
| `MoneyMask` chỉ là lưới an toàn | Regex nhận `₫/đ/tr/triệu/tỷ/nghìn/k`; **không nhận ngoại tệ** ("1.200 USD", "$1,200"), trong khi app có nhóm tài sản `foreign` | Tài sản ngoại tệ có thể lộ; số tiền viết thẳng vào câu vẫn tiếp tục được thêm mà không ai biết |
| 1 file 1,71 MB / 16.405 dòng | `wc -c index.html` | Đọc mã và review khó; chưa phải vấn đề hiệu năng (xem dưới) |
| Hiệu năng hiện ổn | `Health.build` ≈ 8 ms ở 1.110 giao dịch (gấp 10 lần fixture) | Chưa cần tối ưu; nên đo lại ở 10.000 giao dịch trước khi quyết |

### A8. Những điều đang làm tốt, cần giữ

- Hàng đợi `Advice` là **một nguồn duy nhất** cho Tổng quan, Khám sức khỏe và Cố vấn. Mỗi việc có bằng chứng, có đường dẫn; việc dựa trên ngưỡng chỉ hiện khi IPS đã ký.
- Engine thuần có test sandbox; số vàng P0–P4 đều đã kiểm chứng.
- Quyền riêng tư của gói Claude và cô lập hồ sơ Demo đều đã có test.

→ Lộ trình dưới đây **mở rộng đúng các nguyên tắc này**. Nó sửa những chỗ chính app đang tự vi phạm (A1–A3) trước khi thêm tính năng.

---

## PHẦN B — LỘ TRÌNH ĐỀ XUẤT

| Bản | Chủ đề | Sửa | Rủi ro | Công sức |
|---|---|---|---|---|
| **v1.37** (schema v14) | Một sự thật & an toàn dữ liệu | A1, A2, A3, A7 | Thấp | Vừa |
| **v1.38** | Khép vòng cố vấn | A4 | Thấp | Vừa |
| **v1.39** (schema v15) | Nghỉ hưu kiểu Việt Nam & dải rủi ro | A5, A6 | Trung bình (quy tắc pháp lý) | Lớn |
| **v1.40** | Nhập liệu & hộ gia đình (cần khảo sát trước) | — | Trung bình | Lớn |

### v1.37 — Một sự thật & an toàn dữ liệu

1. **Gộp dự báo dòng tiền.** Xóa `Planner.forecast`; thẻ 30 ngày ở trang Cố vấn và AIChat đều đọc `FinInputs.forecast(st, today, 30)`. Trước khi xóa, viết test truy nguyên khoản lệch 43,9 triệu, xác định cách tính nào đúng với từng loại khoản, rồi sửa trong engine.
2. **Gộp tự do tài chính và nghỉ hưu** thành một mô hình `retirementPlan` trong `FinEngine`:
   - Tham số chuyển từ `prefs.retire` vào `settings.ips.retire` (đồng bộ, sao lưu được). Migration tự chép giá trị cũ, nếu có.
   - `fiCard` và thẻ nghỉ hưu cùng đọc mô hình này. Thẻ FI trở thành một dòng tóm tắt của thẻ nghỉ hưu, không còn là một mô hình thứ hai.
   - Tuổi nghỉ không có giá trị mặc định ngầm: chưa nhập thì hiển thị "chưa đặt", theo đúng nguyên tắc IPS.
3. **AIChat dùng chung ngữ cảnh với gói Claude:** khối IPS ở đầu, cộng top 3 Việc cần làm (dùng chung `TopicBrief.ipsBlock` và hàng đợi). Lời dặn hệ thống thêm câu: "Tôn trọng ngưỡng IPS đã ký; muốn đề xuất vượt ngưỡng thì nói rõ là vượt".
4. **Khóa API theo hồ sơ, nằm dưới PIN:** lưu bằng khóa `finpilot.ai.key.v1:<profileId>`; khi bật PIN thì mã hóa cùng state. Hồ sơ Demo không có khóa.
5. **Sao lưu mã hóa:**
   - Tùy chọn "Mã hóa file sao lưu bằng mật khẩu": AES-GCM 256, khóa sinh từ mật khẩu bằng PBKDF2-SHA256, dùng lại `Lock.derive`.
   - Định dạng file: `{format:'finpilot-enc', v:1, salt, iter, iv, ct}`. Khôi phục nhận cả file rõ lẫn file mã hóa.
   - Khi đã bật PIN, tùy chọn mã hóa **bật sẵn**; muốn xuất file rõ thì phải xác nhận.
6. **CI GitHub Actions:** `node --test "tools/test_*.mjs"` (Playwright Chromium) và `node tools/check_release.mjs` chạy trên mọi PR và mọi lần push lên `main`.
7. **Chặn lộ số từ gốc:**
   - `tools/lint_privacy.mjs`: báo lỗi khi `Money.format(` hoặc `Money.compact(` nằm trong template string đưa vào `text:` hay đứng làm con của `h()` mà không có `C.money`. Có danh sách ngoại lệ cho vùng `.pub`.
   - `MoneyMask` nhận thêm ngoại tệ: `USD|EUR|JPY|\$|€`, và số có nhóm `1,200.50`.

> **✅ Đã làm — v1.37.0 (schema v14).** 84/84 test qua, `check_release` sạch. Các điểm lệch so với đặc tả:
> - **Dự báo:** giữ cách tính của engine; thẻ 30 ngày và Kế hoạch tuần cùng đọc `FinInputs.forecastView`. Khoản lệch 43,9 tr đến từ chỗ hai cách tính khác nhau về phạm vi tài khoản và về các khoản được đưa vào (trả thẻ, phí bảo hiểm năm). Từ cách cũ, engine giữ lại một điểm đúng: khoản định kỳ quá hạn chưa xử lý (tối đa 45 ngày) được dồn vào hôm nay, gắn nhãn "quá hạn". Trên dữ liệu mẫu, cả hai thẻ cùng ra số cuối kỳ 123.080.770 ₫ (bản cũ: 167.723.784 ₫).
> - **Giả định nghỉ hưu lưu ở `settings.retirement`,** không phải `settings.ips.retire`. Đây là giả định để thử kịch bản, không phải ngưỡng đã ký, nên không cần ký lại IPS khi đổi.
> - **Số năm tới tự do tài chính trên dữ liệu mẫu đổi từ 26,3 thành 27,6 năm.** Mô hình chung tính lợi suất thực theo Fisher, bước theo năm, và tính khoản để dành vào cuối năm, khớp với thẻ nghỉ hưu cũ. Lý do được ghi trong test.
> - **Sửa thêm một lỗi:** đổi PIN từng xóa khóa API đã lưu. Nay dùng `AIChat.rewrapKey()`, nên khóa được mã hóa lại.
> - **`lint_privacy` dùng mức trần** (`tools/privacy_baseline.json`, 297 chỗ) thay vì đòi về 0 ngay. Số chỗ chỉ được giảm, không được tăng.
> - **P5-T9:** chữ "tỷ giá USD" (không có số) không bị bọc. Ví dụ dùng trong test là "5.000 USD", "$1,200.50" và "€300".
> - **CI** (`.github/workflows/test.yml`) đặt `FINPILOT_REQUIRE_APP_TESTS=1`: thiếu Playwright thì báo lỗi, không lặng lẽ bỏ qua.

### v1.38 — Khép vòng cố vấn

1. **Đo kết quả lời khuyên:**
   - Mỗi `Advice` item khai báo `metric`, ví dụ `emergencyMonths`, `cardBalance`, `debtService`, `lifeGap`.
   - Khi bấm "Đã làm": lưu `{id, metric, before, at}` vào `settings.advisorState.outcomes`.
   - Sau 30 và 60 ngày, thẻ "Kết quả việc đã làm" hiện chỉ số trước và sau, **chỉ bằng số đo được**, không quy công.
2. **Họp CFO tự kiểm:** việc nào có `metric` và có điều kiện hoàn thành (ví dụ `cardBalance === 0`, `emergencyMonths >= target`) thì app gợi ý sẵn trạng thái. Người dùng vẫn là người bấm xác nhận.
3. **Nhắc từ hàng đợi:** `Notify` thêm loại `advice` cho các việc `critical`, và việc `important` có `dueDate` trong 30 ngày. Mỗi việc chỉ nhắc một lần cho mỗi mốc 30, 7 và 1 ngày. Việc đã tạm ẩn thì không nhắc.
4. **Báo cáo quý "Cố vấn đã làm được gì":** tổng hợp các khoản đo được, như lãi tránh được nhờ trả trước (tính bằng `FinEngine.prepay`), thuế giảm nhờ đòn bẩy đã áp dụng, quỹ dự phòng tăng thêm. Không có điểm số tổng hợp.

> **✅ Đã làm — v1.38.0 (schema v15).** 89/89 test qua, `check_release` sạch. Test mới: P6-T1 (engine) đến P6-T6. Các điểm lệch so với đặc tả:
> - **Chỉ số suy từ id của việc** (`Advice.metricFor`), không khai tay trong từng mục. Nhờ vậy việc đã biến khỏi hàng đợi (ví dụ việc chọn ở Họp CFO tháng trước) vẫn đo được. Có 6 chỉ số: thanh khoản (tháng), dư nợ từng khoản, trả nợ / thu nhập, bảo vệ còn thiếu, tỷ lệ tiết kiệm, phí bảo hiểm / thu nhập.
>   - Không làm `cardBalance` riêng: dư nợ thẻ đã đo qua `debtBalance` của việc "Nợ lãi cao".
>   - Việc không có chỉ số rõ (dữ liệu, thiết lập, lớp tài sản…) thì không lưu số đo.
> - **Số đo lưu ở `settings.advisorState.outcomes`** (schema v15, nên v1.39 sẽ là v16).
>   - Mốc 30 và 60 ngày được chốt khi mở app (`Advice.recordCheckpoints`), không đúng ngày thứ 30. Mở app muộn thì thẻ ghi rõ "chốt ngày …".
>   - Hoàn tác "Đã làm" thì xóa luôn số đo.
> - **Họp CFO:** việc đạt điều kiện theo dữ liệu hiện nhãn "Có vẻ đã xong" kèm nút "Xác nhận đã làm". Tóm tắt khi đóng họp chỉ đếm việc người dùng đã xác nhận.
> - **Nhắc:** việc khẩn không có hạn thì nhắc một lần (mốc `now`). Nội dung thông báo không chứa số tiền, vì có thể hiện trên màn hình khóa.
> - **Báo cáo quý:**
>   - Gồm số việc đã làm, thanh khoản và tổng dư nợ đầu/cuối quý, gốc đã trả (tách phần trả trước), và lãi tránh được nhờ trả trước. Lãi tránh được ước tính bằng `FinEngine.prepayVsInvest` trên dư nợ và kỳ hạn **hiện tại**.
>   - **Chưa đo thuế giảm nhờ đòn bẩy**, vì app chưa ghi lại đòn bẩy nào đã áp dụng. Thẻ ghi rõ điều này. Không có điểm tổng hợp.
> - Snapshot P0-T1 được ghi lại vì mỗi việc có thêm trường `metric`. Không con số nào đổi.

### v1.39 — Nghỉ hưu kiểu Việt Nam & dải rủi ro

1. **`FinEngine.bhxhPension({ gender, birthYM, contribYears, avgSalary, rules })`:**
   - Bộ quy tắc chỉnh được, giống `taxRules`: tuổi nghỉ theo lộ trình, tỷ lệ hưởng theo số năm đóng, mức trần, nguồn văn bản và ngày rà soát.
   - Kết quả: `{ retireAgeLegal, retireYM, ratePct, monthly (giá hôm nay), source }`.
   - Giao diện luôn kèm câu "Ước tính — đối chiếu sổ BHXH và văn bản hiện hành". Tiền lương bình quân đóng BHXH do người dùng nhập.
2. **Giai đoạn bắc cầu:** `retirementPlan` chia ba giai đoạn: tích lũy, bắc cầu (đã thôi việc, chưa có lương hưu), hưởng lương hưu. Lương hưu chỉ trừ vào nhu cầu chi từ giai đoạn thứ ba. Thẻ nghỉ hưu nói rõ "cần X tỷ để đi qua N năm bắc cầu".
3. **Dải kết quả bằng Monte Carlo có seed:**
   - `FinEngine.prng(seed)` (mulberry32) và `simulate({ years, meanPct, volPct, paths: 1000, seed })`.
   - Kết quả thuần, tái lập được: cùng seed cho cùng kết quả, kiểm bằng test.
   - Lợi suất kỳ vọng và độ biến động lấy từ IPS, chưa nhập thì không chạy.
   - Hiện các phân vị **P10 / P50 / P90**, **không** hiện "xác suất thành công X%" như một lời phán (xem Phần C).

> **✅ Đã làm — v1.39.0 (schema v16).** 96/96 test qua, `check_release` sạch. Test mới: P7-T1, P7-T2, P7-T4, P7-T5 (engine) và P7-T3, P7-T6, P7-T7 (app). Số vàng chép từ văn bản:
> - **Tuổi nghỉ:** BLLĐ 2019 Điều 169 khoản 2 và bảng Phụ lục I Nghị định 135/2020/NĐ-CP (nam 60 tuổi 3 tháng năm 2021, +3 tháng/năm đến 62; nữ 55 tuổi 4 tháng, +4 tháng/năm đến 60). Test so 11 dòng của Phụ lục I, ví dụ nam sinh 10/1961 nghỉ ở 60 tuổi 6 tháng, hưởng từ 5/2022.
> - **Điều kiện và tỷ lệ:** Luật BHXH 41/2024/QH15 (đối chiếu văn bản hợp nhất 19/VBHN-VPQH ngày 12/02/2026), Điều 64 (đủ 15 năm), Điều 66 khoản 1 (nữ 45% ứng 15 năm, nam 45% ứng 20 năm, +2%/năm, tối đa 75%; nam 15 đến dưới 20 năm: 40% + 1%/năm), Điều 5 khoản 6 (tháng lẻ 1–6 tính nửa năm, 7–11 tính một năm), Điều 68 (trợ cấp một lần 0,5 tháng lương mỗi năm vượt 35/30 năm; 2 tháng cho năm đóng thêm sau tuổi nghỉ), Điều 31 khoản 1 điểm đ (trần 20 lần mức tham chiếu).
> - Các điểm lệch so với đặc tả:
>   - Tách thêm `FinEngine.vnRetireAge` và `bhxhRateYears` khỏi `bhxhPension`; kết quả có thêm `lumpSum`, `pensionYM`, `eligible`.
>   - Quy tắc là **một bộ** (`settings.bhxhRules`), không phải danh sách theo ngày hiệu lực như thuế. Sửa ở Cài đặt → Thuế; sai cấu trúc thì về mặc định.
>   - Không mô hình nghỉ sớm do suy giảm khả năng lao động (Điều 65, 66 khoản 3), nghề đặc thù hay lực lượng vũ trang. Thẻ quy tắc ghi rõ.
>   - Thiếu tháng sinh thì giả định tháng 12 (hưởng muộn nhất, phía an toàn). Trần lương áp lên bình quân theo giá hôm nay là xấp xỉ.
>   - "Lương hưu / thu nhập khác" cũ đổi nhãn thành "Thu nhập khác khi nghỉ", tính từ tuổi nghỉ. Lương hưu BHXH tính riêng, từ tháng hưởng theo luật, năm chuyển tiếp tính theo phần năm.
>   - Monte Carlo dùng lợi suất năm log-normal, seed cố định 20261219, 1.000 kịch bản. Chỉ chạy khi lợi suất kỳ vọng do người dùng đặt (IPS hoặc thẻ nghỉ hưu) **và** có độ biến động mới trong IPS (`ips.returnVolPct`). Hiện P10/P50/P90 lúc nghỉ và cuối đời, cùng tuổi hết tiền ở P10; không có "xác suất thành công".
> - Snapshot P0-T1 ghi lại vì IPS có thêm `returnVolPct: null`. Không con số nào đổi.

### v1.40 — Nhập liệu & hộ gia đình (cần khảo sát trước khi đặc tả)

Phần này chưa đủ dữ liệu để viết đặc tả. Đề xuất đo trước:
- **Hộp duyệt giao dịch:** dán nhiều SMS hoặc thông báo ngân hàng một lần, tự khớp với khoản định kỳ, đánh dấu trùng. Trước hết cần đo tỷ lệ tự nhận diện hiện tại của `SmsParse` và `StmtImport` trên mẫu thật (đã ẩn danh).
- **Xem chung hộ gia đình:** gộp chỉ đọc hai hồ sơ để xem tài sản ròng và dòng tiền chung. `Shared` hiện chỉ chia khoản chi chung.
- **Open API ngân hàng:** NHNN đã có khung quy định về giao diện lập trình ứng dụng mở (Thông tư 64/2024/TT-NHNN — *cần kiểm chứng phạm vi và lộ trình*). Muốn dùng thì phải có máy chủ trung gian, trái với nguyên tắc offline của app. Chỉ nghiên cứu khả thi, chưa cam kết.


> **✅ Đã làm — v1.40.0 (schema giữ v16, không thêm trường dữ liệu).** 101/101 test qua, `check_release` sạch. Test mới: P8-T2, P8-T5 (engine) và P8-T1, P8-T3, P8-T4 (app).
> - **Đo trước rồi mới làm:**
>   - Chưa có mẫu thật đã ẩn danh, nên bản này đo trên **bộ mẫu tổng hợp** `tools/fixtures/sms_samples.json`. Bộ mẫu có 40 tin dương theo định dạng phổ biến của 19 ngân hàng, 2 ví và thẻ tín dụng (VCB, Techcombank, MB, ACB, BIDV, VPBank, VietinBank, Sacombank, TPBank, Agribank, HDBank, SHB, OCB, Eximbank, SeABank, LPBank, Cake, Timo, VIB; MoMo, ZaloPay), kèm 4 tin không phải giao dịch (OTP, khuyến mãi, nhắc nợ). Số tài khoản và tên trong mẫu đều bịa.
>   - Bản v1.39 đọc đúng **36/40** tin. Cả 4 tin sai là tin ví điện tử và thẻ ghi số tiền không dấu, kiểu "đã thanh toán 150.000đ".
>   - Sau khi sửa, app đọc đúng **40/40** tin và không nhận nhầm tin nào trong 4 tin không phải giao dịch.
>   - Đọc thêm được số tài khoản viết sau tên ngân hàng, có khoảng trắng giữa chữ số, và đuôi thẻ. Nội dung giao dịch không còn sót ngày giờ.
>   - **Vẫn cần một bộ mẫu thật đã ẩn danh** để biết tỷ lệ thực tế. Bộ mẫu tổng hợp chỉ là lưới chống lùi.
> - **Hộp duyệt** nằm ngay trong hộp "Dán tin nhắn" và "Nhập sao kê", không tách thành màn hình riêng:
>   - Dòng trùng ngay trong lần dán (`FinEngine.batchDupes`) được bỏ chọn sẵn, gắn nhãn "trùng dòng N trong lần dán". Đây là trường hợp dán cùng một tin hai lần, hoặc có cả SMS lẫn thông báo đẩy của cùng một giao dịch.
>   - Khoản khớp kỳ định kỳ chưa ghi (`FinEngine.matchRecurring`) được gắn vào kỳ đó qua `recurringId` và `recurringDate`, danh mục lấy theo khoản định kỳ. Điều kiện khớp: cùng chiều tiền, cùng tài khoản, số tiền lệch không quá 5%, ngày nằm trong khoảng 7 ngày trước đến 10 ngày sau kỳ.
>   - Chỉ khớp khoản định kỳ loại thu hoặc chi. Khoản trả nợ và chuyển khoản định kỳ cần tách gốc/lãi hoặc tài khoản đích, nên chưa khớp.
> - **Xem chung hộ gia đình** (thẻ ở Trợ lý → Tổng quan):
>   - Đọc **file sao lưu** của người kia, kể cả file mã hóa. Chỉ giữ trong bộ nhớ: không ghi vào dữ liệu, không đồng bộ, không lưu vào tùy chọn, tải lại trang là mất.
>   - Không đọc hồ sơ khác trên cùng thiết bị, vì hai người thường dùng hai máy.
>   - `FinEngine.householdSum` cộng tài sản ròng, thanh khoản, thu, chi và trả nợ. Tỷ lệ để dành và trả nợ / thu nhập tính trên tổng, không lấy trung bình các tỷ lệ.
>   - Thẻ ghi rõ ba giới hạn: tiền hai người chuyển cho nhau bị tính hai lần, quỹ chung tính theo người trả, tài sản đứng tên chung mà cả hai cùng ghi bị cộng hai lần.
> - **Open API — khảo sát, không làm:**
>   - Thông tư 64/2024/TT-NHNN ban hành 31/12/2024, hiệu lực 01/3/2025 (theo trang văn bản của NHNN). Thông tư cho ngân hàng mở giao diện cho **bên thứ ba có thỏa thuận với ngân hàng** (fintech, ví điện tử, ngân hàng khác).
>   - Bên thứ ba là bên xử lý dữ liệu, chỉ dùng trong phạm vi đã thỏa thuận và khi khách hàng đồng ý. Khách hàng rút lại sự đồng ý được.
>   - Một app cá nhân chạy offline, không có máy chủ và không có hợp đồng với ngân hàng thì không thể là bên thứ ba đó. Muốn dùng Open API phải thành một sản phẩm khác (Phần C). Kết luận: tiếp tục đi đường dán SMS/thông báo và nhập sao kê.

---

## PHẦN C — KHÔNG NÊN LÀM

- **Không đưa ra "xác suất thành công" như một lời phán.** Con số "78% đạt mục tiêu" dễ bị hiểu là cam kết, và nó phụ thuộc hoàn toàn vào giả định lợi suất. Chỉ hiện dải phân vị kèm giả định.
- **Không khuyến nghị mua hay bán mã cụ thể**, không chấm điểm cổ phiếu. App là CFO của gia đình, không phải môi giới.
- **Không thêm backend hay tài khoản người dùng** để giải quyết nhập liệu. Nếu v1.40 cần máy chủ thì đó là một sản phẩm khác và phải quyết riêng.
- **Không tự gửi dữ liệu ra ngoài.** AIChat và gói Claude vẫn chỉ chạy khi người dùng bấm, mặc định tắt số tiền.
- **Không tách `index.html` thành dự án có bước build** chỉ vì file lớn. Bản một file chạy offline là điểm mạnh; lint, test và CI giải quyết được rủi ro chính mà không mất điểm mạnh này.

---

## PHẦN D — GOLDEN TESTS ĐỀ XUẤT CHO v1.37

| Case | Kiểm tra | Kỳ vọng |
|---|---|---|
| 🆕 P5-T1 | Thẻ 30 ngày (trang Cố vấn) và `FinInputs.forecast(st, T, 30)` trên fixture | Cùng một chuỗi số dư; `Planner.forecast` không còn tồn tại |
| 🆕 P5-T2 | Truy nguyên khoản lệch 43,9 tr | Có test cho từng loại khoản (thẻ, định kỳ quá hạn, chi biến đổi, tài khoản mục tiêu) chốt cách tính đúng |
| 🆕 P5-T3 | Migration `prefs.retire` → `settings.ips.retire` | Giá trị cũ được giữ; chạy hai lần cho cùng kết quả; `integrity().errors = []` |
| 🆕 P5-T4 | Thẻ FI và thẻ nghỉ hưu cùng đọc `retirementPlan` | Cùng con số mục tiêu; đổi SWR trong IPS thì cả hai cùng đổi |
| 🆕 P5-T5 | Ngữ cảnh AIChat | Chứa `## Kế hoạch tài chính của tôi (IPS)` và top 3 Việc cần làm; tắt số tiền thì không có số tiền (dùng lại regex của P4-T3) |
| 🆕 P5-T6 | Khóa API theo hồ sơ | Hồ sơ Demo không đọc được khóa của hồ sơ chính; bật PIN thì không còn khóa dạng rõ trong `localStorage` |
| 🆕 P5-T7 | Sao lưu mã hóa: xuất rồi nhập lại | Dữ liệu sau khi nhập giống hệt; sai mật khẩu thì báo lỗi, không ghi đè; file rõ cũ vẫn nhập được |
| 🆕 P5-T8 | File mã hóa không chứa văn bản rõ | Không có tên tài khoản, tên giao dịch hay số tiền nào của fixture trong file |
| 🆕 P5-T9 | `MoneyMask` với ngoại tệ | "1.200 USD", "$1,200.50", "€300" được bọc; "Top 10 USD" (không có số tiền) thì không |
| 🆕 P5-T10 | `lint_privacy` | Bắt được một ca cố ý viết sai trong fixture lint; mã hiện tại không có lỗi (hoặc có danh sách ngoại lệ được duyệt) |
| 🆕 P5-T11 | CI | Workflow chạy được trên một PR mẫu; thất bại khi bản offline không trùng `index.html` |

Test cho v1.38 và v1.39 sẽ viết khi đặc tả từng bản. Riêng `bhxhPension` cần số vàng lấy trực tiếp từ văn bản luật hiện hành, kèm điều khoản, trước khi viết mã.

---

## PHẦN E — THỨ TỰ ƯU TIÊN

1. **v1.37 mục 5–6** (sao lưu mã hóa, CI): rủi ro thật, công sức nhỏ, nên làm trước.
2. **v1.37 mục 1–4** (một sự thật, AIChat): sửa những chỗ app tự mâu thuẫn, nền tảng cho mọi lời khuyên sau này.
3. **v1.38** (khép vòng): biến cố vấn từ "danh sách việc" thành "việc có kết quả đo được".
4. **v1.39** (BHXH, dải rủi ro): giá trị lớn nhưng cần đối chiếu pháp lý cẩn thận.
5. **v1.40**: chỉ làm khi đã có số đo về nhập liệu.
