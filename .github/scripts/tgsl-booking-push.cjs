'use strict';
const webpush = require('web-push');
const base = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_KEY;
if (!base || !key) throw new Error('Missing Supabase configuration');
async function rpc(name, data = {}) {
  const res = await fetch(base + '/rest/v1/rpc/' + name, {
    method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json' }, body: JSON.stringify(data)
  });
  if (!res.ok) throw new Error(name + ' failed with HTTP ' + res.status);
  return res.json();
}
function safeEndpoint(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && !u.hash &&
      /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(u.hostname);
  } catch (_) { return false; }
}
const dateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', weekday:'short', month:'short', day:'numeric',
  hour:'numeric', minute:'2-digit', timeZoneName:'short'
});
function payload(job) {
  if(job.kind === 'test') return {title:'TGSL notifications are enabled',body:'Success! This device can receive tee time alerts.',tag:'tgsl-test'};
  const times = dateFormat.format(new Date(job.start_time)) + ' – ' + dateFormat.format(new Date(job.end_time));
  return {title: job.kind === 'booked' ? 'TGSL — Tee time booked' : 'TGSL — Tee time canceled',
    body: times + (job.kind === 'canceled' ? '. Check the calendar for availability.' : '. View the booking calendar.'),
    tag: 'tgsl-' + job.booking_id + '-' + job.kind};
}
async function main() {
  const candidate = webpush.generateVAPIDKeys();
  const keys = await rpc('tgsl_push_server_keys', {p_public:candidate.publicKey,p_private:candidate.privateKey});
  webpush.setVapidDetails('https://taylorville-sgl.pages.dev/taylorville-sgl./app.html',keys.publicKey,keys.privateKey);
  let delivered = 0;
  for (let batch=0; batch<5; batch++) {
    const jobs = await rpc('tgsl_push_claim');
    if (!jobs.length) break;
    await Promise.all(jobs.map(async job => {
      let result = 'retry';
      if (!safeEndpoint(job.subscription.endpoint)) result = 'expired';
      else try {
        await webpush.sendNotification(job.subscription,JSON.stringify(payload(job)),{TTL:300,urgency:'high',timeout:10000});
        result = 'sent'; delivered++;
      } catch(e) {
        if ([404,410,400,413].includes(e.statusCode)) result='expired';
        // Never log endpoints, tokens, subscriptions or VAPID keys.
        console.log('Push delivery result:',e.statusCode || 'network error');
      }
      await rpc('tgsl_push_finish',{p_job:job.id,p_result:result});
    }));
  }
  console.log('Accepted by push providers:',delivered);
}
main().catch(e => { console.error(e.message); process.exitCode=1; });
