# FinPilot Offline — PRD + Tech Spec v1.33 → v1.36 · **Bản phản biện & hoàn thiện (rev2)**

**Ngày rà soát:** 19/12/2026  
**Đối chiếu với:** mã nguồn thật `index.html` v1.32.1 (`SCHEMA_VERSION = 9`), không chỉ với bản PRD gốc.  
**Mục tiêu:** Đưa FinPilot từ "Kế toán trưởng + Sổ tay kỷ luật" thành **"Cố vấn tài chính theo nguyên tắc của chính bạn"**: tính đúng, giải thích được, đo được hậu quả trước khi quyết. Vẫn chạy 100% trên máy.

> **Cách đọc tài liệu này**
> - **Phần A**: phản biện bản PRD gốc. Mỗi điểm có mức độ: 🔴 *chặn triển khai*, 🟠 *sai số tài chính*, 🟡 *nên sửa*.
> - **Phần B**: tầm nhìn mới cho vai trò cố vấn và 6 nâng cấp đáng giá nhất.
> - **Phần C**: đặc tả đã sửa cho từng Phase, dùng đúng tên trường hiện có trong code.
> - **Phần D**: bộ Golden Tests đã sửa và bổ sung (số liệu đã chạy kiểm chứng bằng Node 22).
> - **Phần E**: câu lệnh giao việc cho Claude Code (thay mục 5 của PRD gốc).

---

## PHẦN A — PHẢN BIỆN BẢN PRD GỐC

### A1. Lệch với kiến trúc thực tế (🔴 chặn triển khai)

| # | PRD gốc giả định | Thực tế trong repo | Hệ quả nếu làm theo PRD |
|---|---|---|---|
| A1.1 | Có `src/engine/*.js`, bundler, "production build", unit tests | **Một file duy nhất** `index.html` (~14.350 dòng, 1,4 MB), JS thuần trong 1 thẻ `<script>`, không `package.json`, không bundler, không test runner. `FinPilot_Offline.html` là bản sao y hệt để mở bằng `file://`. | Claude Code sẽ dựng React/Vite hoặc tách file, làm vỡ chế độ mở offline 1 file và service worker (`sw.js` chỉ cache `index.html`). |
| A1.2 | "IndexedDB Schema v9 → v10" | IndexedDB luôn ở **version 1**, chỉ có 1 store `kv`. Mỗi hồ sơ là **một cục JSON** (`state`, `state:<id>`). `SCHEMA_VERSION` là số phiên bản **của JSON**, không phải của IndexedDB. | Viết `onupgradeneeded` v10 là sai chỗ. Migration thật nằm ở `Model.dataset()` / các hàm `Model.category()`, `Model.debt()`… (chuẩn hóa mềm khi tải). |
| A1.3 | `importBackupJSON()` chạy chuỗi `v9→v10→…` | `ImportExport` + `App.normalizeLoaded()` đã chuẩn hóa mềm mọi phiên bản cũ. **Rủi ro thật nằm ở chiều ngược lại:** bản cũ mở dữ liệu mới thì chuyển sang *chỉ đọc*, còn `SyncService.parseRemote()` **từ chối** file Drive có `schemaVersion` mới hơn. | Bản PRD gốc tăng schema **4 lần trong 4 bản**. Mỗi lần tăng, máy nào chưa cập nhật sẽ ngừng đồng bộ. Cần quy tắc phát hành (xem C0.3). |
| A1.4 | `Profile.isDemo` là trường trong schema v13 | Danh sách hồ sơ nằm ở `localStorage['finpilot.profiles.v1']`, **ngoài** JSON dữ liệu. Cấu hình đồng bộ cũng tách theo hồ sơ (`finpilot.sync.v1:<id>`). | Không cần tăng schema cho `isDemo`. Nhưng **phải chặn bật đồng bộ Drive trên hồ sơ Demo**, nếu không dữ liệu mẫu có thể bị đẩy lên Drive của người dùng. |
| A1.5 | Tên trường: `Category.type`, `Holding.ticker/quantity`, `Debt.principalRemaining/annualInterestRate`, `DocumentReminder.category/dueDate` | Code dùng `category.kind`, `category.expenseNature`; `holding.symbol/qty/avgCost/manualPrice/sector/trades[]`; `debt.initialBalance + adjustments` (dư nợ **tính** qua `Ledger.debtBalances`), `debt.interestRate`, `debt.termMonths`, `debt.rateType`; giấy tờ ở `settings.docs[] {kind, due, amount, repeat}`. | Đặt tên theo PRD sẽ sinh ra **2 nguồn sự thật** cho cùng một dữ liệu. |

### A2. Trùng chức năng đã có từ v1.20–v1.32 (🔴 tạo 2 nguồn sự thật)

| Đề xuất của PRD | Đã có trong code | Kết luận |
|---|---|---|
| `Category.expenseTier` (essential / lifestyle / financial) | `category.expenseNature` (`essential`/`flexible`/`financial`, từ v1.23) và `RBI.natureByName()` tự suy theo tên, đã phủ "trả góp", "bảo hiểm", "phí thẻ"… | **Bỏ `expenseTier`.** Dùng lại `expenseNature`, chỉ đổi nhãn UI thành "Sinh tồn / Lối sống / Tài chính". |
| Thẻ tín dụng là **loại tài khoản** `credit_card` với `creditLimit/statementDay/dueDay` | Thẻ là **khoản nợ** `DEBT_TYPES.credit_card` với `stmtDay`, `dueDay`, `creditLimit` (`Model.cardCycle`), có sẵn kỳ sao kê, tỷ lệ dùng hạn mức (dòng ~12655), lịch hạn trả (v1.32). | **Bỏ.** Thêm loại tài khoản sẽ phá sổ cái (số dư âm, chuyển khoản trả thẻ bị đếm 2 lần). Chỉ thêm `includeInCardReserve`, `minPaymentPct` vào `debt`. |
| 4 thẻ mới ở `#/health` (Runway, DTI, DSCR, Động cơ TS ròng) | `Pages.health` đã có: Tài sản ròng, Tỷ lệ tiết kiệm, Quỹ dự phòng riêng, **Thanh khoản (runway)**, **Trả nợ/thu nhập (DSR ≈ DTI)**, Nợ/tổng tài sản, Mã lớn nhất/TS ròng, Sinh dòng tiền, Thu nhập thụ động/chi tiêu, cùng danh sách "Việc tiếp theo". | **Nâng cấp thẻ hiện có, không thêm thẻ trùng.** Chỉ thêm DSCR và Động cơ TS ròng. |
| `AssetLayerV11 { id, name, targetWeightPct, driftTolerancePct }` | Lớp tài sản là **6 khóa cố định** (`Layers.KEYS`: reserve, defensive, income, growth, risk, use). Mục tiêu nằm ở `settings.layerPlan.targets{}` và biên độ ở `layerPlan.band` (mặc định 5). | **Bỏ entity mới.** Engine tái cân bằng đọc trực tiếp `layerPlan`. |
| `Holding.sector` + bảng mapping VN30 | Đã có `holding.sector`, nhưng đây là **id tham chiếu tới collection `sectors`** (hồ sơ ngành v7, `Validation` cảnh báo nếu id không tồn tại), không phải chữ tự do. Có thêm `holding.targetPct`. | Bảng mapping chỉ dùng để **gợi ý**: khi người dùng bấm áp dụng, tạo (hoặc dùng lại) hồ sơ ngành tương ứng rồi gắn id. Không ghi đè. |
| Collection mới `PortfolioCashflow` cho XIRR | `holding.trades[]` (ngày, mua/bán, KL, giá, **phí + thuế `f`**), giao dịch `type:'investment'` (`direction` in/out) và giao dịch cổ tức (`isDividendCat`). | **Không tạo collection.** Dòng tiền XIRR được **suy ra** từ dữ liệu sẵn có. Nhập tay riêng sẽ lệch với sổ lệnh. |
| `safeDCA` mới có khấu trừ thẻ | `CapitalWaterfall.compute()` đã có Tầng 1–2–3, `safeDcaAmount`, `availableCash = Discipline.spendable().available` (đã trừ **chi cố định sắp tới** từ `recurring`, gồm cả `debt_payment`). | Sửa công thức trong `CapitalWaterfall`, không viết hàm song song. Xem lỗi đếm trùng ở A3.1. |
| `Debt.interestMode` fixed / floating | Đã có `debt.rateType` (`fixed`/`floating`) và nguyên tắc `noFloatingDebt` trong `layerPlan`. | Mở rộng `rateType`, không tạo trường song song. |
| Gói cho Claude (3 chế độ) | `Brief.render()` + `BriefData.collect()` đã có. Mặc định **không kèm số tiền**, không kèm ghi chú nhật ký, có sẵn lời dặn "không khuyến nghị mua/bán mã cụ thể" và "nguyên tắc của tôi thắng". | Mở rộng `Brief` thành 3 chế độ, giữ nguyên các lời dặn đang có. |
| `DocumentReminder.insuranceType/coverageAmount/annualPremium` | `settings.docs[]` có `kind` (`life_ins`, `vehicle_ins`, `home_ins`…) và `amount` (phí). | Thêm `coverage`, `policyKind` vào `docs`; dùng lại `amount` làm phí năm. |
| `isOneOff` | Đã có `txn.isOneOff` và bộ lọc nhiễu `rptExOneOff` ở Báo cáo. | Dùng lại. Nhưng **không được loại bỏ hẳn** khỏi burn rate (xem A3.4). |

### A3. Sai số tài chính và logic (🟠)

**A3.1 — Thẻ tín dụng bị trừ 2–3 lần trong `safeDCA`.**
Dư nợ thẻ (lãi ~25–36%/năm) đã nằm trong **Tầng 2** (`shortfall2`) khi `interestRate ≥ highInterestThreshold`. Nếu người dùng tạo giao dịch định kỳ trả thẻ, khoản đó cũng đã bị trừ trong `spendable.fixed`. Công thức PRD (`availableCash − cardReserve − tier1 − tier2`) trừ thêm lần nữa.
*Ví dụ:* tiền khả dụng 30tr, thẻ nợ 12tr lãi 30%, Tầng 1 thiếu 5tr. PRD ra `safeDCA = 1tr`, đúng phải là **13tr**.
→ `cardReserve` chỉ gồm phần dư nợ thẻ **chưa** nằm trong Tầng 2 và **chưa** có lịch trả định kỳ trong kỳ (test P1-T6, P1-T7).

**A3.1b — (phát hiện khi làm Phase 0, đã tái hiện trên fixture) Thẻ trả đủ mỗi tháng vẫn khóa DCA.**
Tầng 2 hiện coi **toàn bộ** dư nợ thẻ là "nợ lãi cao 30%", kể cả chi tiêu *trong kỳ*, chưa đến hạn và không chịu lãi. Người dùng trả đủ sao kê mỗi tháng gần như **không bao giờ** mở được Tầng 3 (fixture: 4,5tr quẹt thẻ trong tháng 12 khóa lệnh DCA 8tr).
→ Tầng 2 chỉ tính phần thẻ **đang chịu lãi**: dư nợ sao kê đã quá `dueDay` chưa trả hết (revolving). Phần trong kỳ và phần sao kê chưa đến hạn đi vào `cardReserve`. Sửa cách này giải quyết cả đếm trùng (A3.1) lẫn khóa nhầm (test P1-T6b).

> **Ngữ nghĩa `safeDcaAmount` của app:** chỉ khác 0 khi **cả** Tầng 1 và Tầng 2 đã đạt (`gatesOpen`). Số "tiền còn lại sau các tầng" mà PRD gốc gọi là `safeDCA` tương ứng với `afterGates` trong `FinEngine.waterfallTiers`. Các test P1-T4/T6 bên dưới dùng `afterGates`.

**A3.2 — Runway "sinh tồn" bỏ quên nghĩa vụ trả nợ.**
Khi mất thu nhập, khoản vay nhà vẫn phải trả. Với Hồ sơ Demo (sinh tồn 18tr, trả nợ 16tr), PRD báo runway gấp gần **2 lần** thực tế. Bản thân Stress-Test của PRD lại cộng nợ vào (`mandatoryOutflow`), nên hai con số mâu thuẫn nhau.
→ `survivalBurn = essential + nghĩa vụ trả nợ theo hợp đồng`. Giữ thêm "Runway sinh hoạt" (không tính nợ) như chỉ số phụ.

