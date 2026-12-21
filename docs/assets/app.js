"use strict";
/* Tillora — data bersama Turso lewat /api/state, fallback localStorage. */
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const cafeImage=p=>(p.image&&p.image.startsWith("data:")?p.image:(window.CAFE_IMAGES&&window.CAFE_IMAGES[p.code])||p.image);
const rp=n=>"Rp"+Math.round(n).toLocaleString("id-ID");
/* Stok ≤5 perlu terlihat sebelum habis: 4–5 oranye, ≤3 merah. */
const stockState=n=>(n??0)<=3?"stock-critical":(n??0)<=5?"stock-low":"";
const stockNote=n=>(n??0)<=3?" · kritis":(n??0)<=5?" · menipis":"";
/* Semua tanggal/jam tampilan + batas hari laporan pakai WIB (Asia/Jakarta),
   bukan timezone browser/UTC, supaya Beranda, Laporan, grafik, dan tabel cocok. */
const TZ="Asia/Jakarta";
const wibPartsFmt=new Intl.DateTimeFormat("en-GB",{timeZone:TZ,year:"numeric",month:"2-digit",day:"2-digit"});
function wibKey(d){
  const p={};for(const x of wibPartsFmt.formatToParts(d instanceof Date?d:new Date(d)))p[x.type]=x.value;
  return `${p.year}-${p.month}-${p.day}`;
}
function addDaysKey(key,n){
  const[y,m,d]=key.split("-").map(Number);
  return new Date(Date.UTC(y,m-1,d+n)).toISOString().slice(0,10);
}
/* Jam dinding WIB -> Date. WIB = UTC+7 tanpa DST. */
function wibWallToDate(key,hour,min){
  const[y,m,d]=key.split("-").map(Number);
  return new Date(Date.UTC(y,m-1,d,hour-7,min||0));
}
const fmtDateTime=d=>new Date(d).toLocaleString("id-ID",{timeZone:TZ,day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const fmtTime=d=>new Date(d).toLocaleTimeString("id-ID",{timeZone:TZ,hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const fmtDateKey=key=>wibWallToDate(key,12,0).toLocaleDateString("id-ID",{timeZone:TZ,day:"numeric",month:"short",year:"numeric"});
const KEY="tillora-v1";

/* Menu demo cafe: 21 item — Minuman 9, Bakery 6, Makanan Ringan 6. */
const MENU=[
  {id:"BRV-001",name:"Kopi Susu Gula Aren",code:"BRV-001",image:"assets/items/kopi-susu.jpg",type:"Minuman",price:18000,stock:24},
  {id:"BRV-002",name:"Espresso",code:"BRV-002",image:"assets/items/espresso.jpg",type:"Minuman",price:15000,stock:30},
  {id:"BRV-003",name:"Americano",code:"BRV-003",image:"assets/items/americano.jpg",type:"Minuman",price:18000,stock:28},
  {id:"BRV-004",name:"Cafe Latte",code:"BRV-004",image:"assets/items/cafe-latte.jpg",type:"Minuman",price:22000,stock:20},
  {id:"BRV-005",name:"Cappuccino",code:"BRV-005",image:"assets/items/cappuccino.jpg",type:"Minuman",price:22000,stock:18},
  {id:"BRV-032",name:"Matcha Latte",code:"BRV-032",image:"assets/items/matcha-latte.jpg",type:"Minuman",price:25000,stock:12},
  {id:"BRV-006",name:"Cokelat Panas",code:"BRV-006",image:"assets/items/cokelat-panas.jpg",type:"Minuman",price:20000,stock:16},
  {id:"BRV-007",name:"Red Velvet Latte",code:"BRV-007",image:"assets/items/red-velvet-latte.jpg",type:"Minuman",price:23000,stock:10},
  {id:"MNM-600",name:"Air Mineral 600ml",code:"MNM-600",image:"assets/items/air-mineral.jpg",type:"Minuman",price:6000,stock:60},
  {id:"BRV-014",name:"Croissant Mentega",code:"BRV-014",image:"assets/items/croissant.jpg",type:"Bakery",price:22000,stock:4},
  {id:"BRV-021",name:"Cinnamon Roll",code:"BRV-021",image:"assets/items/cinnamon-roll.jpg",type:"Bakery",price:24000,stock:3},
  {id:"BKR-001",name:"Pain au Chocolat",code:"BKR-001",image:"assets/items/pain-au-chocolat.jpg",type:"Bakery",price:24000,stock:8},
  {id:"BKR-002",name:"Banana Bread",code:"BKR-002",image:"assets/items/banana-bread.jpg",type:"Bakery",price:20000,stock:9},
  {id:"BKR-003",name:"Cheese Danish",code:"BKR-003",image:"assets/items/cheese-danish.jpg",type:"Bakery",price:23000,stock:7},
  {id:"BKR-004",name:"Almond Croissant",code:"BKR-004",image:"assets/items/almond-croissant.jpg",type:"Bakery",price:28000,stock:5},
  {id:"SNK-001",name:"Kentang Goreng",code:"SNK-001",image:"assets/items/kentang-goreng.jpg",type:"Makanan Ringan",price:18000,stock:22},
  {id:"SNK-002",name:"Chicken Wings",code:"SNK-002",image:"assets/items/chicken-wings.jpg",type:"Makanan Ringan",price:28000,stock:11},
  {id:"SNK-003",name:"Pisang Goreng Keju",code:"SNK-003",image:"assets/items/pisang-goreng-keju.jpg",type:"Makanan Ringan",price:15000,stock:14},
  {id:"SNK-004",name:"Roti Bakar Cokelat Keju",code:"SNK-004",image:"assets/items/roti-bakar.jpg",type:"Makanan Ringan",price:16000,stock:13},
  {id:"SNK-005",name:"Singkong Keju",code:"SNK-005",image:"assets/items/singkong-keju.jpg",type:"Makanan Ringan",price:15000,stock:12},
  {id:"SNK-006",name:"Dimsum Ayam",code:"SNK-006",image:"assets/items/dimsum-ayam.jpg",type:"Makanan Ringan",price:20000,stock:15}];
const FREQUENT=["BRV-001","BRV-014","BRV-032","SNK-001"];

/* Pelanggan contoh: semua nama di transaksi contoh ada di Data pelanggan. */
const SEED_CUSTOMERS=[
  {id:"CUST-0042",name:"Ibu Rina",code:"0812-0000-0042",type:"Member",email:"",address:"",note:""},
  {id:"CUST-0043",name:"Pak Dedi",code:"0813-0000-0043",type:"Umum",email:"",address:"",note:""},
  {id:"CUST-0044",name:"Sari",code:"0815-0000-0044",type:"Member",email:"",address:"",note:""},
  {id:"CUST-0045",name:"Budi",code:"0817-0000-0045",type:"Umum",email:"",address:"",note:""},
  {id:"CUST-0046",name:"Maya",code:"0819-0000-0046",type:"Member",email:"",address:"",note:""}];
function seed(){
  const now=new Date(), todayKey=wibKey(now), tx=[];
  const basket=[0,0,9,5,15,0,3,10,16,0,5,18,1,20];
  /* Kronologis, 8 hari lalu -> hari ini (WIB). Jam contoh yang belum lewat
     hari ini digeser ke beberapa menit/jam sebelum sekarang: tidak ada
     transaksi contoh dari masa depan, kapan pun demo dibuka. */
  const daysAgo=[8,7,6,5,4,3,2,2,1,1,0,0,0,0];
  const hours=[9,10,9,11,10,12,9,13,10,14,9,11,13,15];
  const mins=[5,20,15,30,10,25,40,5,35,15,20,45,10,30];
  for(let i=0;i<14;i++){
    let d=wibWallToDate(addDaysKey(todayKey,-daysAgo[i]),hours[i],mins[i]);
    if(d>now)d=new Date(now.getTime()-((14-i)*47+13)*60000);
    const cust=SEED_CUSTOMERS[i%SEED_CUSTOMERS.length];
    const a=MENU[basket[i]],b=MENU[(basket[i]+7)%MENU.length],qa=1+(i%3);
    const items=[{name:a.name,code:a.code,qty:qa,price:a.price},{name:b.name,code:b.code,qty:1,price:b.price}];
    const subtotal=items.reduce((sum,x)=>sum+x.qty*x.price,0);
    const discount=cust.type==="Member"?Math.round(subtotal*.05):0;
    tx.push({date:d.toISOString(),customer:cust.name,method:i%3?"QRIS":"Tunai",
      items,subtotal,discount,total:subtotal-discount,status:"lunas",user:"Utama"});}
  /* Nomor invoice seed selalu kronologis: urutkan tanggal dulu, baru beri nomor. */
  tx.sort((a,b)=>a.date.localeCompare(b.date));
  tx.forEach((x,i)=>{x.id="INV-"+String(4100+i);});
  return {
    customers:SEED_CUSTOMERS.map(x=>({...x})),
    products:MENU.map(x=>({...x})),
    transactions:tx,
    draft:{customer:null,items:[],method:"QRIS",savedAt:null},
    seq:4113, user:null
  };
}
let S;
try{S=JSON.parse(localStorage.getItem(KEY))||seed();}catch{S=seed();}
/* Data lokal lama: rapikan contoh lama supaya konsisten WIB.
   - pelanggan contoh yang dirujuk transaksi tapi belum ada di Data -> ditambah
   - transaksi contoh bertanggal masa depan -> digeser ke sebelum sekarang
   - total dihitung ulang dari item - diskon (member 5% kalau belum tercatat),
     jadi total Beranda/Laporan selalu cocok dengan daftarnya */
if(Array.isArray(S.customers)&&Array.isArray(S.transactions)){
  for(const sc of SEED_CUSTOMERS)
    if(S.transactions.some(x=>x.customer===sc.name)&&!S.customers.some(c=>c.name===sc.name))
      S.customers.push({...sc});
  const nowMs=Date.now();
  for(const x of S.transactions){
    if(new Date(x.date).getTime()>nowMs){
      const num=parseInt(String(x.id).replace(/\D/g,""),10)||4113;
      x.date=new Date(nowMs-Math.max(5,(4114-num)*47+13)*60000).toISOString();
    }
    if(Array.isArray(x.items)&&x.items.length){
      x.subtotal=x.items.reduce((sum,i)=>sum+i.qty*i.price,0);
      if(x.discount==null){
        const cust=S.customers.find(c=>c.name===x.customer);
        x.discount=cust&&cust.type==="Member"?Math.round(x.subtotal*.05):0;
      }
      x.total=x.subtotal-x.discount;
    }
  }
  /* Invoice seed lama (INV-4100..4113) dinomori ulang mengikuti urutan tanggal,
     jadi daftar Laporan/Beranda tidak terlihat loncat-loncat. Transaksi buatan
     kasir di atas rentang seed tidak disentuh. */
  const seedTx=S.transactions.filter(x=>{
    const num=parseInt(String(x.id).replace(/\D/g,""),10);
    return num>=4100&&num<=4113;
  });
  const seedIds=seedTx.map(x=>x.id).sort();
  [...seedTx].sort((a,b)=>String(a.date).localeCompare(String(b.date)))
    .forEach((x,i)=>{x.id=seedIds[i];});
  const maxSeq=S.transactions.reduce((max,x)=>
    Math.max(max,parseInt(String(x.id).replace(/\D/g,""),10)||0),4113);
  if(!(S.seq>=maxSeq))S.seq=maxSeq;
}
/* Demo cafe: bersihkan non-cafe, lengkapi menu baru di data lokal lama. */
if(Array.isArray(S.products)){
  S.products=S.products.filter(p=>p.code!=="GRS-101"&&p.type!=="Sembako");
  for(const m of MENU){
    const old=S.products.find(p=>p.code===m.code);
    if(old){if(!(old.image&&old.image.startsWith("data:")))old.image=m.image;old.type=m.type;if(old.stock==null)old.stock=m.stock;}
    else S.products.push({...m});
  }
  const order=MENU.map(m=>m.code);
  S.products.sort((a,b)=>(order.indexOf(a.code)+1||99)-(order.indexOf(b.code)+1||99));
}
if(S.draft&&Array.isArray(S.draft.items))
  S.draft.items=S.draft.items.filter(i=>i.code!=="GRS-101");
/* ---------- database bersama (Turso) + fallback localStorage ----------
   Produk/pelanggan/transaksi/seq disinkron lewat /api/state supaya
   browser dan PWA melihat data yang sama. Draft pesanan + user kasir
   tetap per perangkat. Server belum diatur/offline: data lokal saja,
   label jujur di Beranda, perubahan dikirim lagi saat tersambung. */
const SYNC_KEY="tillora-sync-v1";
let syncMeta={version:0,hash:null};
try{syncMeta={...syncMeta,...JSON.parse(localStorage.getItem(SYNC_KEY))};}catch{}
let syncReady=false,syncBusy=false,syncTimer=null,syncConfigured=null;
const sharedState=()=>({products:S.products,customers:S.customers,
  transactions:S.transactions,seq:S.seq});
function sharedHash(){const t=JSON.stringify(sharedState());let h=5381;
  for(let i=0;i<t.length;i++)h=((h<<5)+h+t.charCodeAt(i))>>>0;return String(h);}
const syncDirty=()=>syncMeta.version>0&&syncMeta.hash!==sharedHash();
let healthState={pinConfigured:null,dbConfigured:null};
const serverShared=()=>healthState.pinConfigured===true&&healthState.dbConfigured===true;
function setDbMode(text){
  const el=$("#db-mode");if(!el)return;
  /* Health bilang PIN+database siap: label tidak boleh jatuh ke
     "Data lokal/Mode lokal" hanya karena satu cek sesi/sinkron gagal
     sesaat (cache/jaringan). Tampilkan tersambung + menyambung ulang. */
  if(serverShared()&&/^(Data lokal|Mode lokal)/.test(text))
    text="Data tersinkron di semua perangkat · lagi menyambung ulang…";
  el.textContent=text;
}
const waitMs=ms=>new Promise(r=>setTimeout(r,ms));
async function fetchJsonRetry(url,options={},tries=3){
  let lastErr;
  for(let i=0;i<tries;i++){
    try{
      const res=await fetch(url,{cache:"no-store",credentials:"same-origin",...options});
      const d=await res.json().catch(()=>null);
      if(d&&typeof d==="object")return{res,d};
      throw new Error("jawaban server tidak bisa dibaca");
    }catch(e){lastErr=e;if(i<tries-1)await waitMs([500,1200][i]||1500);}
  }
  throw lastErr;
}
async function refreshHealth(tries=3){
  try{
    const{res,d}=await fetchJsonRetry("api/health",{headers:{accept:"application/json"}},tries);
    if(!res.ok||!d||d.app!=="tillora")return null;
    healthState={pinConfigured:d.pinConfigured===true,dbConfigured:d.dbConfigured===true};
    if(serverShared()&&(authState.authenticated||syncConfigured===true))
      setDbMode("Data tersinkron di semua perangkat");
    return d;
  }catch{return null;}
}
function saveSyncMeta(){try{localStorage.setItem(SYNC_KEY,JSON.stringify(syncMeta));}catch{}}
function adoptShared(state,version){
  S.products=state.products;S.customers=state.customers;
  S.transactions=state.transactions;S.seq=state.seq;
  syncMeta={version,hash:sharedHash()};saveSyncMeta();
  try{localStorage.setItem(KEY,JSON.stringify(S));}catch{}
  if(!$("#view-dashboard").hidden)renderDashboard();
  if(!$("#view-master").hidden)renderMaster();
  if(!$("#view-transaksi").hidden){renderTicket();renderFrequent();}
  if(!$("#view-report").hidden)renderReport();
}
async function syncPush(){
  if(!syncReady||syncBusy||syncConfigured===false)return;
  if(!syncDirty()&&syncMeta.version>0)return;
  syncBusy=true;
  try{
    const res=await fetch("api/state",{method:"PUT",cache:"no-store",credentials:"same-origin",
      headers:{"content-type":"application/json"},
      body:JSON.stringify({baseVersion:syncMeta.version,state:sharedState()})});
    const d=await res.json().catch(()=>null);
    if(res.status===401){confirmSessionExpired();return;}
    if(res.status===503){syncConfigured=false;
      setDbMode(d&&d.reason==="pin-belum-diatur"
        ?"Data lokal saja · PIN server belum diatur, data bersama terkunci dan belum aman"
        :"Data lokal · database belum diatur di server"+
        (d&&d.missing&&d.missing.length?" ("+d.missing.join(", ")+" belum ada)":""));return;}
    if(!res.ok||!d||!d.ok)throw new Error("sync gagal");
    syncConfigured=true;
    adoptShared(d.state,d.version);
    setDbMode("Data tersinkron di semua perangkat"+(d.merged?" · perubahan perangkat lain digabung":""));
  }catch{
    const h=await refreshHealth(2);
    setDbMode(h&&serverShared()
      ?"Data tersinkron di semua perangkat · lagi menyambung ulang…"
      :"Data lokal · database bersama belum terjangkau, nanti dicoba lagi");
    if(authState.authenticated)setTimeout(()=>syncPull(false),4000);
  }
  finally{syncBusy=false;}
}
function scheduleSync(){clearTimeout(syncTimer);syncTimer=setTimeout(syncPush,700);}
async function syncPull(initial){
  if(syncBusy)return;syncBusy=true;
  try{
    const res=await fetch("api/state",{cache:"no-store",credentials:"same-origin",headers:{accept:"application/json"}});
    const d=await res.json().catch(()=>null);
    if(res.status===401){syncReady=true;confirmSessionExpired();return;}
    if(res.status===503){syncConfigured=false;syncReady=true;
      setDbMode(d&&d.reason==="pin-belum-diatur"
        ?"Data lokal saja · PIN server belum diatur, data bersama terkunci dan belum aman"
        :"Data lokal · database belum diatur di server"+
        (d&&d.missing&&d.missing.length?" ("+d.missing.join(", ")+" belum ada)":""));return;}
    if(!res.ok||!d||!d.ok)throw new Error("sync gagal");
    syncConfigured=true;syncReady=true;
    if(d.empty){ /* migrasi seed/data lokal pertama ke database */
      syncMeta={version:0,hash:null};saveSyncMeta();syncBusy=false;await syncPush();return;}
    if(syncDirty()){syncBusy=false;await syncPush();return;}
    if(initial||d.version!==syncMeta.version)adoptShared(d.state,d.version);
    setDbMode("Data tersinkron di semua perangkat");
  }catch{syncReady=true;
    const h=await refreshHealth(2);
    setDbMode(h&&serverShared()
      ?"Data tersinkron di semua perangkat · lagi menyambung ulang…"
      :"Data lokal · database bersama belum terjangkau, nanti dicoba lagi");
    if(authState.authenticated)setTimeout(()=>syncPull(false),4000);}
  finally{syncBusy=false;}
}
const save=()=>{let ok=true;
  try{localStorage.setItem(KEY,JSON.stringify(S));}catch{ok=false;}
  if(syncReady&&syncDirty())scheduleSync();
  return ok;};
save();
let authState={pinConfigured:null,authenticated:false};
let confirmingSession=false;
async function confirmSessionExpired(){
  /* 401 sesaat dari sinkron bukan bukti sesi habis: jangan flash
     logout di tengah pesanan. Cek /api/session dulu (retry);
     hanya logout bila server memang bilang belum masuk. */
  if(confirmingSession)return; confirmingSession=true;
  try{
    const{res,d}=await fetchJsonRetry("api/session",{headers:{accept:"application/json"}},3);
    if(res.ok&&d&&d.authenticated){
      authState=d; if(d.user)S.user=d.user;
      setDbMode("Data tersinkron di semua perangkat · lagi menyambung ulang…");
      setTimeout(()=>syncPull(false),1500);
      return;
    }
    if(res.ok&&d&&d.pinConfigured&&!d.authenticated){sessionExpired();return;}
    setDbMode("Data tersinkron di semua perangkat · lagi menyambung ulang…");
  }catch{
    setDbMode("Data tersinkron di semua perangkat · lagi menyambung ulang…");
  }finally{confirmingSession=false;}
}
function sessionExpired(){
  authState.authenticated=false;syncConfigured=false;
  setDbMode("Sesi habis · masuk lagi pakai PIN kasir");
  if(!$("#app").hidden){$("#app").hidden=true;$("#view-login").hidden=false;
    const er=$("#login-error");er.textContent="Sesi habis. Masuk lagi pakai PIN kasir ya.";er.hidden=false;}
}
async function checkSession(){
  /* Retry dulu (cache PWA/jaringan sesaat bukan bukti tidak ada server),
     lalu silang-cek health sebelum berani bilang mode lokal. */
  refreshHealth(3);
  try{
    const{res,d}=await fetchJsonRetry("api/session",{headers:{accept:"application/json"}},3);
    if(!res.ok||!d||typeof d.pinConfigured!=="boolean")throw new Error("static");
    authState=d;
    if(!d.pinConfigured){
      $("#login-hint").textContent="PIN server belum diatur: mode lokal saja, belum aman untuk data bersama. Pemilik perlu isi TILLORA_PIN di Vercel.";
      setDbMode("Data lokal saja · PIN server belum diatur, data bersama terkunci dan belum aman");
      return;
    }
    if(d.authenticated){if(d.user)S.user=d.user;enter();refreshHealth(2);syncPull(true);}
    else if(serverShared())setDbMode("Data tersinkron di semua perangkat · masuk pakai PIN kasir");
  }catch{
    const h=await refreshHealth(3);
    if(h&&serverShared()){
      /* Server jelas siap (PIN+DB true): jangan label lokal. Sesi dicek
         ulang berkala; kasir tetap bisa masuk manual pakai PIN. */
      authState={pinConfigured:true,authenticated:false};
      $("#login-hint").textContent="PIN dicek di server. Data tersinkron di semua perangkat, masuk pakai PIN kasir ya.";
      setDbMode("Data tersinkron di semua perangkat · sesi lagi dicek ulang…");
      setTimeout(()=>{if(!authState.authenticated&&$("#app").hidden)checkSession();},5000);
      return;
    }
    if(h&&h.pinConfigured===false){
      authState={pinConfigured:false,authenticated:false};
      $("#login-hint").textContent="PIN server belum diatur: mode lokal saja, belum aman untuk data bersama. Pemilik perlu isi TILLORA_PIN di Vercel.";
      setDbMode("Data lokal saja · PIN server belum diatur, data bersama terkunci dan belum aman");
      return;
    }
    authState={pinConfigured:false,authenticated:false};
    $("#login-hint").textContent="Mode lokal/static: tidak ada server PIN, data hanya di perangkat ini dan belum aman untuk data bersama.";
    setDbMode("Data lokal saja · tidak ada server PIN, belum aman untuk data bersama");
  }
}
checkSession();
setInterval(()=>{if(!document.hidden&&authState.authenticated)syncPull(false);},30000);
window.addEventListener("online",()=>{if(authState.authenticated){syncConfigured=null;syncPull(false);}});
document.addEventListener("visibilitychange",()=>{
  if(!document.hidden&&authState.authenticated)syncPull(false);});

const defaultAiTxNote=()=>window.TilloraAiTxNoteText?window.TilloraAiTxNoteText():"Ketik atau tekan Suara lalu bicara. Bantuan lokal cuma bantu isi, cek dulu sebelum tekan Bayar.";
let toastTimer;
function toast(msg,undo,variant){
  const t=$("#toast");t.className="toast"+(variant?" "+variant:"");t.innerHTML="";const span=document.createElement("span");span.textContent=msg;t.append(span);
  if(undo){const b=document.createElement("button");b.textContent="Urungkan";b.onclick=()=>{undo();t.hidden=true;};t.append(b);}
  t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,variant==="toast-pay"?3500:6000);
}

/* ---------- navigasi ---------- */
const views=["dashboard","master","transaksi","report"];
const VIEW_KEY="tillora-last-view";
let currentView=null;
try{const v=localStorage.getItem(VIEW_KEY);if(views.includes(v))currentView=v;}catch{}
let customerFocusTimer;
function focusCustomerFirst(){
  const input=$("#cust-input");if(!input)return;
  input.classList.add("next-focus");
  clearTimeout(customerFocusTimer);
  customerFocusTimer=setTimeout(()=>input.classList.remove("next-focus"),2600);
  /* Desktop: fokus sungguhan ke nama pelanggan.
     HP/tablet sentuh: jangan paksa keyboard muncul; cukup tandai
     kolom pelanggan sebagai langkah pertama, kasir tap sendiri. */
  const touchFirst=window.matchMedia("(pointer: coarse)").matches||window.matchMedia("(max-width:1023px)").matches;
  if(!touchFirst)input.focus({preventScroll:true});
}
function go(v,options={}){
  if(!views.includes(v))v="dashboard";
  /* View yang sama (sync/session/visibility) jangan di-render ulang
     dari nol: itu sumber flicker Beranda/Pesanan saat PWA dibuka lagi. */
  if(v===currentView&&!$("#app").hidden&&!$("#view-"+v).hidden&&!options.force)return;
  currentView=v;
  try{localStorage.setItem(VIEW_KEY,v);}catch{}
  /* Pindah menu keluar Transaksi → struk LUNAS dibersihkan permanen;
     balik ke Transaksi tidak menampilkannya lagi, hanya Bayar baru yang bisa. */
  if(v!=="transaksi")hideReceipt();
  views.forEach(x=>$("#view-"+x).hidden=x!==v);
  $$(".pill [data-nav]").forEach(b=>b.classList.toggle("on",b.dataset.nav===v));
  if(v==="dashboard")renderDashboard();
  if(v==="master")renderMaster();
  if(v==="transaksi"){renderTicket();renderFrequent();if(options.focus!=="item")setTimeout(focusCustomerFirst,30);}
  if(v==="report")renderReport();
  window.scrollTo({top:0});
}
$$(".pill [data-nav]").forEach(b=>b.onclick=()=>go(b.dataset.nav));
/* teks hint F2 mengikuti lebar layar saat resize/rotasi */
window.matchMedia("(max-width:1023px)").addEventListener?.("change",()=>{if(!$("#view-dashboard").hidden)renderDashboard();});
$$("[data-go]").forEach(b=>b.onclick=()=>go(b.dataset.go));

/* ---------- login ---------- */
$("#login-form").onsubmit=async e=>{
  e.preventDefault();
  const u=$("#login-user").value.trim();
  const pin=$("#login-pass").value;
  const er=$("#login-error");er.hidden=true;
  if(!u||!pin){er.textContent="Nama kasir dan PIN wajib diisi.";er.hidden=false;return;}
  try{
    const res=await fetch("api/login",{method:"POST",cache:"no-store",credentials:"same-origin",
      headers:{"content-type":"application/json"},
      body:JSON.stringify({user:u,pin})});
    const d=await res.json().catch(()=>null);
    if(res.ok&&d&&d.authenticated){
      authState={pinConfigured:true,authenticated:true};
      S.user=u;save();$("#login-pass").value="";enter();refreshHealth(2);syncPull(true);return;
    }
    if(res.status===503&&d&&d.reason==="pin-belum-diatur"){
      /* Fallback lokal jujur: boleh masuk demo lokal, data bersama
         tetap terkunci di server sampai TILLORA_PIN diisi. */
      authState={pinConfigured:false,authenticated:false};
      S.user=u;save();enter();
      setDbMode("Data lokal saja · PIN server belum diatur, data bersama terkunci dan belum aman");
      toast("Mode lokal: PIN server belum diatur, data bersama belum aman.");
      return;
    }
    er.textContent=(d&&d.error)||"PIN kasir salah. Coba lagi ya.";
    er.hidden=false;return;
  }catch{
    const h=await refreshHealth(3);
    if(h&&serverShared()){
      authState={pinConfigured:true,authenticated:false};
      er.textContent="Data tersinkron di semua perangkat, tapi login lagi belum terjangkau. Coba Masuk lagi ya.";
      er.hidden=false;
      setDbMode("Data tersinkron di semua perangkat · lagi menyambung ulang…");
      return;
    }
    authState={pinConfigured:false,authenticated:false};
    S.user=u;save();enter();
    setDbMode("Data lokal saja · tidak ada server PIN, belum aman untuk data bersama");
  }
};
function enter(){
  $("#user-name").textContent=S.user||"Kasir";
  /* Sudah di dalam app (cek sesi/sync ulang): jangan reset ke Beranda. */
  if(!$("#app").hidden)return;
  $("#view-login").hidden=true;$("#app").hidden=false;
  /* Buka PWA lagi: langsung view terakhir kasir (mis. Pesanan),
     tanpa skeleton Beranda 350ms yang bikin flicker. */
  go(currentView||"dashboard",{force:true});
}
/* Keluar tetap di palette cari menu/halaman (di bawah Beranda, divider
   + ikon, label "Ganti shift / Keluar (nama kasir aktif)"): hanya sesi
   yang dihapus — sesi server (cookie HttpOnly) + sesi lokal (user
   kasir, PIN, sinkron) — balik ke login PIN. Data usaha dan draft
   pesanan tidak dihapus. Ada pesanan belum dibayar → konfirmasi dulu,
   supaya kasir tidak keluar tanpa sadar di tengah transaksi. */
let logoutBusy=false;
function requestLogout(){
  if(logoutBusy)return;
  if(S.draft.items.length){
    const n=S.draft.items.reduce((a,i)=>a+i.qty,0);
    $("#logout-text").textContent=`Masih ada pesanan belum dibayar (${n} item, ${rp(totals().total)}). Pesanan tetap tersimpan di perangkat ini dan bisa dilanjutkan kasir berikutnya — yang dihapus hanya sesi login. Keluar sekarang?`;
    $("#logout-modal").hidden=false;
    $("#logout-cancel").focus();
    return;
  }
  logout();
}
function closeLogoutConfirm(){$("#logout-modal").hidden=true;}
$("#logout-cancel").onclick=closeLogoutConfirm;
$("#logout-modal").addEventListener("click",e=>{if(e.target.id==="logout-modal")closeLogoutConfirm();});
$("#logout-confirm").onclick=()=>{closeLogoutConfirm();logout();};
async function logout(){
  if(logoutBusy)return;
  logoutBusy=true;
  let serverCleared=!authState.pinConfigured;
  if(authState.pinConfigured){
    try{
      const res=await fetch("api/logout",{method:"POST",credentials:"same-origin"});
      serverCleared=res.ok;
    }catch{serverCleared=false;}
  }
  authState.authenticated=false;syncConfigured=null;syncReady=false;
  clearTimeout(syncTimer);
  S.user=null;save();
  $("#user-name").textContent="Kasir";
  $("#login-pass").value="";
  $("#app").hidden=true;$("#view-login").hidden=false;
  const er=$("#login-error");
  if(serverCleared){er.hidden=true;}
  else{er.textContent="Sudah keluar di perangkat ini, tapi sesi server belum terhapus (jaringan?). Coba masuk lalu keluar lagi ya.";er.hidden=false;}
  logoutBusy=false;
  if(!window.matchMedia("(pointer: coarse)").matches)$("#login-pass").focus({preventScroll:true});
}

/* ---------- dashboard ---------- */
function renderDashboard(){
  /* Indikator kasir aktif di Beranda (user-chip header hilang di HP):
     nama kasir yang login + jalan Ganti shift yang sama dengan palette. */
  const dashCashier=$("#dash-cashier");
  if(dashCashier)dashCashier.textContent=S.user||"Kasir";
  const t=wibKey(new Date());
  const todays=S.transactions.filter(x=>wibKey(x.date)===t&&x.status==="lunas");
  const omzet=todays.reduce((a,x)=>a+x.total,0);
  $("#dash-headline").textContent=todays.length
    ?`Penjualan hari ini ${rp(omzet)} dari ${todays.length}\u00a0pesanan.`
    :"Belum ada penjualan hari ini. Yuk, terima pesanan pertama.";
  $("#dash-sub").textContent=S.draft.items.length
    ?`Ada pesanan berisi ${S.draft.items.length} menu yang belum dibayar. Lanjutkan di menu Pesanan.`
    :(window.matchMedia("(max-width:1023px)").matches
      ?"Cari menu di bawah buat mulai pesanan."
      :"Cari menu di bawah buat mulai pesanan, atau tekan F2.");
  $("#dash-tape-sub").textContent="Menampilkan transaksi terakhir, bisa termasuk hari sebelumnya.";
  const tape=$("#dash-tape");
  const rows=[...S.transactions].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,8);
  tape.innerHTML=rows.length?rows.map(x=>`<div class="tape-row ${x.status==="void"?"voided":""}">
    <div><strong>${x.customer}</strong><small class="mono">${x.id} · ${fmtDateTime(x.date)} WIB</small><span class="method-badge">${x.method}${x.status==="void"?" · Dibatalkan":""}</span></div>
    <strong class="num tape-total">${rp(x.total)}</strong></div>`).join("")
    :'<div class="empty">Belum ada penjualan. Pesanan yang sudah dibayar akan muncul di sini.</div>';
}
$("#dash-shift-btn").onclick=()=>requestLogout();
$("#dash-command").onsubmit=e=>{
  e.preventDefault();const q=$("#dash-input").value.trim();
  if(q.startsWith("+")){go("master");$("#m-name").value=q.slice(1).trim();$("#m-name").focus();}
  else{go("transaksi",{focus:"item"});$("#item-input").value=q;$("#item-input").dispatchEvent(new Event("input"));$("#item-input").focus({preventScroll:true});}
};

/* ---------- foto produk ---------- */
/* Pilih foto: potong persegi tengah, kompres JPEG 560px -> data URI
   kecil agar muat localStorage. Dipakai form produk baru + ganti foto existing. */
function compressPhoto(file){
  return new Promise((resolve,reject)=>{
    if(!file||!file.type.startsWith("image/"))return reject(new Error("Pilih file gambar ya, JPG atau PNG."));
    if(file.size>12*1024*1024)return reject(new Error("Fotonya terlalu besar, maksimal 12 MB."));
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{
      try{
        const side=Math.min(img.naturalWidth,img.naturalHeight),out=Math.min(560,side);
        const c=document.createElement("canvas");c.width=c.height=out;
        c.getContext("2d").drawImage(img,(img.naturalWidth-side)/2,(img.naturalHeight-side)/2,side,side,0,0,out,out);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/jpeg",0.82));
      }catch(e){URL.revokeObjectURL(url);reject(e);}
    };
    img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error("Foto ini tidak bisa dibuka. Coba foto lain ya."));};
    img.src=url;
  });
}
let pendingPhoto="";
function setPendingPhoto(dataUri){
  pendingPhoto=dataUri||"";
  $("#m-photo-preview").hidden=!pendingPhoto;
  if(pendingPhoto)$("#m-photo-preview").src=pendingPhoto;
  $("#m-photo-empty").hidden=!!pendingPhoto;
  $("#m-photo-remove").hidden=!pendingPhoto;
}

