'use strict';
const $=id=>document.getElementById(id), S={items:[],prices:[],map:null,markers:[],category:'전체',page:0,filtered:[],position:null,viewport:false,favOnly:false,compare:new Set(),bands:new Set(['저렴','보통','비쌈','가격 미확인'])};
const cats=['전체'];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>Number.isFinite(v)?v.toLocaleString('ko-KR')+'원':'가격 미확인';
const readSaved=()=>{try{return JSON.parse(localStorage.getItem('medical-favorites')||'[]')}catch{return []}};
let fav=new Set(readSaved());
const valid=x=>Number(x.latitude)>=32&&Number(x.latitude)<=39&&Number(x.longitude)>=124&&Number(x.longitude)<=132;
const distance=x=>{if(!S.position||!valid(x))return Infinity;const rad=v=>v*Math.PI/180,a=rad(Number(x.latitude)-S.position.lat),b=rad(Number(x.longitude)-S.position.lng),h=Math.sin(a/2)**2+Math.cos(rad(S.position.lat))*Math.cos(rad(Number(x.latitude)))*Math.sin(b/2)**2;return 6371*2*Math.asin(Math.sqrt(Math.min(1,h)))};
const dist=x=>Number.isFinite(distance(x))?distance(x).toFixed(1)+'km':'거리 미확인';
const priceRows=x=>S.priceIndex?.get(String(x.id))||[];
const matching=x=>priceRows(x).filter(p=>S.category==='전체'||p.item_code===S.category);
function comparableUnit(p){
  const unit=String(p.unit||p.unit_name||p.price_unit||'').trim();
  return unit?JSON.stringify([p.item_code,unit,String(p.detail||'').trim()]):'';
}
function price(x){
  const rows=matching(x);
  if(S.category==='전체'||rows.length!==1)return null;
  const p=rows[0],units=S.unitIndex?.get(p.item_code);
  if(!comparableUnit(p)||units?.size!==1||!Number.isFinite(p.price)||p.price<=0)return null;
  if(p.max_price!=null&&p.max_price!==p.price)return null;
  return p.price;
}
function band(x){const p=price(x);if(!Number.isFinite(p)||!S.median)return '가격 미확인';return p<S.median*.8?'저렴':p>S.median*1.2?'비쌈':'보통'}
function button(label,fn){const b=document.createElement('button');b.textContent=label;b.onclick=fn;return b}
let resultFit,fitEpoch=0;
function cancelFit(){fitEpoch++;resultFit?.cancel()}
async function fitFiltered(){
 cancelFit();
 const revision=fitEpoch;
 if(!S.map||!S.filtered.length)return;
 const {createResultFit}=await import('./explore-0.4.47.js');
 if(revision!==fitEpoch)return;
 resultFit??=createResultFit($('map'),({center,zoom})=>{
   S.map.setCenter(new naver.maps.LatLng(center.lat,center.lng));S.map.setZoom(zoom);
 },{minZoom:6});
 resultFit.request(S.filtered.filter(valid).map(x=>({lat:+x.latitude,lng:+x.longitude})));
}
function renderFilter(){S.page=0;render();fitFiltered().catch(()=>{});}
function priceScopeHint(category){
 if(!S.prices.length)return '비교 가능한 공개 가격을 불러온 뒤 가격 범위를 설정할 수 있습니다.';
 if(category==='전체')return '진료 항목을 하나 선택하면 가격 범위를 설정할 수 있습니다.';
 if(S.unitIndex?.get(category)?.size!==1)return '세부 조건과 단위가 일치하는 항목만 가격 범위를 설정할 수 있습니다.';
 return '';
}
function setPriceScope(root,category){
 const hint=priceScopeHint(category);
 const notice=root.querySelector('[data-price-hint]');
 if(notice){notice.textContent=hint;notice.hidden=!hint}
 for(const key of ['min','max']){
  const input=root.querySelector(root===document?'#'+key:'[name="'+key+'"]');
  input.disabled=!!hint;
  if(hint){input.value='';input.setCustomValidity('')}
 }
}
function chips(){setPriceScope(document,S.category);for(const c of cats){const b=button(S.itemNames?.get(c)||c,()=>{S.category=c;S.page=0;chips();renderFilter()});b.classList.toggle('active',c===S.category);if(c===cats[0])$('categories').replaceChildren();$('categories').append(b)}$('bands').replaceChildren();for(const c of ['저렴','보통','비쌈','가격 미확인']){const b=button(c,()=>{S.bands.has(c)?S.bands.delete(c):S.bands.add(c);chips();renderFilter()});b.classList.toggle('active',S.bands.has(c));$('bands').append(b)}}
function baseFilter(){const q=$('query').value.trim().toLowerCase(),r=$('region').value.trim(),t=$('type').value,bounds=S.viewport&&S.map?S.map.getBounds():null;return S.items.filter(x=>(S.category==='전체'||matching(x).length>0)&&(!q||String(x.name).toLowerCase().includes(q))&&(!r||String(x.address).includes(r))&&(!t||x.type===t)&&(!S.favOnly||fav.has(String(x.id)))&&(!bounds||(valid(x)&&bounds.hasLatLng(new naver.maps.LatLng(+x.latitude,+x.longitude)))))}
function render(){const base=baseFilter(),values=base.map(price).filter(Number.isFinite).sort((a,b)=>a-b);S.median=values.length?(values[Math.floor((values.length-1)/2)]+values[Math.ceil((values.length-1)/2)])/2:null;const min=$('min').value,max=$('max').value;S.filtered=base.filter(x=>{const p=price(x);return S.bands.has(band(x))&&(!min||(Number.isFinite(p)&&p>=+min))&&(!max||(Number.isFinite(p)&&p<=+max))});const sort=$('sort').value;S.filtered.sort((a,b)=>(sort==='distance'?distance(a)-distance(b):sort==='price'?(price(a)??Infinity)-(price(b)??Infinity):String(a.name).localeCompare(String(b.name),'ko'))||String(a.id).localeCompare(String(b.id)));S.page=Math.min(S.page,Math.max(0,Math.ceil(S.filtered.length/30)-1));$('count').textContent='검색 결과 '+S.filtered.length.toLocaleString()+'곳';$('results').replaceChildren();for(const x of S.filtered.slice(S.page*30,S.page*30+30)){const a=document.createElement('article');a.innerHTML='<h3>'+esc(x.name)+'</h3><p>'+esc(x.type)+' · '+esc(dist(x))+'</p><p>'+esc(x.address)+'</p><p class="price">'+money(price(x))+'</p>';a.append(button('상세',()=>detail(x)),button(fav.has(String(x.id))?'저장됨':'저장',()=>toggleFav(x)),button(S.compare.has(String(x.id))?'비교 제외':'비교 추가',()=>toggleCompare(x)));$('results').append(a)}$('page').textContent=(S.page+1)+' / '+Math.max(1,Math.ceil(S.filtered.length/30));$('prev').disabled=S.page===0;$('next').disabled=(S.page+1)*30>=S.filtered.length;markers();stats()}
function toggleFav(x){const id=String(x.id);fav.has(id)?fav.delete(id):fav.add(id);try{localStorage.setItem('medical-favorites',JSON.stringify([...fav]))}catch{}render()}
function toggleCompare(x){const id=String(x.id);if(S.compare.has(id))S.compare.delete(id);else if(S.compare.size<5)S.compare.add(id);else alert('최대 5곳까지 비교할 수 있습니다.');render()}
function detail(x){cancelFit();const rows=priceRows(x);$('detailBody').innerHTML='<h2>'+esc(x.name)+'</h2><p>'+esc(x.type)+' · '+esc(dist(x))+'</p><p>'+esc(x.address)+'</p><p>전화: '+esc(x.phone||'미확인')+'</p><p>자료 기준일: '+esc(x.reference_date||'미확인')+'</p><h3>공개 진료비</h3>'+(rows.length?'<table>'+rows.map(p=>'<tr><td>'+esc(p.item_name)+'</td><td>'+money(p.price)+(Number.isFinite(p.max_price)&&p.max_price!==p.price?' ~ '+money(p.max_price):'')+'</td></tr>').join('')+'</table>':'<p>공개가격 미수집 또는 미확인</p>');const body=$('detailBody');if(x.phone){const a=document.createElement('a');a.href='tel:'+String(x.phone).replace(/[^0-9+]/g,'');a.textContent='전화';body.append(a)}const a=document.createElement('a');a.href='https://map.naver.com/p/search/'+encodeURIComponent(x.name+' '+x.address);a.target='_blank';a.rel='noopener';a.textContent='네이버 지도·길찾기';body.append(a,button('공유',async()=>{const u=new URL(location.href);u.searchParams.set('facility',x.id);const {openLinkActions}=await import('./link-actions-0.4.46.js');openLinkActions(document,{title:x.name,url:u.href});}),button('저장',()=>toggleFav(x)));if(!$('detail').open)$('detail').showModal()}
function markers(){if(!S.map)return;for(const m of S.markers)m.setMap(null);S.markers=[];const b=S.map.getBounds();const located=S.filtered.filter(valid);
 if(S.filtered.length&&!located.length){
   $('mapStatus').textContent='조건에 맞는 '+S.filtered.length.toLocaleString()+'곳의 좌표 정보가 없습니다. 목록에서 확인하세요.';
   return;
 }
 const candidates=located.filter(x=>b.hasLatLng(new naver.maps.LatLng(+x.latitude,+x.longitude)));for(const x of candidates.slice(0,400)){const p=price(x),color=({'저렴':'#16834c','보통':'#a66c14','비쌈':'#b84949','가격 미확인':'#536777'})[band(x)];const m=new naver.maps.Marker({map:S.map,position:new naver.maps.LatLng(+x.latitude,+x.longitude),title:x.name,icon:{content:'<span style="display:block;background:'+color+';color:white;border:2px solid white;border-radius:14px;padding:4px 7px;white-space:nowrap;font-size:11px">'+(Number.isFinite(p)?money(p):'●')+'</span>',anchor:new naver.maps.Point(12,12)}});naver.maps.Event.addListener(m,'click',()=>detail(x));S.markers.push(m)}$('mapStatus').textContent='화면 내 '+candidates.length.toLocaleString()+'곳 중 '+S.markers.length+'개 표시'+(candidates.length>400?' · 확대하면 더 볼 수 있습니다':'')}
