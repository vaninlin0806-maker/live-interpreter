"use strict";
(() => {
 const W=window.LiveShareWire,$=id=>document.getElementById(id),peers=new Map(),MAX=4;
 let pending=null,ticker=null,nextViewer=1,generation=0;
 const msg=s=>{$("shareError").textContent=s};
 const countOpen=()=>[...peers.values()].filter(p=>p.channel?.readyState==="open"&&p.pc.connectionState!=="disconnected").length;
 function refresh(){
  const n=countOpen(),total=peers.size+(pending?1:0);$("shareCount").textContent=n+" 台已連線（最多 "+MAX+" 台）";$("shareStatus").textContent=n?"正在共享實際字幕":pending?"配對中":peers.size?"正在等待連線":"尚未共享";$("liveShareToggle").textContent=n?"Live Share · "+n+" 台":"Live Share";$("shareConsent").disabled=total>0;$("shareScope").disabled=total>0;
  $("createShare").disabled=!$("shareConsent").checked||total>=MAX||!!pending||!window.isSecureContext||typeof RTCPeerConnection!=="function";$("stopShare").disabled=!total;$("pendingShare").hidden=!pending;$("copyOffer").disabled=!pending?.offer;$("applyAnswer").disabled=!pending?.offer||!!pending?.applying||!$("answerCode").value.trim();
  $("sharePeers").replaceChildren();for(const p of peers.values()){
   const row=document.createElement("div");row.className="share-peer";const name=document.createElement("strong");name.textContent="觀看裝置 "+p.number;const st=document.createElement("span");const state=p.pc.connectionState;st.textContent=p.channel.readyState==="open"&&state!=="disconnected"?"已連線":state==="disconnected"?"連線暫時中斷":"等待連線";const remove=document.createElement("button");remove.type="button";remove.className="small danger";remove.textContent="中止此裝置";remove.onclick=()=>removePeer(p.id,"已中止觀看裝置 "+p.number);row.append(name,st,remove);$("sharePeers").append(row)
  }
  if(!peers.size){clearInterval(ticker);ticker=null}
 }
 function removePeer(id,reason=""){const p=peers.get(id);if(!p)return;peers.delete(id);clearTimeout(p.deadline);W.closePeer(p.pc,p.channel);if(reason)msg(reason);refresh()}
 function cancelPending(reason="已取消本次配對"){if(!pending)return;const p=pending;pending=null;generation++;W.closePeer(p.pc,p.channel);$("offerCode").value="";$("answerCode").value="";msg(reason);refresh()}
 function stopAll(){generation++;cancelPending("");for(const p of [...peers.values()])removePeer(p.id);$("shareConsent").checked=false;msg("已停止共享；觀看端連線已關閉，主持端文稿未清除。");refresh()}
 function attach(p){
  p.channel.onopen=()=>{if(peers.has(p.id)){clearTimeout(p.deadline);msg("");refresh();tick()}};
  p.channel.onmessage=()=>{}; // Read-only: viewer messages can never change the host transcript.
  p.channel.onclose=()=>{if(peers.has(p.id))removePeer(p.id,"觀看裝置 "+p.number+" 已離線")};
  p.channel.onerror=()=>{if(peers.has(p.id))removePeer(p.id,"觀看裝置 "+p.number+" 傳輸失敗，請重新配對")};
  p.pc.onconnectionstatechange=()=>{if(!peers.has(p.id))return;const s=p.pc.connectionState;if(s==="failed"||s==="closed")removePeer(p.id,"觀看裝置 "+p.number+" 連線失敗，請重新配對");else{if(s==="connected")clearTimeout(p.deadline);refresh()}}
 }
 async function create(){
  if(pending||!$("shareConsent").checked||peers.size>=MAX)return;let pc,channel;const g=++generation;
  try{pc=W.peer();channel=pc.createDataChannel(W.LABEL,{ordered:true});const p={id:W.token(),number:nextViewer++,pc,channel,scope:$("shareScope").value,offer:null,applying:false,last:null,seq:0,frames:null,at:0};pending=p;attach(p);$("offerCode").value="";$("answerCode").value="";msg("正在產生邀請碼（約 8 秒內）…");refresh();
   await pc.setLocalDescription(await pc.createOffer());const sdp=await W.gather(pc);if(g!==generation||pending!==p)return;p.offer=W.stringifyCode("offer",p.id,sdp);$("offerCode").value=p.offer;msg("請將邀請碼及觀看頁網址傳給指定的觀看者。");refresh()
  }catch(e){if(g!==generation)return;if(pending)cancelPending("產生邀請碼失敗："+e.message);else{W.closePeer(pc,channel);msg("產生邀請碼失敗："+e.message);refresh()}}
 }
 async function apply(){
  const p=pending;if(!p?.offer||p.applying||!$("shareConsent").checked)return;let answer;
  try{answer=W.parseCode($("answerCode").value,"answer");if(answer.id!==p.id)throw Error("回覆碼不屬於這次邀請，請向對方確認")}catch(e){msg(e.message);return}
  p.applying=true;refresh();
  try{await p.pc.setRemoteDescription({type:"answer",sdp:answer.sdp});if(p!==pending)return;pending=null;peers.set(p.id,p);$("offerCode").value="";$("answerCode").value="";msg("已接受回覆碼，等待連線…");p.deadline=setTimeout(()=>{if(peers.has(p.id)&&p.channel.readyState!=="open")removePeer(p.id,"觀看裝置未能連線。請確認同一 Wi-Fi、裝置隔離或防火牆，再重新配對。")},25000);
   if(!ticker)ticker=setInterval(tick,350);refresh();tick()
  }catch(e){if(p===pending){p.applying=false;msg("回覆碼無法建立連線："+e.message+"；可取消後重新配對。");refresh()}}
 }
 function flush(p){
  if(!p.frames||p.channel.readyState!=="open")return;
  // Bound buffering and briefly yield on large initial history.
  let sent=0;while(p.at<p.frames.length&&p.channel.bufferedAmount<196608&&sent++<48){p.channel.send(p.frames[p.at++])}
  if(p.at===p.frames.length){p.frames=null;p.at=0;p.last=p.next;p.next=null}
 }
 function tick(){
  if(!peers.size)return;let snap;try{snap=window.LiveShareSource.snapshot()}catch(e){msg("無法讀取本頁字幕，請重試。");return}
  for(const p of [...peers.values()]){
   if(p.channel.readyState!=="open"||p.pc.connectionState==="disconnected")continue;
   try{flush(p);if(p.frames||p.channel.bufferedAmount>=196608)continue;const delta=W.delta(snap,p.scope,p.last);if(!delta)continue;p.frames=W.frames(delta.message,++p.seq);p.at=0;p.next=delta.next;flush(p)}
   catch(e){removePeer(p.id,"字幕共享停止："+e.message)}
  }
 }
 $("liveShareToggle").onclick=()=>{const open=$("liveSharePanel").hidden;$("liveSharePanel").hidden=!open;$("liveShareToggle").setAttribute("aria-expanded",String(open));if(open)$("liveSharePanel").scrollIntoView?.({block:"nearest"})};
 $("shareConsent").onchange=refresh;$("answerCode").oninput=refresh;$("createShare").onclick=create;$("applyAnswer").onclick=apply;$("cancelShare").onclick=()=>cancelPending();$("stopShare").onclick=stopAll;
 $("copyOffer").onclick=async()=>{try{const ok=await W.copy($("offerCode"));msg(ok?"邀請碼已複製，請傳給指定觀看者。":"已選取邀請碼，請手動複製。")}catch(e){msg(e.message)}};
 $("copyViewerUrl").onclick=async()=>{const url=new URL("viewer.html",location.href).href;try{await navigator.clipboard.writeText(url);msg("觀看頁網址已複製。")}catch{msg("觀看頁網址："+url)}};
 window.addEventListener("pagehide",()=>stopAll());
 if(!window.isSecureContext||typeof RTCPeerConnection!=="function")msg("此裝置未提供安全 WebRTC 連線，請使用 Chrome HTTPS 網頁。");
 refresh()
})();
