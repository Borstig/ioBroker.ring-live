import test from 'node:test';
import {webcrypto} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Window} from 'happy-dom';
import {checkManifest} from '@iobroker/web-components';
import {LiveController} from '../../src-widgets/live-controller.mjs';
const key='11111111-1111-4111-8111-111111111111';
function fixture(){
 const window=new Window();const calls=[],peers=[];
 class Peer {
  connectionState='new';iceGatheringState='complete';localDescription={sdp:'v=0 fake offer'};
  constructor(){peers.push(this);}addTransceiver(kind,options){assert.equal(options.direction,'recvonly');}async createOffer(){return {type:'offer',sdp:'v=0 fake offer'};}async setLocalDescription(){}async setRemoteDescription(){this.connectionState='connected';this.onconnectionstatechange?.();}close(){this.closed=true;}
 }
 class Stream {tracks=[];addTrack(t){this.tracks.push(t);}getTracks(){return this.tracks;}}
 const video=window.document.createElement('video');Object.defineProperty(video,'srcObject',{value:null,writable:true});video.pause=()=>{};video.play=()=>Promise.resolve();
 const env={document:window.document,RTCPeerConnection:Peer,MediaStream:Stream,crypto:webcrypto,setTimeout,clearTimeout,addEventListener:window.addEventListener.bind(window),removeEventListener:window.removeEventListener.bind(window)};
 const command=async(name,data)=>{calls.push({name,data});return name==='ringLiveStart'?{status:'ready',sdp:'v=0 fake answer',key}:{status:'playing'};};
 return {window,video,env,command,calls,peers};
}
test('live widget manifest is valid and default use does not start the camera',async()=>{
 const m=JSON.parse(await readFile(new URL('../../admin/webcomponents/live-video.json',import.meta.url)));assert.equal(checkManifest(m),null);assert.equal(m.tag,'iob-ring-live-stream');assert.equal(m.settings.items.autoStart,undefined);
});
test('live controller sends receive-only signaling, never opens a microphone and cleans up on stop',async()=>{
 const f=fixture();let status;const c=new LiveController({...f,status:s=>status=s});assert.equal(f.calls.length,0);
 await c.start('doorbell_1');assert.equal(c.active,true);assert.equal(status,'playing');assert.equal(f.calls[0].name,'ringLiveStart');assert.equal(f.video.hidden,false);
 let trackStops=0;f.peers[0].ontrack({track:{stop(){trackStops++;}}});assert.equal(f.video.srcObject.getTracks().length,1);
 c.stop();assert.equal(f.calls.at(-1).name,'ringLiveStop');assert.equal(trackStops,1);assert.equal(f.video.srcObject,null);assert.equal(f.video.hidden,true);assert.ok(f.peers[0].closed);c.destroy();f.window.happyDOM.abort();
});
test('late start replies are stopped rather than resurrecting a detached player',async()=>{
 const f=fixture();let resolve;const calls=[];const command=(name,data)=>{calls.push(name);return name==='ringLiveStart'?new Promise(r=>resolve=r):Promise.resolve({status:'stopped'});};
 const c=new LiveController({...f,command});const op=c.start('doorbell_1');for(let n=0;n<20&&!resolve;n++)await new Promise(r=>setImmediate(r));assert.ok(resolve);c.destroy();resolve({status:'ready',sdp:'v=0',key});await op;assert.equal(c.active,false);assert.equal(calls.at(-1),'ringLiveStop');assert.equal(f.video.srcObject,null);f.window.happyDOM.abort();
});
test('live widget is passive in the editor and releases resources on detach',async()=>{
 const window=new Window({url:'https://example.test/vis-2/index.html'});
 for(const name of ['window','document','HTMLElement','customElements','CustomEvent'])globalThis[name]=name==='window'?window:window[name];
 const source=await readFile(new URL('../../admin/webcomponents/live-video.js',import.meta.url),'utf8');await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 let commands=0;const socket={systemLang:'de',async subscribeState(){},unsubscribeState(){},async getState(){return null;},async getObject(){return null;},async sendTo(){commands++;return {status:'unavailable'};}};
 const widget=document.createElement('iob-ring-live-stream');widget.settings={camera:'ring-live.0.doorbell_1'};widget.socket=socket;widget.editMode=true;document.body.append(widget);await new Promise(r=>setImmediate(r));
 assert.ok(widget.shadowRoot.querySelector('button').disabled);assert.match(widget.shadowRoot.querySelector('[role=status]').textContent,/Editor/);assert.equal(commands,0);widget.remove();window.happyDOM.abort();
});