**A3.3 — DTI dùng số *thực trả* trong kỳ nên dao động mạnh.**
Tháng nào trả trước hạn 200tr thì DTI vọt lên 400%. Tháng quên ghi thì DTI về 0.
→ Ưu tiên **nghĩa vụ hợp đồng**: PMT tính từ `termMonths`, lãi suất và dư nợ; với thẻ là `minPaymentPct × dư nợ`. Chỉ khi thiếu dữ liệu mới dùng bình quân thực trả 3 tháng và loại các giao dịch đánh dấu `prepay`. Ghi rõ nguồn số trên UI.

**A3.4 — Loại bỏ `isOneOff` làm burn rate thấp hơn thực tế.**
Tết, học phí, phí bảo hiểm năm, đăng kiểm là chi phí *không đều* nhưng *chắc chắn*. Bỏ đi thì runway và tỷ lệ tiết kiệm trông đẹp giả.
→ Thêm **quỹ chìm (sinking fund)**: `annualIrregular / 12`, lấy từ `settings.docs[].amount` theo chu kỳ `repeat`, mục tiêu `GOAL_TYPES.annual` và bình quân 12 tháng của các khoản `isOneOff` có danh mục `essential`.

**A3.5 — Động cơ tài sản ròng gom mọi sai lệch vào "Định giá".**
`investmentEngine = ΔNW − savings` sẽ chứa cả khấu hao xe, giao dịch quên ghi và điều chỉnh số dư (`type:'adjustment'`).
→ Tách 3 thanh: **Tiết kiệm**, **Định giá thị trường** (biến động `history` tài sản + giá cổ phiếu) và **Điều chỉnh & chưa giải thích**. Lấy `nwStart/nwEnd` từ collection `snapshots` sẵn có.

**A3.6 — XIRR:**
- Golden test **P2-T2 sai**: kết quả đúng là **16,19%**, không phải 16,32% (đã kiểm bằng bisection 200 vòng; NPV tại 16,19% ≈ 0).
- Không quy năm cho kỳ dưới 365 ngày. Lợi nhuận 5% trong 40 ngày quy năm ra ~56%, gây hiểu lầm và trái chuẩn GIPS. Dưới 1 năm thì hiển thị **lợi nhuận kỳ**, quy năm chỉ để tham khảo.
- PRD không nói phải thêm **giá trị thị trường hôm nay** làm dòng tiền dương cuối cùng.
- So với "lãi tiết kiệm 5,5%" là so táo với cam. Đúng hơn là **đối chứng cùng dòng tiền**: "nếu từng khoản nạp đó gửi tiết kiệm 5,5% thì hôm nay có X", rồi so với giá trị thật.

**A3.7 — Tái cân bằng:**
- `Math.round` từng dòng khiến tổng gợi ý ≠ `newCash`. Phần dư phải dồn vào lớp thiếu nhiều nhất.
- Không quan tâm lô 100 cp (HOSE).
- Lớp `use` (nhà, xe đang dùng) phải loại khỏi nền tính.

**A3.8 — "Sốc lãi suất" trộn 2 thứ khác nhau.**
Hết ưu đãi rồi thả nổi là sự kiện **chắc chắn có ngày**, không phải cú sốc. Biến `isPastPromo` cũng không được định nghĩa.
→ Tách 2 bước: (1) **Dự phóng tái định giá** (`refRate + margin` sau `promoEndDate`), (2) **Sốc +X%** cộng thêm lên các khoản thả nổi.
*Demo:* 1,2 tỷ, còn 144 tháng. PMT 7,5% = 12,66tr, sau tái định giá 10% là 14,34tr (**+1,68tr/tháng, +13%**), sốc thêm +2% lên 15,76tr.

**A3.9 — Sốc thị trường một tỷ lệ cho mọi tài sản rủi ro là quá thô.**
Cổ phiếu, crypto, vàng, BĐS phản ứng khác nhau. Ở Việt Nam, cú sập thị trường thường **đi cùng** giảm thu nhập (2008, 2011, 2022).
→ Đặt mức sốc theo **lớp**, và thêm **Kịch bản kép** (thu nhập −50% kéo dài 6 tháng, cùng lúc lớp Tăng trưởng −35%, lớp Rủi ro −60%).

**A3.10 — "Cân nhắc mua lớn" thiếu chi phí thật:**
- Chi phí sở hữu hằng tháng (xe: bảo hiểm, gửi xe, xăng, bảo dưỡng) và khấu hao.
- Phí "trả góp 0%" (phí chuyển đổi 1–3%). *Ví dụ:* 30tr, 0%, 12 kỳ, phí 3% thì lãi thực ≈ **5,66%/năm**.
- Chi phí cơ hội phải tách **danh nghĩa** và **thực** (trừ lạm phát). 100tr với 10%/năm sau 10 năm = 259,4tr danh nghĩa, nhưng chỉ **≈175,2tr sức mua hôm nay** nếu lạm phát 4%.
- `fireDelayMonths` đặt tên sai. Đó là "**số tháng tiết kiệm bị tiêu tốn**", không phải số tháng chậm nghỉ hưu.
- Ngưỡng DTI 35% và "3 tháng" được **cố định trong code**, trái với triết lý hiện tại của app (xem A4).

**A3.11 — Trả nợ trước hạn hay đầu tư:**
- Phải dùng **lộ trình lãi suất tương lai** (sau ưu đãi), không dùng lãi đang hưởng ưu đãi. Với Demo, dùng 7,5% sẽ đánh giá thấp lợi ích trả nợ.
- Cách quy đổi đúng là **IRR của dòng tiền chênh lệch** (bỏ ra `prepay + phạt` hôm nay, nhận lại các kỳ trả được bớt). *Demo (sau tái định giá 10%):* trả trước 200tr, phạt 2% thì IRR ≈ **9,81%/năm** danh nghĩa, tiết kiệm lãi ≈ 361,5tr, tất toán sớm **39 tháng** (kỳ 105 thay vì 144).
- Phí phạt ở ngân hàng Việt Nam thường **giảm dần theo năm** (3% → 2% → 1% → 0%). Cần dạng bậc thang, và gợi ý "chờ đến mốc X sẽ hết phạt".
- Hằng số "−1,5" phải thành **phần bù rủi ro do người dùng đặt**. Thêm điều kiện chặn: không gợi ý trả trước nếu sau khi trả, Tầng 1 bị thủng.

**A3.12 — Lỗ hổng bảo vệ (Protection Gap):**
- Công thức chưa trừ **tài sản thanh khoản và đầu tư sẵn có**, chưa cộng **mục tiêu giáo dục con**, và áp cho cả người **không có người phụ thuộc** (người này thường không cần bảo hiểm nhân thọ lớn).
- Chưa tách **bảo hiểm liên kết đầu tư (ILP)**. Ở Việt Nam, phần lớn phí ILP là tiết kiệm/đầu tư chứ không phải bảo vệ, và có phí hủy hợp đồng cao. Đây là rủi ro tiêu dùng nổi cộm từ năm 2023, nên cố vấn phải cảnh báo.
- Sức khỏe và bệnh hiểm nghèo cần một chỉ số khoảng trống riêng.

**A3.13 — Thuế TNCN trong PRD đã lỗi thời (🔴 với tính năng thuế).**
- **Luật Thuế TNCN số 109/2025/QH15** (cùng Nghị quyết 110/2025/UBTVQH15): giảm trừ bản thân **15,5tr/tháng**, người phụ thuộc **6,2tr/tháng**, biểu thuế **5 bậc**: ≤10tr: 5%; 10–30tr: 10%; 30–60tr: 20%; 60–100tr: 30%; >100tr: 35%. Áp dụng cho kỳ tính thuế năm 2026.
- **Trần bảo hiểm có 2 mức, không phải 1:** BHXH + BHYT (8% + 1,5%) tính trên tối đa **20 × lương cơ sở**. Lương cơ sở là 2,53tr từ 01/7/2026 (NĐ 161/2026), nên trần **50,6tr**; trước đó là 46,8tr. BHTN (1%) tính trên tối đa **20 × lương tối thiểu vùng** (Vùng I: 5,31tr, trần 106,2tr).
- → Golden test P4-T2 phải sửa (gross 40tr: thuế **1.530.000 ₫**, thực nhận **34.270.000 ₫**). Bảng thuế phải **có phiên bản theo ngày hiệu lực**, để còn quyết toán được năm cũ.
- "PIT Optimizer" trong PRD thực ra chỉ là máy tính thuế. Các đòn bẩy tối ưu thật: đăng ký người phụ thuộc, quỹ hưu trí tự nguyện (được trừ, có trần), từ thiện, quyết toán để hoàn thuế.

**A3.14 — Dữ liệu Demo tự mâu thuẫn.**
Vay 1,2 tỷ, 7,5%, 144 tháng: lãi kỳ đầu 7,5tr là đúng, nhưng gốc phải là **5,16tr** (PMT 12,66tr), không phải 8,5tr. Dư nợ trong 6 tháng phải giảm đúng theo sổ cái. Ngoài ra, hạn ưu đãi `today + 45` có nghĩa là các tháng lịch sử đều nằm trong kỳ ưu đãi. Hợp lý, nhưng cần ghi rõ.

**A3.15 — Kiểm tra ẩn số tiền (P4-T3) chưa đủ.**
Số tiền rò rỉ chủ yếu qua **chữ do người dùng gõ**: tên mục tiêu "Mua nhà 3 tỷ", tên nợ "Vay anh Nam 200tr", nguyên tắc viết tay. Regex trên số cuối cùng không bắt được nếu template vô tình chèn tên.
→ Cần hàm `sanitizeFreeText()` (che `\d+([.,]\d+)?\s*(k|nghìn|tr|triệu|tỷ|đ|₫|vnd)`) và **fuzz test**.

### A4. Xung đột triết lý sản phẩm (🟠, quan trọng nhất về vai trò cố vấn)

Code hiện tại tuyên bố rõ: *"FinPilot không đặt sẵn ngưỡng mới và không khuyến nghị đầu tư — chỉ báo sự thật từ dữ liệu"* và *"Ngưỡng do bạn đặt"* (`Pages.health`). Kỷ luật còn có cơ chế **hỏi lý do hoặc chờ 72 giờ** trước khi nới lỏng cam kết.

Bản PRD gốc lại đưa vào **phán quyết cứng** (`verdict: red/green`, "Khuyên ưu tiên trả nợ") với **ngưỡng cố định** (DTI 30/40/35%, DSCR 1,25/2,0, phí BH 8/10%, "−1,5"). Làm vậy sẽ:
1. Phá niềm tin đã xây (app tự mâu thuẫn với chính nó).
2. Biến FinPilot thành "người khuyên" mà không có bối cảnh, khiến người dùng hoặc bỏ qua, hoặc làm theo một cách mù quáng.

**Cách nâng vai trò cố vấn mà không phá triết lý:** mọi lời khuyên phải *truy được về nguyên tắc người dùng đã ký*. Ngưỡng ngành (DTI 40%…) chỉ là **giá trị gợi ý khi thiết lập**, người dùng chấp nhận hoặc sửa. Xem B1.

### A5. Thiếu sót về quy trình

- Không có **Phase 0** dựng bộ khung kiểm thử, trong khi repo chưa có test nào. Viết test "P1-T1…" mà không có runner thì không chạy được.
- Không có kế hoạch **feature flag / rollback** cho thay đổi tính toán (ví dụ đổi công thức runway làm số trên Tổng quan nhảy đột ngột). Cần ghi chú "Cách tính đã thay đổi ở v1.33" ngay cạnh chỉ số.
- Không nhắc **bump `CACHE` trong `sw.js`** và đồng bộ `FinPilot_Offline.html` khi phát hành.
- Không có tiêu chí hiệu năng. File đã 1,4 MB; engine mới phải được memo hóa (`memo(st, key, fn)` sẵn có), và mô phỏng nặng chỉ chạy khi mở tab.

---

## PHẦN B — TẦM NHÌN: "CỐ VẤN THEO NGUYÊN TẮC CỦA BẠN"

Một cố vấn tài chính giỏi (CFP) làm 5 việc: **(1)** cùng khách hàng viết kế hoạch và nguyên tắc, **(2)** đo hiện trạng trung thực, **(3)** mô phỏng hậu quả trước khi quyết, **(4)** ưu tiên hóa *ít* việc cần làm, **(5)** theo dõi xem đã làm chưa và điều chỉnh. Bản PRD gốc làm tốt (2) và (3), nhưng thiếu (1), (4) và (5). Đó lại chính là phần tạo ra *vai trò cố vấn*.

