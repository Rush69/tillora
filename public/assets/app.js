"use strict";
/* Tillora — demo lokal. Ganti layer `store` dengan API PHP/MySQL/PostgreSQL (lihat README). */
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const cafeImage=p=>(p.image&&p.image.startsWith("data:")?p.image:(window.CAFE_IMAGES&&window.CAFE_IMAGES[p.code])||p.image);
const rp=n=>"Rp"+Math.round(n).toLocaleString("id-ID");
const today=()=>new Date();
const iso=d=>d.toISOString().slice(0,10);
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

function seed(){
  const now=today(), tx=[];
  const names=["Ibu Rina","Pak Dedi","Sari","Budi","Maya"];
  const basket=[0,0,9,5,15,0,3,10,16,0,5,18,1,20];
  for(let i=0;i<14;i++){const d=new Date(now);d.setDate(d.getDate()-(i%9));d.setHours(8+(i%8),12*i%60);
    const a=MENU[basket[i]],b=MENU[(basket[i]+7)%MENU.length],qa=1+(i%3);
    const items=[{name:a.name,code:a.code,qty:qa,price:a.price},{name:b.name,code:b.code,qty:1,price:b.price}];
    tx.push({id:"INV-"+String(4100+i),date:d.toISOString(),customer:names[i%5],method:i%3?"QRIS":"Tunai",
      items,total:items.reduce((sum,x)=>sum+x.qty*x.price,0),status:"lunas",user:"kasir"});}
  return {
    customers:[
      {id:"CUST-0042",name:"Ibu Rina",code:"0812-0000-0042",type:"Member",email:"",address:"",note:""},
      {id:"CUST-0043",name:"Pak Dedi",code:"0813-0000-0043",type:"Umum",email:"",address:"",note:""},
      {id:"CUST-0044",name:"Sari",code:"0815-0000-0044",type:"Member",email:"",address:"",note:""}],
    products:MENU.map(x=>({...x})),
    transactions:tx,
    draft:{customer:null,items:[],method:"QRIS",savedAt:null},
    seq:4114, user:null
  };
}
let S;
try{S=JSON.parse(localStorage.getItem(KEY))||seed();}catch{S=seed();}
/* Demo cafe: bersihkan non-cafe, lengkapi menu baru di data lokal lama. */
if(Array.isArray(S.products)){
  S.products=S.products.filter(p=>p.code!=="GRS-101"&&p.type!=="Sembako");
  for(const m of MENU){
    const old=S.products.find(p=>p.code===m.code);
    if(old){if(!(old.image&&old.image.startsWith("data:")))old.image=m.image;old.type=m.type;}
    else S.products.push({...m});
  }
  const order=MENU.map(m=>m.code);
  S.products.sort((a,b)=>(order.indexOf(a.code)+1||99)-(order.indexOf(b.code)+1||99));
}
if(S.draft&&Array.isArray(S.draft.items))
  S.draft.items=S.draft.items.filter(i=>i.code!=="GRS-101");
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(S));return true;}catch{return false;}};
save();

let toastTimer;
function toast(msg,undo){
  const t=$("#toast");t.innerHTML="";const span=document.createElement("span");span.textContent=msg;t.append(span);
  if(undo){const b=document.createElement("button");b.textContent="Undo";b.onclick=()=>{undo();t.hidden=true;};t.append(b);}
  t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,6000);
}

/* ---------- navigasi ---------- */
const views=["dashboard","master","transaksi","report"];
function go(v){
  /* Pindah menu keluar Transaksi → struk LUNAS dibersihkan permanen;
     balik ke Transaksi tidak menampilkannya lagi, hanya Bayar baru yang bisa. */
  if(v!=="transaksi")hideReceipt();
  views.forEach(x=>$("#view-"+x).hidden=x!==v);
  $$(".pill [data-nav]").forEach(b=>b.classList.toggle("on",b.dataset.nav===v));
  if(v==="dashboard")renderDashboard();
  if(v==="master")renderMaster();
  if(v==="transaksi"){renderTicket();renderFrequent();setTimeout(()=>$("#item-input").focus(),30);}
  if(v==="report")renderReport();
  window.scrollTo({top:0});
}
$$(".pill [data-nav]").forEach(b=>b.onclick=()=>go(b.dataset.nav));
$$("[data-go]").forEach(b=>b.onclick=()=>go(b.dataset.go));