/* ---------- master ---------- */
const CAT_OPTIONS={customer:["Umum","Member"],product:["Minuman","Bakery","Makanan Ringan"]};
function renderCatSeg(){
  const prod=$("#m-type").value==="product";
  const opts=CAT_OPTIONS[prod?"product":"customer"];
  if(!opts.includes($("#m-cat").value))$("#m-cat").value=opts[0];
  $("#m-cat-label").textContent=prod?"Kategori produk":"Jenis pelanggan";
  $("#m-cat-seg").innerHTML=opts.map(o=>
    `<button type="button" role="radio" data-cat="${o}" class="${o===$("#m-cat").value?"on":""}" aria-checked="${o===$("#m-cat").value}">${o}</button>`).join("");
  $$("#m-cat-seg [data-cat]").forEach(b=>b.onclick=()=>{$("#m-cat").value=b.dataset.cat;renderCatSeg();});
}
$("#m-type").onchange=e=>{
  const prod=e.target.value==="product";
  $("#m-price-wrap").hidden=!prod;
  $("#m-stock-wrap").hidden=!prod;
  $("#m-photo-wrap").hidden=!prod;
  $("#m-code-label").textContent=prod?"Kode produk":"Nomor HP";
  renderCatSeg();
};
renderCatSeg();
$("#m-photo").onchange=async e=>{
  const f=e.target.files[0];e.target.value="";
  if(!f)return;
  try{setPendingPhoto(await compressPhoto(f));toast("Foto sudah dipilih. Tekan Simpan data untuk memasangnya.");}
  catch(err){const er=$("#m-error");er.textContent=err.message;er.hidden=false;}
};
$("#m-photo-remove").onclick=()=>setPendingPhoto("");
$("#m-details-btn").onclick=()=>{
  const d=$("#m-details"),open=d.hidden;d.hidden=!open;
  $("#m-details-btn").textContent=open?"Sembunyikan":"Isi tambahan";
  $("#m-details-btn").setAttribute("aria-expanded",open);
};
$("#master-form").onsubmit=e=>{
  e.preventDefault();
  const type=$("#m-type").value,name=$("#m-name").value.trim(),code=$("#m-code").value.trim();
  const err=$("#m-error");
  const list=type==="customer"?S.customers:S.products;
  const dupe=list.find(x=>x.name.toLowerCase()===name.toLowerCase()||(code&&x.code===code));
  if(dupe){err.textContent=`${dupe.name} sudah ada. Pakai data itu saja, atau ganti nama/kodenya.`;err.hidden=false;return;}
  err.hidden=true;
  const rec={id:code||(type==="customer"?"CUST-":"SKU-")+Math.floor(1000+Math.random()*9000),
    name,code:code||"—",type:$("#m-cat").value.trim()||"Umum",
    email:$("#m-email").value,address:$("#m-address").value,note:$("#m-note").value};
  if(type==="product"){rec.price=+$("#m-price").value||0;rec.stock=Math.max(0,+$("#m-stock").value||0);if(pendingPhoto)rec.image=pendingPhoto;}
  list.push(rec);const ok=save();if(ok)markMasterSaved(type,rec.id);
  /* Reset bersih tapi jenis yang barusan disimpan tetap dipilih: form tidak
     jadi hybrid (dropdown Pelanggan tapi field menu masih tampil). */
  e.target.reset();$("#m-type").value=type;$("#m-type").dispatchEvent(new Event("change"));
  $("#m-details").hidden=true;$("#m-details-btn").textContent="Isi tambahan";
  $("#m-details-btn").setAttribute("aria-expanded","false");
  const aiIn=$("#ai-master-input");if(aiIn)aiIn.value="";
  const aiMeta=$("#ai-master-meta");if(aiMeta)aiMeta.textContent="tulis bebas, cek lagi, baru simpan";
  setPendingPhoto("");renderCatSeg();renderMaster();renderFrequent();
  if(!ok)toast("Penyimpanan browser sudah penuh. Kurangi foto yang tersimpan ya.");
  toast(`${name} sudah disimpan.`,()=>{const i=list.indexOf(rec);if(i>-1)list.splice(i,1);save();renderMaster();});
};
$("#master-search").oninput=renderMaster;
/* Indikator simpan per kartu Data; bertahan selama sesi walau daftar dirender ulang. */
const masterSavedAt=new Map();
function markMasterSaved(kind,id){
  const label="✓ Tersimpan "+fmtTime(new Date())+" WIB";
  masterSavedAt.set(kind+":"+id,label);
  const el=document.querySelector(`[data-saved="${kind}:${id}"]`);
  if(el){el.textContent=label;el.hidden=false;}
}
let editingPhotoId=null;
$("#master-photo-file").onchange=async e=>{
  const f=e.target.files[0];e.target.value="";
  const rec=S.products.find(x=>x.id===editingPhotoId);editingPhotoId=null;
  if(!f||!rec)return;
  try{
    rec.image=await compressPhoto(f);
    const ok=save();if(ok)markMasterSaved("product",rec.id);renderMaster();renderFrequent();renderTicket();
    toast(ok?`Foto ${rec.name} sudah diganti.`:"Penyimpanan browser penuh, jadi foto belum bisa disimpan.");
  }catch(err){toast(err.message);}
};
function renderMaster(){
  const q=($("#master-search").value||"").toLowerCase();
  const cust=S.customers.filter(c=>(c.name+c.code).toLowerCase().includes(q));
  const prod=S.products.filter(p=>(p.name+p.code).toLowerCase().includes(q));
  const row=(x,kind)=>{
    const saved=masterSavedAt.get(kind+":"+x.id);
    const stock=x.stock??0;
    return `<tr class="master-card-row"><td data-label="Nama">${kind==="product"?(cafeImage(x)?`<img class="master-thumb" src="${cafeImage(x)}" alt="" loading="lazy" onerror="this.remove()">`:'<span class="master-thumb-empty">belum ada foto</span>'):""}<span class="master-main"><textarea class="inline-edit name-edit" rows="1" data-edit="${kind}:${x.id}" aria-label="Nama ${x.name}">${x.name}</textarea><small class="master-meta mono">${x.code} · ${x.type}</small><span class="saved-indicator" data-saved="${kind}:${x.id}"${saved?"":" hidden"}>${saved||""}</span></span>${kind==="product"?`<button type="button" class="btn master-photo-btn" data-photo="${x.id}">Foto</button>`:""}</td>
    <td class="master-detail-cell mono nowrap-cell" data-label="${kind==="customer"?"Nomor HP":"Kode"}">${x.code}</td><td class="master-detail-cell" data-label="${kind==="customer"?"Jenis":"Jenis menu"}">${x.type}</td>${kind==="product"?`<td class="price-stock-cell" data-label="Harga · Stok"><span class="price-stock-line"><strong class="num master-price">${rp(x.price)}</strong><span class="stock-control ${stockState(stock)}"><span>Stok</span><input class="stock-edit num" type="number" min="0" step="1" value="${stock}" data-stock="${x.id}" aria-label="Stok ${x.name}${stockNote(stock)}"><small class="stock-note">${stock<=3?"kritis":stock<=5?"menipis":""}</small></span></span></td>`:""}</tr>`;};
  $("#master-list").innerHTML=`
    <h3>Pelanggan (${cust.length})</h3>
    ${cust.length?`<table class="master-table"><thead><tr><th>Nama</th><th>Nomor HP</th><th>Jenis</th></tr></thead><tbody>${cust.map(c=>row(c,"customer")).join("")}</tbody></table>`:'<div class="empty">Pelanggan tidak ditemukan.</div>'}
    <h3>Menu (${prod.length})</h3>
    ${prod.length?`<table class="master-table"><thead><tr><th>Nama</th><th>Kode</th><th>Jenis menu</th><th>Harga · Stok</th></tr></thead><tbody>${prod.map(p=>row(p,"product")).join("")}</tbody></table>`:'<div class="empty">Menu tidak ditemukan.</div>'}
`;
  $$("[data-photo]").forEach(b=>b.onclick=()=>{editingPhotoId=b.dataset.photo;$("#master-photo-file").click();});
  $$("[data-stock]").forEach(inp=>inp.onchange=()=>{
    const rec=S.products.find(x=>x.id===inp.dataset.stock);
    if(rec){
      rec.stock=Math.max(0,Math.floor(+inp.value||0));inp.value=rec.stock;
      const control=inp.closest(".stock-control");
      control.className="stock-control "+stockState(rec.stock);
      control.querySelector(".stock-note").textContent=rec.stock<=3?"kritis":rec.stock<=5?"menipis":"";
      inp.setAttribute("aria-label",`Stok ${rec.name}${stockNote(rec.stock)}`);
      if(save())markMasterSaved("product",rec.id);
      renderFrequent();toast(`Stok ${rec.name} sekarang ${rec.stock}.`);
    }
  });
  $$("[data-edit]").forEach(inp=>inp.onchange=()=>{
    const[kind,id]=inp.dataset.edit.split(":");
    const list=kind==="customer"?S.customers:S.products;
    const rec=list.find(x=>x.id===id);
    if(rec&&inp.value.trim()){rec.name=inp.value.trim();if(save())markMasterSaved(kind,id);toast("Nama sudah diganti.");}
  });
}