### B1. Bản Kế hoạch Tài chính Cá nhân (IPS, "Hiến pháp tài chính") ⭐ nền móng
- Một trang ở `#/settings → Kế hoạch tài chính` (hoặc route mới `#/plan`) gom **mọi ngưỡng đang nằm rải rác**: `settings.savingsRateTarget`, `emergencyTargetMonths`, `layerPlan.*`, `waterfall.*`, cộng các ngưỡng mới (DTI tối đa, DSCR tối thiểu, tỷ trọng tối đa mỗi mã/ngành, phần bù rủi ro khi so trả nợ và đầu tư, lạm phát giả định, tỷ lệ phí BH/thu nhập tối đa).
- **Trình hướng dẫn thiết lập 6 câu** (khẩu vị rủi ro, người phụ thuộc, ổn định thu nhập, chân trời mục tiêu…) điền sẵn *giá trị gợi ý theo thông lệ*, mỗi giá trị kèm 1 dòng "vì sao". Người dùng bấm **Ký** để chấp nhận.
- **Nới lỏng ngưỡng** đi qua cơ chế kỷ luật sẵn có (`RuleDiff`, `CommitLog`, hỏi lý do hoặc chờ 72 giờ). Siết chặt thì áp dụng ngay.
- Mọi đánh giá ở B2 ghi rõ: *"Theo nguyên tắc §3 bạn ký ngày 02/01/2027: DTI ≤ 35%"*.

### B2. Hàng đợi khuyến nghị có giải thích (Advisor Queue) ⭐
Mỗi khuyến nghị là một object thống nhất, thay cho các danh sách "Việc tiếp theo" đang tách riêng ở Health, Advisor và Kỷ luật:
```js
/** @typedef {{
 *  id: string,              // ổn định để snooze/hoàn thành: 'rate_reset:debt_123:2027-02-02'
 *  area: 'liquidity'|'debt'|'invest'|'protection'|'tax'|'goal'|'data',
 *  severity: 'critical'|'important'|'info',
 *  rule: { ipsKey: string, label: string, threshold: number|null } | null, // null = sự thật thuần, không phán xét
 *  evidence: Array<{ label: string, value: string }>,  // số đã format, đã qua privacy
 *  action: { label: string, route: string, prefill?: object },          // deep link + form điền sẵn
 *  impact: { label: string, value: string } | null,    // định lượng: "+1,4 tháng runway", "−1,68tr/tháng"
 *  confidence: 'high'|'medium'|'low',                  // theo độ tin cậy dữ liệu (reliability, số cũ)
 *  dueDate?: string, snoozedUntil?: string
 * }} Recommendation */
```
- **Tối đa 3 việc nổi bật/tháng** (theo chuẩn "3 hành động" mà prompt của PRD cũng yêu cầu). Phần còn lại gập lại.
- Thứ tự ưu tiên: thanh khoản → nợ lãi cao hoặc sắp tái định giá → bảo vệ → mục tiêu → tối ưu đầu tư → thuế.
- Hoàn thành hoặc tạm ẩn được, lưu ở `settings.advisorState` (cần bump schema).

### B3. Dự báo dòng tiền 90 ngày ⭐ (giá trị "CFO" cao nhất, chi phí thấp)
Ghép dữ liệu sẵn có (`recurring`, hạn trả thẻ theo `stmtDay/dueDay`, đáo hạn sổ tiết kiệm, kỳ trả nợ, phí trong `settings.docs`, cổ tức dự kiến trong `data/co-tuc.json`) thành **đường số dư thanh khoản dự kiến theo ngày**. Cảnh báo "**Ngày 14/02 số dư thấp nhất: còn 0,6 tháng chi tiêu**" trước 2–4 tuần. Lịch tài chính v1.32 đã có sự kiện; chỉ cần tính số dư lũy kế.

### B4. Nghi thức "Họp CFO tháng" (đóng vòng trách nhiệm)
Mở rộng "Tổng kết cuối tháng" (v1.32) thành biên bản: 5 chỉ số so với IPS, kết quả 3 việc tháng trước (đã làm / chưa làm / bỏ), chọn 3 việc tháng này, rồi **tự tạo bản ghi `decisions`** (`kind:'other'`, có `reviewDate` tháng sau). Đây là thứ người dùng không tự làm được với một bảng tính.

### B5. Lập kế hoạch theo mục tiêu, có lạm phát
- Với mỗi mục tiêu: số tiền cần góp/tháng **theo giá trị thực**, 3 kịch bản (bi quan / cơ sở / lạc quan), ngày hoàn thành dự kiến.
- **Con số tự do tài chính** = chi tiêu năm (gồm quỹ chìm) ÷ tỷ lệ rút an toàn (mặc định 4%, người dùng chỉnh). Hiển thị "% tiến độ" và "số năm còn lại" theo tỷ lệ tiết kiệm hiện tại.
- Tất định, không Monte Carlo: dễ giải thích, dễ test, không tốn pin.

### B6. Lạm phát và giá trị thực xuyên suốt
`ips.inflationPct` (mặc định 4%, người dùng chỉnh) dùng cho chi phí cơ hội, mục tiêu, so sánh XIRR. Mọi số dài hạn hiển thị cặp "danh nghĩa / sức mua hôm nay".

> **Những gì KHÔNG nên làm** (giữ đúng định vị app): không gợi ý mã cổ phiếu cụ thể, không gọi API trả phí, không tự động ghi thay người dùng. Mọi hành động là đường dẫn và form điền sẵn để người dùng bấm xác nhận.

---

## PHẦN C — ĐẶC TẢ ĐÃ SỬA

### C0. Guardrails bắt buộc (thay mục 0 của PRD gốc)

**C0.1 — Kiến trúc engine trong file đơn.**
Toàn bộ công thức mới nằm trong **một khối** ở `index.html`, đặt **ngay sau `class AppError`, trước `const Util`** (để mọi module dùng được; đã làm ở v1.32.2):
```js
/* @@FINENGINE:BEGIN — pure functions: không DOM, không App/StorageService, không Date.now() ngầm */
const FinEngine = (() => {
  // ... các hàm thuần, nhận dữ liệu đã chuẩn hóa + tham số `today` tường minh
  return { cashflow: {...}, portfolio: {...}, cfo: {...}, wealth: {...}, fmt: {...} };
})();
/* @@FINENGINE:END */
```
- Code UI gọi `FinEngine.*`. Hàm adapter (đọc `st` → input thuần) đặt **ngoài** khối, ví dụ `FinInputs.burn(st, today)`.
- `tools/test_engine.mjs` (Node ≥ 18, **không cài thư viện**, dùng `node:test` + `node:assert`): đọc `index.html`, cắt đoạn giữa 2 marker, chạy trong **sandbox `vm` trống** (engine lỡ tham chiếu `App`/`Util`… sẽ ném lỗi), quét tham chiếu cấm, chạy Golden Tests và so ngẫu nhiên với bản sao nguyên văn của mã cũ.
- `tools/test_app.mjs` (cần Playwright; **tự bỏ qua** nếu máy không có): chạy app thật trong Chromium với đồng hồ cố định 19/12/2026 và chặn mạng ngoài, nạp `tools/fixtures/demo_state_v9.json`, rồi kiểm tra toàn vẹn, chuẩn hóa idempotent, snapshot tính toán (`tools/fixtures/snapshots/app_calc.json`, ghi lại bằng `UPDATE_SNAPSHOTS=1` khi **cố ý** đổi cách tính) và render 17 trang không lỗi/NaN.
- Lệnh chạy tất cả: `node --test "tools/test_*.mjs"` (Node 22 không nhận `node --test tools/`).
- `tools/check_release.mjs`: (a) `index.html` ≡ `FinPilot_Offline.html`, (b) đọc được `APP_VERSION`/`SCHEMA_VERSION`, (c) `sw.js` có `CACHE = 'finpilot-shell-v<APP_VERSION>'`, (d) script chính biên dịch được, (e) khối engine có đúng 1 lần, (f) tài nguyên trong `sw.js` tồn tại.

**C0.2 — Migration mềm, idempotent.**
- Thêm trường bằng cách mở rộng `Model.*()`, luôn có giá trị mặc định an toàn khi thiếu. **Không bao giờ** xóa hoặc đổi tên trường cũ.
- Tăng `SCHEMA_VERSION` khi và chỉ khi thêm trường mà bản cũ sẽ **làm rơi khi ghi** (do `Model.*()` chỉ giữ trường đã biết). Ghi chú thay đổi vào chú thích cạnh `SCHEMA_VERSION` như các bản trước.
- Test bắt buộc: `normalize(normalize(x)) ≡ normalize(x)`. Nạp backup v9 thật (tạo từ Hồ sơ Demo của bản 1.32.1) ra kết quả hợp lệ theo `Validation.integrity()`.

**C0.3 — Quy tắc phát hành khi tăng schema (đa thiết bị).**
- Banner trước 1 bản: *"Bản sau sẽ nâng cấu trúc dữ liệu — hãy cập nhật FinPilot trên mọi thiết bị đang đồng bộ"*.
- Khi `parseRemote` gặp schema mới hơn: giữ nguyên thông báo hiện tại, thêm nút "Tải bản mới" (service worker `skipWaiting`).
- Có thể gộp schema: Phase 1 + 2 dùng chung v10 nếu phát hành sát nhau.

**C0.4 — Tiền, ngày, hiển thị.**
Giữ quy ước hiện có: số nguyên VNĐ (`Number.isSafeInteger`, ≤ `MAX_AMOUNT`), ngày ISO theo `TZ = 'Asia/Ho_Chi_Minh'` qua `DateUtil`, hiển thị qua `Money`, `Util.fmtPct`, `Brief.pct`. Mọi hàm engine trả `null` khi không tính được, và UI quy đổi `null` thành `—` hoặc nhãn tiếng Việt. **Cấm** `NaN`/`Infinity` đi ra khỏi engine; `survivalMonths` "vô hạn" trả `null` kèm `status:'no_deficit'`.

**C0.5 — Quyền riêng tư.**
Số tiền tuyệt đối bọc class `money` (cơ chế `privacyMode` sẵn có). Gói cho Claude mặc định không có số tiền, và mọi chữ tự do đi qua `sanitizeFreeText`.

**C0.6 — Không phán xét khi không có nguyên tắc.**
Engine trả `status` thuần (`below`/`within`/`above`/`no_data`) so với **ngưỡng truyền vào**. UI chỉ tô màu đỏ/vàng khi người dùng đã ký ngưỡng trong IPS; nếu chưa ký thì hiện "Chưa đặt ngưỡng · đặt ngay".

**C0.7 — Kiểm chứng cuối mỗi Phase.**
`node --test "tools/test_*.mjs"` pass 100%, `node tools/check_release.mjs` pass, nạp backup v9 không lỗi, kiểm tra thủ công giao diện 375px và 1280px ở chế độ sáng/tối và chế độ ẩn số tiền.

---

### PHASE 0 (v1.32.2 · không đổi schema): Khung kiểm thử & trích engine
1. Tạo khối `FinEngine` rỗng, `tools/test_engine.mjs`, `tools/check_release.mjs`.
2. Chuyển **nguyên trạng** các phần thuần đang có sang `FinEngine` (không đổi kết quả): PMT/FV của `Advisor.fv`, phần tính tầng của `CapitalWaterfall.compute`, mô phỏng hết nợ của `DebtPlan.compute`. Viết **test đặc tả hành vi hiện tại** (characterization tests) để làm lưới an toàn trước khi sửa công thức.
3. Thêm `fixtures/demo_state_v9.json` (sinh tất định từ `today = 2026-12-19`) làm dữ liệu test chung.

**Hoàn thành khi:** có ≥ 15 test xanh và kết quả trên UI không đổi.

> ✅ **Đã hoàn thành ở v1.32.2:** 20/20 test xanh (16 engine + 4 mức app), snapshot 6 biến thể khớp mã gốc, đã thử cố ý gây lỗi để chắc snapshot bắt được sai lệch.

---

### PHASE 1 (v1.33 · schema v10): Sự thật về dòng tiền

