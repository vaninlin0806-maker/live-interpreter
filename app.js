"use strict";
const $=id=>document.getElementById(id), SR=window.SpeechRecognition||window.webkitSpeechRecognition;
// Chrome-first: detect capabilities, not just the browser name.
function detectDevice(nav=navigator){
 const ua=String(nav.userAgent||""), platform=String(nav.userAgentData?.platform||nav.platform||"");
 const appleMobile=/iPhone|iPad|iPod/i.test(ua)||(/Mac/i.test(platform)&&(nav.maxTouchPoints||0)>1);
 const isAndroid=/Android/i.test(ua)||/Android/i.test(platform);
 const mobileIPad=/iPad/i.test(ua)||appleMobile&&/Mac/i.test(platform);
 const otherChromium=/Edg|OPR|Opera|SamsungBrowser|Vivaldi|YaBrowser|DuckDuckGo/i.test(ua);
 const chrome=!otherChromium&&(/CriOS\/|Chrome\//i.test(ua)||nav.userAgentData?.brands?.some(b=>b.brand==="Google Chrome"));
 return {chrome:!!chrome,appleMobile,device:appleMobile?(mobileIPad?"iPad":"iPhone／iPod"):isAndroid?"Android":/Mac/i.test(platform+" "+ua)?"Mac":/Windows/i.test(platform+" "+ua)?"Windows":/CrOS/i.test(ua)?"ChromeOS":/Linux/i.test(platform+" "+ua)?"Linux":"其他裝置",standalone:!!nav.standalone||!!window.matchMedia?.("(display-mode: standalone)").matches};
}
const device=detectDevice();
let speechVerified=false,speechState=SR?"偵測到介面，尚未驗證":"瀏覽器未提供辨識介面",localState=window.Translator?"偵測到介面，語言待確認":"不支援本機引擎",dictating=false,autoEngine=true;
function updateCompat(){
 $("deviceLabel").textContent=device.device+" · 裝置相容性";
 $("chromeMark").textContent=device.chrome?"Google Chrome":device.standalone?"獨立視窗":"建議 Chrome";
 $("chromeMark").className="compat-mark "+(device.chrome?"good":"warn");
 $("browserGuide").textContent=device.chrome?"已使用建議瀏覽器":device.standalone?"若無法聆聽，請回 Chrome 分頁使用":"所有裝置統一建議使用最新版 Google Chrome；其他瀏覽器不強制封鎖。";
 $("speechCheck").textContent=speechState;$("localCheck").textContent=localState;
 $("secureCheck").textContent=window.isSecureContext&&location.protocol!=="file:"?"安全來源":"請使用 HTTPS";
 $("compatHint").textContent=device.appleMobile?"iPhone／iPad 的 Chrome 網頁語音辨識仍需實機確認。若無法自動聆聽，使用「備用：鍵盤聽寫」；本機翻譯不可用時可經同意使用免費線上翻譯。":!SR?"本瀏覽器無法自動聆聽，仍可使用備用鍵盤聽寫或輸入文字。":"優先使用 Chrome 本機翻譯；裝置不支援時可選免費線上翻譯，須先同意。";
 $("capabilities").textContent=device.device+"｜"+(device.chrome?"Chrome":"非 Chrome／未確認")+"｜語音："+speechState+"｜本機翻譯："+localState+"｜安全來源："+$("secureCheck").textContent+"｜版本 v0.5.0";
}
const langs={"vi-VN":"vi","zh-TW":"zh-Hant","en-US":"en","ja-JP":"ja"}, names={"vi-VN":"越南文","zh-TW":"繁體中文","en-US":"英文","ja-JP":"日文"};
const onlineLang={"vi-VN":"vi-VN","zh-TW":"zh-TW","en-US":"en-US","ja-JP":"ja-JP"};
const config=()=>({from:$("source").value,to:$("target").value,engine:$("engine").value});
const pair=c=>c.from+"|"+c.to, eq=(a,b)=>a&&b&&a.from===b.from&&a.to===b.to&&a.engine===b.engine;
const models=new Map();let modelJob=null, modelClock=null, active=false, rec=null, restartTimer=null, watchdog=null, wake=null, micState="unknown", runStarted=0, lastEvent=0, speechSince=0, quickFailures=0, reconnects=0, current=null, records=[], draft=null, draftEpoch=0, draftTimer=null, lastDraftSent=0, draftSent="", lastPreview=null, busy=false, turn=0, inFlight=null, revision=0, exportedRevision=-1, used=0, blockedOnline=false, logs=[], translationCache=new Map(), font=22, lastFinalAt=0, allowFinalUntilEnd=false;
const log=s=>{logs.push(new Date().toLocaleTimeString("zh-TW",{hour12:false})+" "+s);if(logs.length>80)logs.shift();$("logs").textContent=logs.join("\n")};
function status(s,t=""){ $("status").textContent=s;$("dot").className="dot "+t; }
function notice(s){$("notice").textContent=s;$("notice").hidden=!s}
function modelStatus(s){$("modelState").textContent=s}
function speakReady(c){return c.engine==="none"||c.from===c.to||(c.engine==="local"&&models.has(pair(c)))||(c.engine==="online"&&$("consent").checked&&!blockedOnline)}
function dirty(){revision++;updateCounts()}
function scroll(){if($("autoscroll").checked)$("transcript").scrollTop=$("transcript").scrollHeight}
function updateCounts(){const incomplete=records.filter(r=>!r.translation&&r.engine!=="none"&&r.from!==r.to).length;
 $("counts").textContent=records.length+" 個句段"+(incomplete?" · "+incomplete+" 筆待補譯":"")+(records.length||draft?(exportedRevision===revision?" · 已匯出":" · 尚未匯出最新內容"):" · 尚無文稿");
 $("export").disabled=!(records.length||draft);$("clear").disabled=active||!!rec||dictating||!(records.length||draft);$("retryAll").disabled=!records.some(r=>!r.translation&&r.from!==r.to&&r.state!=="working"&&pair(r)===pair(config()))||!speakReady(config())||config().engine==="none";
 $("empty").hidden=!!(records.length||draft);$("sessionInfo").textContent=active?"已重連 "+reconnects+" 次 · "+(rec?"麥克風辨識中":"等待重連"):dictating?"使用系統鍵盤聽寫或手動輸入":"紀錄暫存於目前網頁";
}
function controls(){const locked=active||!!rec||dictating;
 for(const id of ["source","target","swap","engine","consent"])$(id).disabled=locked;
 $("start").disabled=locked||!SR||!window.isSecureContext||location.protocol==="file:";$("stop").disabled=!(active||rec);$("dictationToggle").disabled=!!(active||rec);$("commitDictation").disabled=!dictating||!$("dictationText").value.trim();
 $("prepare").disabled=!!modelJob||config().engine!=="local"||!window.Translator||config().from===config().to;
 $("cancelPrepare").hidden=!modelJob;$("test").disabled=config().engine==="none"||!speakReady(config());
 updateCounts();
}
let availabilityToken=0;
function noteEngine(){const token=++availabilityToken;const c=config();localState=window.Translator?(models.has(pair(c))?"本機模型已就緒":"偵測到介面，語言待確認"):"不支援本機引擎";updateCompat();$("sourceHeader").textContent=names[c.from]+"原文";$("targetHeader").textContent=names[c.to]+"翻譯";$("consentBox").hidden=c.engine!=="online";
 $("engineNote").textContent=c.engine==="local"?(window.Translator?"文字在 Chrome 本機翻譯。首次使用可能需下載模型。":"此瀏覽器沒有 Chrome Translator API。可選 MyMemory 或僅原文。"):c.engine==="online"?"線上翻譯須先勾選同意；速度及可用額度由第三方服務決定。":"僅辨識原文，不執行翻譯。";
 modelStatus(c.from===c.to?"相同語言，直接保留原文":c.engine==="none"?"逐字稿模式":c.engine==="online"?($("consent").checked?(blockedOnline?"免費額度已停止":"線上翻譯已獲同意"):"等待同意線上翻譯"):models.has(pair(c))?"本機模型已就緒":modelJob?"正在準備模型":"點擊準備模型或直接開始聆聽");controls();
 if(c.engine==="local"&&c.from!==c.to&&window.Translator?.availability&&!models.has(pair(c))&&!modelJob){Promise.resolve().then(()=>window.Translator.availability({sourceLanguage:langs[c.from],targetLanguage:langs[c.to]})).then(a=>{if(token!==availabilityToken||modelJob||models.has(pair(c)))return;const message={available:"語言套件可用，點擊準備模型",downloadable:"需要下載語言套件，點擊準備模型",downloading:"Chrome 正在下載套件，可點擊準備模型",unavailable:"裝置或語言組合不支援本機翻譯"}[a];if(message){modelStatus(message);localState=a==="available"?"語言套件可用":a==="downloadable"?"待下載語言套件":a==="downloading"?"套件下載中":a==="unavailable"?"語言組合或裝置不支援":"偵測到介面";updateCompat()}
 if(a==="unavailable"&&autoEngine&&!active&&!rec&&!dictating){autoEngine=false;$("engine").value="online";noteEngine();localState="語言組合或裝置不支援";updateCompat();notice("Chrome 本機翻譯不可用，已選擇免費線上模式；須勾選同意才會傳送文字。")}
 }).catch(()=>{})}
}
function timeout(p,ms,ctl){return new Promise((resolve,reject)=>{let timer=setTimeout(()=>{ctl?.abort();reject(new Error("等待逾時"))},ms);Promise.resolve(p).then(v=>{clearTimeout(timer);resolve(v)},e=>{clearTimeout(timer);reject(e)})})}
function cancelModel(msg="已取消模型等待，可重新準備"){if(!modelJob)return;const j=modelJob;modelJob=null;j.ctl.abort();clearInterval(modelClock);$("progress").hidden=true;modelStatus(msg);log("模型等待已取消");controls()}
function prepareModel(c=config()){
 if(c.engine!=="local"||c.from===c.to||models.has(pair(c))||modelJob)return;
 if(!window.Translator){modelStatus("本機翻譯 API 不支援");return}
 const ctl=new AbortController(),job={c,ctl,started:Date.now()};modelJob=job;
 $("progress").hidden=false;$("bar").removeAttribute("value");$("waitTime").textContent="0 秒";modelStatus("正在準備 Chrome 本機模型…");controls();
 modelClock=setInterval(()=>{if(modelJob!==job)return;const elapsed=Math.floor((Date.now()-job.started)/1000);$("waitTime").textContent=elapsed+" 秒";if(elapsed>=60)cancelModel("模型準備逾時（60 秒）；請檢查網路／語言套件後重試。原文仍可記錄。")},1000);
 // create() is called synchronously in the click handler, preserving user activation.
 const options={sourceLanguage:langs[c.from],targetLanguage:langs[c.to],signal:ctl.signal,monitor(m){m.addEventListener("downloadprogress",e=>{if(modelJob!==job)return;const ratio=e.total>0?e.loaded/e.total:e.loaded;if(Number.isFinite(ratio))$("bar").value=Math.max(0,Math.min(100,ratio*100));modelStatus("下載翻譯模型 "+Math.round($("bar").value)+"%")})}};
 let request;try{request=window.Translator.create(options)}catch(e){request=Promise.reject(e)}
 Promise.resolve(request).then(model=>{if(modelJob!==job){try{model.destroy()}catch{}return}models.set(pair(c),model);localState="本機模型已就緒";updateCompat();modelStatus("本機模型已就緒");log("本機模型準備完成");queuePending(c)}).catch(e=>{if(modelJob!==job)return;localState="模型啟動失敗，可重試";updateCompat();modelStatus("本機模型無法啟動："+(e.name||"Error")+"，可重試");log("模型錯誤 "+(e.name||"Error"));notice("模型未就緒。仍可先聆聽並保存原文；請檢查 Chrome 語言套件或改用其他模式。")}).finally(()=>{if(modelJob!==job)return;modelJob=null;clearInterval(modelClock);$("progress").hidden=true;controls();pump()});
}
function cacheKey(text,c){return c.engine+"|"+pair(c)+"|"+text}
function splitBytes(text){const enc=new TextEncoder(),out=[];let buf="",n=0;for(const ch of text){const size=enc.encode(ch).length;if(n+size>450){out.push(buf);buf="";n=0}buf+=ch;n+=size}if(buf)out.push(buf);return out}
async function translate(text,c,ctl){
 if(c.from===c.to)return text;
 const k=cacheKey(text,c);if(translationCache.has(k))return translationCache.get(k);
 let result;
 if(c.engine==="local"){
  const model=models.get(pair(c));if(!model)throw new Error("模型尚未就緒");
  result=await timeout(model.translate(text,{signal:ctl.signal}),12000,ctl);
 }else if(c.engine==="online"){
  if(!$("consent").checked||blockedOnline)throw new Error("線上翻譯尚未同意或已停止");
  const parts=splitBytes(text),out=[];
  for(const part of parts){
   if(used+Array.from(part).length>5000){blockedOnline=true;modelStatus("本頁估算已達 5,000 字元，停止線上請求");throw new Error("免費額度可能用盡")}
   used+=Array.from(part).length;$("usage").textContent="本頁已送出約 "+used+" 字元（非服務官方剩餘額度）";
   const url=new URL("https://api.mymemory.translated.net/get");url.searchParams.set("q",part);url.searchParams.set("langpair",onlineLang[c.from]+"|"+onlineLang[c.to]);
   const response=await timeout(fetch(url,{signal:ctl.signal,referrerPolicy:"no-referrer",cache:"no-store"}),12000,ctl);
   if(response.status===429){blockedOnline=true;modelStatus("線上服務已限制請求");throw new Error("服務限制")}
   if(!response.ok)throw new Error("HTTP "+response.status);
   const j=await timeout(response.json(),5000,ctl);
   if(Number(j.responseStatus)!==200||!j.responseData?.translatedText){
     if(Number(j.responseStatus)===429||/quota|limit|maximum/i.test(String(j.responseDetails||""))){blockedOnline=true;modelStatus("線上服務額度或頻率受限")}
     throw new Error("線上翻譯服務未成功回傳")
   }
   const decoded=new DOMParser().parseFromString(j.responseData.translatedText,"text/html").body.textContent;
   if(/MYMEMORY WARNING|QUOTA EXCEEDED/i.test(decoded)){blockedOnline=true;modelStatus("線上翻譯額度受限");throw new Error("服務額度用盡")}
   out.push(decoded);
  }result=out.join(" ");
 }else throw new Error("僅原文模式");
 if(ctl.signal.aborted)throw new Error("翻譯已取消");
 if(typeof result!=="string"||!result.trim())throw new Error("翻譯結果空白");
 if(translationCache.size>=300)translationCache.delete(translationCache.keys().next().value);
 translationCache.set(k,result);return result;
}
function rowView(r){if(!r.node)return;const v=r.node.querySelector(".result");v.className="result";v.textContent=r.translation||({waiting:"等候翻譯引擎",queued:"等待翻譯…",working:"翻譯中…",failed:"翻譯失敗，可手動補譯",none:"僅原文模式"}[r.state]||"尚未完成翻譯");if(!r.translation)v.classList.add(r.state==="failed"?"failedText":"pendingText");if(r.provisional&&r.translation)v.textContent="[暫譯] "+r.translation}
function renderRow(r){const node=document.createElement("div");node.className="pair";const a=document.createElement("div"),b=document.createElement("div"),ts=document.createElement("small"),result=document.createElement("div");a.className="sourceCol";b.className="targetCol";a.lang=langs[r.from];b.lang=langs[r.to];ts.className="stamp";ts.textContent=new Date(r.time).toLocaleTimeString("zh-TW",{hour12:false})+(r.provisional?" · 暫定":"");result.className="result";a.append(ts,document.createTextNode(r.original));b.append(result);node.append(a,b);$("rows").append(node);r.node=node;rowView(r)}
function addRecord(text,c,provisional=false,start=lastFinalAt||Date.now(),end=Date.now(),preview=null){
 if(!text.trim())return;
 const r={...c,time:Date.now(),start:Math.min(start,end),end,original:text.trim(),translation:"",provisional,state:"waiting",node:null};
 if(c.from===c.to){r.translation=r.original;r.state="done"}else if(c.engine==="none")r.state="none";else if(preview&&preview.text===r.original&&eq(preview.c,c)){r.translation=preview.result;r.state="done"}else if(speakReady(c)&&eq(c,config()))r.state="queued";
 records.push(r);renderRow(r);dirty();scroll();pump()
}
function queuePending(c){if(!speakReady(c)||c.engine==="none")return;for(const r of records){if(pair(c)!==pair(r)||r.translation||r.state==="working")continue;r.engine=c.engine;r.state="queued";rowView(r)}controls();pump()}
function resetDraft(){clearTimeout(draftTimer);draftTimer=null;draftEpoch++;draft=null;draftSent="";lastPreview=null;$("draftRow").hidden=true;$("draftSource").textContent="";$("draftTarget").textContent="";updateCounts()}
function setDraft(text,c){
 text=text.trim();if(!text){if(draft)resetDraft();return}
 if(draft&&draft.text===text&&eq(draft.c,c))return;
 const prior=draft;
 draft={text,c,start:prior?.start||lastFinalAt||Date.now(),time:Date.now()};$("draftRow").hidden=false;$("draftSource").textContent=text;
 if(c.from===c.to)$("draftTarget").textContent=text;else if(c.engine==="none")$("draftTarget").textContent="僅原文模式";else if(!speakReady(c))$("draftTarget").textContent="等待翻譯引擎…";else if(!lastPreview)$("draftTarget").textContent="即時翻譯中…";
 dirty();scroll();pump()
}
function preserveDraft(){if(draft){let d=draft,p=lastPreview;resetDraft();addRecord(d.text,d.c,true,d.start,d.time,p)}}
function schedulePump(ms){clearTimeout(draftTimer);draftTimer=setTimeout(()=>{draftTimer=null;pump()},Math.max(0,ms))}
function pump(){
 if(busy)return;const c=config();if(!speakReady(c)||c.engine==="none"){controls();return}
 const final=records.find(r=>r.state==="queued"&&eq(r,c));
 const interval=c.engine==="online"?1500:300, elapsed=Date.now()-lastDraftSent;
 const draftEligible=draft&&eq(draft.c,c)&&draft.text!==draftSent;
 const draftDue=draftEligible&&elapsed>=interval;
 let task;if(draftDue&&(!final||turn%2===0)){const d=draft;draftSent=d.text;lastDraftSent=Date.now();task={type:"draft",text:d.text,c:d.c,epoch:draftEpoch}}else if(final){final.state="working";rowView(final);task={type:"final",text:final.original,c:{from:final.from,to:final.to,engine:final.engine},record:final}}else if(draftEligible){schedulePump(interval-elapsed);return}else return;
 turn++;busy=true;const ctl=new AbortController();inFlight=ctl;
 translate(task.text,task.c,ctl).then(result=>{
   if(task.type==="final"){if(!records.includes(task.record))return;task.record.translation=result;task.record.state="done";rowView(task.record);dirty()}
   else if(task.epoch===draftEpoch&&draft&&eq(draft.c,task.c)){lastPreview={text:task.text,result,c:task.c};$("draftTarget").textContent=result;dirty()}
 }).catch(e=>{
   if(task.type==="final"&&records.includes(task.record)){task.record.state="failed";rowView(task.record);dirty()}
   else if(task.epoch===draftEpoch&&draft&&!lastPreview)$("draftTarget").textContent="暫譯未完成，可繼續聆聽";
   if(!ctl.signal.aborted)log("翻譯未完成 "+(e.name||"Error"));
 }).finally(()=>{busy=false;inFlight=null;controls();scroll();pump()});
}
async function checkMic(){try{const p=await navigator.permissions.query({name:"microphone"});micState=p.state;p.onchange=()=>{micState=p.state;if(active&&p.state==="denied")stopListening("麥克風權限被拒絕")}}catch{micState="unknown"}}
async function requestWake(){try{if(active&&navigator.wakeLock&&!document.hidden&&!wake){const lock=await navigator.wakeLock.request("screen");if(!active){await lock.release();return}wake=lock;lock.addEventListener("release",()=>{if(wake===lock)wake=null})}}catch{}}
function releaseWake(){if(wake){wake.release().catch(()=>{});wake=null}}
function stopListening(message="已停止",fatal=false){active=false;clearTimeout(restartTimer);restartTimer=null;clearInterval(watchdog);releaseWake();status(message);if(rec){const r=rec;allowFinalUntilEnd=!fatal;try{fatal?r.abort():r.stop()}catch{}setTimeout(()=>{if(rec===r&&!active){preserveDraft();rec=null;allowFinalUntilEnd=false;controls()}},1800)}else preserveDraft();controls()}
function scheduleRestart(reason,delay){
 if(!active)return;
 if(device.appleMobile&&!speechVerified){speechState="未收到語音文字";updateCompat();stopListening("已暫停自動重連");notice("iPhone／iPad 的 Chrome 尚未驗證連續辨識。請確認麥克風權限後手動重試，或使用備用鍵盤聽寫。");return}
 if(!$("reconnect").checked){stopListening("已中斷，請手動重新開始");return}
 if(micState==="denied"||micState==="prompt"||quickFailures>=3){stopListening("已暫停自動重連");notice("瀏覽器可能需要重新授權麥克風，或連續啟動失敗。請設定網站權限後手動開始。");return}
 status("辨識中斷，準備重連","wait");log("排定重連："+reason);
 restartTimer=setTimeout(()=>{restartTimer=null;if(active){reconnects++;beginRecognition()}},delay)
}
function beginRecognition(){
 if(!active||rec)return;
 let r;try{r=new SR()}catch(e){speechState="辨識介面無法啟動";updateCompat();stopListening("無法啟動語音辨識");notice("此裝置的 Chrome 可能不支援網頁語音辨識，請使用備用鍵盤聽寫。");return}rec=r;const c=current;const processed=new Set();allowFinalUntilEnd=false;runStarted=Date.now();lastEvent=runStarted;speechSince=0;let hadResult=false,hadStart=false,ended=false,errorCode="";
 r.lang=c.from;r.continuous=true;r.interimResults=true;r.maxAlternatives=1;
 r.onstart=()=>{if(r!==rec)return;hadStart=true;lastEvent=Date.now();speechState=speechVerified?"已收到語音文字":"已啟動，等待語音文字";updateCompat();status("聆聽中","live");log("語音辨識已啟動");controls()};
 r.onaudiostart=()=>{if(r===rec)lastEvent=Date.now()};
 r.onspeechstart=()=>{if(r===rec){speechSince=Date.now();lastEvent=Date.now()}};
 r.onspeechend=()=>{if(r===rec){speechSince=0;lastEvent=Date.now()}};
 r.onresult=e=>{
  if(r!==rec||(!active&&!allowFinalUntilEnd))return;hadResult=true;if(Array.from(e.results).some(x=>x[0]?.transcript?.trim())){speechVerified=true;speechState="已收到語音文字";updateCompat()}quickFailures=0;lastEvent=Date.now();if(speechSince)speechSince=lastEvent;
  let interim="",finalized=false;const before=draft;const preview=lastPreview;
  // All interim results are reconstructed; processed final indices are stored to avoid duplicates.
  for(let i=0;i<e.results.length;i++){const result=e.results[i],text=result[0]?.transcript?.trim()||"";if(result.isFinal){if(processed.has(i))continue;processed.add(i);if(!text)continue;
     if(!finalized){resetDraft();finalized=true}
     const end=Date.now();addRecord(text,c,false,before?.start||lastFinalAt||end,end,preview);lastFinalAt=end;
   }else if(text)interim+=(interim?" ":"")+text;
  }
  if(interim)setDraft(interim,c);else if(draft)resetDraft();controls();scroll();
 };
 r.onerror=e=>{if(r!==rec)return;errorCode=e.error||"unknown";speechState="辨識錯誤："+errorCode;updateCompat();log("語音辨識錯誤 "+errorCode);
  if(["not-allowed","service-not-allowed","audio-capture","language-not-supported","bad-grammar"].includes(errorCode)){stopListening("無法聆聽："+errorCode,true);notice("請確認 Chrome 網站麥克風權限、系統語音辨識語言及裝置是否支援；仍無法聆聽時可使用備用鍵盤聽寫。")}
  else if(active){status("辨識中斷："+errorCode,"wait")}
 };
 function end(){if(ended||rec!==r)return;ended=true;rec=null;allowFinalUntilEnd=false;preserveDraft();speechSince=0;const length=Date.now()-runStarted;if(!active){controls();return}
  if(!hadResult&&(!hadStart||length<4000||errorCode&&errorCode!=="no-speech"))quickFailures++;else quickFailures=0;
  scheduleRestart(errorCode||"工作階段結束",Math.min(15000,1000*Math.pow(2,quickFailures)));controls()
 }
 r.onend=end;
 try{r.start()}catch(e){errorCode=e.name||"啟動失敗";log("辨識啟動失敗 "+errorCode);end()}
}
function forceRestart(reason){if(!active||!rec)return;const r=rec;log("看門狗："+reason);status("辨識可能卡住，正在恢復","wait");preserveDraft();rec=null;try{r.abort()}catch{}quickFailures++;scheduleRestart(reason,Math.min(15000,1000*Math.pow(2,quickFailures)));controls()}
function startListening(){
 if(active||rec||dictating||!SR)return;if(location.protocol==="file:"||!isSecureContext){notice("請改用 HTTPS 或 localhost 開啟，此處無法可靠管理麥克風權限。");return}
 if(micState==="denied"){notice("網站麥克風權限為拒絕，請先到瀏覽器網站設定允許。");return}
 current=config();if(current.engine==="online"&&!$("consent").checked)notice("未同意線上翻譯，先記錄原文。停止後可切換設定並補譯。");else notice("");
 active=true;speechVerified=false;speechState="啟動中";updateCompat();reconnects=0;quickFailures=0;lastFinalAt=Date.now();status("正在啟動麥克風","wait");controls();
 if(current.engine==="local")prepareModel(current);
 beginRecognition();if(!active)return;requestWake();checkMic();
 watchdog=setInterval(()=>{if(!active||!rec||document.hidden)return;const now=Date.now();if(!$("reconnect").checked)return;if(now-runStarted>15000&&lastEvent===runStarted)forceRestart("啟動逾時");else if(speechSince&&now-speechSince>25000)forceRestart("已偵測發言但長時間沒有文字");else if(device.appleMobile&&!speechVerified&&now-runStarted>45000)forceRestart("45 秒未取得語音文字");},5000)
}
function beginDictation(){
 if(active||rec||dictating)return;
 dictating=true;current=config();lastFinalAt=Date.now();$("dictationPanel").hidden=false;$("dictationToggle").textContent="結束備用輸入";$("dictationText").value="";$("dictationText").lang=langs[current.from];
 status("備用輸入中","wait");if(current.engine==="local")prepareModel(current);else if(current.engine==="online"&&!$("consent").checked)notice("尚未同意線上翻譯，先記錄原文；結束備用輸入後可勾選同意再補譯。");else notice("");
 controls();$("dictationText").focus?.();
}
function confirmDictation(){
 if(!dictating)return;const text=$("dictationText").value.trim();if(!text)return;
 const before=draft,preview=lastPreview,end=Date.now();resetDraft();$("dictationText").value="";addRecord(text,current,false,before?.start||lastFinalAt||end,end,preview);lastFinalAt=end;controls();$("dictationText").focus?.();
}
function endDictation(){
 if(!dictating)return;
 // Keep unconfirmed text in the transcript as a provisional segment.
 const text=$("dictationText").value.trim();if(text){if(!draft||draft.text!==text)setDraft(text,current);preserveDraft()}
 dictating=false;$("dictationText").value="";$("dictationPanel").hidden=true;$("dictationToggle").textContent="備用：鍵盤聽寫";status("備用輸入已結束");controls();
}
$("dictationToggle").onclick=()=>dictating?endDictation():beginDictation();
$("dictationText").oninput=()=>{if(!dictating)return;setDraft($("dictationText").value,current);controls()};
$("commitDictation").onclick=confirmDictation;$("closeDictation").onclick=endDictation;
$("start").onclick=startListening;$("stop").onclick=()=>stopListening();$("prepare").onclick=()=>prepareModel();$("cancelPrepare").onclick=()=>cancelModel();
$("test").onclick=async()=>{const c=config();const sample={"vi-VN":"Xin chào, hôm nay chúng ta sẽ học về kỹ năng giao tiếp.","zh-TW":"你好，今天我們要學習溝通技巧。","en-US":"Hello, today we will learn about communication skills.","ja-JP":"こんにちは。今日はコミュニケーションについて学びます。"}[c.from];if(busy){notice("正在即時翻譯，請稍後再測試。");return}busy=true;$("test").disabled=true;$("testResult").hidden=false;$("testResult").textContent="測試翻譯中…";try{const res=await translate(sample,c,new AbortController());$("testResult").textContent=sample+" → "+res}catch(e){$("testResult").textContent="測試失敗："+e.message}finally{busy=false;controls();pump()}};
function changed(){for(const r of records){if(r.state==="queued"&&!eq(r,config())){r.state="waiting";rowView(r)}}if(modelJob)cancelModel();if(inFlight)inFlight.abort();$("testResult").hidden=true;noteEngine()}
for(const id of ["source","target"])$(id).onchange=changed;$("engine").onchange=()=>{autoEngine=false;changed()};
$("consent").onchange=()=>{noteEngine();if($("consent").checked)queuePending(config())};
$("swap").onclick=()=>{const a=$("source").value;$("source").value=$("target").value;$("target").value=a;changed()};
$("retryAll").onclick=()=>queuePending(config());
$("clear").onclick=()=>{if(active||rec||dictating||!confirm("確定清除全部文稿？此操作無法復原。"))return;records=[];resetDraft();$("rows").replaceChildren();translationCache.clear();inFlight?.abort();dirty();exportedRevision=revision;controls()};
document.querySelectorAll("[data-mode]").forEach(b=>{if(b.tagName!=="BUTTON")return;b.onclick=()=>{$("transcript").dataset.mode=b.dataset.mode;document.querySelectorAll("button[data-mode]").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));scroll()}});
$("smaller").onclick=()=>{font=Math.max(14,font-2);document.documentElement.style.setProperty("--size",font+"px")};$("larger").onclick=()=>{font=Math.min(48,font+2);document.documentElement.style.setProperty("--size",font+"px")};
$("theme").onclick=()=>{const d=document.documentElement,dark=d.dataset.theme!=="dark";d.dataset.theme=dark?"dark":"light";$("theme").textContent=dark?"◑ 淺色":"◐ 深色"};
$("focus").onclick=()=>{const on=document.body.classList.toggle("focus-mode");$("focus").textContent=on?"離開專注模式":"專注模式"};
$("autoscroll").onchange=scroll;
function exportSnapshot(){const snapshot=records.map(({node,...r})=>({...r}));if($("includeDraft").checked&&draft){snapshot.push({...draft.c,original:draft.text,translation:draft.c.from===draft.c.to?draft.text:lastPreview?.result||"",time:draft.time,start:draft.start,end:Date.now(),provisional:true})}return snapshot}
function makeExport(){const rows=exportSnapshot();if(!rows.length){notice("沒有符合匯出條件的文稿。");return null}const name=($("filename").value.trim()||"LiveInterpreter").replace(/[\\/:*?"<>|\x00-\x1f]/g,"_");const format=$("format").value;return {blob:TranscriptExport.make(rows,{name,format,mode:$("exportContent").value,timestamps:$("timestamps").checked}),filename:name+"."+format,rev:revision,complete:$("includeDraft").checked||!draft}}
$("export").onclick=()=>{const d=new Date(),pad=x=>String(x).padStart(2,"0");$("filename").value="LiveInterpreter_"+d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+"_"+pad(d.getHours())+pad(d.getMinutes());$("exportDialog").showModal()};
$("closeExport").onclick=()=>$("exportDialog").close();
function downloaded(data){if(data.complete)exportedRevision=data.rev;$("exportDialog").close();updateCounts()}
$("exportForm").onsubmit=e=>{e.preventDefault();const data=makeExport();if(!data)return;const url=URL.createObjectURL(data.blob),a=document.createElement("a");a.href=url;a.download=data.filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);downloaded(data);notice("已發出下載請求，請至下載項目或「檔案」確認。")};
$("shareExport").onclick=async()=>{const data=makeExport();if(!data)return;try{const file=new File([data.blob],data.filename,{type:data.blob.type});if(!navigator.share||!navigator.canShare?.({files:[file]})){notice("此瀏覽器不支援檔案分享，請改用下載檔案。");return}await navigator.share({files:[file],title:data.filename});downloaded(data);notice("已完成系統分享流程，請確認檔案儲存位置。")}catch(e){if(e.name!=="AbortError")notice("分享未完成，請改用下載檔案。")}};
window.addEventListener("beforeunload",e=>{if((records.length||draft)&&exportedRevision!==revision){e.preventDefault();e.returnValue=""}});
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&active){requestWake();checkMic();if(!rec&&!restartTimer)scheduleRestart("重新回到前景",1000)}});
$("diag").onclick=async()=>{const text=$("capabilities").textContent+"\n"+logs.join("\n");try{await navigator.clipboard.writeText(text);notice("已複製診斷資訊（無逐字稿）。")}catch{notice("無法複製；可展開並手動選取診斷資訊。")}};
if(!window.Translator){$("engine").value="online";autoEngine=false;}
updateCompat();
if(!SR)notice("本裝置的瀏覽器未提供網頁語音辨識，請使用最新版 Chrome 或本頁備用鍵盤聽寫。");else if(location.protocol==="file:")notice("直接開啟 HTML 容易反覆詢問麥克風權限，請使用 HTTPS 或 localhost。");
checkMic();noteEngine();log("網頁已載入");
if("serviceWorker" in navigator&&location.protocol==="https:")navigator.serviceWorker.register("./sw.js").catch(()=>{});


