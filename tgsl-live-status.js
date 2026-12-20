/* Public status only. No API keys, credentials, or OBS actions. */
(function(){
 'use strict';
 const sources=[
  'https://raw.githubusercontent.com/hunsley1/taylorville-sgl./main/youtube-live.json',
  'youtube-live.json'
 ];
 const channel='UC-WJOLQudbw8xO7WclLjd2Q';
 async function load(source){
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),5000);
  try{
   const res=await fetch(source+'?t='+Date.now(),{cache:'no-store',signal:abort.signal});
   if(!res.ok) return null;
   const data=await res.json(),checked=Date.parse(data.checkedAt);
   if(typeof data.live!=='boolean'||!Number.isFinite(checked)||checked>Date.now()+300000|| (data.channelId&&data.channelId!==channel)) return null;
   const validId=typeof data.videoId==='string'&&/^[A-Za-z0-9_-]{11}$/.test(data.videoId);
   if(data.live&&!validId)return null;
   return {...data,videoId:validId?data.videoId:'',checked,fresh:Date.now()-checked<=3600000};
  }catch{return null}finally{clearTimeout(timer)}
 }
 window.tgslFetchLiveStatus=async function(){
  const outcomes=await Promise.all(sources.map(load));
  return outcomes.filter(Boolean).sort((a,b)=>b.checked-a.checked)[0]||null;
 };
})();