**1.1. Data model (mở rộng trường hiện có)**
```ts
// category — KHÔNG thêm expenseTier; dùng expenseNature ('essential'|'flexible'|'financial') sẵn có.
// debt (credit_card và khoản vay):
interface DebtV10 extends DebtV9 {
  minPaymentPct?: number | null;      // thẻ: % dư nợ tối thiểu mỗi kỳ (VD 5); null = chưa biết
  includeInCardReserve?: boolean;     // thẻ: mặc định true
  contractualPayment?: number | null; // VNĐ/tháng nếu người dùng biết chính xác (ưu tiên hơn PMT tính toán)
}
// transaction (debt_payment):
interface TxnV10 extends TxnV9 { prepay?: boolean } // trả trước hạn — loại khỏi DTI/DSCR thường kỳ
// settings:
interface SettingsV10 extends SettingsV9 {
  ips: {                               // B1 — khung tối thiểu ở Phase 1, UI đầy đủ ở Phase 4
    signedAt: string | null,           // null = chưa ký → UI không tô màu phán xét
    emergencyBasis: 'survival' | 'total',   // mặc định 'survival'
    maxDtiPct: number | null,          // gợi ý 35
    minDscr: number | null,            // gợi ý 1.5
    inflationPct: number,              // mặc định 4
  }
}
```
Migration: `ips` thiếu thì dùng mặc định với các ngưỡng `null`; `prepay` thiếu thì `false`; `minPaymentPct` không hợp lệ thì `null`. Không suy đoán ngưỡng thay người dùng.

**1.2. Engine (`FinEngine.cashflow`)**

*A. `burnRates({ months, liquid, debtService, sinkingMonthly })`*
- `months`: các tháng trọn vẹn gần nhất, tối đa 3 (dùng `Ledger.monthly`). Mỗi tháng gồm `{ essential, flexible, financial }` tách theo `expenseNature`. Chi tiêu **đã trừ hoàn tiền** (`refund`), không gồm `transfer`, `investment` hay gốc vay.
- Nếu chưa có tháng trọn vẹn nào: dùng tháng hiện tại, quy đổi theo số ngày, và gắn cờ `isPartialEstimate`.
- `sinkingMonthly` = Σ phí `settings.docs[].amount` quy về tháng theo `repeat` + mục tiêu `annual` + bình quân 12 tháng các khoản `isOneOff` có danh mục essential **nằm ngoài** cửa sổ 3 tháng (tránh đếm 2 lần).
- Kết quả:
  - `essentialAvg`, `flexibleAvg`
  - `survivalBurn = essentialAvg + sinkingMonthly + debtService`
  - `livingBurn = essentialAvg + flexibleAvg + sinkingMonthly`
  - `survivalRunwayMonths = survivalBurn > 0 ? round1(liquid / survivalBurn) : null`
  - `livingRunwayMonths = livingBurn > 0 ? round1(liquid / livingBurn) : null` (nhãn UI: *"không tính trả nợ"*)
- `liquid`: tổng lớp `reserve` nếu người dùng đã gán lớp và `ips.emergencyBasis` theo lớp; nếu không thì dùng `Ledger.current(st).liquid` (theo `LIQUID_TYPES`), **trừ** tài khoản đang gắn mục tiêu khác quỹ dự phòng.

*B. `debtService({ debts, asOf, history3m })`*, chạy cho từng khoản `active` còn dư nợ:
- Thẻ: `minPaymentPct ? round(bal × pct/100) : null`
- Vay có `contractualPayment`: dùng giá trị đó.
- Vay có `termMonths` + `startDate` + `interestRate`: `PMT(bal, rate, remaining)`, với `remaining = termMonths − số tháng đã qua`.
- Còn lại: bình quân thực trả 3 tháng (`principal + interest`) của khoản đó, **loại** các giao dịch `prepay`.
- Trả về `{ total, items:[{debtId, amount, source:'contract'|'pmt'|'card_min'|'history'|'unknown'}] }`. UI hiện nguồn của từng số.

*C. `healthRatios({ netIncome, essential, debtService, thresholds })`*
- `dtiPct = debtService === 0 ? 0 : netIncome > 0 ? round1(debtService/netIncome×100) : null`, kèm `dtiStatus` (`no_income` nếu `netIncome ≤ 0` và có nợ).
- `dscr = debtService > 0 ? round2((netIncome − essential)/debtService) : null`. Ở đây `essential` **không** gồm `financial` (lãi vay đã nằm trong `debtService`, tránh đếm 2 lần).
- `status` chỉ được tính khi ngưỡng tương ứng khác `null`.
- `netIncome` = thu nhập **không gồm** thu nhập bất thường (`isOneOff`) và không gồm nhận tiền vay (`borrow`).

*D. `netWorthAttribution({ nwStart, nwEnd, income, expense, marketDelta, adjustmentsNet })`*
- `savings = income − expense`
- `market = marketDelta`: Σ chênh lệch định giá từ `asset.history` và giá cổ phiếu trong kỳ.
- `unexplained = (nwEnd − nwStart) − savings − market` (đã gồm `adjustmentsNet` và giao dịch thiếu).
- Hiển thị 3 thanh độc lập (có thể âm). Nếu `|unexplained| > 20% |ΔNW|`, thêm gợi ý "Đối chiếu số dư" (đường dẫn tới `Pages.reconcile`).

*E. `cardReserve({ cards, tier2DebtIds, scheduledDebtIds, cycle })`*
- Chỉ tính các thẻ có `includeInCardReserve !== false` mà `id ∉ tier2DebtIds` và `id ∉ scheduledDebtIds`.
- Số giữ lại = dư nợ **đã chốt sao kê chưa trả** (lấy từ hàm kỳ thẻ hiện có, `stmtBal − paid`), cộng tùy chọn chi tiêu kỳ hiện tại (`settings.cardReserveMode: 'statement'|'all'`, mặc định `statement`).
- **Đồng thời sửa Tầng 2 (A3.1b):** với thẻ, `bal` truyền vào `waterfallTiers` chỉ là phần đang chịu lãi (sao kê quá hạn chưa trả). Phần còn lại thuộc `cardReserve`.
- Kết quả đi vào `CapitalWaterfall` như một khoản trừ của `availableCash`, hiển thị bằng câu: *"Khả dụng = Tiền tự do − Chi cố định sắp tới − Dự phòng trả thẻ (chưa nằm trong Tầng 2) = X"*.

*F. `forecast90({ startLiquid, events, today })`* (B3)
- `events`: `[{date, amount, label, kind}]` (âm là chi), gom từ `recurring` (`Recurring.occurrences`), hạn trả thẻ, kỳ trả nợ, đáo hạn sổ, phí trong `settings.docs`, cổ tức dự kiến.
- Trả về `{ days:[{date, balance}], minPoint:{date, balance, months}, negativeFrom: string|null }`. `months = balance / livingBurn`.

**1.3. UI**
- `#/settings → Danh mục`: badge "Sinh tồn / Lối sống / Tài chính" đọc từ `expenseNature`, đổi 1 chạm. Danh mục chưa đặt thì hiện "(tự suy)" ở dạng mờ.
- `#/assets → Thẻ tín dụng`: thêm ô `% thanh toán tối thiểu` và checkbox "Giữ tiền trả thẻ khi tính DCA an toàn". Thanh hạn mức **đã có**, chỉ cần chuẩn hóa màu (>30% vàng, >70% đỏ, đây là quy ước ngành tín dụng, không phải phán xét).
- `#/health`:
  - Thẻ **Thanh khoản**: hiện 2 dòng "Sinh tồn (gồm trả nợ) X tháng · Sinh hoạt Y tháng".
  - Thẻ **Trả nợ/thu nhập**: ghi nguồn số (hợp đồng / ước tính).
  - Thêm thẻ **DSCR** và **Động cơ tài sản ròng** (3 thanh).
  - Ghi chú "Cách tính đổi ở v1.33" trong 60 ngày.
- `#/discipline`: dòng giải thích tiền khả dụng mới (1.2.E). Segmented control `Sinh tồn (khuyên dùng) | Tổng chi` cho Tầng 1, ghi vào `ips.emergencyBasis`.
- `#/dashboard`: thẻ nhỏ **"90 ngày tới"** với điểm thấp nhất, bấm vào mở biểu đồ đường ở `#/reports`.
- `#/reports → Bảng cân đối`: biểu đồ cột 3 thành phần ΔNW trong 6 tháng (theo skill dataviz: không dùng pie chart cho số âm).

> ✅ **Đã hoàn thành ở v1.33.0 (schema v10):** 40/40 test xanh (32 engine + 8 mức app), `check_release` đạt, đã thử form thẻ đầu-cuối và giao diện 390px / 1280px, sáng / tối, ẩn số tiền.
>
> **Điều chỉnh so với đặc tả trên khi triển khai** (đã cân nhắc, ghi lại để các Phase sau theo):
> 1. **Bỏ `settings.cardReserveMode`.** Dự phòng trả thẻ luôn = dư nợ thẻ **trừ** phần đã nằm ở Tầng 2 (tức gồm cả chi trong kỳ). Lý do: test P1-T6b yêu cầu 4,5tr chi trong kỳ vào `cardReserve`; khoản này chắc chắn phải trả nên giữ lại là đúng tinh thần thận trọng. Ít cài đặt hơn, ít trường schema hơn.
> 2. **Thẻ chưa đặt kỳ sao kê:** không tách được phần quá hạn → coi cả dư nợ là đang chịu lãi (giữ cách tính cũ ở Tầng 2) và giao diện ghi rõ "chưa đặt kỳ sao kê". Phần quá hạn gồm cả sao kê kỳ trước còn treo (`CardCycle.overdue`).
> 3. **Kỳ còn lại của khoản vay:** có `dueDate` thì tính theo số tháng tới ngày đến hạn (đúng cả khi chỉ bắt đầu theo dõi giữa chừng); không có thì `termMonths − số tháng từ startDate`.
> 4. **Chi chìm:** gồm phí định kỳ trong `settings.docs` (repeat > 0) và chi thiết yếu `isOneOff` trong 12 tháng trước cửa sổ bình quân. **Chưa** gồm mục tiêu loại `annual` (tránh đếm trùng với Giấy tờ & hạn; xem lại ở Phase 4).
> 5. **Không có khoản chi nào trong cửa sổ** → `burnRates.status = 'no_data'` (không suy runway chỉ từ chi chìm và trả nợ).
> 6. **Thị trường trong Động cơ TS ròng:** cổ phiếu quá khứ định giá theo khối lượng suy từ sổ lệnh × giá khớp gần nhất (chưa có lệnh thì giá vốn); hôm nay theo giá hiện tại → phần chênh tới giá hiện tại dồn vào tháng này (có ghi chú trên giao diện). Định giá lại tài sản chỉ tính cho tài sản đã có giá trị ở đầu tháng; tài sản mới ghi vào "chưa giải thích được". Trên fixture, phần chưa giải thích = 0 ở cả 6 tháng (đã có test).
> 7. **"90 ngày tới"** đặt trên Tổng quan (toàn chiều ngang) kèm biểu đồ đường và danh sách khoản đã biết; tiền tự do = thanh khoản trừ mọi tài khoản đang gắn mục tiêu. Món quẹt thẻ tương lai tính như chi tiền ngay (thận trọng); trả thẻ bằng lịch định kỳ bị bỏ qua để không đếm trùng với dư nợ hiện có.
> 8. **IPS tối thiểu** có ô ký ở Cài đặt (DTI tối đa, DSCR tối thiểu, lạm phát). Nới lỏng ngưỡng đã ký phải xác nhận và được ghi vào Nhật ký quyết định. DTI/DSCR chỉ tô màu và vào bảng đối chiếu khi đã ký.
> 9. Thẻ "Tiền dự phòng đủ sống" ở Tổng quan dùng cùng số với Khám sức khỏe (theo cơ sở trong IPS).

---

### PHASE 2 (v1.34 · schema v11): Quản lý danh mục như một quỹ

**2.1. Data model**
```ts
interface SettingsV11 extends SettingsV10 {
  ips: SettingsV10['ips'] & {
    benchmarkSavingsRate: number;   // mặc định 5.5 (%/năm) — người dùng chỉnh theo lãi 12T thực tế
    benchmarkTargetReturn: number | null; // mục tiêu riêng (gợi ý 12)
    maxSingleStockPct: number | null;     // gợi ý 25 — tính trên danh mục CỔ PHIẾU
    maxSingleSectorPct: number | null;    // gợi ý 40
    maxSingleStockPctNW: number | null;   // gợi ý 15 — tính trên TÀI SẢN RÒNG (đã có trên Health)
  }
}
// holding: không thêm trường. sector (id hồ sơ ngành) trống → gợi ý từ SECTOR_HINTS (bảng VN30 của PRD gốc); bấm "Áp dụng gợi ý" thì tạo/dùng lại bản ghi `sectors` rồi gắn id.
```

