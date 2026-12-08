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
  if code not in ("00","0"):raise RuntimeError("API code "+str(code)+" "+(root.findtext(".//resultMsg") or "")[:100])
  total=int(root.findtext(".//totalCount") or 0); rows=root.findall(".//item")
  for row in rows:yield {c.tag:c.text for c in row}
  seen+=len(rows)
  if seen>=total:return
  if not rows or n>=1000:raise RuntimeError("incomplete pagination")
  n+=1;time.sleep(.15)
def main():
 s=json.loads((D/"status.json").read_text());d=next(x for x in s["datasets"] if x["id"]=="nonpay");d.update(last_checked=now(),cycle="매주 화요일 03:00 KST")
 try:
  facilities=json.loads((D/"facilities.json").read_text())["items"]
  eligible=[x for x in facilities if x.get("type") in ("상급종합","상급종합병원","종합병원","병원","요양병원","치과병원","한방병원","정신병원")]
  if not eligible:raise RuntimeError("No eligible hospital types found")
  out=[]; unmatched=0; raw_count=0
  for x in eligible:
   ident=str(x["id"])
   for r in pages("getNonPaymentItemHospDtlList",ykiho=ident):
    raw_count+=1
    if r.get("ykiho")!=ident:unmatched+=1;continue
    code=r.get("npayCd"); amount=r.get("curAmt")
    if not code or not amount or not amount.isdigit():continue
    end=r.get("adtEndDd") or "99991231"
    if end<datetime.now(timezone.utc).strftime("%Y%m%d"):continue
    out.append(dict(facility_id=ident,item_code=code,item_name=r.get("npayKorNm") or code,price=int(amount),max_price=int(amount),reference_date=r.get("adtFrDd"),source="HIRA",detail=r.get("yadmNpayCdNm")))
  if not out:raise RuntimeError("no matched prices")
  save(D/"prices.json",{"items":out,"source":base,"collected_at":now()})
  d.update(status="success",count=len(out),total=raw_count,unmatched=unmatched,last_success=now(),error=None);s["price_count"]=len(out)
 except Exception as e:d.update(status="failed",error=str(e)[:200] if isinstance(e,RuntimeError) else type(e).__name__)
 save(D/"status.json",s)
 print(d["status"],d.get("count"),d.get("error"))
 return int(d["status"]!="success")
if __name__=="__main__":raise SystemExit(main())
