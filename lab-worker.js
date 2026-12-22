import { pipeline, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2";
env.allowLocalModels=false;
env.useBrowserCache=true;
env.backends.onnx.wasm.numThreads=1;
let loading;
const codes={vi:"vie_Latn","zh-Hant":"zho_Hant",en:"eng_Latn",ja:"jpn_Jpan"};
self.onmessage=async ({data:m})=>{
 try{
 if(!loading)loading=pipeline("translation","Xenova/nllb-200-distilled-600M",{device:"wasm",dtype:"q8",progress_callback:p=>self.postMessage({progress:p})}).catch(e=>{loading=null;throw e});
 const model=await loading;
 if(m.type==="load"){self.postMessage({id:m.id,ok:true});return}
 const out=await model(m.text,{src_lang:codes[m.from],tgt_lang:codes[m.to],max_new_tokens:256});
 self.postMessage({id:m.id,ok:true,result:out[0].translation_text});
 }catch(e){self.postMessage({id:m.id,ok:false,error:String(e.message||e)})}
};