/* ---------- login ---------- */
$("#login-form").onsubmit=e=>{
  e.preventDefault();
  const u=$("#login-user").value.trim();
  if(!u||!$("#login-pass").value){const er=$("#login-error");er.textContent="Pengguna dan kata sandi wajib diisi.";er.hidden=false;return;}
  S.user=u;save();enter();
};
function enter(){
  $("#view-login").hidden=true;$("#app").hidden=false;
  $("#user-name").textContent=S.user||"Kasir";
  // skeleton singkat: state loading yang jujur
  $("#dash-headline").textContent="Memuat meja kerja…";
  $("#dash-tape").innerHTML='<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
  setTimeout(()=>go("dashboard"),350);
}
$("#logout").onclick=()=>{S.user=null;save();$("#app").hidden=true;$("#view-login").hidden=false;};

/* ---------- dashboard ---------- */
function renderDashboard(){
  const t=iso(today());
  const todays=S.transactions.filter(x=>x.date.slice(0,10)===t&&x.status==="lunas");
  const omzet=todays.reduce((a,x)=>a+x.total,0);
  $("#dash-headline").textContent=todays.length
    ?`Hari ini ${rp(omzet)} dari ${todays.length} transaksi.`
    :"Belum ada transaksi hari ini. Mulai yang pertama.";
  $("#dash-sub").textContent=S.draft.items.length
    ?`Ada draft ${S.draft.items.length} item belum dibayar — lanjutkan di Transaksi.`
    :"Ketik di bawah untuk langsung jualan, atau tekan F2.";
  const tape=$("#dash-tape");
  const rows=[...S.transactions].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,8);
  tape.innerHTML=rows.length?rows.map(x=>`<div class="tape-row ${x.status==="void"?"voided":""}">
    <div><strong>${x.customer}</strong><small class="mono">${x.id} · ${new Date(x.date).toLocaleString("id-ID",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})} · ${x.method}${x.status==="void"?" · VOID":""}</small></div>
    <strong class="num">${rp(x.total)}</strong></div>`).join("")
    :'<div class="empty">Belum ada aktivitas. Transaksi pertamamu muncul di sini.</div>';
}
$("#dash-command").onsubmit=e=>{
  e.preventDefault();const q=$("#dash-input").value.trim();
  if(q.startsWith("+")){go("master");$("#m-name").value=q.slice(1).trim();$("#m-name").focus();}
  else{go("transaksi");$("#item-input").value=q;$("#item-input").dispatchEvent(new Event("input"));}
};

/* ---------- foto produk ---------- */
/* Upload foto: potong persegi tengah, kompres JPEG 560px -> data URI
   kecil agar muat localStorage. Dipakai form produk baru + ganti foto existing. */
