/* Public status only. The restricted Supabase table is authoritative; GitHub is a transition fallback. */
(function(){
 'use strict';
 const channel='UC-WJOLQudbw8xO7WclLjd2Q';
 const api='https://xgjziyopzeeneccfaszb.supabase.co/rest/v1/tgsl_live_status?select=channel_id,live,confirmed,video_id,checked_at&channel_id=eq.'+channel;
 const key="sb_publishable_7ttHIcbCVOCv1rJlWpq0AA_59y0Tw7O";
 const legacySources=[
  'https://raw.githubusercontent.com/hunsley1/taylorville-sgl./main/youtube-live.json',
  'youtube-live.json'
 ];
 const LIVE_MAX_AGE=3*60*1000, OFFLINE_MAX_AGE=8*60*1000;
 function normalize(raw,direct){
   if(!raw||typeof raw.live!=='boolean')return null;
   const checkedAt=direct?raw.checked_at:raw.checkedAt;
   const checked=Date.parse(checkedAt), channelId=direct?raw.channel_id:raw.channelId;
   const videoId=direct?raw.video_id:raw.videoId;
   const confirmed=direct?raw.confirmed===true:true;
   if(channelId!==channel||!Number.isFinite(checked)||checked>Date.now()+60000)return null;
   if(raw.live&&(!confirmed||typeof videoId!=='string'||!/^[A-Za-z0-9_-]{11}$/.test(videoId)))return null;
   return {channelId,live:raw.live,confirmed,videoId:raw.live?videoId:'',checkedAt,checked,
           fresh:Date.now()-checked<=(raw.live?LIVE_MAX_AGE:OFFLINE_MAX_AGE)};
 }
 async function load(url,direct){
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),4000);
  try{
   const headers=direct?{apikey:key,Authorization:'Bearer '+key,Accept:'application/json'}:{Accept:'application/json'};
   const target=direct?url:url+(url.includes('?')?'&':'?')+'t='+Date.now();
   const res=await fetch(target,{cache:'no-store',signal:abort.signal,headers});
   if(!res.ok)return null;
   const data=await res.json();
   return normalize(direct?data[0]:data,direct);
  }catch{return null}finally{clearTimeout(timer)}
 }
 let pending=null;
 async function readStatus(){
   const direct=await load(api,true);
   if(direct&&direct.fresh)return direct;
   const legacy=await Promise.all(legacySources.map(source=>load(source,false)));
   return [direct,...legacy].filter(Boolean).sort((a,b)=>b.checked-a.checked)[0]||null;
 }
 window.tgslFetchLiveStatus=function(){
   if(!pending)pending=readStatus().finally(()=>{pending=null;});
   return pending;
 };
})();
