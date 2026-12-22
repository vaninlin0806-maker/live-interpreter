"use strict";
(() => {
 const W=window.LiveShareWire,$=id=>document.getElementById(id),rows=new Map();
 let pc=null,channel=null,generation=0,deadline=null,waiting=false,meta=null,font=22,lastTotal=0;
 const online=()=>channel?.readyState==="open"&&pc?.connectionState!=="disconnected";
 function status(text,kind=""){$("viewerStatus").textContent=text;$("viewerDot").className="dot "+kind}
 function controls(){const busy=!!pc||waiting;$("viewerAccept").disabled=busy||!window.isSecureContext||typeof RTCPeerConnection!=="function";$("viewerOffer").disabled=busy;$("viewerDisconnect").disabled=!busy&&!rows.size&&!meta;const following=$("viewerFollow").checked;$("viewerMode").disabled=following||meta?.scope==="target"}
 function clearText(){rows.clear();meta=null;lastTotal=0;$("viewerRows").replaceChildren();$("viewerDraft").hidden=true;$("viewerDraftSource").textContent="";$("viewerDraftTarget").textContent="";$("viewerEmpty").hidden=false;$("hostView").textContent="尚未收到主持端畫面";$("viewerScope").textContent="";$("viewerSourceHeader").textContent="原文";$("viewerTargetHeader").textContent="翻譯";$("viewerLast").textContent="尚未同步字幕"}
 function disconnect(text="已離開共享",keep=false){
  generation++;waiting=false;clearTimeout(deadline);const oldPC=pc,oldChannel=channel;pc=null;channel=null;W.closePeer(oldPC,oldChannel);$("viewerMain").classList.remove("joined");$("viewerOffer").value="";$("viewerAnswer").value="";$("viewerAnswerBox").hidden=true;
  if(!keep)clearText();status(text,keep?"wait":"");if(keep)$("viewerLast").textContent="已停止接收新字幕；可重新配對或離開清除畫面。";controls()
 }
 function rowNode(r){
  const pair=document.createElement("div");pair.className="pair";const source=document.createElement("div"),target=document.createElement("div"),stamp=document.createElement("small"),body=document.createElement("div");source.className="sourceCol";target.className="targetCol viewer-row-target";stamp.className="stamp";body.className="viewer-row-source";source.append(stamp,body);pair.append(source,target);return {node:pair,stamp,body,target}
 }
 function updateRow(view,row){view.stamp.textContent="第 "+row.index+" 段 · "+row.time+(row.provisional?" · 暫定":"");view.body.textContent=row.original;view.target.textContent=row.translation;view.node.classList.toggle("draft",row.provisional)}
 function mode(){
  if(!meta)return;
  const follows=$("viewerFollow").checked,selected=meta.scope==="target"?"target":follows?meta.view:$("viewerMode").value;
  $("viewerTranscript").dataset.mode=selected;controls()
 }
 function follow(){
  if(!$("viewerFollow").checked||!meta)return;
  const box=$("viewerTranscript");if(meta.first&&rows.has(meta.first)){
   try{const node=rows.get(meta.first).node,columns=box.querySelector(".columns"),top=box.getBoundingClientRect().top+(columns?.getBoundingClientRect().height||0);box.scrollTop+=node.getBoundingClientRect().top-top}catch{}
  }else if(meta.draftVisible||lastTotal===0)box.scrollTop=box.scrollHeight;
  else if(meta.first&&meta.first<Math.max(1,lastTotal-999))box.scrollTop=0;
 }
 function apply(message){
  const d=W.validateDelta(message);
  // Ordered reliable channel only applies fully assembled, versioned deltas.
  lastTotal=d.total;meta=d.meta;
  for(const [index,view] of [...rows])if(index<d.base||index>d.total){view.node.remove();rows.delete(index)}
  for(const r of d.rows.slice().sort((a,b)=>a.index-b.index)){
   let view=rows.get(r.index);if(!view){view=rowNode(r);rows.set(r.index,view);const higher=[...rows.entries()].filter(([index])=>index>r.index).sort((a,b)=>a[0]-b[0])[0];if(higher)$("viewerRows").insertBefore(view.node,higher[1].node);else $("viewerRows").append(view.node)}
   updateRow(view,r)
  }
  // A missing row indicates a malformed or incomplete update, not silently omitted content.
  if(rows.size!==Math.max(0,d.total-d.base+1))throw Error("字幕段落不完整，請重新配對");
  $("viewerSourceHeader").textContent=meta.sourceHeader||"原文";$("viewerTargetHeader").textContent=meta.targetHeader||"翻譯";
  $("viewerDraft").hidden=!meta.draft;$("viewerDraftSource").textContent=meta.draft?.original||"";$("viewerDraftTarget").textContent=meta.draft?.translation||"";
  $("viewerEmpty").hidden=!!(rows.size||meta.draft);
  for(const [index,view] of rows)view.node.classList.toggle("host-visible",meta.first!==null&&index>=meta.first&&index<=meta.last);
  $("viewerDraft").classList.toggle("host-visible",!!meta.draftVisible);
  const visible=meta.first!==null?"第 "+meta.first+"–"+meta.last+" 段"+(meta.first<d.base?"（部分早於共享範圍）":""):"目前無可見正式句段";
  $("hostView").textContent="主持端："+meta.status+" · "+({both:"雙語",target:"僅翻譯",source:"僅原文"}[meta.hostView]||"")+" · "+visible+(meta.draftVisible?" · 即時暫譯可見":"");
  $("viewerScope").textContent=(meta.scope==="target"?"僅翻譯":"原文＋翻譯")+" · "+(d.total>1000?"最近 1,000 段":"共 "+d.total+" 段");
  $("viewerLast").textContent="上次同步 "+new Date().toLocaleTimeString("zh-TW",{hour12:false});
  if(online())status("已連線 · 接收主持端字幕","live");
  mode();follow()
 }
 function attach(dc,owner,g){
  if(g!==generation||pc!==owner){W.closePeer(null,dc);return}
  if(dc.label!==W.LABEL||channel){W.closePeer(null,dc);return}
  channel=dc;
  const receive=W.assembler(apply,e=>{if(g===generation)disconnect("同步失敗："+e.message,true)});
  dc.onopen=()=>{if(g!==generation)return;clearTimeout(deadline);waiting=false;$("viewerMain").classList.add("joined");status("已連線 · 等待主持端字幕","live");controls()};
  dc.onmessage=e=>{if(g===generation)receive(e.data)};
  dc.onclose=()=>{if(g===generation)disconnect("主持端已停止共享或連線中斷",true)};
  dc.onerror=()=>{if(g===generation)disconnect("字幕連線錯誤，請重新配對",true)};
 }
 async function accept(){
  if(pc||waiting)return;
  let offer;try{offer=W.parseCode($("viewerOffer").value,"offer")}catch(e){status(e.message,"wait");return}
  clearText();let owner;const g=++generation;waiting=true;controls();status("正在產生回覆碼…","wait");
  try{owner=W.peer();pc=owner;owner.ondatachannel=e=>attach(e.channel,owner,g);owner.onconnectionstatechange=()=>{if(g!==generation)return;const state=owner.connectionState;if(state==="failed"||state==="closed")disconnect("無法建立連線，請確認 Wi-Fi 後重新配對",true);else if(state==="disconnected")status("連線暫時中斷 · 尚未接收新字幕","wait");else if(state==="connected"&&online())status("已連線 · 接收主持端字幕","live")};
   await owner.setRemoteDescription({type:"offer",sdp:offer.sdp});await owner.setLocalDescription(await owner.createAnswer());const sdp=await W.gather(owner);if(g!==generation)return;
   $("viewerAnswer").value=W.stringifyCode("answer",offer.id,sdp);$("viewerAnswerBox").hidden=false;waiting=false;status("已產生回覆碼，請傳回主持人","wait");deadline=setTimeout(()=>{if(g===generation&&channel?.readyState!=="open")disconnect("配對逾時（2 分鐘），請重新交換配對碼",true)},120000);controls()
  }catch(e){if(g===generation)disconnect("無法產生回覆碼："+e.message,false);else W.closePeer(owner)}
 }
 $("viewerAccept").onclick=accept;$("viewerCopy").onclick=async()=>{try{const ok=await W.copy($("viewerAnswer"));status(ok?"回覆碼已複製，等待主持人確認":"已選取回覆碼，請手動複製","wait")}catch(e){status(e.message,"wait")}};
 $("viewerDisconnect").onclick=()=>disconnect();$("viewerFollow").onchange=()=>{mode();follow()};$("viewerMode").onchange=mode;
 $("viewerSmaller").onclick=()=>{font=Math.max(14,font-2);document.documentElement.style.setProperty("--size",font+"px");follow()};$("viewerLarger").onclick=()=>{font=Math.min(48,font+2);document.documentElement.style.setProperty("--size",font+"px");follow()};
 $("viewerTheme").onclick=()=>{const d=document.documentElement,dark=d.dataset.theme!=="dark";d.dataset.theme=dark?"dark":"light";$("viewerTheme").textContent=dark?"◑ 淺色":"◐ 深色"};
 window.addEventListener("pagehide",()=>disconnect());
 if(!window.isSecureContext||typeof RTCPeerConnection!=="function")status("此瀏覽器未提供安全 WebRTC 連線，請改用 Chrome HTTPS 網頁","wait");
 controls()
})();