// Live Share only exposes text actually rendered by the host, never microphone data or diagnostics.
window.LiveShareSource={
 snapshot(){
  const total=records.length,base=Math.max(0,total-1000),container=$("transcript");
  const rows=records.slice(base).map((r,i)=>({index:base+i+1,original:r.original,translation:r.node?.querySelector(".result")?.textContent||r.translation||"",time:new Date(r.time).toLocaleTimeString("zh-TW",{hour12:false}),provisional:!!r.provisional}));
  let first=null,last=null,draftVisible=false;
  try{
   const viewport=container.getBoundingClientRect(),head=container.querySelector(".columns").getBoundingClientRect(),bottom=Math.min(window.innerHeight||viewport.bottom,viewport.bottom),top=Math.min(bottom,Math.max(0,viewport.top,head.bottom));
   // Binary-search the first visible row, then walk only the visible range.
   let lo=0,hi=total;while(lo<hi){const m=(lo+hi)>>>1;const rect=records[m].node.getBoundingClientRect();if(rect.bottom<=top)lo=m+1;else hi=m}
   for(let i=lo;i<total&&top<bottom;i++){const rect=records[i].node.getBoundingClientRect();if(rect.top>=bottom)break;if(rect.bottom>top){if(first===null)first=i+1;last=i+1}}
   if(draft&&!$("draftRow").hidden){const d=$("draftRow").getBoundingClientRect();draftVisible=top<bottom&&d.bottom>top&&d.top<bottom}
  }catch{}
  return {rows,base:base+1,total,meta:{sourceHeader:$("sourceHeader").textContent,targetHeader:$("targetHeader").textContent,view:container.dataset.mode||"both",status:$("status").textContent,first,last,draftVisible,draft:draft&&!$("draftRow").hidden?{original:$("draftSource").textContent,translation:$("draftTarget").textContent}:null}};
 }
};
