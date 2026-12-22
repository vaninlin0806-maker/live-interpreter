"use strict";
// Only cache static application shell; never record speech or translation responses.
const CACHE="live-interpreter-shell-v050-1", FILES=["./","./index.html","./style.css","./app.js","./export.js","./manifest.webmanifest","./icon-192.png","./icon-512.png","./share-common.js","./share-host.js","./viewer.html","./viewer.js"];
self.addEventListener("install",e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("live-interpreter-shell-")&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",e=>{
 const r=e.request;if(r.method!=="GET"||new URL(r.url).origin!==self.location.origin)return;
 const url=new URL(r.url);const scope=new URL(self.registration.scope);
 const allowed=FILES.some(f=>new URL(f,scope).pathname===url.pathname);
 if(!allowed)return;
 // Network first; local copy if offline. Never intercept API requests.
 e.respondWith(fetch(r).then(res=>{if(res.ok){const copy=res.clone();caches.open(CACHE).then(c=>c.put(r,copy)).catch(()=>{})}return res}).catch(()=>caches.match(r).then(res=>res||Response.error())));
});