function compressPhoto(file){
  return new Promise((resolve,reject)=>{
    if(!file||!file.type.startsWith("image/"))return reject(new Error("File harus gambar (JPG/PNG)."));
    if(file.size>12*1024*1024)return reject(new Error("Foto terlalu besar (maks 12 MB)."));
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
    img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error("Foto tidak bisa dibaca."));};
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
  $("#m-cat-label").textContent=prod?"Kategori produk":"Kategori pelanggan";
  $("#m-cat-seg").innerHTML=opts.map(o=>
    `<button type="button" role="radio" data-cat="${o}" class="${o===$("#m-cat").value?"on":""}" aria-checked="${o===$("#m-cat").value}">${o}</button>`).join("");
  $$("#m-cat-seg [data-cat]").forEach(b=>b.onclick=()=>{$("#m-cat").value=b.dataset.cat;renderCatSeg();});
}
$("#m-type").onchange=e=>{
  const prod=e.target.value==="product";
  $("#m-price-wrap").hidden=!prod;
  $("#m-photo-wrap").hidden=!prod;
  $("#m-code-label").textContent=prod?"Kode produk":"Telepon / kode";
  renderCatSeg();
};
renderCatSeg();
$("#m-photo").onchange=async e=>{
  const f=e.target.files[0];e.target.value="";
  if(!f)return;
  try{setPendingPhoto(await compressPhoto(f));toast("Foto siap — simpan master untuk memasangnya.");}
  catch(err){const er=$("#m-error");er.textContent=err.message;er.hidden=false;}
};
$("#m-photo-remove").onclick=()=>setPendingPhoto("");
$("#m-details-btn").onclick=()=>{
  const d=$("#m-details"),open=d.hidden;d.hidden=!open;
  $("#m-details-btn").textContent=open?"Hide details":"Show details";
  $("#m-details-btn").setAttribute("aria-expanded",open);
};
$("#master-form").onsubmit=e=>{
  e.preventDefault();
  const type=$("#m-type").value,name=$("#m-name").value.trim(),code=$("#m-code").value.trim();
  const err=$("#m-error");
  const list=type==="customer"?S.customers:S.products;
  const dupe=list.find(x=>x.name.toLowerCase()===name.toLowerCase()||(code&&x.code===code));
  if(dupe){err.textContent=`Mirip data yang ada: ${dupe.name} (${dupe.code}). Pakai data lama atau ubah nama/kode.`;err.hidden=false;return;}
  err.hidden=true;
  const rec={id:code||(type==="customer"?"CUST-":"SKU-")+Math.floor(1000+Math.random()*9000),
    name,code:code||"—",type:$("#m-cat").value.trim()||"Umum",
    email:$("#m-email").value,address:$("#m-address").value,note:$("#m-note").value};
  if(type==="product"){rec.price=+$("#m-price").value||0;if(pendingPhoto)rec.image=pendingPhoto;}
  list.push(rec);const ok=save();e.target.reset();setPendingPhoto("");renderCatSeg();renderMaster();renderFrequent();
  if(!ok)toast("Penyimpanan browser penuh — foto terlalu banyak/besar.");
  toast(`${name} tersimpan.`,()=>{const i=list.indexOf(rec);if(i>-1)list.splice(i,1);save();renderMaster();});
};
$("#master-search").oninput=renderMaster;
let editingPhotoId=null;
$("#master-photo-file").onchange=async e=>{
  const f=e.target.files[0];e.target.value="";
  const rec=S.products.find(x=>x.id===editingPhotoId);editingPhotoId=null;
  if(!f||!rec)return;
  try{
    rec.image=await compressPhoto(f);
    const ok=save();renderMaster();renderFrequent();renderTicket();
    toast(ok?`Foto ${rec.name} diganti.`:"Penyimpanan browser penuh — foto belum tersimpan permanen.");
  }catch(err){toast(err.message);}
};
function renderMaster(){
  const q=($("#master-search").value||"").toLowerCase();
  const cust=S.customers.filter(c=>(c.name+c.code).toLowerCase().includes(q));
  const prod=S.products.filter(p=>(p.name+p.code).toLowerCase().includes(q));
  const row=(x,kind)=>`<tr><td>${kind==="product"?(cafeImage(x)?`<img class="master-thumb" src="${cafeImage(x)}" alt="" loading="lazy" onerror="this.remove()">`:'<span class="master-thumb-empty">tanpa foto</span>'):""}<input class="inline-edit" value="${x.name.replace(/"/g,"&quot;")}" data-edit="${kind}:${x.id}" aria-label="Nama ${x.name}">${kind==="product"?`<button type="button" class="btn master-photo-btn" data-photo="${x.id}">Foto</button>`:""}</td>
    <td class="mono">${x.code}</td><td>${x.type}</td><td class="num">${kind==="product"?rp(x.price):"—"}</td></tr>`;
  $("#master-list").innerHTML=`
    <h3>Pelanggan (${cust.length})</h3>
    ${cust.length?`<table><thead><tr><th>Nama</th><th>Telepon</th><th>Tipe</th><th></th></tr></thead><tbody>${cust.map(c=>row(c,"customer")).join("")}</tbody></table>`:'<div class="empty">Tidak ada pelanggan cocok.</div>'}
    <h3>Produk (${prod.length})</h3>
    ${prod.length?`<table><thead><tr><th>Nama</th><th>Kode</th><th>Kategori</th><th>Harga</th></tr></thead><tbody>${prod.map(p=>row(p,"product")).join("")}</tbody></table>`:'<div class="empty">Tidak ada produk cocok.</div>'}
    <p class="hint">Nama bisa diedit langsung di tabel. Tombol Foto mengganti foto produk yang sudah ada.</p>`;
  $$("[data-photo]").forEach(b=>b.onclick=()=>{editingPhotoId=b.dataset.photo;$("#master-photo-file").click();});
  $$("[data-edit]").forEach(inp=>inp.onchange=()=>{
    const[kind,id]=inp.dataset.edit.split(":");
    const list=kind==="customer"?S.customers:S.products;
    const rec=list.find(x=>x.id===id);if(rec&&inp.value.trim()){rec.name=inp.value.trim();save();toast("Nama diperbarui.");}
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
  $("#draft-meta").textContent="DRAFT · tersimpan "+new Date().toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"});
}
function addItem(p){
  const ex=S.draft.items.find(i=>i.code===p.code&&i.price===p.price);
  if(ex)ex.qty+=1;
  else S.draft.items.push({code:p.code,name:p.name,qty:1,price:p.price,masterPrice:p.price,edited:false});
  autosave();renderTicket(p.code);
}
function hideReceipt(){
  const receipt=$("#receipt");
  receipt.hidden=true;receipt.textContent="";receipt.classList.remove("tear");
}
function renderTicket(feedCode){
  /* Transaksi baru dimulai (draft ada item) → struk LUNAS lama hilang.
     Struk hanya tampil lagi setelah Bayar transaksi ini (pay()). */
  if(S.draft.items.length)hideReceipt();
  const box=$("#ticket-items");
  $("#ticket-empty").hidden=S.draft.items.length>0;
  box.innerHTML=S.draft.items.map((i,idx)=>{const prod=S.products.find(p=>p.code===i.code),img=prod&&cafeImage(prod);
    return `<div class="t-item ${feedCode===i.code?"feed":""}">
    ${img?`<img class="t-thumb" src="${img}" alt="" loading="lazy" onerror="this.remove()">`:'<span class="t-thumb-empty"></span>'}
    <div><span class="name">${i.name}</span><span class="code">${i.code}${i.edited?' <span class="badge edited" title="Harga diubah dari master '+rp(i.masterPrice)+'">Edited</span>':""}</span></div>
    <div class="qty"><button data-dec="${idx}" aria-label="Kurangi">−</button>
      <input data-qty="${idx}" type="number" min="1" value="${i.qty}" aria-label="Qty ${i.name}">
      <button data-inc="${idx}" aria-label="Tambah">+</button></div>
    <div><input class="price-edit num" data-price="${idx}" type="number" min="0" step="500" value="${i.price}" aria-label="Harga ${i.name}">
      <div class="num" style="text-align:right;font-weight:700">${rp(i.qty*i.price)}</div>
      <button class="remove" data-remove="${idx}" aria-label="Hapus ${i.name}">hapus</button></div>
  </div>`;}).join("");
  const{sub,disc,total}=totals();
  $("#t-subtotal").textContent=rp(sub);
  $("#t-discount").textContent="−"+rp(disc);
  const tt=$("#t-total");tt.textContent=rp(total);
  tt.classList.remove("bump");void tt.offsetWidth;tt.classList.add("bump");
  $("#sticky-total").textContent=rp(total);
  $("#ticket-cust").textContent=S.draft.customer
    ?`${S.draft.customer.name} · ${S.draft.customer.id} · ${S.draft.customer.type}`:"Pelanggan umum";
  $$(".pay").forEach(b=>{const on=b.dataset.pay===S.draft.method;b.classList.toggle("on",on);b.setAttribute("aria-checked",on);});
  updateChange();
  box.querySelectorAll("[data-inc]").forEach(b=>b.onclick=()=>{S.draft.items[+b.dataset.inc].qty++;autosave();renderTicket();});
  box.querySelectorAll("[data-dec]").forEach(b=>b.onclick=()=>{const i=S.draft.items[+b.dataset.dec];i.qty=Math.max(1,i.qty-1);autosave();renderTicket();});
  box.querySelectorAll("[data-qty]").forEach(inp=>inp.onchange=()=>{const v=+inp.value;if(v>0){S.draft.items[+inp.dataset.qty].qty=v;autosave();renderTicket();}});
  box.querySelectorAll("[data-price]").forEach(inp=>inp.onchange=()=>{
    const i=S.draft.items[+inp.dataset.price],v=+inp.value;
    if(v>=0){i.price=v;i.edited=v!==i.masterPrice;autosave();renderTicket();
      if(i.edited)toast(`Harga ${i.name} diubah dari ${rp(i.masterPrice)} — tercatat di audit.`);}});
  box.querySelectorAll("[data-remove]").forEach(b=>b.onclick=()=>{
    const[idx]=[+b.dataset.remove],removed=S.draft.items.splice(idx,1)[0];
    autosave();renderTicket();
    toast(`${removed.name} dihapus dari ticket.`,()=>{S.draft.items.splice(idx,0,removed);autosave();renderTicket();});
  });
}
function updateChange(){
  const{total}=totals(),cash=+$("#cash-in").value||0;
  $("#change-hint").textContent=cash>0?(cash>=total?`Kembalian ${rp(cash-total)}`:`Kurang ${rp(total-cash)}`):"";
}
$("#cash-in").oninput=updateChange;
$$(".pay").forEach(b=>b.onclick=()=>{S.draft.method=b.dataset.pay;autosave();renderTicket();});
function renderFrequent(){
  $("#frequent").innerHTML=FREQUENT.map(c=>S.products.find(p=>p.code===c)).filter(Boolean).map(p=>`<button class="freq-card" data-freq="${p.code}">
    ${cafeImage(p)?`<img class="freq-img" src="${cafeImage(p)}" alt="" loading="lazy" onerror="this.remove()">`:""}
    <span class="plus" aria-hidden="true">+</span><strong>${p.name}</strong><small>${p.code}</small><span class="num">${rp(p.price)}</span></button>`).join("");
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
      +(extra&&input.value.trim()?`<button type="button" data-extra="1"><span>+ Tambah “${input.value.trim()}”<small>inline create, tanpa pindah layar</small></span></button>`:"");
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
combo($("#cust-input"),$("#cust-list"),()=>S.customers,c=>{
  if(c){S.draft.customer=c;$("#cust-input").value=c.name;autosave();renderTicket();$("#item-input").focus();}
},name=>{
  $("#inline-cust").hidden=false;$("#ic-name").value=name;$("#ic-name").focus();
});
$("#ic-cancel").onclick=()=>$("#inline-cust").hidden=true;
$("#inline-cust").onsubmit=e=>{
  e.preventDefault();const name=$("#ic-name").value.trim();if(!name)return;
  const dupe=S.customers.find(c=>c.name.toLowerCase()===name.toLowerCase());
  if(dupe){toast(`Sudah ada: ${dupe.name}. Dipakai data lama.`);S.draft.customer=dupe;}
  else{const c={id:"CUST-"+Math.floor(1000+Math.random()*9000),name,code:$("#ic-phone").value||"—",
    type:$("#ic-type").value||"Umum",email:"",address:"",note:""};
    S.customers.push(c);S.draft.customer=c;toast(`${name} ditambah & dipilih.`);}
  $("#cust-input").value=S.draft.customer.name;$("#inline-cust").hidden=true;
  autosave();renderTicket();$("#item-input").focus();
};
combo($("#item-input"),$("#item-list"),()=>S.products,p=>{
  const err=$("#item-error");
  if(!p){err.textContent="Item tidak ditemukan. Cek nama/kode, atau tambah produk di Master.";err.hidden=false;return;}
  err.hidden=true;addItem(p);$("#item-input").value="";$("#item-input").focus();
},null);

/* bayar */
function pay(){
  if(!S.draft.items.length){toast("Ticket kosong — tambah item dulu.");$("#item-input").focus();return;}
  const{sub,disc,total}=totals();
  const cash=+$("#cash-in").value||0;
  if(S.draft.method==="Tunai"&&cash>0&&cash<total){toast(`Uang kurang ${rp(total-cash)}.`);return;}
  const id="INV-"+(++S.seq);
  const tx={id,date:new Date().toISOString(),customer:S.draft.customer?S.draft.customer.name:"Pelanggan umum",
    method:S.draft.method,items:JSON.parse(JSON.stringify(S.draft.items)),subtotal:sub,discount:disc,total,status:"lunas",user:S.user||"kasir"};
  S.transactions.push(tx);
  const receipt=$("#receipt");
  receipt.hidden=false;receipt.classList.remove("tear");void receipt.offsetWidth;receipt.classList.add("tear");
  receipt.textContent=`LUNAS · ${id}\n${new Date(tx.date).toLocaleString("id-ID")} · ${tx.method} · ${tx.user}\n`
    +tx.items.map(i=>`${i.name} x${i.qty}  ${rp(i.qty*i.price)}${i.edited?"  (harga diubah dari "+rp(i.masterPrice)+")":""}`).join("\n")
    +`\nTOTAL ${rp(total)}${cash?`\nTunai ${rp(cash)} · Kembali ${rp(cash-total)}`:""}\nTerima kasih.`;
  $("#draft-badge").textContent="● Lunas";$("#draft-badge").className="badge green";
  S.draft={customer:null,items:[],method:S.draft.method,savedAt:null};
  $("#cust-input").value="";$("#cash-in").value="";save();
  setTimeout(()=>{renderTicket();$("#draft-badge").textContent="● Draft";$("#draft-badge").className="badge amber";
    $("#item-input").focus();},900);
  toast(`${id} lunas ${rp(total)}. Struk siap.`);
}
$("#pay-btn").onclick=pay;
$("#sticky-pay-btn").onclick=pay;

/* ---------- report ---------- */
let preset="month";
$$(".chip").forEach(c=>c.onclick=()=>{
  preset=c.dataset.preset;
  $$(".chip").forEach(x=>x.classList.toggle("on",x===c));
  $("#custom-range").hidden=preset!=="custom";
  if(preset!=="custom")renderReport();
});
$("#custom-range").onsubmit=e=>{e.preventDefault();renderReport();};
function range(){
  const now=today();let from,to=new Date(now);
  if(preset==="today")from=new Date(now);
  else if(preset==="week"){from=new Date(now);from.setDate(from.getDate()-6);}
  else if(preset==="custom"){from=new Date($("#r-from").value||iso(now));to=new Date($("#r-to").value||iso(now));}
  else from=new Date(now.getFullYear(),now.getMonth(),1);
  return{from:iso(from),to:iso(to)};
}
function reportRows(){
  const{from,to}=range();
  return S.transactions.filter(x=>{const d=x.date.slice(0,10);return d>=from&&d<=to;})
    .sort((a,b)=>b.date.localeCompare(a.date));
}
function renderReport(){
  const rows=reportRows(),{from,to}=range();
  const lunas=rows.filter(x=>x.status==="lunas");
  const omzet=lunas.reduce((a,x)=>a+x.total,0);
  $("#report-title").textContent=preset==="month"
    ?today().toLocaleDateString("id-ID",{month:"long",year:"numeric"})
    :preset==="today"?"Hari ini":preset==="week"?"7 hari terakhir":"Custom";
  $("#report-summary").textContent=rows.length
    ?`${from} s.d. ${to} · omzet ${rp(omzet)} · ${lunas.length} transaksi lunas · rata-rata ${rp(lunas.length?omzet/lunas.length:0)}`
    :`${from} s.d. ${to} · tidak ada transaksi pada periode ini.`;
  // grafik batang monokrom per hari
  const byDay={};lunas.forEach(x=>{const d=x.date.slice(0,10);byDay[d]=(byDay[d]||0)+x.total;});
  const days=Object.keys(byDay).sort(),max=Math.max(1,...Object.values(byDay));
  $("#report-chart").innerHTML=days.length?days.map(d=>
    `<div class="bar" style="height:${Math.max(6,byDay[d]/max*100)}%" title="${d}: ${rp(byDay[d])}"><span>${d.slice(8)}</span></div>`).join("")
    :'<div class="empty">Tidak ada data untuk grafik.</div>';
  $("#report-table").innerHTML=rows.length?`<table><thead><tr><th>Nota</th><th>Tanggal</th><th>Pelanggan</th><th>Metode</th><th>Total</th><th>Status</th><th></th></tr></thead>
    <tbody>${rows.map(x=>`<tr class="${x.status==="void"?"voided":""}"><td class="mono">${x.id}</td>
      <td>${new Date(x.date).toLocaleDateString("id-ID",{day:"numeric",month:"short"})}</td><td>${x.customer}</td>
      <td>${x.method}</td><td class="num">${rp(x.total)}</td><td>${x.status==="void"?"VOID":"Lunas"}</td>
      <td>${x.status==="lunas"?`<button class="ghost" data-void="${x.id}">Void</button>`:""}</td></tr>`).join("")}</tbody></table>`
    :'<div class="empty">Kosong. Ganti preset atau buat transaksi baru.</div>';
  $$("[data-void]").forEach(b=>b.onclick=()=>{
    const reason=prompt("Alasan void (wajib, masuk audit):");
    if(!reason)return;
    const tx=S.transactions.find(x=>x.id===b.dataset.void);
    tx.status="void";tx.voidReason=reason;tx.voidBy=S.user;tx.voidAt=new Date().toISOString();
    save();renderReport();toast(`${tx.id} di-void: ${reason}`);
  });
}
$("#export-csv").onclick=()=>{
  const rows=reportRows(),{from,to}=range();
  const head=[`# Tillora export`,`# Periode: ${from} s.d. ${to} (${preset})`,
    `# Dibuat: ${new Date().toLocaleString("id-ID")} oleh ${S.user||"kasir"}`,"nota,tanggal,pelanggan,metode,total,status"];
  const body=rows.map(x=>[x.id,x.date.slice(0,10),`"${x.customer}"`,x.method,x.total,x.status].join(","));
  const blob=new Blob([head.concat(body).join("\n")],{type:"text/csv"});
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);
  a.download=`report-${from}-sd-${to}.csv`;a.click();URL.revokeObjectURL(a.href);
  toast("CSV terunduh dengan metadata periode & user.");
};

/* ---------- command palette + shortcut ---------- */
const commands=[
  {label:"Transaksi baru (F2)",run:()=>go("transaksi")},
  {label:"Tambah master",run:()=>{go("master");$("#m-name").focus();}},
  {label:"Report bulan ini",run:()=>go("report")},
  {label:"Bayar ticket (F8)",run:()=>{go("transaksi");pay();}},
  {label:"Dashboard",run:()=>go("dashboard")}];
function openPalette(){
  $("#palette").hidden=false;$("#palette-input").value="";renderPalette("");$("#palette-input").focus();
}
function closePalette(){$("#palette").hidden=true;}
function renderPalette(q){
  const list=commands.filter(c=>c.label.toLowerCase().includes(q.toLowerCase()));
  $("#palette-list").innerHTML=list.map((c,i)=>`<li><button data-cmd="${commands.indexOf(c)}" class="${i===0?"sel":""}">${c.label}</button></li>`).join("")
    ||'<li class="empty">Perintah tidak ditemukan.</li>';
  $$("#palette-list [data-cmd]").forEach(b=>b.onclick=()=>{closePalette();commands[+b.dataset.cmd].run();});
}
$("#palette-btn").onclick=openPalette;
$("#palette-input").oninput=e=>renderPalette(e.target.value);
$("#palette-input").onkeydown=e=>{
  if(e.key==="Enter"){const first=$("#palette-list [data-cmd]");if(first)first.click();}
  if(e.key==="Escape")closePalette();
};
$("#palette").addEventListener("click",e=>{if(e.target.id==="palette")closePalette();});
document.addEventListener("keydown",e=>{
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"){e.preventDefault();openPalette();}
  else if(e.key==="F2"){e.preventDefault();go("transaksi");}
  else if(e.key==="F8"){e.preventDefault();if(!$("#view-transaksi").hidden)pay();else go("transaksi");}
  else if(e.key==="Escape"){closePalette();}
});

/* mulai */
if(S.user)enter();

/* hook untuk AI copilot (assets/ai.js) */
window.TL={get S(){return S;},save,renderTicket,autosave,go,toast,reportRows,renderMaster,renderCatSeg};
