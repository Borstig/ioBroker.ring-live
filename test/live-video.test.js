'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {LiveVideo,validOffer}=require('../lib/live-video');
const {RTCPeerConnection,RTCRtpCodecParameters,RtpPacket,RtpHeader}=require('werift');
const {createRequire}=require('node:module');const req=createRequire(require.resolve('@tsightler/ring-client-api'));const {Subject,ReplaySubject}=req('rxjs');
const owner='11111111-1111-4111-8111-111111111111';
const sdp='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=recvonly\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=recvonly\r\n';
const until=async fn=>{for(let n=0;n<150;n++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error('condition timed out');};
test('Live SDP rejects senders, data channels and oversized signaling',()=>{
 assert.ok(validOffer(sdp));assert.ok(!validOffer(sdp.replaceAll('recvonly','sendrecv')));assert.ok(!validOffer(sdp+'m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'));assert.ok(!validOffer('x'.repeat(65537)));assert.ok(!validOffer(sdp.replace('m=audio','m=video')));
});
test('Live startup cancellation stops late calls and isolates ownership',async()=>{
 let resolve,stops=0;const live=new LiveVideo({leaseMs:1});
 const op=live.start({startLiveCall:()=>new Promise(r=>resolve=r)},owner,sdp);
 assert.equal((await live.start({},owner,sdp)).status,'busy');
 assert.equal(live.control('22222222-2222-4222-8222-222222222222',live.active.key,true).status,'stopped');assert.ok(live.active);
 live.close();assert.equal((await op).status,'failed');resolve({stop(){stops++;}});await new Promise(r=>setImmediate(r));assert.equal(stops,1);assert.equal(live.active,null);
});
test('Live WebRTC forwards gated video and audio to an independent peer and closes cleanly', {timeout:42000},async()=>{
 const {execFile}=require('node:child_process');const path=require('node:path');
 for(const mode of ['direct','transcode']){
 const result=await new Promise((resolve,reject)=>execFile(process.execPath,[path.join(__dirname,'fixtures/live-rtc.cjs'),mode],{timeout:20000,maxBuffer:65536},(error,stdout,stderr)=>error?reject(Error(`WebRTC ${mode} fixture failed: ${stdout.trim()} ${stderr.trim()}`)):resolve(JSON.parse(stdout))));
 assert.equal(result.ok,true);
 }
});

test('codec filtering selects the Ring codec and rejects incompatible H264 profiles',()=>{
 const {compatibleOffer}=require('../lib/live-video');
 const ring='v=0\r\nm=video 9 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\na=fmtp:96 packetization-mode=1;profile-level-id=640029\r\nm=audio 9 RTP/AVP 111\r\na=rtpmap:111 opus/48000/2\r\n';
 const offer='v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 98 99\r\na=recvonly\r\na=rtpmap:98 H264/90000\r\na=fmtp:98 packetization-mode=1;profile-level-id=42e01f\r\na=rtpmap:99 H264/90000\r\na=fmtp:99 packetization-mode=1;profile-level-id=640029\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111 0\r\na=recvonly\r\na=rtpmap:111 opus/48000/2\r\na=rtpmap:0 PCMU/8000\r\n';
 const selected=compatibleOffer(offer,ring);assert.ok(selected.opus);assert.match(selected.sdp,/m=video 9 UDP\/TLS\/RTP\/SAVPF 99/);assert.ok(!selected.sdp.includes('rtpmap:98'));assert.ok(!selected.sdp.includes('rtpmap:0'));
 assert.equal(compatibleOffer(offer.replaceAll('640029','42e01f'),ring).transcode,true);
 assert.equal(compatibleOffer(offer.replaceAll('H264/90000','VP8/90000'),ring),null);
 const pcmu=compatibleOffer(offer,ring.replace('opus/48000/2','PCMU/8000'));assert.equal(pcmu.opus,false);assert.ok(pcmu.sdp.includes('SAVPF 0'));
});
test('live control bounds its reported remaining time and stops idempotently',async()=>{
 let now=0;const live=new LiveVideo({now:()=>now,leaseMs:1000,maxMs:2000});
 let stops=0;const a={owner,key:owner,started:0,last:0,subs:[],timers:[],session:{stop(){stops++;}}};live.active=a;
 assert.equal(live.control(owner,owner).seconds,2);now=1500;assert.equal(live.control(owner,owner).seconds,1);assert.equal(a.last,1500);
 live.close();assert.equal(stops,1);assert.equal(live.control(owner,owner).status,'stopped');live.close();assert.equal(stops,1);
});
test('lost viewer heartbeat cancels a call that is still starting', {timeout:3000}, async()=>{
 let resolve;const live=new LiveVideo({leaseMs:100,maxMs:2000});
 const op=live.start({startLiveCall:()=>new Promise(r=>resolve=r)},owner,sdp);
 assert.equal((await op).status,'failed');assert.equal(live.active,null);
 let stopped=false;resolve({stop(){stopped=true;}});await new Promise(r=>setImmediate(r));assert.equal(stopped,true);
});
test('live signaling IPC remains separate from the push event queue and is cleared on shutdown',async()=>{
 const {OriginalTransport}=require('../lib/original-transport');let sent,notifications=0;
 const transport=new OriginalTransport({notification:async()=>notifications++});transport.child={connected:true,send:m=>sent=m};
 const op=transport.requestLive('start',{id:'doorbell_1',owner,sdp});
 await transport.dispatch({type:'notification'});assert.equal(notifications,1);
 await transport.dispatch({type:'liveResult',requestId:sent.requestId,result:{status:'ready',key:owner,sdp:'v=0'}});
 assert.equal((await op).status,'ready');assert.equal(transport.liveRequests.size,0);
 const hanging=transport.requestLive('pulse',{owner,key:owner});transport.finishLive();assert.equal((await hanging).status,'stopped');assert.equal(transport.liveRequests.size,0);
});