**2.2. Engine (`FinEngine.portfolio`)**

*A. `portfolioCashflows(st, { scope:'all'|accountId|symbol, today })`*, suy ra từ dữ liệu sẵn có:
- Tiền nạp/rút tài khoản đầu tư: giao dịch `transfer` vào/ra tài khoản `type:'investment'`, cùng giao dịch `investment` (`direction`). Nạp là âm, rút là dương.
- Khi `scope` là một mã: dùng `holding.trades[]`. Mua là `−(q×p + f)`, bán là `+(q×p − f)`. Cổ tức tiền mặt có gắn mã (`isDividendCat` + `symbol` trong ghi chú hoặc trường `ticker`, nếu thêm) là dương.
- **Dòng cuối** = `+giá trị thị trường hôm nay` (dùng `Holdings.rows`) cộng tiền mặt còn trong tài khoản đầu tư.

*B. `xirr(cashflows)`*: giữ thuật toán Newton + bisection của PRD (đúng). Bổ sung:
- `holdingDays < 365` thì trả `{ periodReturnPct, xirrPct: null, status:'under_1y', annualizedHintPct }`.
- `holdingDays < 30` thì `status:'too_short'`.
- Thêm `counterfactual(cashflows, ratePct)`: FV hôm nay của các khoản nạp/rút nếu gửi với `ratePct` (ngày/365, lãi kép năm). UI hiện "Nếu gửi tiết kiệm 5,5% thì có X · thực tế Y · chênh Z".

*C. `totalReturn({ marketValue, costBasis, realizedPL, dividends, fees })`*: lãi thị giá chưa thực hiện + đã thực hiện + cổ tức − phí. Có công tắc "Thị giá | Gồm cổ tức".

*D. `rebalanceWithNewCash({ layers, targets, band, newCash, lot })`*
- `layers` lấy từ `LayerData.build(st)`, bỏ lớp `use` trừ khi `layerPlan.includeUse`. `targets` lấy từ `layerPlan.targets`.
- Thuật toán của PRD giữ nguyên, thêm 2 bước:
  1. **Dồn phần dư làm tròn** (`newCash − Σ suggestedAdd`) vào lớp có `deficit` lớn nhất.
  2. Tùy chọn `lot` cho lớp Tăng trưởng: làm tròn xuống theo `100 × giá`, phần lẻ chuyển sang lớp Phòng thủ.
- `isTargetSumValid` chỉ cảnh báo, không chặn.

*E. `concentration({ holdings, sectorOf, netWorth, limits })`*: trả về cả 2 nền (danh mục cổ phiếu và tài sản ròng). Gộp theo mã trên mọi tài khoản (như Health đang làm). Alert chỉ sinh khi ngưỡng tương ứng khác `null`.

**2.3. UI**
- `#/portfolio`:
  - 4 KPI: Giá trị · Tổng lợi nhuận (dòng phụ "Thị giá + Cổ tức − Phí") · **XIRR** hoặc **Lợi nhuận kỳ** khi < 1 năm, kèm dòng đối chứng tiết kiệm · Nguồn giá.
  - Banner tập trung (chỉ khi IPS đã đặt ngưỡng).
  - Cột Ngành có nút "Áp dụng gợi ý" cho các mã trống.
- `#/layers`: mục tiêu và biên độ **đã có**. Thêm khối "Gợi ý rót tiền mới" (nút "Lấy từ DCA an toàn" đọc `CapitalWaterfall.compute().t3.safeDcaAmount`) với bảng 6 cột: Lớp | Hiện tại | Mục tiêu | Lệch | Gợi ý rót | Sau khi rót.

> ✅ **Đã hoàn thành ở v1.34.0 (schema v11):** 51/51 test xanh (40 engine + 11 mức app; P2-T2 = 16,19%), `check_release` đạt, snapshot chỉ thêm 5 trường IPS mới (không phép tính nào đổi). Đã thử đầu-cuối: áp dụng gợi ý ngành → ký ngưỡng → banner tập trung → nới ngưỡng phải xác nhận; giao diện 390px / 1280px, sáng / tối, ẩn số tiền (không rò số).
>
> **Điều chỉnh so với đặc tả trên khi triển khai:**
> 1. **Dòng tiền ghép ở adapter, không ở engine.** `FinInputs.portfolioCashflows(st, scope, today)` đọc state; engine chỉ nhận mảng `{d, amount, terminal?}` (`xirr`, `counterfactual`) — giữ engine thuần.
> 2. **Giao dịch `investment` KHÔNG phải tiền nạp/rút.** Trong app, loại này là tiền ↔ cổ phiếu *bên trong* tài khoản đầu tư (ghi tự động khi Mua/Bán). Nạp/rút của tài khoản đầu tư = số dư đầu kỳ, chuyển khoản qua ranh giới, thu nhập không thụ động (nạp), chi tiêu/trả nợ (rút), vay/hoàn tiền (nạp), điều chỉnh số dư. Cổ tức và lãi về chính tài khoản đầu tư, chi trả lãi vay ký quỹ là nội bộ (đã nằm trong giá trị cuối). Cổ tức gắn mã nhận về tài khoản khác = tiền rút ra.
> 3. **Scope `all`/tài khoản** có dòng cuối = cổ phiếu + **tiền mặt còn trong tài khoản đầu tư** (đó mới là "quỹ"); scope mã = thị giá mã đó. Mã có từ trước sổ lệnh (dán danh mục) coi như nạp bằng giá vốn tại ngày tạo mã; thiếu giá vốn thì ước theo giá hiện tại và giao diện ghi rõ.
> 4. **Lợi nhuận kỳ** (khi < 1 năm) = (tổng tiền về + giá trị cuối − tổng tiền nạp) ÷ tổng tiền nạp. `annualizedHintPct` có trong engine nhưng **không hiện** trên giao diện (fixture cho 53%/năm sau 201 ngày — dễ gây hiểu lầm).
> 5. **Phí trong Tổng lợi nhuận:** phí + thuế đã nằm sẵn trong giá vốn bình quân (mua) và tiền về (bán) khi ghi lệnh, nên adapter truyền `fees = 0` để không trừ hai lần; giao diện hiện tổng phí đã trả để minh bạch. Công tắc "Thị giá | Gồm cổ tức" lưu theo thiết bị.
> 6. **Đối chứng mục tiêu riêng** (`benchmarkTargetReturn`) hiện thành một dòng phụ trong KPI lợi suất. Mốc tiết kiệm luôn có (mặc định 5,5%); ngưỡng tập trung chỉ có hiệu lực khi IPS **đã ký** (như DTI/DSCR).
> 7. **Bảng trang Danh mục chưa có cột Ngành** → tên ngành / gợi ý + nút "Áp dụng gợi ý" nằm dưới tên mã; thẻ Hồ sơ ngành có nút áp dụng tất cả. Hồ sơ tạo từ gợi ý là hồ sơ "khung" (chưa có báo cáo): không bị coi là đến hạn xem lại, nút đổi thành "Làm báo cáo".
> 8. **Gợi ý rót tiền:** chỉ các lớp có mục tiêu; khoản chưa phân lớp và tài sản sử dụng (trừ khi `includeUse`) không tính. Tổng mục tiêu ≠ 100% vẫn chia (theo tỷ lệ các mục tiêu) và cảnh báo. Làm tròn lô chọn theo một mã thuộc lớp Tăng trưởng (100 cp × giá mã đó); phần lẻ sang Phòng thủ.
> 9. Ô "Mã lớn nhất / tài sản ròng" ở Khám sức khỏe tô màu theo `maxSingleStockPctNW` khi đã ký.

---

### PHASE 3 (v1.35 · schema v12): Phòng mô phỏng của CFO

**3.1. Data model**
```ts
interface DebtV12 extends DebtV10 {
  rateType?: 'fixed' | 'floating' | 'promo_then_floating'; // mở rộng giá trị sẵn có
  promoRate?: number | null;       // %/năm
  promoEndDate?: string;           // ISO
  refRate?: number | null;         // lãi cơ sở ước tính
  margin?: number | null;          // biên độ
  prepayPenaltySteps?: Array<{ untilDate: string; pct: number }>; // VD [{2027-06-30,3},{2028-06-30,2},{2029-06-30,1}] → sau đó 0
  purpose?: 'productive' | 'consumptive' | '';                     // thay cho debtType
}
interface SettingsV12 extends SettingsV11 { ips: SettingsV11['ips'] & { prepayRiskPremiumPct: number | null /* gợi ý 1.5 */ } }
```
Migration: `rateType` cũ (`fixed`/`floating`/`''`) giữ nguyên; mảng bậc phạt sắp xếp theo ngày và bỏ dòng sai.

**3.2. Engine (`FinEngine.cfo`)**

*A. `pmt(P, annualPct, n)`*: dùng đúng hàm của PRD (đúng, đã test). Thêm `amortize(P, annualPct, n, { extra, from })` trả về lịch trả nợ từng kỳ `{k, interest, principal, balance}`.

*B. `ratePath(debt, today)`*: trả về `[{from, ratePct, source:'promo'|'reset'|'fixed'}]`. `isPastPromo` được định nghĩa rõ là `today > promoEndDate`.

*C. Kiểm tra sức chịu đựng.* Mọi hàm nhận `thresholds` và trả `status` thuần:
1. `incomeShock({ netIncome, survivalBurn, liquid, dropPct, months })`: dùng `survivalBurn` (đã gồm trả nợ, A3.2).
   - `deficit = max(0, survivalBurn − netIncome×(1−drop))`
   - `survivalMonths = deficit > 0 ? round1(liquid/deficit) : null` (`status:'no_deficit'`)
   - `cashAfter = liquid − deficit×months`
2. `rateReset({ debts, today })`: thay đổi PMT **chắc chắn** khi hết ưu đãi, gồm ngày áp dụng và số tiền tăng mỗi tháng.
3. `rateShock({ debts, bumpPct, applyTo:'floating'|'all', netIncome, essential })`: cộng `bumpPct` lên `ratePath` sau tái định giá. Kết quả: `newDebtService`, `newDti`, `newDscr`.
4. `marketCrash({ layers, shocks: { growth:-35, risk:-60, defensive:0, income:0, reserve:0, use:-10 }, netWorth })`: tỷ trọng mới, mức giảm tài sản ròng, và **độ lệch mới so với `layerPlan.targets`**.
5. `combined({...})`: kịch bản kép, chạy (1) và (4) cùng lúc, cộng thêm (3) nếu có nợ thả nổi.

*D. `bigPurchase(params)`*
- **Đầu vào thêm:** `feePct` (phí chuyển đổi trả góp), `monthlyOwnershipCost`, `depreciationPctYear`, `inflationPct` (lấy từ IPS).
- **Đầu ra:**
  - `effectiveAprPct`: IRR của dòng tiền khoản vay sau phí.
  - `opportunityCost10Y { nominal, real }`: giá trị tương lai bỏ lỡ.
  - `totalCost5Y` = trả + sở hữu − giá trị còn lại.
  - `savingsMonthsConsumed` (thay cho `fireDelayMonths`).
  - `emergencyAfter`, `survivalRunwayAfter`, `newDtiPct`, `safeDcaPausedMonths`.
- `flags[]` so với IPS: `breaches_emergency`, `breaches_dti`, `pauses_dca_over_3m`.
- **Không có `verdict` cố định.** UI tổng hợp: "Vi phạm 0/1/2 nguyên tắc bạn đã ký".
- Nút **"Ghi vào Nhật ký quyết định"** tạo `decisions` với `kind:'other'`, tham số và kết quả trong ghi chú có cấu trúc, `reviewDate = +30 ngày` (khoảng lặng chống mua bốc đồng).

*E. `prepayVsInvest({ debt, prepay, today, expectedReturnPct, riskPremiumPct })`*
- Lịch trả dùng `ratePath` (lãi tương lai), không dùng lãi đang hưởng ưu đãi.
- Phí phạt lấy theo `prepayPenaltySteps` tại `today`, kèm `nextPenaltyDrop: {date, pct}`.
- Hai chế độ: `keepPayment` (rút ngắn kỳ hạn, mặc định) và `keepTerm` (giảm tiền trả hằng tháng).
- **Đầu ra:**
  - `interestSaved`, `penalty`, `monthsSaved`
  - `prepayIrrPct`: IRR năm danh nghĩa của dòng `[−(prepay+penalty), Δpayment_k…]`
  - `liquidityGuard`: `survivalRunwayAfter` so với `emergencyTargetMonths`
