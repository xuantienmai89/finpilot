#!/usr/bin/env python3
"""Dựng data/co-ban.json (số liệu cơ bản cho "Định giá nhanh" của FinPilot) từ dữ liệu thô TCBS.

Đầu vào (JSON, mặc định tools/co-ban-raw.json — KHÔNG commit tệp thô):
  {"asof": "TCBS dd/mm/yyyy (BCTC Qx/yyyy)",
   "t": {"<MÃ>": {"type": "nonbank" | "bank",
                  "ratioY":   <tcinvest-getFinancialRatioForNonBank|ForBank, yearly=1, fromYear=năm-5>,
                  "incQ":     <tcinvest-getIncomeStatementForNonBank|ForBank, yearly=0, fromYear=năm-1>,
                  "incY":     <tcinvest-getIncomeStatementForNonBank, yearly=1, fromYear=năm-5>   (chỉ nonbank),
                  "cfY":      <tcinvest-getCashFlowForNonBank, yearly=1, fromYear=năm-5>          (chỉ nonbank),
                  "stock":    <tcinvest-getStockRatio>,
                  "overview": <tcinvest-getTickerOverview>}}}
  Có thể dán nguyên kết quả công cụ; script chỉ đọc các trường cần.

Đầu ra: data/co-ban.json — mỗi mã:
  n, ind, bank, ff (% sở hữu nước ngoài), sh (triệu cp),
  y:   số theo năm tài chính (tăng dần): eps, bvps, roe, pe, pb, ni, op, pt, cfo, dso, de  | ngân hàng: npl, llr, nim
  q:   8 quý gần nhất (tăng dần): rev (DT; ngân hàng = tổng thu nhập HĐ), ni, revG, niG (tăng trưởng so cùng kỳ), op, pt
  now: số 4 quý gần nhất (TTM) của TCBS: eps, bvps, roe, pe, pb, de, debitda, dso, icr, dy, cap, npl, llr
Mã không có dữ liệu mới thì GIỮ số cũ. Không tự ước tính số nào: thiếu thì để null.
Chạy: python3 tools/build_co_ban.py [raw.json]
"""
import json, os, sys, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'data', 'co-ban.json')


def rows(x):
    if isinstance(x, dict):
        x = x.get('result', x.get('data', []))
    return [r for r in (x or []) if isinstance(r, dict)]


def num(v, nd=None):
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, (int, float)):
        return round(v, nd) if nd is not None else v
    return None


def yearly(r, bank):
    by = {}
    for x in rows(r.get('ratioY')):
        y = x.get('year')
        if not isinstance(y, int):
            continue
        rec = by.setdefault(y, {'y': y})
        rec.update(eps=num(x.get('earningPerShare')), bvps=num(x.get('bookValuePerShare')), roe=num(x.get('roe'), 4),
                   pe=num(x.get('priceToEarning'), 2), pb=num(x.get('priceToBook'), 2))
        if bank:
            rec.update(npl=num(x.get('nonPerformingLoans'), 4), llr=num(x.get('provisionOnNonPerformingLoans'), 3),
                       nim=num(x.get('netInterestMargin'), 4))
        else:
            rec.update(dso=num(x.get('daysReceivable')), de=num(x.get('debtOnEbitda'), 2))
    if not bank:
        for x in rows(r.get('incY')):
            y = x.get('year')
            if y in by:
                by[y].update(ni=num(x.get('shareHolderIncome')), op=num(x.get('operationProfit')), pt=num(x.get('preTaxProfit')))
        for x in rows(r.get('cfY')):
            y = x.get('year')
            if y in by:
                by[y]['cfo'] = num(x.get('fromSale'))
    return [by[k] for k in sorted(by)][-6:]