function stats(){const v=S.filtered.map(price).filter(Number.isFinite).sort((a,b)=>a-b);$('stats').innerHTML='<h2>검색 지역 가격통계</h2>'+(v.length?'<p>비교 가능한 가격 '+v.length+'건</p><table><tr><th>최저</th><td>'+money(v[0])+'</td></tr><tr><th>최고</th><td>'+money(v.at(-1))+'</td></tr><tr><th>평균</th><td>'+money(Math.round(v.reduce((a,b)=>a+b,0)/v.length))+'</td></tr><tr><th>중앙값</th><td>'+money((v[Math.floor((v.length-1)/2)]+v[Math.ceil((v.length-1)/2)])/2)+'</td></tr></table>':'<p>동일 항목의 검증된 가격 데이터가 아직 없습니다.</p>')}
function view(v){document.body.dataset.view=v;$('stats').hidden=v!=='stats';$('workspace').hidden=v==='stats';if(v!=='stats'&&S.map){setTimeout(()=>{S.map.setSize(new naver.maps.Size($('map').clientWidth,$('map').clientHeight));markers()},50)}}
let medRegion, medError;
function regionMap(){
 return medRegion??=import('./region-fallback-0.4.56.js').then(({createRegionFallback})=>createRegionFallback({
  site:'medicalpricehannun',host:$('map'),
  read:()=>{const p=S.map?.getCenter();return p&&{lat:p.lat(),lng:p.lng(),zoom:S.map.getZoom()}},
  retry:()=>$('locate').click(),help:()=>import('./location-help-0.4.55.js').then(m=>m.showLocationHelp(medError,{retry:()=>$('locate').click()})),
  move:({lat,lng,zoom,label})=>{
   if(!S.map)return;
   S.map.setCenter(new naver.maps.LatLng(lat,lng));S.map.setZoom(zoom);
   $('mapStatus').textContent=label;render()
  }
 }))
}
function initMap(){if(!window.naver?.maps?.Map){$('mapStatus').textContent='네이버 지도 SDK 인증 또는 로딩 실패. 목록 검색은 이용할 수 있습니다.';return}S.map=new naver.maps.Map('map',{center:new naver.maps.LatLng(37.5665,126.978),zoom:11});void regionMap();naver.maps.Event.addListener(S.map,'idle',()=>S.viewport?render():markers());markers()}
window.navermap_authFailure=()=>{$('mapStatus').textContent='네이버 지도 인증 실패: Web 서비스 URL 설정을 확인하세요.'};
async function load(){try{const r=await fetch('data/facilities.json');if(!r.ok)throw Error();const j=await r.json();S.items=j.items||[];const types=[...new Set(S.items.map(x=>x.type).filter(Boolean))].sort();for(const t of types)$('type').add(new Option(t,t));try{const p=await fetch('data/prices.json');if(p.ok)S.prices=(await p.json()).items||[]}catch{}S.unitIndex=new Map();
for(const p of S.prices){
  const u=comparableUnit(p);
  if(!u)continue;
  if(!S.unitIndex.has(p.item_code))S.unitIndex.set(p.item_code,new Set());
  S.unitIndex.get(p.item_code).add(u);
}
S.itemNames=new Map();for(const p of S.prices){if(p.item_code&&p.item_name)S.itemNames.set(p.item_code,p.item_name)}cats.splice(1,cats.length,...S.itemNames.keys());chips();S.priceIndex=new Map();for(const p of S.prices){if(!S.priceIndex.has(String(p.facility_id)))S.priceIndex.set(String(p.facility_id),[]);S.priceIndex.get(String(p.facility_id)).push(p)}$('status').textContent='의료기관·약국 '+S.items.length.toLocaleString()+'곳 · 공개가격 '+S.prices.length.toLocaleString()+'건'+(!S.prices.length?' · 가격 데이터 수집 준비 중':'');render();const id=new URLSearchParams(location.search).get('facility');if(id){const x=S.items.find(x=>String(x.id)===id);if(x)detail(x)}}catch{$('status').textContent='의료기관 데이터 로딩 실패'}}
$('searchForm').onsubmit=e=>{e.preventDefault();S.viewport=false;renderFilter()};for(const id of ['type','sort','min','max'])$(id).onchange=()=>{if(id==='sort'){S.page=0;render()}else renderFilter()};$('prev').onclick=()=>{S.page--;render()};$('next').onclick=()=>{S.page++;render()};$('close').onclick=()=>$('detail').close();$('viewport').onclick=()=>{
 if(!S.map||!S.items.some(valid)){ $('mapStatus').textContent='지도 위치를 확인할 수 없어 현재 목록을 유지합니다.';return; }
 cancelFit();S.viewport=true;S.page=0;render()};$('favorites').onclick=()=>{S.favOnly=!S.favOnly;$('favorites').classList.toggle('active',S.favOnly);renderFilter()};$('compare').onclick=()=>{$('detailBody').innerHTML='<h2>의료기관 비교</h2><p>동일 항목·세부 조건·단위의 단일 금액만 비교합니다. 단위가 없거나 범위로 제공된 금액은 기관 상세에서 확인하세요.</p><table>'+S.items.filter(x=>S.compare.has(String(x.id))).map(x=>'<tr><td>'+esc(x.name)+'<br>'+esc(x.address)+'</td><td>'+money(price(x))+'</td></tr>').join('')+'</table>';if(!$('detail').open)$('detail').showModal()};$('locate').onclick=()=>{const token=regionMap().then(m=>m.begin());const fail=async error=>{medError=error;const m=await regionMap();m.restore(await token)};if(!navigator.geolocation)return fail({reason:'unsupported'});navigator.geolocation.getCurrentPosition(p=>{S.position={lat:p.coords.latitude,lng:p.coords.longitude};if(S.map){S.map.setCenter(new naver.maps.LatLng(S.position.lat,S.position.lng));S.map.setZoom(13)}$('sort').value='distance';render()},fail,{timeout:10000})};$('mapTab').onclick=()=>view('map');$('listTab').onclick=()=>view('list');$('statsTab').onclick=()=>view('stats');$('full').onclick=()=>{document.body.classList.toggle('full');view('map')};chips();view('map');load();const sdk=document.createElement('script');sdk.src='https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId='+encodeURIComponent(window.HANNUN_MAP_KEY);sdk.onload=initMap;sdk.onerror=()=>{$('mapStatus').textContent='네이버 지도 로딩 실패'};document.head.append(sdk);