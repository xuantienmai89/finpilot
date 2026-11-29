#!/usr/bin/env python3
"""Dựng data/co-tuc.json cho FinPilot từ dữ liệu thô TCBS.

Đầu vào (JSON, mặc định tools/co-tuc-raw.json):
  {"asof": "Q4/2026 ...", "t": {"TBC": {"div": <kết quả tcinvest-getDividendPaymentHistories>,
                                         "ratio": <kết quả tcinvest-getStockRatio>,
                                         "overview": <tùy chọn: tcinvest-getTickerOverview>}}}
Quy tắc (khớp artifact "Cổ phiếu cổ tức"):
  - chỉ lấy cổ tức TIỀN MẶT (issueMethod == "cash"); đ/cp = cashDividendPercentage x 10.000 (mệnh giá);
  - dv = [[ngày GDKHQ ISO, năm tài chính, đ/cp], ...] mới nhất trước, tối đa 40 đợt;
  - dps (cổ tức dự phóng 12 tháng) = tổng cổ tức tiền của năm tài chính (năm hiện tại - 1);
    nếu năm đó chưa có đợt nào thì lấy năm gần nhất có cổ tức;
  - eps = earningPerShare (EPS 4 quý gần nhất của TCBS).
Mã không lấy được dữ liệu mới thì GIỮ số cũ trong data/co-tuc.json (không xóa).
Chạy: python3 tools/build_co_tuc.py [raw.json] [--year 2027]
"""
import json, sys, datetime, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'data', 'co-tuc.json')
PAR = 10000

def iso(dmy):
    d, m, y = (int(x) for x in dmy.strip().split('/'))
    return f"{2000 + y if y < 100 else y:04d}-{m:02d}-{d:02d}"

def build(raw, year):
    old = json.load(open(OUT, encoding='utf-8')) if os.path.exists(OUT) else {'t': {}}
    out_t, changed, kept, problems = {}, [], [], []
    syms = sorted(set(old.get('t', {})) | set(raw.get('t', {})))
    for m in syms:
        prev = old.get('t', {}).get(m)
        r = raw.get('t', {}).get(m)
        try:
            if not r or not isinstance(r.get('div'), dict):
                raise ValueError('không có dữ liệu cổ tức mới')
            dv = []
            for x in r['div'].get('listDividendPaymentHis') or []:
                if x.get('issueMethod') != 'cash':
                    continue
                pct = float(x.get('cashDividendPercentage') or 0)
                if pct > 0:
                    dv.append([iso(x['exerciseDate']), int(x.get('cashYear') or 0), round(pct * PAR)])
            if not dv:
                raise ValueError('không có đợt cổ tức tiền mặt nào')
            dv.sort(key=lambda v: v[0], reverse=True)
            dv = dv[:40]
            by_year = {}
            for _, fy, vnd in dv:
                by_year[fy] = by_year.get(fy, 0) + vnd
            dps = by_year.get(year - 1)
            if not dps:
                past = [y for y in by_year if y <= year - 1] or list(by_year)
                dps = by_year[max(past)]
            eps = (r.get('ratio') or {}).get('earningPerShare')
            ov = r.get('overview') or {}
            rec = {
                'n': (prev or {}).get('n') or ov.get('shortName') or m,
                's': (prev or {}).get('s') or ov.get('industry') or '',
                'dps': int(dps),
                'eps': int(eps) if isinstance(eps, (int, float)) and eps else (prev or {}).get('eps'),
                'price': (prev or {}).get('price'),
                'dv': dv,
            }
            out_t[m] = rec
            if rec != prev:
                changed.append(m)
        except Exception as e:  # giữ số cũ
            if prev:
                out_t[m] = prev
                kept.append(m)
            problems.append(f'{m}: {e}')
    return out_t, changed, kept, problems

def main():
    args = [a for i, a in enumerate(sys.argv[1:]) if not a.startswith('--') and sys.argv[i] != '--year']
    year = int(sys.argv[sys.argv.index('--year') + 1]) if '--year' in sys.argv else datetime.date.today().year
    raw_path = args[0] if args else os.path.join(ROOT, 'tools', 'co-tuc-raw.json')
    raw = json.load(open(raw_path, encoding='utf-8'))
    t, changed, kept, problems = build(raw, year)
    assert t, 'Không có mã nào — dừng, không ghi file.'
    for m, x in t.items():  # kiểm tra hợp lệ trước khi ghi
        assert isinstance(x['dps'], int) and x['dps'] >= 0, m
        assert x['dv'] and all(len(v) == 3 and len(v[0]) == 10 for v in x['dv']), m
    out = {
        'format': 'finpilot-cotuc-data', 'v': 1,
        'asof': str(raw.get('asof') or f'TCBS {datetime.date.today().isoformat()}')[:80],
        'generatedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
        'source': 'TCBS (tcinvest: lịch sử cổ tức, chỉ số) qua tác vụ hằng quý của Claude',
        'note': 'dps = cổ tức tiền mặt năm tài chính gần nhất (đ/cp, trước thuế); dv = [ngày GDKHQ, năm tài chính, đ/cp]; eps = EPS 4 quý TCBS.',
        't': t,
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print(f'Đã ghi data/co-tuc.json: {len(t)} mã; thay đổi {len(changed)}: {", ".join(changed) or "—"}; giữ số cũ {len(kept)}')
    for p in problems:
        print('  !', p)

if __name__ == '__main__':
    main()