- Diễn giải khi `prepayIrrPct ≥ expectedReturnPct − riskPremiumPct` **và** guard đạt: *"Trả trước tương đương một khoản đầu tư chắc chắn X%/năm, cao hơn mức kỳ vọng sau khi trừ phần bù rủi ro bạn đặt"*. Ngược lại thì nêu điều kiện để kết luận đảo chiều ("nếu lãi sau tái định giá > Y%").

**3.3. UI**
- `#/advisor`: thêm 2 tab.
  - **Sức chịu đựng**: 5 thẻ kịch bản, thanh trượt, kết quả cập nhật trực tiếp (debounce 150ms, dùng memo).
  - **Cân nhắc mua lớn**: form bên trái, kết quả bên phải, nút ghi nhật ký.
- `#/assets`:
  - Form nợ thêm chế độ lãi, ưu đãi, bậc phí phạt, mục đích vay.
  - Badge tái định giá ≤90/60/30 ngày, kèm số tiền tăng/tháng, và đẩy vào Advisor Queue.
  - Nút "Trả trước hay đầu tư?" trên từng khoản vay.
- Lịch tài chính (v1.32): thêm sự kiện "Hết ưu đãi lãi suất" và "Phí phạt trả trước giảm xuống X%".

> ✅ **Đã hoàn thành ở v1.35.0 (schema v12):** 63/63 test xanh (50 engine + 13 mức app), `check_release` đạt, snapshot chỉ thêm trường IPS `prepayRiskPremiumPct` (không phép tính cũ nào đổi). Mọi số vàng P3-T1…T9 khớp. Đã thử đầu-cuối trên fixture (khoản vay nhà đổi sang "ưu đãi rồi thả nổi"): huy hiệu "44 ngày nữa hết ưu đãi" + mức trả mới, modal trả trước (tất toán kỳ 105, IRR 9,78% < ngưỡng 10,5% → nêu điều kiện đảo chiều 10,73%), 5 kịch bản kéo thanh trượt, mua lớn → ghi Nhật ký; giao diện 390px / 1280px, sáng / tối, ẩn số tiền (tab mới không rò số), không lỗi console.
>
> **Điều chỉnh so với đặc tả trên khi triển khai:**
> 1. **Engine phẳng, không có namespace `FinEngine.cfo`** — các hàm mới nằm cùng cấp (`amortize`, `ratePath`, `incomeShock`, `rateReset`, `rateShock`, `marketCrash`, `combined`, `bigPurchase`, `penaltyAt`, `prepayVsInvest`, `monthsBetween`), `VERSION: 4`. Adapter đọc state ở `FinInputs.loans / rateResets / stressBase / stress / bigPurchase / prepay`.
> 2. **Ưu đãi chỉ cho khoản vay** — thẻ tín dụng bỏ qua `promo_then_floating`, lãi cơ sở, biên, phí phạt, mục đích (migration xóa). Lãi suất ô "Lãi suất" vẫn là lãi đang áp dụng; `promoRate` chỉ dùng khi còn ưu đãi. Form bắt buộc ngày hết ưu đãi với loại này; tối đa 3 mốc phí phạt nhập tay (model cho tới 10).
> 3. **Tái định giá đã qua** (hết ưu đãi nhưng lãi đang nhập ≠ cơ sở + biên) vẫn được tính, đánh dấu `past` — không hiện huy hiệu/lịch, chỉ dùng cho kịch bản.
> 4. **Thị trường giảm:** tài sản sử dụng (nhà ở…) có trong mức giảm tài sản ròng nhưng **không** tính vào tỷ trọng trừ khi kế hoạch lớp bật `includeUse` (`weightKeys`) — để độ lệch khớp trang Quỹ & lớp.
> 5. **Ngưỡng so trả trước** = `benchmarkTargetReturn` (lợi suất mục tiêu trong IPS) − `prepayRiskPremiumPct`. Chưa đặt lợi suất mục tiêu → không so, chỉ nêu sự thật và chỉ đường tới IPS (không tự giả định). `breakEvenRatePct` = lãi sau tái định giá (hoặc lãi khoản vay nếu không có ưu đãi) mà tại đó IRR trả trước = ngưỡng.
> 6. **Mua lớn:** lợi suất kỳ vọng lấy ô nhập → lợi suất mục tiêu IPS → 10%. DTI chỉ gắn cờ khi IPS **đã ký**. Khi chưa nhập % mất giá, KPI đổi thành "Tổng tiền bỏ ra 5 năm" (không trừ giá trị còn lại) để khỏi hiện chi phí 0 ₫. Tiêu đề kết quả viết "Chạm n ngưỡng bạn đã đặt" (quỹ dự phòng là mục tiêu trong Cài đặt, không phải ngưỡng ký).
> 7. **Thẻ cũ "Có nên mua không?"** (verdict đỏ/vàng/xanh, `Planner.afford`) đã gỡ; tab Tổng quan còn thẻ trỏ sang tab mới, các tham số cũ (`prefs.adv`) điền sẵn vào lần mở đầu.
> 8. **"Advisor Queue"** trong app là danh sách *Việc tiếp theo* ở Khám sức khỏe: mục hết ưu đãi ≤ 90 ngày đứng đầu (≤ 30 ngày tô đỏ, còn lại vàng), không bị các mục lệch ngưỡng đẩy khỏi giới hạn 8 mục.
> 9. Kèm theo: sửa 2 chỗ rò số khi ẩn số tiền ở bảng nợ (ước tính trả/tháng, tổng lãi đã trả).

---

### PHASE 4 (v1.36 · schema v13): Cố vấn toàn diện

**4.1. Data model**
```ts
// settings.docs[] (kind thuộc life_ins/home_ins/vehicle_ins) — thêm:
interface DocV13 { coverage?: number | null; policyKind?: 'term'|'whole'|'ilp'|'health'|'critical_illness'|'property'|''; insured?: string /* người được bảo hiểm, chữ tự do, KHÔNG xuất ra Claude */ }
// `amount` sẵn có = phí mỗi kỳ, `repeat` = chu kỳ (tháng) → phí năm = amount × 12/repeat.
interface SettingsV13 extends SettingsV12 {
  ips: SettingsV12['ips'] & {
    dependents: number;              // dùng chung cho Bảo vệ và Thuế
    coverageYears: number;           // gợi ý 5
    maxPremiumToIncomePct: number | null; // gợi ý 10
    swrPct: number;                  // tỷ lệ rút an toàn cho con số tự do tài chính, mặc định 4
  };
  taxRules: Array<TaxRuleSet>;       // mặc định 2 bộ dưới đây, người dùng thêm bộ mới khi luật đổi
  advisorState: { done: Record<string,string>; snoozed: Record<string,string> };
}
interface TaxRuleSet {
  id: string; label: string; effectiveFrom: string; // áp cho kỳ tính thuế có năm ≥ effectiveFrom
  personalDeduction: number; dependentDeduction: number;
  brackets: Array<{ upTo: number | null; ratePct: number }>;
  insurance: { bhxhBhytPct: number; bhxhBhytCap: number; bhtnPct: number; bhtnCap: number };
  voluntaryPensionCapMonthly?: number | null; // chỉnh theo văn bản hiện hành
}
```
**Bộ mặc định** (người dùng sửa được; ghi rõ nguồn và ngày rà soát trong UI):

| Bộ | Giảm trừ bản thân / NPT | Biểu thuế | BHXH+BHYT (9,5%) trần | BHTN (1%) trần |
|---|---|---|---|---|
| `vn_2020` (kỳ 2020–2025) | 11.000.000 / 4.400.000 | 7 bậc: 5/10/15/20/25/30/35% tại 5/10/18/32/52/80tr | 46.800.000 | 20 × lương tối thiểu vùng |
| `vn_2026` (Luật 109/2025/QH15, NQ 110/2025/UBTVQH15) | 15.500.000 / 6.200.000 | 5 bậc: 5% ≤10tr · 10% ≤30tr · 20% ≤60tr · 30% ≤100tr · 35% trên đó | 50.600.000 (từ 01/7/2026, 20 × 2,53tr) | 106.200.000 (Vùng I: 20 × 5,31tr) |

> Trần BHXH thay đổi trong năm (46,8tr trước 01/7/2026). Máy tính tháng dùng trần tại tháng được chọn, còn ước tính quyết toán năm cộng 12 tháng riêng rẽ. Đây là **công cụ ước tính**, UI phải ghi "đối chiếu văn bản gốc trước khi kê khai".

**4.2. Engine (`FinEngine.wealth`)**

*A. `protectionGap({ debts, essentialMonthly, dependents, coverageYears, educationGoals, liquidAssets, investable, policies, annualIncome, maxPremiumPct })`*
- `need = dependents > 0 ? debts + coverageYears×12×essentialMonthly + educationGoals : debts` (không có người phụ thuộc thì chỉ cần đủ trả nợ, tránh để lại nợ cho người thân).
- `have = Σ coverage(term|whole|ilp có thành phần tử vong) + liquidAssets + investable×0.7` (chiết khấu 30% cho rủi ro thanh lý gấp).
- `lifeGap = max(0, need − have)`
- `premiumToIncomePct = round1(Σ phí năm / annualIncome × 100)`. `ilpSharePct` = tỷ trọng phí ILP trong tổng phí; nếu `> 50%`, đưa vào Advisor Queue mục *"Phần lớn phí là đầu tư qua bảo hiểm: kiểm tra phí hủy, so với mua bảo hiểm kỳ hạn + tự đầu tư"*.
- `healthCovered = có ≥ 1 hợp đồng health|critical_illness còn hạn`.

*B. `vnPIT({ monthlyGross, dependents, rules, monthISO })`*: chọn bộ quy tắc theo ngày; bảo hiểm tính riêng 2 trần; thuế lũy tiến theo `brackets`. Trả về `{ insurance, taxable, monthlyTax, annualTax, effectiveRatePct, net, ruleSetId }`.
`pitLevers({...})` liệt kê đòn bẩy và số thuế giảm được: đăng ký thêm người phụ thuộc, góp quỹ hưu trí tự nguyện đến trần, quyết toán để hoàn phần khấu trừ thừa 10% với thu nhập vãng lai.

*C. `fiNumber({ annualSpend, swrPct, investable })`*: `target = annualSpend/(swr/100)`, kèm `% tiến độ` và `yearsToFI` theo tỷ lệ tiết kiệm và lợi suất thực.

*D. `adviceQueue(st, today)`*: sinh danh sách `Recommendation[]` (B2) từ tất cả engine. Đây là hàm **tổng hợp duy nhất** mà Health, Advisor và Dashboard cùng đọc, theo đúng nguyên tắc "nguồn duy nhất" như `DebtPlan` v1.20.

*E. `buildClaudePack(mode, snap, { includeAmounts:false })`*: mở rộng `Brief.render()`:
- 3 chế độ `cfo_month` | `investment_committee` | `long_term`, dùng template của PRD gốc (giữ nguyên nội dung, nó tốt). Thêm mục *"Nguyên tắc tôi đã ký (IPS)"* ở đầu mỗi gói, và giữ toàn bộ **lời dặn hiện có** của `Brief`.
- Mọi biến chữ (`overBudgetCategoriesList`, `handwrittenRulesSummary`, `goalsProgressSummary`, tên nợ…) đi qua `sanitizeFreeText()`. Tên mục tiêu và tên nợ thay bằng nhãn loại ("Mục tiêu Mua nhà #1", "Khoản vay ngân hàng #1") khi `includeAmounts = false`.
- `handwrittenRulesSummary` chỉ xuất khi người dùng bật "kèm nguyên tắc viết tay" (giống cờ `includeNotes` hiện có).

