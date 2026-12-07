import json, os, time, urllib.request, urllib.parse, urllib.error, sys
from pathlib import Path
from datetime import datetime, timezone
import xml.etree.ElementTree as ET

ROOT=Path("data")
STATUS=ROOT/"status.json"
URL="https://apis.data.go.kr/B551182/hospInfoServicev2/getHospBasisList"
def now(): return datetime.now(timezone.utc).isoformat()
def save(path,obj):
    tmp=path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    tmp.replace(path)
def page(key,n):
    params=urllib.parse.urlencode(dict(serviceKey=urllib.parse.unquote(key),pageNo=n,numOfRows=100))
    for attempt in range(3):
        try:
            with urllib.request.urlopen(URL+"?"+params,timeout=40) as r: raw=r.read()
            break
        except urllib.error.HTTPError as e:
            if e.code not in (429,500,502,503,504) or attempt==2: raise RuntimeError("HTTP "+str(e.code)) from None
        except (OSError,TimeoutError):
            if attempt==2: raise RuntimeError("network error") from None
        time.sleep(2**attempt)
    try:
        response=json.loads(raw)["response"]
        header=response["header"]; body=response["body"]
        code=str(header["resultCode"])
        if code not in ("00","0"): raise RuntimeError("API result "+code+": "+str(header.get("resultMsg","")).replace(key,"[redacted]").replace(urllib.parse.unquote(key),"[redacted]")[:200])
        items=body.get("items") or {}
        rows=items.get("item",[]) if isinstance(items,dict) else items
        if isinstance(rows,dict): rows=[rows]
        return int(body["totalCount"]),rows
    except (ValueError,KeyError,TypeError):
        root=ET.fromstring(raw)
        code=root.findtext(".//resultCode") or ""
        if code not in ("00","0"): raise RuntimeError("XML API result "+code+": "+(root.findtext(".//resultMsg") or "").replace(key,"[redacted]").replace(urllib.parse.unquote(key),"[redacted]")[:200])
        return int(root.findtext(".//totalCount")), [{c.tag:c.text for c in item} for item in root.findall(".//item")]
def main():
    s=json.loads(STATUS.read_text()); d=next(x for x in s["datasets"] if x["id"]=="hospitals")
    s["last_checked"]=d["last_checked"]=now()
    try:
        key=os.environ.get("HIRA_API_KEY","").strip()
        if not key: raise RuntimeError("HIRA_API_KEY missing")
        rows={}; n=1; expected=None
        while True:
            total,batch=page(key,n)
            if expected is None: expected=total
            if total!=expected: raise RuntimeError("source total changed during collection")
            if total<=0 or not batch: raise RuntimeError("empty source page")
            for x in batch:
                ident=x.get("ykiho")
                if not ident or not x.get("yadmNm"): raise RuntimeError("missing institution identifier or name")
                rows[ident]={"id":ident,"name":x.get("yadmNm"),"address":x.get("addr"),"type":x.get("clCdNm"),"phone":x.get("telno"),"longitude":x.get("XPos"),"latitude":x.get("YPos"),"reference_date":None}
            if n*100>=expected: break
            n+=1
            if n>3000: raise RuntimeError("page safety limit")
            time.sleep(.2)
        if len(rows)!=expected: raise RuntimeError("unique count differs from source total")
        # Preserve existing price data separately; this file contains facilities only.
        save(ROOT/"facilities.json",{"items":list(rows.values()),"source":"HIRA hospital information API","collected_at":now(),"verified":True})
        d.update(status="success",count=len(rows),total=expected,last_success=now(),error=None)
        s.update(status="success",facility_count=len(rows),last_success=d["last_success"])
    except Exception as e:
        d.update(status="failed",error=str(e) if isinstance(e,RuntimeError) else type(e).__name__)
        s["status"]="failed"
    save(STATUS,s)
    print("Hospital collection:",d["status"],"count:",d.get("count",0),"error:",d.get("error"))
    return 0 if d["status"]=="success" else 1
if __name__=="__main__": sys.exit(main())
