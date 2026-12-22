"use strict";
(() => {
 const VERSION=1,LABEL="live-share-v1",LIMIT=4_000_000,CHUNK=2500,MAX_CODE=400_000, enc=new TextEncoder(),dec=new TextDecoder("utf-8",{fatal:true});
 function token(){const bytes=crypto.getRandomValues(new Uint8Array(16));return Array.from(bytes,x=>x.toString(16).padStart(2,"0")).join("")}
 function stringifyCode(type,id,sdp){if(!["offer","answer"].includes(type)||!/^[0-9a-f]{32}$/.test(id)||typeof sdp!=="string"||sdp.length>200000)throw Error("配對資訊無效");const bytes=enc.encode(JSON.stringify({v:VERSION,type,id,sdp}));let binary="";for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return "LS1."+btoa(binary).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"")}
 function parseCode(value,type){const s=String(value||"").trim().replace(/\s+/g,"");if(s.length>MAX_CODE||!/^LS1\.[A-Za-z0-9_-]+$/.test(s))throw Error("配對碼格式錯誤，請完整複製 LS1. 開頭的文字");let j;try{const b=s.slice(4).replaceAll("-","+").replaceAll("_","/");j=JSON.parse(dec.decode(Uint8Array.from(atob(b+"=".repeat((4-b.length%4)%4)),c=>c.charCodeAt(0))));}catch{throw Error("配對碼無法解讀，請重新複製")}if(j.v!==VERSION||j.type!==type||!/^[0-9a-f]{32}$/.test(j.id)||typeof j.sdp!=="string"||j.sdp.length>200000||!j.sdp.startsWith("v=0")||/(?:^|\n)m=(?:audio|video)\s/i.test(j.sdp))throw Error("配對碼不符合目前版本或方向");return j}
 function peer(){if(!window.isSecureContext||typeof RTCPeerConnection!=="function")throw Error("需使用支援 WebRTC 的 Chrome HTTPS 網頁");return new RTCPeerConnection({iceServers:[]})}
 async function gather(pc){if(pc.iceGatheringState!=="complete")await new Promise((resolve,reject)=>{let timer;function finish(){clearTimeout(timer);pc.removeEventListener("icegatheringstatechange",check);resolve()}function check(){if(pc.iceGatheringState==="complete"||pc.signalingState==="closed")finish()}pc.addEventListener("icegatheringstatechange",check);timer=setTimeout(finish,8000);check()});if(pc.signalingState==="closed")throw Error("配對已取消");const sdp=pc.localDescription?.sdp;if(!sdp||!/(?:^|\n)a=candidate:/.test(sdp))throw Error("未取得可用的區域網路連線資訊；請確認同一 Wi-Fi、瀏覽器及網路政策");return sdp}
 function closePeer(pc,channel){try{channel?.close()}catch{}try{pc?.close()}catch{}}
 function redact(snapshot,scope){const targetOnly=scope==="target";const rows=snapshot.rows.map(r=>({index:r.index,original:targetOnly?"":r.original,translation:r.translation,time:r.time,provisional:!!r.provisional}));const meta={...snapshot.meta,sourceHeader:targetOnly?"":snapshot.meta.sourceHeader,scope,hostView:snapshot.meta.view,view:targetOnly?"target":snapshot.meta.view,draft:snapshot.meta.draft?{original:targetOnly?"":snapshot.meta.draft.original,translation:snapshot.meta.draft.translation}:null};return {rows,base:snapshot.base,total:snapshot.total,meta}}
 function delta(snapshot,scope,previous){const chosen=redact(snapshot,scope),keys=new Map(),changes=[];for(const row of chosen.rows){const key=JSON.stringify(row);keys.set(row.index,key);if(previous?.keys?.get(row.index)!==key)changes.push(row)}
 const metaKey=JSON.stringify({base:chosen.base,total:chosen.total,meta:chosen.meta});if(previous&&previous.metaKey===metaKey&&!changes.length)return null;return {message:{v:VERSION,base:chosen.base,total:chosen.total,meta:chosen.meta,rows:changes},next:{keys,metaKey}}}
 function frames(message,seq){const payload=JSON.stringify(message);if(payload.length>LIMIT)throw Error("字幕同步封包太大，請先匯出並清除過長文稿後重新配對");const pieces=[];let start=0;while(start<payload.length){let end=Math.min(start+CHUNK,payload.length);const n=payload.charCodeAt(end-1);if(end<payload.length&&n>=0xd800&&n<=0xdbff)end--;pieces.push(payload.slice(start,end));start=end}
 return pieces.map((data,i)=>JSON.stringify({v:VERSION,seq,i,n:pieces.length,data}))
 }
 function assembler(onMessage,onError){
  let pending=null,last=0;
  return function receive(raw){try{
   if(typeof raw!=="string"||raw.length>17000)throw Error("不支援的同步訊息");
   const p=JSON.parse(raw);
   if(p.v!==VERSION||!Number.isSafeInteger(p.seq)||p.seq<1||!Number.isInteger(p.i)||!Number.isInteger(p.n)||p.n<1||p.n>1700||p.i<0||p.i>=p.n||typeof p.data!=="string"||p.data.length>CHUNK)throw Error("同步封包格式錯誤");
   if(p.seq<=last)return;
   if(!pending||pending.seq!==p.seq){if(p.i!==0)throw Error("同步封包不完整");pending={seq:p.seq,n:p.n,parts:[],size:0}}
   if(p.n!==pending.n||p.i!==pending.parts.length)throw Error("同步封包順序錯誤");pending.parts.push(p.data);pending.size+=p.data.length;if(pending.size>LIMIT)throw Error("同步資料過大");
   if(pending.parts.length===pending.n){const msg=JSON.parse(pending.parts.join(""));last=pending.seq;pending=null;if(msg.v!==VERSION)throw Error("同步版本不符");onMessage(msg)}
  }catch(e){pending=null;onError(e)}}
 }
 function validateDelta(msg){
  if(!msg||msg.v!==VERSION||!Number.isSafeInteger(msg.total)||msg.total<0||!Number.isSafeInteger(msg.base)||msg.base!==Math.max(1,msg.total-999)||!Array.isArray(msg.rows)||msg.rows.length>1000||!msg.meta||!["both","target"].includes(msg.meta.scope)||!["both","target","source"].includes(msg.meta.view)||!["both","target","source"].includes(msg.meta.hostView))throw Error("字幕資料格式錯誤");
  const str=(x,n=2_000_000)=>typeof x==="string"&&x.length<=n;
  if(!str(msg.meta.status,300)||!str(msg.meta.sourceHeader,300)||!str(msg.meta.targetHeader,300)||!["first","last"].every(k=>msg.meta[k]===null||Number.isSafeInteger(msg.meta[k])&&msg.meta[k]>=1&&msg.meta[k]<=msg.total)||typeof msg.meta.draftVisible!=="boolean")throw Error("主持端畫面資訊錯誤");
  if(msg.meta.draft!==null&&(!str(msg.meta.draft.original)||!str(msg.meta.draft.translation)))throw Error("暫譯資料錯誤");
  const seen=new Set();
  for(const r of msg.rows){if(!r||!Number.isSafeInteger(r.index)||r.index<msg.base||r.index>msg.total||seen.has(r.index)||!str(r.original)||!str(r.translation)||!str(r.time,100)||typeof r.provisional!=="boolean")throw Error("句段資料錯誤");seen.add(r.index)}
  if(msg.meta.scope==="target"&&(msg.meta.sourceHeader!==""||msg.meta.draft?.original||msg.rows.some(r=>r.original!=="")))throw Error("僅翻譯模式不應包含原文");
  return msg
 }
 async function copy(textarea){const value=textarea.value;if(!value)throw Error("尚無可複製文字");try{await navigator.clipboard.writeText(value);return true}catch{textarea.focus();textarea.select();return false}}
 window.LiveShareWire={VERSION,LABEL,token,stringifyCode,parseCode,peer,gather,closePeer,redact,delta,frames,assembler,validateDelta,copy}
})();