*F. `seedDemoProfile(today)`*: dữ liệu tất định **đã sửa cho nhất quán**:
- Vay mua nhà: đặt `startDate` 6 tháng trước, `initialBalance` sao cho **sau 6 kỳ trả theo `amortize`** dư nợ hôm nay ≈ 1,2 tỷ (để sổ cái tự tính, không gõ tay), lãi 7,5% ưu đãi đến `today+45`, sau đó `refRate 6.5 + margin 3.5`, kỳ hạn 150 tháng (còn 144). **Mỗi tháng trả đúng theo lịch `amortize`** (kỳ kế tiếp, trên dư nợ 1,2 tỷ: lãi 7.500.000 + gốc 5.162.716; PRD gốc ghi gốc 8,5tr là sai).
- Thẻ Visa là **khoản nợ** `credit_card` (`creditLimit 100tr`, `stmtDay 25`, `dueDay 10`, dư nợ 18tr, `interestRate 30`, `minPaymentPct 5`).
- Phí BH nhân thọ ở `settings.docs` (`kind:'life_ins'`, `policyKind:'term'`, `amount 28tr`, `repeat 12`, `coverage 1,5 tỷ`).
- Lương 55tr/tháng, chi sinh tồn ~18tr, lối sống ~8tr. Các mục còn lại giữ như PRD gốc.
- **Cô lập:** tạo bằng API `Profiles` sẵn có, tên `Demo — Dữ liệu mẫu`, lưu cờ `demo:true` **trong danh sách hồ sơ** (localStorage). Khi hồ sơ đang mở có cờ demo: banner cố định, **ẩn và chặn bật đồng bộ Drive**, chặn xuất file đồng bộ, không áp Khóa PIN. Có nút "Quay về Hồ sơ chính" và "Xóa Demo". Xóa Demo chỉ xóa các khóa có hậu tố `:<demoId>`.

**4.3. UI**
- `#/settings → Kế hoạch tài chính (IPS)`: trình hướng dẫn 6 câu, danh sách ngưỡng, nút **Ký**, lịch sử phiên bản.
- `#/advisor`: tab **Việc cần làm** (Advisor Queue, tối đa 3 việc nổi bật), tab **Họp CFO tháng** (B4), cùng 2 tab của Phase 3.
- `#/health`: thêm thẻ **Lá chắn bảo vệ** và **Tiến độ tự do tài chính**. Thẻ "Việc tiếp theo" đọc từ `adviceQueue`.
- `#/assets → Giấy tờ`: các trường bảo hiểm mới, badge ILP.
- `#/settings → Thuế`: máy tính TNCN theo tháng/năm, bảng `taxRules` chỉnh được, các đòn bẩy giảm thuế.
- `#/data` và Top bar: nút "Tạo Hồ sơ Demo 1 chạm".
- Gói cho Claude (`Pages.copy` / Brief): chọn 1 trong 3 chế độ, xem trước, copy.

> ✅ **Đã hoàn thành ở v1.36.0 (schema v13):** 73/73 test xanh (56 engine + 17 mức app), `check_release` đạt; snapshot chỉ thêm 4 trường IPS mới và `health.advice` (các phép tính cũ không đổi). Trên fixture với 2 người phụ thuộc: lá chắn cần 2,329 tỷ, thiếu 1,994 tỷ; thuế TNCN ở lương 55tr là 1.674.300đ/tháng (thực nhận 47.968.700đ). Với hồ sơ Demo, việc đứng đầu là "hết ưu đãi lãi suất sau 44 ngày, mỗi tháng trả thêm 1.658.067đ". Đã chạy thử từ đầu đến cuối: đánh dấu Đã làm hoặc Tạm ẩn; chốt 3 việc trong buổi họp CFO và ghi vào Nhật ký (hẹn xem lại ngày 1 tháng sau); nút trả trước mở thẳng modal ở `#/assets`; trình hướng dẫn IPS; sửa bộ quy tắc thuế; gói Claude ở cả 3 chế độ. Xóa Demo không đụng một byte nào của hồ sơ chính, cả localStorage lẫn IndexedDB. Đã xem ở 390px và 1280px, giao diện sáng và tối, có bật ẩn số tiền; không có lỗi console.
>
> **Chỗ làm khác đặc tả, có lý do:**
> - Nút "Tạo Hồ sơ Demo" đặt ở màn chào, chân bộ chọn hồ sơ và `#/data`, không đặt trên Top bar (thanh trên cùng đã chật trên di động).
> - Vi phạm quy tắc lớp tiền xếp mức **quan trọng**, không phải thông tin, vì đó là ngưỡng người dùng tự đặt.
> - Trình hướng dẫn IPS 6 câu chỉ **điền sẵn vào biểu mẫu**; người dùng vẫn phải tự bấm "Ký & lưu", để không có ngưỡng nào được ký thay.
> - Bỏ `Planner.pit` / `Planner.cover` cũ; mọi nơi dùng chung `FinEngine.vnPIT` / `protectionGap` qua `FinInputs` (một nguồn duy nhất).
> - Sửa lỗi có từ trước: đường dẫn `debts` không tồn tại (FinCal/NLQuery bị đưa về Tổng quan), nay trỏ về `assets`.
> - Giá cổ phiếu (dữ liệu công khai) vẫn có trong gói Claude khi tắt số tiền; khối lượng và giá trị nắm giữ thì ẩn.
>
> ✅ **v1.36.1:** sửa lỗi lộ số tiền khi bật chế độ ẩn số tiền. Trước đó hơn 100 chỗ trên 10 trang vẫn hiện số, cùng nhãn số trên biểu đồ. Nguyên nhân: số tiền bị ghép thẳng vào câu chữ thay vì đặt trong `.money`. Cách sửa là thêm lưới an toàn `MoneyMask` (MutationObserver), tự che mọi số tiền xuất hiện trong trang, kể cả thông báo nổi và hộp thoại. Số công khai (biểu thuế, mức bảo hiểm tiền gửi) gắn `.pub` nên vẫn đọc được. Có test hồi quy.

---

## PHẦN D — GOLDEN TESTS ĐÃ SỬA & BỔ SUNG

> ✅ giữ nguyên · ✏️ đã sửa · 🆕 mới. Số liệu đã chạy kiểm chứng bằng Node 22. Mọi test chạy với `today = '2026-12-19'` cố định.

### Phase 0
| Case | Mô tả | Kỳ vọng |
|---|---|---|
| 🆕 P0-T1 | Characterization: `CapitalWaterfall` trên fixture demo v9 | Kết quả trùng snapshot JSON trước khi refactor |
| 🆕 P0-T2 | `normalize(normalize(backup_v9)) ≡ normalize(backup_v9)` | Deep-equal, `Validation.integrity().errors = []` |
| 🆕 P0-T3 | `index.html` ≡ `FinPilot_Offline.html` | Giống nhau byte-for-byte |

### Phase 1
| Case | Input | Kỳ vọng |
|---|---|---|
| ✏️ P1-T1 | liquid 120tr, essential 15tr/th, flexible 10tr/th, debtService 0, sinking 0 | `survivalRunway = 8.0`, `livingRunway = 4.8` |
| 🆕 P1-T1b | như trên nhưng `debtService = 10tr` | `survivalRunway = 4.8` (120 ÷ 25), `livingRunway = 4.8` |
| 🆕 P1-T1c | như P1-T1, thêm phí BH 24tr/năm (`repeat 12`) | `sinkingMonthly = 2.000.000`, `survivalRunway = 7.1` (120 ÷ 17), `livingRunway = 4.4` (120 ÷ 27) |
| ✅ P1-T2 | netIncome 50tr, essential 15tr, debtService 15tr, ngưỡng DTI 30/40 | `dtiPct = 30.0`, `dscr = 2.33` |
| 🆕 P1-T2b | như P1-T2 nhưng `ips` chưa ký (ngưỡng null) | `dtiStatus = null`, `dscrStatus = null` (UI không tô màu) |
| ✅ P1-T3 | netIncome 40tr, không nợ | `dtiPct = 0`, `dscr = null` |
| 🆕 P1-T3b | netIncome 0, debtService 5tr | `dtiPct = null`, `dtiStatus = 'no_income'`, không NaN/Infinity |
| ✏️ P1-T4 | available 30tr, thẻ 12tr **lãi null** (không vào Tầng 2), tier1 thiếu 5tr, tier2 0, planned 15tr | `cardReserve = 12tr`, `effective = 18tr`, `afterGates = 13tr`, `safeDcaAmount = 0` (Tầng 1 chưa đạt) |
| 🆕 P1-T6 | **chống đếm trùng:** như P1-T4 nhưng 12tr là dư nợ sao kê quá hạn, lãi 30% ≥ ngưỡng 10 nên vào Tầng 2 | `cardReserve = 0`, `afterGates = 30−5−12 = 13tr` (PRD gốc ra 1tr ❌) |
| 🆕 P1-T6b | **không khóa nhầm:** fixture demo (thẻ 4,5tr chi trong kỳ, chưa đến hạn, trả đủ mỗi tháng) | Thẻ **không** có trong `t2.debts`; 4,5tr vào `cardReserve`; Tầng 3 mở khi Tầng 1 đạt |
| 🆕 P1-T7 | thẻ lãi null nhưng đã có `recurring` trả thẻ 12tr trong kỳ | `cardReserve = 0` |
| ✅ P1-T5 | nwStart 1 tỷ, nwEnd 1,01 tỷ, thu 50tr, chi 25tr, market −15tr | `savings = +25tr`, `market = −15tr`, `unexplained = 0` |
| 🆕 P1-T5b | như trên nhưng market = −5tr | `unexplained = −10tr`, có gợi ý đối chiếu số dư |
| 🆕 P1-T8 | DTI theo hợp đồng: vay 1,2 tỷ, 7,5%, còn 144 kỳ, không có `contractualPayment` | `items[0].amount = 12.662.716`, `source = 'pmt'` |
| 🆕 P1-T9 | giao dịch `prepay: true` 200tr trong tháng | Không làm thay đổi `debtService` |
| 🆕 P1-T10 | forecast90 từ 2026-12-28, liquid 20tr; lặp hằng tháng: thuê nhà −10tr ngày 01, lương +55tr ngày 05, thẻ −18tr ngày 10; chi đều −0,8tr/ngày (tính cả ngày bắt đầu, số dư cuối ngày) | `minPoint = { date: '2027-01-04', balance: 3.600.000 }`, `negativeFrom = null` |

### Phase 2
| Case | Input | Kỳ vọng |
|---|---|---|
| ✅ P2-T1 | `[2025-01-01 −100tr, 2026-01-01 +115tr]` | `xirrPct = 15.00` (±0,01) |
| ✏️ P2-T2 | `[2025-01-01 −50tr, 2025-07-02 −50tr, 2026-01-01 +112tr]` | **`xirrPct = 16.19` (±0,05)**, PRD gốc ghi 16,32 ❌ |
| ✅ P2-T3 | `[2026-12-01 −100tr, 2026-12-19 +105tr]` | `status = 'too_short'`, `holdingDays = 18` |
| 🆕 P2-T3b | `[2026-06-02 −100tr, 2026-12-19 +105tr]` (200 ngày) | `status = 'under_1y'`, `xirrPct = null`, `periodReturnPct = 5.0` |
| 🆕 P2-T3c | counterfactual P2-T2 với 5,5% | FV ≈ 50tr×1,055 + 50tr×1,055^(183/365) ≈ **104,1tr** (±0,05tr); thực tế 112tr, chênh +7,9tr |
| ✅ P2-T4 | A 70tr (50%), B 30tr (50%), newCash 20tr | A = 0, B = 20tr; sau rót A 58,3%, B 41,7% |
| 🆕 P2-T4b | A 33tr (33,3%), B 33tr (33,3%), C 34tr (33,4%), newCash 10tr | `Σ suggestedAdd = 10.000.000` đúng tuyệt đối (phần dư dồn đúng) |
| ✅ P2-T5 | FPT 40tr, MBB 30tr, TCB 30tr (ngưỡng 25/40) | Alert mã: FPT 40, MBB 30, TCB 30; Alert ngành: Ngân hàng 60% |
| 🆕 P2-T5b | như trên, ngưỡng null | `alerts = []` |

