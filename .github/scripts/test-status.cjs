const fs=require('fs'), vm=require('vm'), assert=require('assert');
const code=fs.readFileSync('tgsl-live-status.js','utf8');
const channel='UC-WJOLQudbw8xO7WclLjd2Q',vid='abc123DEF_-',now=Date.now();
const direct=(age,live=true,confirmed=true,id=vid)=>({channel_id:channel,live,confirmed,video_id:live?id:'',checked_at:new Date(now-age).toISOString()});
const old=(age,live=true)=>({channelId:channel,live,videoId:live?vid:'',checkedAt:new Date(now-age).toISOString()});
async function load(row,legacy){
 const window={};const fetch=async (url,opts)=>{if(url.includes('supabase.co')){assert(!new URL(url).searchParams.has('t'));assert(opts.headers.Authorization.startsWith('Bearer '));return {ok:row!==null,json:async()=>row?[row]:[]};}return {ok:!!legacy,json:async()=>legacy};};
 vm.runInNewContext(code,{window,fetch,AbortController,setTimeout,clearTimeout,Date,Number,Promise});
 return window.tgslFetchLiveStatus();
}
(async()=>{
 assert((await load(direct(30000),null)).fresh);
 assert(!(await load(direct(240000),null)).fresh);
 assert.strictEqual((await load(direct(10000,false,false),old(1000,true))).confirmed,false);
 assert.strictEqual(await load(direct(10000,true,true,'bad'),null),null);
 assert((await load(null,old(10000))).fresh);
 assert(!(await load(null,old(900000))).fresh);
 console.log('6 status validation tests passed');
})().catch(e=>{console.error(e.message);process.exitCode=1});
