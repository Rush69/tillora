"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const read=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
test("v58 copilot abort 8s + finally re-enable",()=>{
 const s=read("public/assets/admin.js");
 assert.match(s,/AbortController/);assert.match(s,/ctrl\.abort\(\), 8000/);
 assert.match(s,/signal:ctrl\.signal/);assert.match(s,/finally\{[\s\S]*btn\.disabled = false/);
});
test("v58 login missing user 400 before counting, label generic",async()=>{
 process.env.TILLORA_PIN="123456";
 const {handleLogin}=require("../lib/login-handler");
 let out; const send=(res,code,obj)=>{out={code,obj}};
 await handleLogin({method:"POST",headers:{host:"x.test",origin:"https://x.test"},socket:{}},{},send,async()=>({pin:"000000"}));
 assert.equal(out.code,400);assert.equal(out.obj.reason,"nama-kosong");
 assert.match(read("lib/login-handler.js"),/Nama atau PIN salah/);
});
test("v58 origin gate state+cashiers all methods",()=>{
 assert.match(read("api/state.js"),/checkOrigin\(req\)[\s\S]*guardLive/);
 assert.match(read("api/cashiers.js"),/checkOrigin\(req\)[\s\S]*guardLive/);
});
test("v58 copilot question length + filter hint + dynamic label + no bootstrap text",()=>{
 assert.match(read("lib/owner-copilot-handler.js"),/question\.length > 500/);
 assert.match(read("lib/ai-service.js"),/promptQ/);
 assert.doesNotMatch(read("public/admin.html"),/OWNER COPILOT · AI NEBIUS/);
 assert.match(read("public/assets/admin.js"),/copilot-eyebrow/);
 assert.doesNotMatch(read("public/assets/admin.js"),/siapa pun yang tahu PIN bersama/);
 assert.match(read("public/sw.js"),/tillora-pwa-v65/);
});