### Phase 3
| Case | Input | Kỳ vọng |
|---|---|---|
| ✅ P3-T1 | P 1 tỷ, 12%, 120 kỳ | `PMT = 14.347.095` (giá trị thực 14.347.094,84) |
| ✅ P3-T2 | P 120tr, 0%, 12 kỳ | `PMT = 10.000.000` |
| ✏️ P3-T3 | survivalBurn 25tr (15 sinh tồn + 10 nợ), liquid 100tr, drop 100%, 6 tháng | `deficit 25tr`, `survivalMonths 4.0`, `cashAfter −50tr` |
| 🆕 P3-T3b | netIncome 50tr, drop 20%, survivalBurn 25tr | `deficit 0`, `survivalMonths = null`, `status = 'no_deficit'` (không Infinity) |
| 🆕 P3-T5 | rateReset demo: dư nợ 1,2 tỷ, còn 144 kỳ, 7,5% → ref 6,5 + margin 3,5 | PMT 12.662.716 → **14.340.939**, tăng **1.678.223/tháng** |
| 🆕 P3-T6 | rateShock +2% sau reset | PMT **15.761.030** |
| ✏️ P3-T4 | mua 100tr tiền mặt, 10%/năm, lạm phát 4%, tiết kiệm 20tr/th, liquid 150tr, essential 15tr, mục tiêu 6 tháng | `opportunityCost10Y.nominal = 259.374.246`, `.real ≈ 175.223.947`, `savingsMonthsConsumed = 5.0`, flag `breaches_emergency` (50tr < 90tr), **không có trường `verdict`** |
| 🆕 P3-T7 | trả góp 30tr, 0%, 12 kỳ × 2,5tr, phí 3% trả trước | `effectiveAprPct ≈ 5.66` (±0,05) |
| 🆕 P3-T8 | prepayVsInvest: dư nợ 1,2 tỷ, 10%, còn 144 kỳ, trả trước 200tr, phạt 2%, giữ tiền trả hằng tháng | `penalty 4.000.000`, `interestSaved ≈ 361.504.724` (±1.000), tất toán kỳ **105** (`monthsSaved 39`), `prepayIrrPct ≈ 9.81` (±0,05) |
| 🆕 P3-T9 | như P3-T8 nhưng trả trước làm `survivalRunwayAfter < emergencyTargetMonths` | `liquidityGuard.ok = false`, diễn giải không gợi ý trả trước |

### Phase 4
| Case | Input | Kỳ vọng |
|---|---|---|
| ✏️ P4-T1 | debts 1,2 tỷ, essential 18tr, **1 người phụ thuộc**, 5 năm, giáo dục 0, coverage 1,5 tỷ, liquid 0, investable 0, phí 28tr, thu nhập 660tr | `need = 2,28 tỷ`, `lifeGap = 780tr`, `premiumToIncomePct = 4.2` |
| 🆕 P4-T1b | như trên nhưng `dependents = 0` | `need = 1,2 tỷ`, `lifeGap = 0` |
| 🆕 P4-T1c | như P4-T1 nhưng liquid 100tr, investable 200tr | `have = 1,5 tỷ + 100tr + 140tr = 1,74 tỷ`, `lifeGap = 540tr` |
| ✏️ P4-T2 | **bộ `vn_2026`**, gross 40tr, 0 NPT | `insurance = 4.200.000`, `taxable = 20.300.000`, `monthlyTax = 1.530.000`, `net = 34.270.000` |
| 🆕 P4-T2b | bộ `vn_2026`, tháng ≥ 07/2026, gross 60tr, 1 NPT | BHXH+BHYT 9,5% × 50,6tr = 4.807.000; BHTN 1% × 60tr = 600.000; `insurance = 5.407.000`; `taxable = 32.893.000`; `monthlyTax = 3.078.600`; `net = 51.514.400` |
| 🆕 P4-T2c | bộ `vn_2020` (đối chứng PRD gốc), gross 40tr, 0 NPT | `monthlyTax = 3.310.000`, `net = 32.490.000` |
| 🆕 P4-T2d | chọn bộ theo ngày: `monthISO = '2025-11'` | `ruleSetId = 'vn_2020'`; `'2026-03'` → `'vn_2026'` |
| ✏️ P4-T3 | 3 chế độ Gói cho Claude, `includeAmounts = false`, trên Demo **cộng** tên mục tiêu "Mua nhà 3 tỷ", tên nợ "Vay anh Nam 200tr", nguyên tắc "Không mua quá 50 triệu/lần" | Output không khớp `/\d[\d.,]*\s*(k|nghìn|tr|triệu|tỷ|đ|₫|vnd)\b/i`; không chứa số dư nào ≥ 1.000.000 của fixture; fuzz 200 chuỗi ngẫu nhiên đều pass |
| ✏️ P4-T4 | Tạo Demo → thao tác → Xóa Demo | Snapshot mọi khóa IndexedDB/localStorage **không** có hậu tố demo giống nhau byte-for-byte trước và sau; cấu hình sync của Hồ sơ chính không đổi |
| 🆕 P4-T5 | Hồ sơ Demo đang mở → gọi bật đồng bộ | Bị từ chối kèm thông báo; `finpilot.sync.v1:<demoId>` không được tạo |
| 🆕 P4-T6 | `adviceQueue(demo, today)` | Có mục `rate_reset` (còn 45 ngày, +1,68tr/tháng) thuộc top 3; mỗi mục có `evidence` và `action.route`; ngưỡng chưa ký thì `rule = null` |
| 🆕 P4-T7 | Regression toàn bộ P0–P4 | 100% xanh |

---

## PHẦN E — CÂU LỆNH GIAO VIỆC CHO CLAUDE CODE

Lưu file này vào `docs/` của repo. Chạy lần lượt từng lệnh; kiểm tra trên trình duyệt (điện thoại + máy tính) sau mỗi Phase rồi mới chạy Phase tiếp theo.

### Lệnh PHASE 0 (v1.32.2)
```text
Đọc Phần A, C0 và PHASE 0 trong docs/FinPilot_PRD_v1.33_to_v1.36_rev2.md. Repo là 1 file index.html (JS thuần, không bundler) — KHÔNG thêm framework/bundler, KHÔNG tách file JS ra ngoài.
1. Tạo khối /* @@FINENGINE:BEGIN */ const FinEngine = (...)() /* @@FINENGINE:END */ trong index.html.
2. Tạo tools/test_engine.mjs (node:test, không cài gói nào) cắt khối engine ra để test; tạo tools/check_release.mjs.
3. Chuyển nguyên trạng phần thuần của Advisor.fv, CapitalWaterfall, DebtPlan vào FinEngine, viết characterization tests P0-T1..T3.
4. Chạy `node --test "tools/test_*.mjs"` và `node tools/check_release.mjs`, đồng bộ FinPilot_Offline.html, bump APP_VERSION 1.32.2 và CACHE trong sw.js. Báo cáo kết quả.
```

### Lệnh PHASE 1 (v1.33 · schema v10)
```text
Đọc C0 và PHASE 1 trong docs/FinPilot_PRD_v1.33_to_v1.36_rev2.md. Dùng đúng trường hiện có (category.expenseNature, debt.stmtDay/dueDay/creditLimit, txn.isOneOff); KHÔNG thêm expenseTier, KHÔNG thêm loại tài khoản credit_card.
1. Mở rộng Model.debt/transaction/settings (minPaymentPct, includeInCardReserve, contractualPayment, prepay, settings.ips) — migration mềm, idempotent; SCHEMA_VERSION = 10 kèm chú thích.
2. Viết FinEngine.cashflow: burnRates (survivalBurn gồm trả nợ + quỹ chìm), debtService theo hợp đồng, healthRatios (status chỉ khi ips có ngưỡng), netWorthAttribution 3 thành phần, cardReserve chống đếm trùng với Tầng 2/recurring, forecast90.
3. Cập nhật #/settings, #/assets (thẻ), #/discipline, #/health (nâng thẻ hiện có, thêm DSCR + Động cơ TS ròng), #/dashboard (thẻ 90 ngày tới), #/reports. Giữ privacy blur, empty state, ghi chú "Cách tính đổi ở v1.33".
4. Chạy toàn bộ test P0 + P1 (Phần D), check_release, nạp thử backup v9. Bump 1.33.0.
```

### Lệnh PHASE 2 (v1.34 · schema v11)
```text
Đọc PHASE 2 trong docs/FinPilot_PRD_v1.33_to_v1.36_rev2.md. KHÔNG tạo collection PortfolioCashflow và KHÔNG tạo entity AssetLayer — suy dòng tiền từ holding.trades/giao dịch investment/cổ tức, đọc mục tiêu lớp từ settings.layerPlan.
1. settings.ips thêm benchmark & ngưỡng tập trung; SECTOR_HINTS chỉ gợi ý khi holding.sector trống. SCHEMA_VERSION = 11.
2. FinEngine.portfolio: portfolioCashflows, xirr (không quy năm < 365 ngày, có counterfactual), totalReturn, rebalanceWithNewCash (dồn phần dư làm tròn, tùy chọn lô 100), concentration 2 nền.
3. UI #/portfolio và #/layers theo mục 2.3.
4. Test P0–P2 xanh (lưu ý P2-T2 = 16,19%), check_release. Bump 1.34.0.
```

### Lệnh PHASE 3 (v1.35 · schema v12)
```text
Đọc PHASE 3 trong docs/FinPilot_PRD_v1.33_to_v1.36_rev2.md.
1. Mở rộng debt.rateType ('promo_then_floating'), promoRate/promoEndDate/refRate/margin, prepayPenaltySteps, purpose; ips.prepayRiskPremiumPct. SCHEMA_VERSION = 12.
2. FinEngine.cfo: pmt, amortize, ratePath, incomeShock (dùng survivalBurn), rateReset (sự kiện chắc chắn) tách khỏi rateShock, marketCrash theo lớp, combined, bigPurchase (phí trả góp → APR thực, chi phí sở hữu, chi phí cơ hội danh nghĩa/thực, flags theo IPS — KHÔNG verdict cứng), prepayVsInvest (IRR theo lộ trình lãi tương lai, bậc phí phạt, liquidity guard).
3. UI #/advisor (tab Sức chịu đựng + Cân nhắc mua lớn → ghi Nhật ký với reviewDate +30 ngày), #/assets (badge tái định giá 90/60/30 ngày kèm số tiền tăng, nút Trả trước hay đầu tư), Lịch tài chính.
4. Test P0–P3 xanh, check_release. Bump 1.35.0.
```

### Lệnh PHASE 4 (v1.36 · schema v13)
```text
Đọc PHASE 4 trong docs/FinPilot_PRD_v1.33_to_v1.36_rev2.md.
1. settings.docs thêm coverage/policyKind; settings.ips thêm dependents/coverageYears/maxPremiumToIncomePct/swrPct; settings.taxRules (2 bộ vn_2020 & vn_2026 đúng bảng 4.1, 2 trần bảo hiểm riêng); settings.advisorState. SCHEMA_VERSION = 13. Cờ demo lưu trong danh sách Profiles (localStorage), không trong schema.
2. FinEngine.wealth: protectionGap (theo người phụ thuộc, trừ tài sản sẵn có, cảnh báo ILP), vnPIT chọn bộ quy tắc theo tháng + pitLevers, fiNumber, adviceQueue (nguồn duy nhất cho Health/Advisor/Dashboard), buildClaudePack 3 chế độ mở rộng Brief + sanitizeFreeText, seedDemoProfile nhất quán với lịch trả nợ.
3. UI: #/settings (Kế hoạch tài chính IPS có nút Ký + nới lỏng qua cơ chế kỷ luật 72h; tab Thuế), #/advisor (Việc cần làm tối đa 3 + Họp CFO tháng), #/health, #/assets, #/data, banner Demo (chặn đồng bộ Drive, nút quay về/xóa).
4. Regression P0–P4 (Phần D) 100% xanh, check_release, nạp backup v9 → v13 sạch. Bump 1.36.0.
```

---

### Phụ lục — Nguồn đã đối chiếu cho số liệu pháp lý (rà lại trước mỗi bản phát hành)
- Luật Thuế TNCN số 109/2025/QH15; Nghị quyết 110/2025/UBTVQH15 (giảm trừ gia cảnh 15,5tr / 6,2tr; biểu 5 bậc), qua tổng hợp của SeABank, Thư viện Pháp luật.
- Nghị định 161/2026/NĐ-CP: lương cơ sở 2,53tr từ 01/7/2026, nên trần BHXH/BHYT là 50,6tr. Lương tối thiểu vùng 2026: Vùng I 5,31tr.
- QĐ 32/2021/QĐ-TTg: hạn mức bảo hiểm tiền gửi 125tr (đã có trong `DEPOSIT_INSURANCE_LIMIT`).

> Đây là ước tính phục vụ hoạch định cá nhân, không thay thế tư vấn thuế/pháp lý. Đối chiếu toàn văn văn bản gốc trước khi kê khai.
