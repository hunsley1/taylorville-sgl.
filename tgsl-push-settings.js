(() => {
  'use strict';
  const box = document.getElementById('pushSettings');
  if (!box) return;
  const el = id => document.getElementById(id);
  const tokenKey = 'tgsl-push-token-v1';
  const bookings = el('pushBooked'), cancellations = el('pushCanceled');
  const save = el('pushSave'), disable = el('pushDisable'), test = el('pushTest');
  const code = el('pushCode'), codeRow = el('pushCodeRow');
  const message = text => { el('pushStatus').textContent = text; };
  let token, registration, publicKey, subscribed = false, ready = false;
  function lock(busy) {
    save.disabled = busy || !ready;
    disable.disabled = busy || !subscribed;
    test.disabled = busy || !subscribed || !ready;
  }
  async function rpc(name, data={}) {
    const response = await fetch('https://xgjziyopzeeneccfaszb.supabase.co/rest/v1/rpc/' + name, {
      method:'POST', headers:{apikey:'sb_publishable_7ttHIcbCVOCv1rJlWpq0AA_59y0Tw7O','Content-Type':'application/json'},
      body:JSON.stringify(data),cache:'no-store'
    });
    if(!response.ok) throw new Error('Notification settings are unavailable or the league code is incorrect.');
    return response.json();
  }
  const bytes = s => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')), c=>c.charCodeAt(0));
  async function initialize() {
    lock(true);
    try {
      token = localStorage.getItem(tokenKey) || crypto.randomUUID();
      localStorage.setItem(tokenKey, token);
      if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
        message('On iPhone or iPad, open TGSL from its Home Screen icon to enable push alerts. Other supported browsers may also enable them.');
        return;
      }
      registration = await navigator.serviceWorker.register('./tgsl-push-sw.js');
      registration = await navigator.serviceWorker.ready;
      const [key, prefs, device] = await Promise.all([
        rpc('tgsl_push_public_key'), rpc('tgsl_push_status',{p_token:token}), registration.pushManager.getSubscription()
      ]);
      publicKey = key;
      subscribed = Boolean(prefs);
      codeRow.hidden = subscribed;
      if (prefs) { bookings.checked = prefs.booked; cancellations.checked = prefs.canceled; }
      ready = Boolean(publicKey) && Notification.permission !== 'denied';
      if (!publicKey) message('Notifications are being set up. Check back shortly.');
      else if (Notification.permission === 'denied') message('Notifications are blocked in your device settings. Allow them there, then reopen TGSL.');
      else if (subscribed && device) message('Tee time notifications are enabled on this device.');
      else message('Choose your alerts, then enable notifications on this device.');
      save.textContent = subscribed ? 'Save alert preferences' : 'Enable notifications';
    } catch(e) { message('Notifications are not available yet. Your bookings still work normally.'); }
    finally {lock(false);}
  }
  save.addEventListener('click', async () => {
    if(!ready || (!bookings.checked && !cancellations.checked)) {
      message('Select at least one alert, or use Turn off notifications.'); return;
    }
    if(!subscribed && !code.value.trim()) { message('Enter your league booking code.'); code.focus(); return; }
    // Must be invoked from the user gesture, especially on iOS.
    const permission = Notification.requestPermission();
    lock(true);
    let device, created = false;
    try {
      if(await permission !== 'granted') { message('Notifications were not enabled.'); return; }
      device = await registration.pushManager.getSubscription();
      if(!device) { device = await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes(publicKey)}); created=true; }
      await rpc('tgsl_push_save',{p_token:token,p_subscription:device.toJSON(),p_booked:bookings.checked,p_canceled:cancellations.checked,p_code:code.value});
      subscribed = true; code.value=''; codeRow.hidden=true;
      save.textContent='Save alert preferences'; message('Tee time notifications are enabled on this device.');
    } catch(e) {
      if(created && !subscribed && device) await device.unsubscribe().catch(()=>{});
      message('Could not enable alerts. Check your league code and try again.');
    } finally { code.value='';lock(false); }
  });
  disable.addEventListener('click',async()=>{
    lock(true);
    try{
      await rpc('tgsl_push_disable',{p_token:token});
      subscribed=false;codeRow.hidden=false;save.textContent='Enable notifications';
      const device=await registration?.pushManager.getSubscription();
      if(device) await device.unsubscribe().catch(()=>{});
      message('Notifications are turned off on this device.');
    }catch(e){message('Could not turn off alerts. Please try again.');}
    finally{lock(false);}
  });
  test.addEventListener('click',async()=>{
    lock(true);
    try{await rpc('tgsl_push_test',{p_token:token});message('Test queued. Watch for a TGSL notification in the next few minutes.');}
    catch(e){message('Unable to queue a test. Wait one minute and try again.');}
    finally{lock(false);}
  });
  initialize();
})();
