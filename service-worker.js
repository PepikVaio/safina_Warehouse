self.addEventListener("push",event=>{
  let message={};
  try {
    message=event.data?event.data.json():{};
  } catch {
    message={body:event.data?.text?.()||""};
  }

  const title=message.title||"Safina Warehouse";
  const options={
    body:message.body||"Čeká nový skladový pohyb ke schválení.",
    icon:"./assets/icons/notification-192.png",
    badge:"./assets/icons/notification-192.png",
    tag:message.tag||"safina-warehouse-review",
    data:{url:message.url||"./?notifications=1"},
    renotify:false
  };
  event.waitUntil(self.registration.showNotification(title,options));
});

self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const target=new URL(event.notification.data?.url||"./?notifications=1",self.registration.scope);
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const appPath=new URL("./",self.registration.scope).pathname;
    const existing=windows.find(client=>{
      try {
        return new URL(client.url).pathname.startsWith(appPath);
      } catch {
        return false;
      }
    });
    if(existing) {
      await existing.navigate(target.href);
      return existing.focus();
    }
    return self.clients.openWindow(target.href);
  })());
});
