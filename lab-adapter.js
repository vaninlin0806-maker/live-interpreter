(()=>{if(window.Translator)return;
let worker,seq=0,pending=new Map(),monitor;
function reset(reason){worker?.terminate();worker=null;for(const p of pending.values()){p.cleanup();p.reject(new Error(reason))}pending.clear()}
function request(data,signal){return new Promise((resolve,reject)=>{
 if(signal?.aborted){reject(new Error("已取消"));return}
 if(!worker){worker=new Worker("./lab-worker.js",{type:"module"});worker.onerror=e=>reset(e.message||"模型 Worker 啟動失敗");worker.onmessage=({data:m})=>{if(m.progress){const p=m.progress;if(p.status==="progress"&&Number.isFinite(p.progress))monitor?.dispatchEvent(Object.assign(new Event("downloadprogress"),{loaded:p.progress,total:100}));return}const q=pending.get(m.id);if(!q)return;pending.delete(m.id);q.cleanup();m.ok?q.resolve(m.result):q.reject(new Error(m.error))}}
 const id=++seq,abort=()=>reset("模型操作已取消"),cleanup=()=>signal?.removeEventListener("abort",abort);
 pending.set(id,{resolve,reject,cleanup});signal?.addEventListener("abort",abort,{once:true});worker.postMessage({...data,id})
})}
window.LabModel=true;
window.Translator={availability:async()=> "downloadable",create:async o=>{monitor=new EventTarget();o.monitor?.(monitor);await request({type:"load"},o.signal);return {translate:(text,opts)=>request({type:"translate",text,from:o.sourceLanguage,to:o.targetLanguage},opts?.signal),destroy:()=>{}}}};
})();