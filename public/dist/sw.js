const target=new URL('../?from=v1',self.registration.scope).href;
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.includes(self.registration.scope))await caches.delete(key);
  await self.clients.claim();
  const windows=await self.clients.matchAll({type:'window'});
  await Promise.all(windows.map(client=>client.navigate(target).catch(()=>{})));
  await self.registration.unregister();
})()));
self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(Response.redirect(target,302));});
