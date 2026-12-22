const test=require("node:test"),assert=require("node:assert"),fs=require("node:fs"),vm=require("node:vm");
const read=p=>fs.readFileSync(p,"utf8");
function harness(js,keyFn){
 const store={};const els={"#login-user":{value:"x"},"#login-pass":{value:"y"},"#admin-user":{value:"x"},"#admin-pass":{value:"y"}};
 const ctx={localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>store[k]=String(v)},$ :s=>els[s],window:{addEventListener(){}},document:{}};
 vm.createContext(ctx);
 const start=js.indexOf("const LAST_");const end=js.indexOf("window.addEventListener(\"pageshow\"",start);
 vm.runInContext(js.slice(start,end),ctx);
 return{ctx,store,els};
}
test("v46 kasir: nama terakhir terisi, PIN kosong, pertama kosong",()=>{
 const js=read("public/assets/app.js");const{ctx,store,els}=harness(js);
 ctx.clearLoginFields();assert.equal(els["#login-user"].value,"");assert.equal(els["#login-pass"].value,"");
 ctx.rememberCashierName("Anwar");ctx.clearLoginFields();
 assert.equal(els["#login-user"].value,"Anwar");assert.equal(els["#login-pass"].value,"");
 assert.deepEqual(Object.keys(store),["tillora-last-cashier-name"]); // nama saja, PIN tidak disimpan
 assert.match(js,/rememberCashierName\(S\.user\)/); // hanya sesudah login berhasil
 assert.ok(!read("public/index.html").includes('value="kasir"'));
});
test("v46 admin: nama pemilik terpisah, PIN kosong",()=>{
 const js=read("public/assets/admin.js");const{ctx,store,els}=harness(js);
 ctx.clearLoginFields();assert.equal(els["#admin-user"].value,"");
 ctx.rememberOwnerName("Rico");ctx.clearLoginFields();
 assert.equal(els["#admin-user"].value,"Rico");assert.equal(els["#admin-pass"].value,"");
 assert.deepEqual(Object.keys(store),["tillora-last-owner-name"]);
 assert.match(read("public/sw.js"),/tillora-pwa-v65/);
});
