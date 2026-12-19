import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';

// Exercise the page's actual handlers without a network or any live credentials.
const html=readFileSync(new URL('./booking.html',import.meta.url),'utf8');
const source=html.split('<script>')[1].split('</script>')[0];
const nodes={};
for(const [,id] of html.matchAll(/\bid="([^"]+)"/g)){
 nodes[id]={value:'',options:[],add(option){if(!this.options.length)this.value=option.value;this.options.push(option)},
  addEventListener(){},querySelector(){return {}},showModal(){},close(){}};
}
const ctx={
 document:{getElementById:id=>nodes[id],querySelectorAll:()=>[],addEventListener(){}},
 Option:class {constructor(text,value){Object.assign(this,{text,value})}},
 setInterval(){}, calls:[]
};
runInNewContext(source.replace('setCapabilities(null);refresh();','setCapabilities(null);')+`
 refresh=async()=>{};
 api=async(path,opts)=>{calls.push([path,JSON.parse(opts.body)]);return true};
 Object.assign(globalThis,{openAction,setCapabilities,preview,getCapabilities});
`,ctx);
const event={preventDefault(){}};
const booking={id:'existing',player_name:'fixture',start_time:'2099-01-01T12:00:00Z',end_time:'2099-01-01T13:00:00Z'};
const genres=['rock','mix','country','hiphop','pop','classic_rock','electronic','blues','instrumental','none'];
for(const id of ['bookingMusic','upgradeMusic']){
 assert.deepEqual(nodes[id].options.map(o=>o.value),genres);
 assert.equal(nodes[id].value,'rock');
}
for(const [interval,music] of [[15,false],[5,false],[5,true]]){
 ctx.setCapabilities({interval_minutes:interval,music,livestream_upgrade:true,calendar_titles:true});
 assert.equal(nodes.manageEvents.hidden,false);
 for(const type of ['league','practice','warmup','livestream','livestream_practice']){
  for(const genre of genres){
   const live=music&&type.startsWith('livestream');
   for(const [id,value] of Object.entries({purpose:type,player:'Fixture',code:'test',start:'12:00',duration:'15',date:'2099-01-01'}))nodes[id].value=value;
   ctx.preview();
   assert.equal(nodes.bookingMusicField.hidden,!live);
   nodes.bookingMusic.value=genre;
   await nodes.form.onsubmit(event);
   const [path,body]=ctx.calls.pop();
   assert.equal(path,live?'rpc/book_simulator_calendar_music':interval===5?'rpc/book_simulator_calendar':'rpc/book_simulator');
   assert.equal(body.p_music_genre,live?genre:undefined);
   assert.equal(body.p_booking_code,'test');
  }
 }
 for(const genre of genres){
  ctx.openAction(booking,'stream');
  assert.equal(nodes.upgradeMusic.value,'rock');
  assert.equal(nodes.upgradeMusicField.hidden,!music);
  nodes.upgradeMusic.value=genre;
  nodes.actionCredential.value='test';
  await nodes.actionForm.onsubmit(event);
  const [path,body]=ctx.calls.pop();
  assert.equal(path,'rpc/enable_simulator_livestream'+(music?'_music':''));
  assert.equal(body.p_booking_id,'existing');
  assert.equal(body.p_music_genre,music?genre:undefined);
 }
 ctx.openAction(booking,'cancel');
 assert.equal(nodes.upgradeMusicField.hidden,true);
 nodes.cancelMethod.value='admin';
 nodes.actionCredential.value='organizer';
 await nodes.actionForm.onsubmit(event);
 assert.deepEqual(structuredClone(ctx.calls.pop()),['rpc/cancel_simulator_booking',{p_booking_id:'existing',p_admin_password:'organizer'}]);
}
console.log('Booking page handlers passed');
