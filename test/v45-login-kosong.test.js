const test=require("node:test"),assert=require("node:assert"),fs=require("node:fs");
const read=p=>fs.readFileSync(p,"utf8");
test("v45/v46 login kasir: HTML kosong, autofill mati, nama terakhir dari localStorage",()=>{
 const h=read("public/index.html"),js=read("public/assets/app.js");
 assert.ok(!h.includes('value="kasir"'));
 assert.match(h,/id="login-user"[^>]*autocomplete="off"[^>]*placeholder="Nama"[^>]*value=""/);
 assert.match(h,/id="login-pass"[^>]*autocomplete="one-time-code"[^>]*value=""/);
 assert.ok(!/login-(user|pass)"[^>]*autocomplete="(username|current-password)"/.test(h));
 assert.match(js,/function clearLoginFields/);
 assert.match(js,/addEventListener\("pageshow"/);
 assert.ok((js.match(/clearLoginFields\(\)/g)||[]).length>=4); // boot, pageshow, sukses, logout/expired
});
test("v45/v46 login admin: HTML kosong, autofill mati",()=>{
 const h=read("public/admin.html"),js=read("public/assets/admin.js");
 assert.match(h,/id="admin-user"[^>]*autocomplete="off"[^>]*value=""/);
 assert.match(h,/id="admin-pass"[^>]*autocomplete="one-time-code"[^>]*value=""/);
 assert.match(js,/function clearLoginFields/);
 assert.match(js,/showLogin\(\)\{\s*clearPinFields\(\); clearLoginFields\(\);/);
 assert.match(read("public/sw.js"),/tillora-pwa-v65/);
});