/* ---------- transaksi ---------- */
function totals(){
  const sub=S.draft.items.reduce((a,i)=>a+i.qty*i.price,0);
  const disc=S.draft.customer&&S.draft.customer.type==="Member"?Math.round(sub*.05):0;
  return{sub,disc,total:sub-disc};
}
function autosave(){
  S.draft.savedAt=new Date().toISOString();save();
  const meta=$("#draft-meta");meta.hidden=S.draft.items.length===0;
  meta.textContent=S.draft.items.length?"Draf tersimpan "+fmtTime(new Date())+" WIB":"";
}
function addItem(p){
  const stock=p.stock??0;
  if(stock<=0){toast(`Stok ${p.name} habis. Tambah stok dulu di menu Data ya.`);return;}
  const ex=S.draft.items.find(i=>i.code===p.code&&i.price===p.price);
  if(ex&&ex.qty>=stock){toast(`Qty ${p.name} disesuaikan stok, dibatasi stok maks ${stock}.`,null,"toast-warn");renderTicket(p.code);return;}
  if(ex)ex.qty=Math.min(stock,ex.qty+1);
  else S.draft.items.push({code:p.code,name:p.name,qty:1,price:p.price,masterPrice:p.price,edited:false});
  autosave();renderTicket(p.code);
}
function overStockItems(){
  return S.draft.items.map(i=>({i,p:S.products.find(x=>x.code===i.code)}))
    .filter(({i,p})=>p&&i.qty>(p.stock??0));
}
function hideReceipt(){
  const receipt=$("#receipt");
  receipt.hidden=true;receipt.textContent="";receipt.classList.remove("tear");
  const actions=$("#receipt-inline-actions");if(actions)actions.hidden=true;
}
/* Struk bisa dijelaskan + dilihat lagi: subtotal, diskon, total, kembalian.
   Inline struk hilang saat pindah menu (perilaku lama), tapi struk terakhir
   dan struk di Laporan tetap bisa dibuka, dicetak, dibagikan. */
