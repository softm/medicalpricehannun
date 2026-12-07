import csv, io, json, re, sys, zipfile, urllib.request, urllib.parse, html
from pathlib import Path
from datetime import datetime, timezone
ROOT=Path("data")
PAGE="https://www.data.go.kr/data/15051059/fileData.do"
def now(): return datetime.now(timezone.utc).isoformat()
def get(url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Mozilla/5.0","Referer":PAGE}),timeout=120) as r:
        return r.read(200_000_001)
def save(p,obj):
    t=p.with_suffix(".tmp");t.write_text(json.dumps(obj,ensure_ascii=False,separators=(",",":")),encoding="utf-8");t.replace(p)
def download():
    # Confirmed source URL supplied by the operator, snapshot 2026-09-30.
    direct = "https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=FILE_000000007735984&fileDetailSn=1&dataNm=%EA%B1%B4%EA%B0%95%EB%B3%B4%ED%97%98%EC%8B%AC%EC%82%AC%ED%8F%89%EA%B0%80%EC%9B%90_%EC%A0%84%EA%B5%AD%20%EB%B3%91%EC%9D%98%EC%9B%90%20%EB%B0%8F%20%EC%95%BD%EA%B5%AD%20%ED%98%84%ED%99%A9_20260930"
    raw = get(direct)
    if len(raw)>200_000_000: raise RuntimeError("Source exceeds download size limit")
    if raw.startswith(b"PK") or (b"," in raw[:4096] and not raw.lstrip().startswith(b"<")):
        print("Downloaded official snapshot:",len(raw),"bytes")
        return raw
    raise RuntimeError("Official direct URL returned unexpected content")
def discover_download():
    page=get(PAGE).decode("utf-8",errors="replace")
    urls=[]
    for m in re.finditer(r'["\']([^"\']*(?:fileDownload\.do|downloadFile\.do|fileDownload\.zip)[^"\']*)["\']',page,re.I):
        u=urllib.parse.urljoin(PAGE,html.unescape(m.group(1)))
        if urllib.parse.urlparse(u).hostname=="www.data.go.kr": urls.append(u)
    for m in re.finditer(r'(?:fnFileDownload|fn_fileDownload|downloadFile)\s*\(\s*["\'](\d+)["\']\s*,\s*["\'](\d+)["\']',page):
        urls.append("https://www.data.go.kr/cmm/cmm/fileDownload.do?"+urllib.parse.urlencode({"atchFileId":m[1],"fileDetailSn":m[2]}))
    for u in dict.fromkeys(urls):
        try:
            raw=get(u)
            if raw.startswith(b"PK") or (b"," in raw[:4096] and not raw.lstrip().startswith(b"<")): return raw
        except Exception: continue
    raise RuntimeError("Official download link not resolved; portal HTML requires inspection")
def tables(raw):
    if raw.startswith(b"PK"):
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            for f in z.infolist():
                if f.file_size>200_000_000: continue
                if f.filename.lower().endswith(".csv"): yield f.filename,z.read(f)
                elif f.filename.lower().endswith(".xlsx"):
                    import openpyxl
                    w=openpyxl.load_workbook(io.BytesIO(z.read(f)),read_only=True,data_only=True)
                    for sheet in w:
                        it=sheet.values; headers=next(it,())
                        yield f.filename+" "+sheet.title, list(dict(zip(headers,row)) for row in it)
    else: yield "source.csv",raw
def parse(raw):
    if isinstance(raw,list): return raw
    for enc in ("utf-8-sig","cp949","euc-kr"):
        try: return list(csv.DictReader(io.StringIO(raw.decode(enc))))
        except UnicodeDecodeError: continue
    raise RuntimeError("Unsupported CSV encoding")
def main():
    s=json.loads((ROOT/"status.json").read_text()); s["last_checked"]=now()
    ds=[d for d in s["datasets"] if d["id"] in ("hospitals","pharmacies")]
    for d in ds: d.update(last_checked=s["last_checked"],cycle="매주 월요일 03:00 KST (분기 공개파일 확인)",source="심평원 전국 병의원 및 약국 현황",url=PAGE)
    try:
        raw=download(); groups={"hospitals":{},"pharmacies":{}}
        for name,body in tables(raw):
            rows=parse(body)
            for row in rows:
                r={str(k).strip():v for k,v in row.items()}
                ident=r.get("암호화요양기호") or r.get("요양기호") or r.get("암호화 요양기호")
                nm=r.get("요양기관명") or r.get("병원명") or r.get("약국명")
                addr=r.get("주소")
                if not ident or not nm or not addr: continue
                typ=str(r.get("종별코드명") or r.get("종별명") or "")
                group="pharmacies" if "약국" in typ or "약국" in name else "hospitals"
                groups[group][str(ident)]={"id":str(ident),"name":str(nm),"address":str(addr),"type":typ,"phone":r.get("전화번호"),"longitude":r.get("좌표(X)") or r.get("X좌표"),"latitude":r.get("좌표(Y)") or r.get("Y좌표"),"reference_date":"2026-09-30"}
        if len(groups["hospitals"])<10000 or len(groups["pharmacies"])<10000: raise RuntimeError("Incomplete or unrecognized source tables; existing data preserved")
        items=[x for g in groups.values() for x in g.values()]
        save(ROOT/"facilities.json",{"items":items,"source":PAGE,"collected_at":now(),"verified":False})
        for d in ds: d.update(status="success",count=len(groups[d["id"]]),last_success=now(),error=None)
        s.update(status="success",facility_count=len(items),last_success=now())
    except Exception as e:
        for d in ds: d.update(status="failed",error=str(e)[:200] if isinstance(e,RuntimeError) else type(e).__name__)
        s["status"]="failed"
    save(ROOT/"status.json",s)
    print(s["status"],[(d["id"],d.get("count"),d.get("error")) for d in ds])
    return int(s["status"]!="success")
if __name__=="__main__": sys.exit(main())
