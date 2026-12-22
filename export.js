"use strict";
(() => {
 const encoder=new TextEncoder(), enc=s=>encoder.encode(s);
 const esc=s=>String(s??"").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
 const crcTable=Array.from({length:256},(_,i)=>{for(let k=0;k<8;k++)i=i&1?0xedb88320^(i>>>1):i>>>1;return i>>>0});
 function crc(bytes){let n=0xffffffff;for(const b of bytes)n=crcTable[(n^b)&255]^(n>>>8);return(n^0xffffffff)>>>0}
 function bin(size,fn){const a=new Uint8Array(size);fn(new DataView(a.buffer));return a}
 function zip(files){
   let chunks=[],central=[],offset=0,dirSize=0;
   for(const [name,content] of Object.entries(files)){
     const n=enc(name),data=enc(content),c=crc(data);
     const local=bin(30,v=>{v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint32(14,c,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,n.length,true)});
     const dir=bin(46,v=>{v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint16(8,0x800,true);v.setUint32(16,c,true);v.setUint32(20,data.length,true);v.setUint32(24,data.length,true);v.setUint16(28,n.length,true);v.setUint32(42,offset,true)});
     chunks.push(local,n,data);central.push(dir,n);offset+=local.length+n.length+data.length;dirSize+=dir.length+n.length;
   }
   const end=bin(22,v=>{v.setUint32(0,0x06054b50,true);v.setUint16(8,central.length/2,true);v.setUint16(10,central.length/2,true);v.setUint32(12,dirSize,true);v.setUint32(16,offset,true)});
   return new Blob([...chunks,...central,end],{type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
 }
 const stamp=n=>new Date(n).toLocaleString("zh-TW",{hour12:false});
 function target(r){return r.translation?(r.provisional?"[暫譯] ":"")+r.translation:"[尚未完成翻譯]"}
 function lines(r,mode){let a=[];if(mode!=="target")a.push((r.provisional?"[暫定原文] ":"")+r.original);if(mode!=="source")a.push(target(r));return a}
 function csv(s){let v=String(s??"");if(/^[\s]*[=+@\-]|^[\t\r\n]/.test(v))v="'"+v;return '"'+v.replaceAll('"','""')+'"'}
 function srtTime(n){n=Math.max(0,Math.round(n));return [Math.floor(n/3600000),Math.floor(n/60000)%60,Math.floor(n/1000)%60].map(x=>String(x).padStart(2,"0")).join(":")+","+String(n%1000).padStart(3,"0")}
 function make(records,opt){
   const {mode="both",timestamps=true,format="txt",name="LiveInterpreter"}=opt;
   let blob;
   if(format==="csv"){
     const header=[...(timestamps?["時間"]:[]),...(mode!=="target"?["原文","來源語言"]:[]),...(mode!=="source"?["翻譯","目標語言"]:[]),"狀態"];
     const body=records.map(r=>[...(timestamps?[stamp(r.time)]:[]),...(mode!=="target"?[r.original,r.from]:[]),...(mode!=="source"?[target(r),r.to]:[]),r.provisional?"暫定":r.translation?"完成":"未翻譯"]);
     blob=new Blob(["\ufeff"+[header,...body].map(row=>row.map(csv).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
   }else if(format==="srt"){
     let prev=0;const start=records[0]?.start??0;const list=records.map((r,i)=>{let a=Math.max(prev,r.start-start),b=Math.max(a+100,r.end-start);prev=b;return (i+1)+"\n"+srtTime(a)+" --> "+srtTime(b)+"\n"+lines(r,mode).join("\n")});blob=new Blob([list.join("\n\n")+"\n"],{type:"application/x-subrip;charset=utf-8"});
   }else if(format==="docx"){
     let p=(s,b=false)=>'<w:p><w:r>'+(b?'<w:rPr><w:b/></w:rPr>':'')+'<w:t xml:space="preserve">'+esc(s)+'</w:t></w:r></w:p>';
     const body=p(name,true)+p("Live Interpreter · 即時雙語文稿")+records.map(r=>(timestamps?p(stamp(r.time),true):"")+lines(r,mode).map(s=>s.split(/\r?\n/).map(t=>p(t)).join("")).join("")+p("")).join("");
     const ns="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
     blob=zip({"[Content_Types].xml":'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
     "_rels/.rels":'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
     "word/document.xml":'<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="'+ns+'"><w:body>'+body+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>'});
   }else blob=new Blob([records.map(r=>(timestamps?"["+stamp(r.time)+"]\n":"")+lines(r,mode).join("\n")).join("\n\n")],{type:"text/plain;charset=utf-8"});
   return blob;
 }
 window.TranscriptExport={make};
})();