def quarterly(r, bank):
    out = []
    for x in rows(r.get('incQ')):
        y, q = x.get('year'), x.get('quarter')
        if not isinstance(y, int) or q not in (1, 2, 3, 4):
            continue
        if bank:
            out.append({'p': f'{y}Q{q}', 'rev': num(x.get('totalOperationIncome')), 'ni': num(x.get('shareHolderIncome')),
                        'revG': num(x.get('yearTotalOperationIncomeGrowth'), 3), 'niG': num(x.get('yearShareHolderIncomeGrowth'), 3)})
        else:
            out.append({'p': f'{y}Q{q}', 'rev': num(x.get('revenue')), 'ni': num(x.get('shareHolderIncome')),
                        'revG': num(x.get('yearRevenueGrowth'), 3), 'niG': num(x.get('yearShareHolderIncomeGrowth'), 3),
                        'op': num(x.get('operationProfit')), 'pt': num(x.get('preTaxProfit'))})
    out.sort(key=lambda z: z['p'])
    return out[-8:]


def now(r, bank):
    s = r.get('stock') or {}
    o = {'eps': num(s.get('earningPerShare')), 'bvps': num(s.get('bookValuePerShare')), 'roe': num(s.get('roe'), 4),
         'pe': num(s.get('priceToEarning'), 2), 'pb': num(s.get('priceToBook'), 2), 'dy': num(s.get('dividend'), 4), 'cap': num(s.get('capitalize'))}
    if bank:
        o.update(npl=num(s.get('badDebtPercentage'), 4), llr=num(s.get('provisionOnBadDebt'), 3))
    else:
        o.update(de=num(s.get('payableOnEquity'), 2), debitda=num(s.get('payableOnEbitda'), 2), dso=num(s.get('ageOfReceivable'), 1),
                 icr=num(s.get('ebitOnInterest'), 1))
    return o


def main():
    raw_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'tools', 'co-ban-raw.json')
    raw = json.load(open(raw_path, encoding='utf-8'))
    old = json.load(open(OUT, encoding='utf-8')) if os.path.exists(OUT) else {'t': {}}
    t, changed, kept, problems = dict(old.get('t', {})), [], [], []
    for m, r in sorted((raw.get('t') or {}).items()):
        m = str(m).upper()
        try:
            if not isinstance(r, dict):
                raise ValueError('không có dữ liệu')
            ov = r.get('overview') or {}
            bank = r.get('type') == 'bank' or ov.get('companyType') == 'NH'
            rec = {'n': (ov.get('shortName') or (t.get(m) or {}).get('n') or m), 'ind': ov.get('industryEn') or ov.get('industry') or '',
                   'bank': bank, 'ff': num(round(ov['foreignPercent'] * 100, 2)) if isinstance(ov.get('foreignPercent'), (int, float)) else None,
                   'sh': num(ov.get('outstandingShare')), 'y': yearly(r, bank), 'q': quarterly(r, bank), 'now': now(r, bank)}
            if len(rec['y']) < 2 or not rec['now'].get('bvps'):
                raise ValueError('thiếu số theo năm hoặc BVPS')
            if rec != t.get(m):
                changed.append(m)
            t[m] = rec
        except Exception as e:  # giữ số cũ
            if m in t:
                kept.append(m)
            problems.append(f'{m}: {e}')
    assert t, 'Không có mã nào — dừng, không ghi file.'
    out = {
        'format': 'finpilot-coban-data', 'v': 1,
        'asof': str(raw.get('asof') or f'TCBS {datetime.date.today().isoformat()}')[:80],
        'generatedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
        'source': 'TCBS (tcinvest: chỉ số tài chính, KQKD, lưu chuyển tiền tệ, tổng quan) qua Claude',
        'note': 'Số liệu thị trường công khai. Không chứa định giá cá nhân. roe/dy/npl là tỷ lệ (0,171 = 17,1%); ni/op/pt/cfo/rev: tỷ đồng; eps/bvps: đ/cp.',
        't': {k: t[k] for k in sorted(t)},
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print(f'Đã ghi data/co-ban.json: {len(t)} mã; thay đổi {len(changed)}: {", ".join(changed) or "—"}; giữ số cũ {len(kept)}: {", ".join(kept) or "—"}')
    for p in problems:
        print('  !', p)


if __name__ == '__main__':
    main()