let lastReceiptId=null, receiptModalId=null;
/* Struk Gemini 8.4: Tunai/Kembali selalu tampil untuk bayar tunai (data lama
   tanpa nominal tunai dianggap pas), status LUNAS jelas, tanggal pakai tahun,
   Kasir kapital, subtotal hanya kalau ada diskon, nominal rata kanan,
   garis putus, header tidak dobel. */
const fmtReceiptDate=d=>new Date(d).toLocaleString("id-ID",{timeZone:TZ,day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const escHtml=s=>String(s??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
function receiptData(tx){
  const sub=tx.subtotal??tx.items.reduce((a,i)=>a+i.qty*i.price,0);
  const disc=tx.discount||0;
  const tunai=tx.method==="Tunai";
  const cash=tunai?(tx.cash>0?tx.cash:tx.total):0;
  const change=tunai?Math.max(0,tx.change??(cash-tx.total)):0;
  const kasirRaw=String(tx.cashier||tx.user||"").trim();
  /* Login demo generik tidak tampil dobel "Kasir: Kasir" di struk. */
  const kasir=!kasirRaw||["kasir","shift pagi"].includes(kasirRaw.toLowerCase())
    ?"Utama":kasirRaw.charAt(0).toUpperCase()+kasirRaw.slice(1);
  /* Pengembalian dana batal disebut sesuai cara bayar asalnya, supaya
     QRIS/Transfer tidak terbaca seolah uang tunai keluar dari laci. */
  const refundLabel=tx.method==="Tunai"?"Tunai dikembalikan"
    :tx.method==="QRIS"?"Dana QRIS dikembalikan"
    :tx.method==="Transfer"?"Dana transfer dikembalikan"
    :`Dana ${tx.method||"pembayaran"} dikembalikan`;
  return{sub,disc,tunai,cash,change,kasir,refundLabel,status:tx.status==="void"?"DIBATALKAN":"LUNAS"};
}
function receiptText(tx){
  const{sub,disc,tunai,cash,change,kasir,refundLabel,status}=receiptData(tx);
  const W=36,rule="-".repeat(W);
  const row=(label,amount)=>{
    const a=String(amount);
    return label.length+a.length+1>W?`${label}\n${a.padStart(W)}`:label+" ".repeat(W-label.length-a.length)+a;
  };
  return [
    "Tillora",
    `Struk ${tx.id} · ${status}`,
    `${fmtReceiptDate(tx.date)} WIB · ${tx.method}`,
    `Kasir: ${kasir}`,
    `Pelanggan: ${tx.customer}`,
    rule,
    ...tx.items.flatMap(i=>[row(`${i.name} x${i.qty}`,rp(i.qty*i.price)),
      ...(i.edited?[`  (harga awal ${rp(i.masterPrice)})`]:[])]),
    rule,
    ...(disc>0?[row("Subtotal",rp(sub)),row("Diskon member 5%","−"+rp(disc))]:[]),
    row("TOTAL",rp(tx.total)),
    /* Batal: dana dikembalikan sebesar total dengan nama sesuai cara
       bayar (Tunai/QRIS/Transfer), bukan baris pembayaran yang masih berlaku. */
    ...(tx.status==="void"?[row(refundLabel,rp(tx.total))]
      :tunai?[row("Tunai",rp(cash)),row("Kembali",rp(change))]:[]),
    ...(tx.status==="void"?[`Alasan batal: ${tx.voidReason||"tidak dicatat"}`]:[]),
    rule,
    tx.status==="void"?"Struk ini bukan bukti pembayaran.":"Terima kasih."
  ].join("\n");
}
function receiptHTML(tx){
  const{sub,disc,tunai,cash,change,kasir,refundLabel,status}=receiptData(tx);
  const row=(label,amount,cls="")=>`<div class="receipt-row ${cls}"><span>${escHtml(label)}</span><span class="receipt-amount">${escHtml(amount)}</span></div>`;
  return `<div class="receipt-head"><strong>Tillora</strong><span class="receipt-status ${tx.status==="void"?"void":"lunas"}">${status}</span></div>`
    +`<div class="receipt-meta">${escHtml(tx.id)} · ${escHtml(fmtReceiptDate(tx.date))} WIB · ${escHtml(tx.method)}<br>Kasir: ${escHtml(kasir)} · Pelanggan: ${escHtml(tx.customer)}</div>`
    +`<div class="receipt-rule" aria-hidden="true"></div>`
    +tx.items.map(i=>row(`${i.name} x${i.qty}`,rp(i.qty*i.price))
      +(i.edited?`<div class="receipt-note">(harga awal ${escHtml(rp(i.masterPrice))})</div>`:"")).join("")
    +`<div class="receipt-rule" aria-hidden="true"></div>`
    +(disc>0?row("Subtotal",rp(sub))+row("Diskon member 5%","−"+rp(disc)):"")
    +row("TOTAL",rp(tx.total),"receipt-total")
    +(tx.status==="void"?row(refundLabel,rp(tx.total),"receipt-refund")
      :tunai?row("Tunai",rp(cash))+row("Kembali",rp(change)):"")
    +(tx.status==="void"?`<div class="receipt-note receipt-void-reason">Alasan batal: ${escHtml(tx.voidReason||"tidak dicatat")}</div>`:"")
    +`<div class="receipt-rule" aria-hidden="true"></div>`
    +(tx.status==="void"
      ?`<div class="receipt-void-footer">Struk ini bukan bukti pembayaran.</div>`
      :`<div class="receipt-thanks">Terima kasih.</div>`);
}
function openReceipt(id){
  const tx=S.transactions.find(x=>x.id===id);if(!tx)return;
  receiptModalId=id;
  /* Judul modal cukup "Struk": nomor + Tillora ada di badan struk, tidak dobel. */
  $("#receipt-modal-title").textContent="Struk";
  $("#receipt-modal-text").innerHTML=receiptHTML(tx);
  /* Struk batal: semua tombol outline, Bagikan tidak hijau solid
     seolah struk lunas yang layak dibagikan sebagai bukti bayar. */
  const voided=tx.status==="void";
  $("#receipt-share").classList.toggle("primary",!voided);
  document.querySelector(".receipt-actions").classList.toggle("void",voided);
  $("#receipt-modal").hidden=false;$("#receipt-x").focus();
}
function closeReceipt(){$("#receipt-modal").hidden=true;receiptModalId=null;}
$("#receipt-close").onclick=closeReceipt;
$("#receipt-x").onclick=closeReceipt;
$("#receipt-modal").addEventListener("click",e=>{if(e.target.id==="receipt-modal")closeReceipt();});
$("#receipt-last-btn").onclick=()=>{if(lastReceiptId)openReceipt(lastReceiptId);};
/* Cetak/Bagikan dipakai modal struk DAN tombol di bawah struk inline
   sesudah bayar, jadi kasir tidak perlu buka modal dulu. Cetak memakai
   print CSS: hanya badan struk modal yang tercetak. */
async function shareReceipt(tx){
  if(!tx)return;
  const text=receiptText(tx);
  try{
    if(navigator.share){await navigator.share({title:"Struk "+tx.id,text});}
    else{await navigator.clipboard.writeText(text);toast("Struk sudah disalin, tinggal tempel untuk dibagikan.");}
  }catch{/* pengguna membatalkan bagikan */}
}
function printReceipt(id){
  if(!id)return;
  openReceipt(id);
  setTimeout(()=>window.print(),60);
}
$("#receipt-print").onclick=()=>{if(receiptModalId)window.print();};
$("#receipt-share").onclick=()=>shareReceipt(S.transactions.find(x=>x.id===receiptModalId));
$("#receipt-inline-print").onclick=()=>printReceipt(lastReceiptId);
$("#receipt-inline-share").onclick=()=>shareReceipt(S.transactions.find(x=>x.id===lastReceiptId));
/* Saran AI Laporan tidak boleh basi: data berubah -> saran lama dibuang. */
let insightRangeKey=null;
function resetInsight(){
  const list=$("#ai-insight-list"),meta=$("#ai-insight-meta");
  if(list&&list.querySelector(".insight")){
    list.innerHTML='<p class="hint">Data penjualan berubah. Tekan Lihat ringkasan untuk ringkasan terbaru pada periode ini.</p>';
    if(meta)meta.textContent="menu laris, stok, dan ide promo";
    const btn=$("#ai-insight-btn");if(btn)btn.textContent="Lihat ringkasan";
  }
}
function renderTicket(feedCode){
  /* Transaksi baru dimulai (draft ada item) → struk LUNAS lama hilang.
     Struk hanya tampil lagi setelah Bayar transaksi ini (pay()). */
  if(S.draft.items.length)hideReceipt();
  /* Keranjang kosong: tidak ada label "Belum tersimpan" yang membingungkan. */
  const draftMeta=$("#draft-meta");
  draftMeta.hidden=S.draft.items.length===0;
  draftMeta.textContent=S.draft.items.length
    ?(S.draft.savedAt?"Draf tersimpan "+fmtTime(S.draft.savedAt)+" WIB":"Draf tersimpan otomatis"):"";
  const box=$("#ticket-items");
  /* Peringatan cap AI mengikuti keadaan terbaru: angka stok/jumlah selalu
     benar, dan hilang sendiri kalau item dikurangi/dihapus/stok ditambah. */
  const capNote=$("#ai-tx-note");
  if(capNote&&capNote.dataset.capCodes){
    let codes=[];try{codes=JSON.parse(capNote.dataset.capCodes);}catch{}
    const relevant=codes.map(code=>{
      const i=S.draft.items.find(x=>x.code===code),prod=S.products.find(x=>x.code===code);
      return i&&prod&&i.qty>=(prod.stock??0)?{i,prod}:null;
    }).filter(Boolean);
    if(!relevant.length){
      delete capNote.dataset.capCodes;
      capNote.classList.remove("stock-warning","stock-danger");
      capNote.textContent=defaultAiTxNote();
    }else{
      const anyOver=relevant.some(({i,prod})=>i.qty>(prod.stock??0));
      capNote.classList.toggle("stock-warning",!anyOver);
      capNote.classList.toggle("stock-danger",anyOver);
      capNote.textContent=relevant.map(({i,prod})=>i.qty>(prod.stock??0)
        ?`Stok ${i.name} cuma ${prod.stock??0}, pesanan ${i.qty}`
        :`Qty ${i.name} disesuaikan stok, dibatasi stok maks ${prod.stock??0}`).join("; ")
        +". Cek dulu sebelum bayar ya.";
    }
  }
  $("#ticket-empty").hidden=S.draft.items.length>0;
  box.innerHTML=S.draft.items.map((i,idx)=>{const prod=S.products.find(p=>p.code===i.code),img=prod&&cafeImage(prod);
    const stock=prod?prod.stock??0:null,over=stock!=null&&i.qty>stock,atMax=stock!=null&&stock>0&&i.qty>=stock;
    return `<div class="t-item ${feedCode===i.code?"feed":""}">
    ${img?`<img class="t-thumb" src="${img}" alt="" loading="lazy" onerror="this.remove()">`:'<span class="t-thumb-empty"></span>'}
    <div><span class="name">${i.name}</span><span class="code">${i.code}${over?` <span class="badge stock-warn">Stok cuma ${stock}</span>`:atMax?` <span class="badge stock-max">Qty disesuaikan · dibatasi stok maks ${stock}</span>`:""}${i.edited?' <span class="badge edited" title="Harga awal '+rp(i.masterPrice)+'">Harga diubah</span>':""}</span><input class="unit-price price-edit num" data-price="${idx}" type="text" inputmode="numeric" value="@${rp(i.price)}" aria-label="Harga ${i.name}"></div>
    <div class="qty"><button data-dec="${idx}" aria-label="Kurangi">−</button>
      <input data-qty="${idx}" type="number" min="1" max="${stock??""}" value="${i.qty}" aria-label="Jumlah ${i.name}">
      <button data-inc="${idx}" aria-label="Tambah" ${atMax||over?"disabled aria-disabled=\"true\" title=\"Sudah dibatasi stok maks\"":""}>+</button></div>
    <div><div class="num" style="text-align:right;font-weight:700">${rp(i.qty*i.price)}</div>
      <button class="remove" data-remove="${idx}" aria-label="Hapus ${i.name}">hapus</button></div>
  </div>`;}).join("");
  const{sub,disc,total}=totals();
  $("#t-subtotal").textContent=rp(sub);
  $("#t-discount").textContent="−"+rp(disc);
  $("#t-discount-row").hidden=disc<=0;
  const tt=$("#t-total");tt.textContent=rp(total);
  tt.classList.remove("bump");void tt.offsetWidth;tt.classList.add("bump");
  $("#sticky-total").textContent=rp(total);
  const itemCount=S.draft.items.reduce((sum,i)=>sum+i.qty,0);
  $("#sticky-count").textContent=itemCount?`${itemCount} item`:"Keranjang kosong";
  /* Bayar mati kalau total Rp0: tidak ada pembayaran kosong. */
  const over=overStockItems();
  $("#pay-btn").disabled=total<=0||over.length>0;
  $("#sticky-pay-btn").disabled=total<=0||over.length>0;
  const block=$("#pay-block-reason");
  if(block){
    block.hidden=!over.length;
    block.textContent=over.length
      ?"Bayar belum bisa: "+over.map(({i,p})=>`stok ${i.name} cuma ${p.stock??0}, pesanan ${i.qty}`).join("; ")+". Kurangi dulu ya."
      :"";
  }
  $("#ticket-cust").textContent=S.draft.customer
    ?`${S.draft.customer.name} · ${S.draft.customer.id} · ${S.draft.customer.type}`:"Pelanggan umum";
  $$(".pay").forEach(b=>{const on=b.dataset.pay===S.draft.method;b.classList.toggle("on",on);b.setAttribute("aria-checked",on);});
  const tunai=S.draft.method==="Tunai";
  $("#cash-wrap").hidden=!tunai;$("#change-hint").hidden=!tunai;
  /* Nominal tunai yang sudah diketik tidak dihapus saat ganti metode. */
  updateChange();
  box.querySelectorAll("[data-inc]").forEach(b=>b.onclick=()=>{
    const i=S.draft.items[+b.dataset.inc],prod=S.products.find(p=>p.code===i.code),stock=prod?prod.stock??0:Infinity;
    if(i.qty>=stock){toast(`Qty ${i.name} disesuaikan stok, dibatasi stok maks ${stock}.`,null,"toast-warn");return;}
    i.qty=Math.min(stock,i.qty+1);autosave();renderTicket();});
  box.querySelectorAll("[data-dec]").forEach(b=>b.onclick=()=>{const i=S.draft.items[+b.dataset.dec];i.qty=Math.max(1,i.qty-1);autosave();renderTicket();});
  box.querySelectorAll("[data-qty]").forEach(inp=>{
    /* Cemong 85: ketik 999 -> Bayar langsung nonaktif saat itu juga,
       tidak menunggu blur/change. Nilai sah lagi -> keadaan dipulihkan
       tanpa render ulang (fokus ketik tidak hilang). */
    inp.oninput=()=>{
      const i=S.draft.items[+inp.dataset.qty],prod=S.products.find(p=>p.code===i.code),stock=prod?prod.stock??0:Infinity;
      const v=Math.floor(+inp.value),block=$("#pay-block-reason");
      if(v>stock){
        $("#pay-btn").disabled=true;$("#sticky-pay-btn").disabled=true;
        if(block){block.hidden=false;block.textContent=`Bayar belum bisa: stok ${i.name} cuma ${stock}, pesanan ${v}. Kurangi dulu ya.`;}
      }else{
        const{total}=totals(),over=overStockItems();
        $("#pay-btn").disabled=total<=0||over.length>0;
        $("#sticky-pay-btn").disabled=total<=0||over.length>0;
        if(block){block.hidden=!over.length;block.textContent=over.length
          ?"Bayar belum bisa: "+over.map(({i,p})=>`stok ${i.name} cuma ${p.stock??0}, pesanan ${i.qty}`).join("; ")+". Kurangi dulu ya.":"";}
      }
    };
    inp.onchange=()=>{
    const i=S.draft.items[+inp.dataset.qty],prod=S.products.find(p=>p.code===i.code),stock=prod?prod.stock??0:Infinity;
    let v=Math.floor(+inp.value);
    if(!(v>0)){inp.value=i.qty;return;}
    if(v>stock){v=stock;toast(`Qty ${i.name} disesuaikan stok, dibatasi stok maks ${stock}.`,null,"toast-warn");}
    if(v>0){i.qty=v;autosave();renderTicket();}else inp.value=i.qty;};});
  box.querySelectorAll("[data-price]").forEach(inp=>inp.onchange=()=>{
    const i=S.draft.items[+inp.dataset.price],v=parseInt(String(inp.value).replace(/[^0-9]/g,""),10);
    if(v>=0){i.price=v;i.edited=v!==i.masterPrice;autosave();renderTicket();
      if(i.edited)toast(`Harga ${i.name} diganti dari ${rp(i.masterPrice)}. Perubahan ini tercatat.`);}});
  box.querySelectorAll("[data-remove]").forEach(b=>b.onclick=()=>{
    const[idx]=[+b.dataset.remove],removed=S.draft.items.splice(idx,1)[0];
    autosave();renderTicket();
    toast(`${removed.name} dikeluarkan dari pesanan.`,()=>{S.draft.items.splice(idx,0,removed);autosave();renderTicket();});
  });
}
function updateChange(){
  const{total}=totals(),cash=+$("#cash-in").value||0,el=$("#change-hint");
  el.textContent=cash>0?(cash>=total?`Kembalian ${rp(cash-total)}`:`Kurang ${rp(total-cash)}`):"";
  el.classList.toggle("kurang",cash>0&&cash<total);
}
$("#cash-in").oninput=updateChange;
$$(".pay").forEach(b=>b.onclick=()=>{S.draft.method=b.dataset.pay;autosave();renderTicket();});
let freqCat="Semua";
$$("[data-freq-cat]").forEach(b=>b.onclick=()=>{freqCat=b.dataset.freqCat;renderFrequent();});
function renderFrequent(){
  $$("[data-freq-cat]").forEach(b=>{const on=b.dataset.freqCat===freqCat;
    b.classList.toggle("on",on);b.setAttribute("aria-selected",on);});
  const list=freqCat==="Semua"
    ?FREQUENT.map(c=>S.products.find(p=>p.code===c)).filter(Boolean)
    :S.products.filter(p=>p.type===freqCat);
  $("#frequent").innerHTML=(list.length?list.map(p=>`<button class="freq-card" data-freq="${p.code}" aria-label="Tambah ${p.name}, stok ${p.stock??0}${stockNote(p.stock)}">
    ${cafeImage(p)?`<img class="freq-img" src="${cafeImage(p)}" alt="" loading="lazy" onerror="this.remove()">`:""}
    <span class="plus" aria-hidden="true">+</span><strong>${p.name}</strong><small class="freq-sku mono">${p.code}</small><span class="freq-stock ${stockState(p.stock)}">Stok ${p.stock??0}${(p.stock??0)<=3?" · KRITIS":(p.stock??0)<=5?" · MENIPIS":""}</span><span class="num freq-price">${rp(p.price)}</span></button>`).join("")
    :'<div class="empty">Belum ada menu di kategori ini.</div>');
  $$("[data-freq]").forEach(b=>b.onclick=()=>addItem(S.products.find(p=>p.code===b.dataset.freq)));
}

/* autocomplete generik */
function combo(input,list,source,onPick,extra){
  let sel=0,items=[];
  function close(){list.hidden=true;input.setAttribute("aria-expanded","false");}
  function render(){
    const q=input.value.trim().toLowerCase();
    if(!q){items=[];list.innerHTML="";close();return;}
    items=source().filter(x=>(x.name+" "+x.code).toLowerCase().includes(q)).slice(0,6);
    sel=0;
    list.innerHTML=items.map((x,i)=>`<button type="button" role="option" data-i="${i}" class="${i===sel?"sel":""}">
      <span>${x.name}<small>${x.code}${x.price?" · "+rp(x.price):""}${x.type?" · "+x.type:""}</small></span><kbd>Enter</kbd></button>`).join("")
      +(extra&&input.value.trim()?`<button type="button" data-extra="1"><span>+ Tambah “${input.value.trim()}”<small>tambah pelanggan baru di sini</small></span></button>`:"");
    list.hidden=!(items.length||(extra&&input.value.trim()));
    input.setAttribute("aria-expanded",!list.hidden);
    list.querySelectorAll("[data-i]").forEach(b=>b.onmousedown=e=>{e.preventDefault();pick(items[+b.dataset.i]);});
    const ex=list.querySelector("[data-extra]");
    if(ex)ex.onmousedown=e=>{e.preventDefault();close();extra(input.value.trim());};
  }
  function pick(x){if(!x)return;close();onPick(x);}
  input.addEventListener("input",render);
  input.addEventListener("focus",render);
  input.addEventListener("blur",()=>setTimeout(close,150));
  input.addEventListener("keydown",e=>{
    if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();
      sel=Math.min(items.length-1,Math.max(0,sel+(e.key==="ArrowDown"?1:-1)));
      list.querySelectorAll("[data-i]").forEach((b,i)=>b.classList.toggle("sel",i===sel));}
    else if(e.key==="Enter"){e.preventDefault();
      if(items[sel])pick(items[sel]);
      else if(extra&&input.value.trim()){close();extra(input.value.trim());}
      else if(input.value.trim())onPick(null);}
    else if(e.key==="Escape")close();
  });
  return{close};
}
$("#cust-input").addEventListener("focus",e=>e.currentTarget.classList.remove("next-focus"));
combo($("#cust-input"),$("#cust-list"),()=>S.customers,c=>{
  if(c){S.draft.customer=c;$("#cust-input").value=c.name;autosave();renderTicket();$("#item-input").focus();}
},name=>{
  $("#inline-cust").hidden=false;$("#ic-name").value=name;$("#ic-name").focus();
});
$("#ic-cancel").onclick=()=>$("#inline-cust").hidden=true;
$("#inline-cust").onsubmit=e=>{
  e.preventDefault();const name=$("#ic-name").value.trim();if(!name)return;
  const dupe=S.customers.find(c=>c.name.toLowerCase()===name.toLowerCase());
  if(dupe){toast(`${dupe.name} sudah ada, jadi pakai data itu saja.`);S.draft.customer=dupe;}
  else{const c={id:"CUST-"+Math.floor(1000+Math.random()*9000),name,code:$("#ic-phone").value||"—",
    type:$("#ic-type").value||"Umum",email:"",address:"",note:""};
    S.customers.push(c);S.draft.customer=c;toast(`${name} sudah ditambah dan dipilih.`);}
  $("#cust-input").value=S.draft.customer.name;$("#inline-cust").hidden=true;
  autosave();renderTicket();$("#item-input").focus();
};
combo($("#item-input"),$("#item-list"),()=>S.products,p=>{
  const err=$("#item-error");
  if(!p){err.textContent="Menu tidak ditemukan. Cek lagi namanya, atau tambah dulu di menu Data.";err.hidden=false;return;}
  err.hidden=true;addItem(p);$("#item-input").value="";$("#item-input").focus();
},null);

/* bayar */
function pay(){
  if(!S.draft.items.length){toast("Pesanannya masih kosong. Pilih menu dulu ya.");$("#item-input").focus();return;}
  const short=S.draft.items.find(i=>{const p=S.products.find(x=>x.code===i.code);return p&&i.qty>(p.stock??0);});
  if(short){const p=S.products.find(x=>x.code===short.code);toast(`Stok ${short.name} cuma ${p.stock??0}, pesanan ${short.qty}. Kurangi dulu ya.`);return;}
  const{sub,disc,total}=totals();
  const cash=+$("#cash-in").value||0;
  if(S.draft.method==="Tunai"&&cash>0&&cash<total){toast(`Uangnya masih kurang ${rp(total-cash)}.`);return;}
  const id="INV-"+(++S.seq);
  const tx={id,date:new Date().toISOString(),customer:S.draft.customer?S.draft.customer.name:"Pelanggan umum",
    method:S.draft.method,items:JSON.parse(JSON.stringify(S.draft.items)),subtotal:sub,discount:disc,total,status:"lunas",
    /* Nama kasir aktif saat bayar dicatat di transaksi, tampil di struk
       (cashier = field eksplisit, user dipertahankan untuk data lama). */
    cashier:S.user||"kasir",user:S.user||"kasir",
    cash:S.draft.method==="Tunai"&&cash>0?cash:0,change:S.draft.method==="Tunai"&&cash>0?Math.max(0,cash-total):0};
  S.transactions.push(tx);
  for(const i of tx.items){const p=S.products.find(x=>x.code===i.code);if(p)p.stock=Math.max(0,(p.stock??0)-i.qty);}
  const receipt=$("#receipt");
  receipt.hidden=false;receipt.classList.remove("tear");void receipt.offsetWidth;receipt.classList.add("tear");
  receipt.innerHTML=receiptHTML(tx);
  lastReceiptId=id;$("#receipt-last-btn").hidden=false;$("#receipt-inline-actions").hidden=false;
  $("#draft-badge").textContent="● Lunas";$("#draft-badge").className="badge green";
  S.draft={customer:null,items:[],method:S.draft.method,savedAt:null};
  $("#cust-input").value="";$("#cash-in").value="";updateChange(); /* kembalian sidebar langsung bersih, tidak nempel */ save();
  /* State AI dibersihkan sesudah bayar: teks + peringatan lama tidak basi. */
  const aiIn=$("#ai-tx-input");if(aiIn)aiIn.value="";
  const aiMeta=$("#ai-tx-meta");if(aiMeta)aiMeta.textContent="ketik atau bicara, cek dulu sebelum bayar";
  const aiNote=$("#ai-tx-note");if(aiNote){delete aiNote.dataset.capCodes;aiNote.textContent=defaultAiTxNote();}
  renderFrequent(); /* badge stok Menu favorit langsung benar sesudah bayar */
  resetInsight();
  $("#pay-btn").disabled=true;$("#sticky-pay-btn").disabled=true;
  $("#sticky-count").textContent="Keranjang kosong";$("#sticky-total").textContent=rp(0);
  setTimeout(()=>{renderTicket();$("#draft-badge").textContent="● Belum dibayar";$("#draft-badge").className="badge amber";
    focusCustomerFirst();},900);
  toast(`Pembayaran ${rp(total)} selesai`,null,"toast-pay");
}
$("#pay-btn").onclick=pay;
$("#sticky-pay-btn").onclick=pay;

/* ---------- report ---------- */
let preset="month";
$$(".chip[data-preset]").forEach(c=>c.onclick=()=>{
  preset=c.dataset.preset;
  $$(".chip[data-preset]").forEach(x=>x.classList.toggle("on",x===c));
  $("#custom-range").hidden=preset!=="custom";
  if(preset!=="custom")renderReport();
});
$("#custom-range").onsubmit=e=>{e.preventDefault();renderReport();};
function range(){
  /* Batas hari selalu WIB, sama dengan Beranda/grafik/tabel. */
  const todayKey=wibKey(new Date());let from,to=todayKey;
  if(preset==="today")from=todayKey;
  else if(preset==="week")from=addDaysKey(todayKey,-6);
  else if(preset==="custom"){from=$("#r-from").value||todayKey;to=$("#r-to").value||todayKey;}
  else from=todayKey.slice(0,8)+"01";
  return{from,to};
}
function reportRows(){
  const{from,to}=range();
  return S.transactions.filter(x=>{const d=wibKey(x.date);return d>=from&&d<=to;})
    .sort((a,b)=>b.date.localeCompare(a.date));
}
function renderReport(){
  const rows=reportRows(),{from,to}=range();
  /* Pindah menu lalu balik ke Laporan periode sama: panel Saran tidak
     di-clear. Hanya ganti periode (atau data berubah via bayar/batal) yang reset. */
  const rangeKey=from+"|"+to;
  if(insightRangeKey!==null&&insightRangeKey!==rangeKey)resetInsight();
  insightRangeKey=rangeKey;
  const lunas=rows.filter(x=>x.status==="lunas");
  const omzet=lunas.reduce((a,x)=>a+x.total,0);
  $("#report-title").textContent=preset==="month"
    ?new Date().toLocaleDateString("id-ID",{timeZone:TZ,month:"long",year:"numeric"})
    :preset==="today"?"Hari ini":preset==="week"?"7 hari terakhir":"Tanggal pilihan";
  /* Hari ini / rentang satu hari: tanggal tunggal, bukan "21 Des sampai 21 Des". */
  const periodLabel=from===to?fmtDateKey(from):`${fmtDateKey(from)} sampai ${fmtDateKey(to)}`;
  /* Jumlah pesanan + nominal dibungkus nowrap: di HP ringkasan boleh
     pindah baris antar-bagian, tapi tidak memisah "21" dari "pesanan dibayar". */
  /* Separator tidak menggantung di ujung baris HP: tiap bagian utuh
     dalam flex-wrap, titik pemisah menempel di awal bagian berikutnya. */
  /* Dua baris tetap: baris 1 periode, baris 2 angka dengan separator
     DI ANTAR bagian (tidak menggantung di ujung/awal baris HP). */
  $("#report-summary").innerHTML=rows.length
    ?`<span class="summary-line">${escHtml(periodLabel)} (WIB)</span><span class="summary-line"><span class="summary-part">penjualan ${rp(omzet)}</span><span class="summary-sep" aria-hidden="true">·</span><span class="summary-part summary-count">${lunas.length}&nbsp;pesanan&nbsp;dibayar</span><span class="summary-sep" aria-hidden="true">·</span><span class="summary-part">rata-rata ${rp(lunas.length?omzet/lunas.length:0)}</span></span>`
    :`<span class="summary-line">${escHtml(periodLabel)} (WIB)</span><span class="summary-line">belum ada penjualan pada periode ini.</span>`;
  // grafik batang monokrom per hari
  const byDay={};lunas.forEach(x=>{const d=wibKey(x.date);byDay[d]=(byDay[d]||0)+x.total;});
  /* Bulan ini/7 hari: semua tanggal dalam rentang tampil (hari kosong = batang nol),
     supaya batang + tanggal utuh. Rentang custom >31 hari: hanya hari berpenjualan. */
  let days=Object.keys(byDay).sort();
  const spanDays=Math.round((Date.parse(to)-Date.parse(from))/86400000)+1;
  if(spanDays>=1&&spanDays<=31){days=[];for(let i=0;i<spanDays;i++)days.push(addDaysKey(from,i));}
  const max=Math.max(1,...Object.values(byDay));
  /* Label grafik angka ribu saja (judul sudah bilang "ribu rupiah"), tanpa "rb":
     277000 -> "277", 9600 -> "9,6". Nilai penuh tetap di title/aria-label. */
  const ribu=n=>n>=10000?String(Math.round(n/1000)):(n/1000).toLocaleString("id-ID",{maximumFractionDigits:1});
  const chartEl=$("#report-chart");
  chartEl.className="chart"+(days.length===1?" single":days.length>24?" dense xdense":days.length>14?" dense":"");
  /* 25-31 hari: label nilai + tanggal hanya tiap 5 hari dan hari terakhir,
     supaya tidak crowding/bertumpuk di HP. Nilai penuh tetap di title/aria. */
  const sparseLabels=days.length>24;
  chartEl.innerHTML=days.length&&Object.keys(byDay).length?days.map((d,i)=>{const v=byDay[d]||0;const showLabel=!sparseLabels||i%5===0||i===days.length-1;return `<div class="bar-wrap" role="img" aria-label="${fmtDateKey(d)} (WIB): ${rp(v)}" title="${fmtDateKey(d)} (WIB): ${rp(v)}"><span class="bar-value num">${v&&showLabel?ribu(v):""}</span><div class="bar" style="height:${v?Math.max(6,v/max*100):2}%"></div><span class="bar-date">${showLabel?d.slice(8):""}</span></div>`;}).join("")
    :'<div class="empty">Belum ada penjualan untuk ditampilkan di grafik.</div>';
  $("#report-table").innerHTML=rows.length?`<table class="report-table"><thead><tr><th>No. struk</th><th>Tanggal</th><th>Pelanggan</th><th>Cara bayar</th><th>Total</th><th>Status</th><th></th></tr></thead>
    <tbody>${rows.map(x=>`<tr class="${x.status==="void"?"voided":""}"><td class="mono nowrap-cell" data-label="No. struk">${x.id}</td>
      <td class="nowrap-cell" data-label="Tanggal">${fmtDateTime(x.date)} WIB</td><td data-label="Pelanggan">${escHtml(x.customer)}</td>
      <td data-label="Cara bayar">${x.method}</td><td class="num nowrap-cell" data-label="Total">${rp(x.total)}</td><td data-label="Status">${x.status==="void"?`Dibatalkan${x.voidReason?`<small class="void-reason">Alasan: ${escHtml(x.voidReason)}</small>`:""}`:"Lunas"}</td>
      <td class="report-actions" data-label=""><button type="button" class="report-action receipt-action" data-receipt="${x.id}" aria-label="Lihat struk ${x.id}">Struk</button>${x.status==="lunas"?`<button type="button" class="report-action void-action" data-void="${x.id}" aria-label="Batalkan pesanan ${x.id}">Batalkan</button>`:""}</td></tr>`).join("")}</tbody>
    <tfoot><tr><td data-label="Total lunas" colspan="4"><strong class="report-total-count">Total lunas (${lunas.length}&nbsp;pesanan)</strong></td>
      <td class="num nowrap-cell" data-label="Total"><strong>${rp(omzet)}</strong></td></tr></tfoot></table>`
    :'<div class="empty">Belum ada penjualan. Coba periode lain atau terima pesanan baru.</div>';
  $$("[data-void]").forEach(b=>b.onclick=()=>openVoid(b.dataset.void));
  $$("[data-receipt]").forEach(b=>b.onclick=()=>openReceipt(b.dataset.receipt));
}
/* Popup Batalkan: konfirmasi + alasan wajib, tanpa dialog bawaan browser. */
let voidTargetId=null;
function openVoid(id){
  const target=S.transactions.find(x=>x.id===id);if(!target)return;
  voidTargetId=id;
  /* Copy tidak dobel: judul sudah bertanya, isi cukup ringkasan + stok sekali. */
  $("#void-text").textContent=`${target.id} · ${target.customer} · ${target.method} · ${rp(target.total)}`;
  $("#void-reason").value="";$("#void-error").hidden=true;
  $$("[data-void-reason]").forEach(b=>{b.classList.remove("on");b.setAttribute("aria-pressed","false");});
  $("#void-modal").hidden=false;
  /* Aman saat keyboard HP terbuka: modal menempel atas area terlihat
     (visualViewport/dvh di CSS), fokus tidak melompat, tombol tetap terjangkau. */
  const reasonInput=$("#void-reason");
  reasonInput.focus({preventScroll:true});
  requestAnimationFrame(()=>$(".void-card")?.scrollIntoView({block:"start"}));
}
$$("[data-void-reason]").forEach(b=>b.onclick=()=>{
  $("#void-reason").value=b.dataset.voidReason;$("#void-error").hidden=true;
  $$("[data-void-reason]").forEach(x=>{const on=x===b;x.classList.toggle("on",on);x.setAttribute("aria-pressed",on);});
  $("#void-reason").focus({preventScroll:true});
});
$("#void-reason").addEventListener("input",()=>{
  const value=$("#void-reason").value.trim();
  $$("[data-void-reason]").forEach(b=>{const on=b.dataset.voidReason===value;
    b.classList.toggle("on",on);b.setAttribute("aria-pressed",on);});
  if(value)$("#void-error").hidden=true;
});
function closeVoid(){$("#void-modal").hidden=true;voidTargetId=null;}
$("#void-cancel").onclick=closeVoid;
$("#void-modal").addEventListener("click",e=>{if(e.target.id==="void-modal")closeVoid();});
$("#void-confirm").onclick=()=>{
  const reason=$("#void-reason").value.trim();
  if(!reason){$("#void-error").hidden=false;$("#void-reason").focus();return;}
  const tx=S.transactions.find(x=>x.id===voidTargetId);if(!tx)return closeVoid();
  if(tx.status!=="lunas")return closeVoid();
  tx.status="void";tx.voidReason=reason;tx.voidBy=S.user;tx.voidAt=new Date().toISOString();
  /* Stok benar-benar dikembalikan, sekali saja (stockRestored mencegah dobel). */
  if(!tx.stockRestored){
    for(const i of tx.items||[]){const prod=S.products.find(x=>x.code===i.code);if(prod)prod.stock=(prod.stock??0)+i.qty;}
    tx.stockRestored=true;
  }
  closeVoid();save();renderReport();renderFrequent();resetInsight();
  toast(`${tx.id} dibatalkan · stok kembali · ${reason}`,null,"toast-wide");
};
$("#export-csv").onclick=()=>{
  const rows=reportRows(),{from,to}=range();
  const head=[`# Laporan Tillora`,`# Waktu (WIB): ${from} sampai ${to}`,
    `# Diunduh: ${fmtDateTime(new Date())} WIB oleh ${S.user||"kasir"}`,"no_struk,tanggal_wib,pelanggan,cara_bayar,total,status"];
  const body=rows.map(x=>[x.id,wibKey(x.date),`"${x.customer}"`,x.method,x.total,x.status].join(","));
  const blob=new Blob([head.concat(body).join("\n")],{type:"text/csv"});
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);
  a.download=`report-${from}-sd-${to}.csv`;a.click();URL.revokeObjectURL(a.href);
  toast("File CSV laporan sudah diunduh.");
};

/* ---------- command palette + shortcut ---------- */
const isMobile=()=>window.matchMedia("(max-width:1023px)").matches;
const commands=[
  {label:"Pesanan baru",shortcut:"F2",run:()=>go("transaksi")},
  {label:"Tambah pelanggan / menu",run:()=>{go("master");$("#m-name").focus();}},
  {label:"Laporan bulan ini",run:()=>go("report")},
  {label:"Bayar pesanan",shortcut:"F8",run:()=>{go("transaksi");pay();}},
  {label:"Beranda",run:()=>go("dashboard")},
  {label:"Ganti shift / Keluar",labelFn:()=>`Ganti shift / Keluar${S.user?` (${S.user})`:""}`,
   keywords:"keluar logout kasir ganti shift",danger:true,divider:true,
   icon:'<svg class="cmd-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg>',
   run:()=>requestLogout()}];
function visibleCommands(){
  /* Bayar tidak ditawarkan kalau keranjang kosong atau lagi di Laporan. */
  return commands.filter(c=>c.label!=="Bayar pesanan"||(S.draft.items.length>0&&overStockItems().length===0&&$("#view-report").hidden));
}
function updatePaletteClear(){
  $("#palette-clear").setAttribute("aria-label",$("#palette-input").value?"Hapus pencarian":"Tutup pencarian");
}
function openPalette(){
  $("#palette").hidden=false;$("#palette-input").value="";renderPalette("");updatePaletteClear();$("#palette-input").focus();
}
function closePalette(){$("#palette").hidden=true;}
function renderPalette(q){
  const labelOf=c=>c.labelFn?c.labelFn():c.label;
  const list=visibleCommands().filter(c=>(labelOf(c)+" "+(c.keywords||"")).toLowerCase().includes(q.toLowerCase()));
  $("#palette-list").innerHTML=list.map((c,i)=>`<li${c.divider&&i>0?' class="cmd-divider"':""}><button data-cmd="${commands.indexOf(c)}" class="${i===0?"sel":""}${c.danger?" cmd-danger":""}">${c.icon||""}<span>${escHtml(labelOf(c))}</span>${c.shortcut&&!isMobile()?` (${c.shortcut})`:""}</button></li>`).join("")
    ||'<li class="empty">Menu tidak ditemukan.</li>';
  $$("#palette-list [data-cmd]").forEach(b=>b.onclick=()=>{closePalette();commands[+b.dataset.cmd].run();});
}
$("#palette-btn").onclick=openPalette;
$("#palette-input").oninput=e=>{renderPalette(e.target.value);updatePaletteClear();};
$("#palette-clear").onclick=()=>{
  if(!$("#palette-input").value){closePalette();return;}
  $("#palette-input").value="";renderPalette("");updatePaletteClear();$("#palette-input").focus();
};
$("#palette-input").onkeydown=e=>{
  if(e.key==="Enter"){const first=$("#palette-list [data-cmd]");if(first)first.click();}
  if(e.key==="Escape")closePalette();
};
$("#palette").addEventListener("click",e=>{if(e.target.id==="palette")closePalette();});
document.addEventListener("keydown",e=>{
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"){e.preventDefault();openPalette();}
  else if(e.key==="F2"){e.preventDefault();go("transaksi");}
  else if(e.key==="F8"){e.preventDefault();if(!$("#view-transaksi").hidden)pay();else go("transaksi");}
  else if(e.key==="Escape"){closePalette();closeLogoutConfirm();}
});

/* mulai */
if(S.user)enter();

/* hook untuk AI copilot (assets/ai.js) */
window.TL={get S(){return S;},save,renderTicket,renderFrequent,autosave,go,toast,reportRows,renderMaster,renderCatSeg,openReceipt,overStockItems,FREQUENT};
