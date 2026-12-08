import os,json,time,urllib.request,urllib.parse,xml.etree.ElementTree as ET
from pathlib import Path
from datetime import datetime,timezone
D=Path("data"); base="https://apis.data.go.kr/B551182/nonPaymentDamtInfoService/"
def now():return datetime.now(timezone.utc).isoformat()
def save(p,x):
 t=p.with_suffix(".tmp");t.write_text(json.dumps(x,ensure_ascii=False,separators=(",",":")));t.replace(p)
def pages(op,**params):
 n=1; seen=0
 while True:
  q=urllib.parse.urlencode(dict(ServiceKey=urllib.parse.unquote(os.environ["HIRA_API_KEY"]),pageNo=n,numOfRows=100,**params))
  try:
   with urllib.request.urlopen(base+op+"?"+q,timeout=45) as r: root=ET.fromstring(r.read())
  except Exception as e: raise RuntimeError(type(e).__name__) from None
  code=root.findtext(".//resultCode") or root.findtext(".//returnReasonCode")
  if code not in ("00","0"):raise RuntimeError("API code "+str(code))
  total=int(root.findtext(".//totalCount") or 0); rows=root.findall(".//item")
  for row in rows:yield {c.tag:c.text for c in row}
  seen+=len(rows)
  if seen>=total:return
  if not rows or n>=1000:raise RuntimeError("incomplete pagination")
  n+=1;time.sleep(.15)
def main():
 s=json.loads((D/"status.json").read_text());d=next(x for x in s["datasets"] if x["id"]=="nonpay");d.update(last_checked=now(),cycle="매주 화요일 03:00 KST")
 try:
  codes=list(pages("getNonPaymentItemCodeList2"))
  if not codes:raise RuntimeError("empty item master")
  save(D/"nonpay-items.json",{"items":codes})
  ids={str(x["id"]) for x in json.loads((D/"facilities.json").read_text())["items"]}
  out=[]; unmatched=0; raw_count=0
  for c in codes:
   code=c.get("npayCd") or c.get("npay_cd")
   if not code:raise RuntimeError("unknown item code fields: "+",".join(c.keys()))
   for r in pages("getNonPaymentItemHospList2",itemCd=code):
    raw_count+=1
    ident=r.get("ykiho")
    if ident not in ids:unmatched+=1;continue
    def val(*keys):
     for k in keys:
      v=r.get(k)
      if v and v.replace(",","").isdigit():return int(v.replace(",",""))
    lo=val("minPrc","minAmt","min_prc");hi=val("maxPrc","maxAmt","max_prc")
    if lo is None or hi is None:raise RuntimeError("unknown price fields: "+",".join(r.keys()))
    out.append(dict(facility_id=ident,item_code=code,item_name=c.get("npayKorNm") or c.get("npay_kor_nm") or code,price=lo,max_price=hi,reference_date=r.get("adtFrDd"),source="HIRA"))
  if not out:raise RuntimeError("no matched prices")
  save(D/"prices.json",{"items":out,"source":base,"collected_at":now()})
  d.update(status="success",count=len(out),total=raw_count,unmatched=unmatched,last_success=now(),error=None);s["price_count"]=len(out)
 except Exception as e:d.update(status="failed",error=str(e)[:200] if isinstance(e,RuntimeError) else type(e).__name__)
 save(D/"status.json",s)
 print(d["status"],d.get("count"),d.get("error"))
 return int(d["status"]!="success")
if __name__=="__main__":raise SystemExit(main())
