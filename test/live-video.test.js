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
test('Live WebRTC forwards gated video and audio to an independent peer and closes cleanly', {timeout:20000},async()=>{
 const codecs={audio:[new RTCRtpCodecParameters({mimeType:'audio/opus',clockRate:48000,channels:2})],video:[new RTCRtpCodecParameters({mimeType:'video/H264',clockRate:90000,parameters:'packetization-mode=1;profile-level-id=640029;level-asymmetry-allowed=1'})]};
 const browser=new RTCPeerConnection({iceServers:[],codecs});
 browser.addTransceiver('video',{direction:'recvonly'});browser.addTransceiver('audio',{direction:'recvonly'});
 let videoPackets=0,audioPackets=0,stops=0;
 browser.onTrack.subscribe(track=>track.onReceiveRtp.subscribe(()=>{if(track.kind==='video')videoPackets++;else audioPackets++;}));
 const answered=new ReplaySubject(1);answered.next('v=0\r\nm=video 9 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\na=fmtp:96 packetization-mode=1;profile-level-id=640029;level-asymmetry-allowed=1\r\nm=audio 9 RTP/AVP 111\r\na=rtpmap:111 opus/48000/2\r\n');
 const session={connection:{onCallAnswered:answered},onVideoRtp:new Subject(),onAudioRtp:new Subject(),onCallEnded:new Subject(),stop(){stops++;},requestKeyFrame(){}};
 const live=new LiveVideo();
 try{
  await browser.setLocalDescription(await browser.createOffer());
  const answer=await live.start({startLiveCall:async()=>session},owner,browser.localDescription.sdp);
  assert.equal(answer.status,'ready');assert.ok(answer.key);assert.ok(!('sdp' in live.control(owner,answer.key)));
  await browser.setRemoteDescription({type:'answer',sdp:answer.sdp});await until(()=>live.active?.status==='playing');
  await new Promise(r=>setTimeout(r,550));
  const packet=(sequence,timestamp,payload,kind='video')=>new RtpPacket(new RtpHeader({version:2,sequenceNumber:sequence,timestamp,ssrc:kind==='video'?42:43,marker:true,payloadType:kind==='video'?96:111}),Buffer.from(payload));
  session.onVideoRtp.next(packet(1,1000,[0x61,0]));
  session.onVideoRtp.next(packet(2,7000,[24,0,2,0x67,1,0,2,0x68,1,0,2,0x65,1]));
  for(let n=3;n<10;n++){session.onVideoRtp.next(packet(n,7000+n*6000,[0x61,1]));session.onAudioRtp.next(packet(n,48000+n*960,[0xf8,0xff,0xfe],'audio'));}
  await until(()=>videoPackets>0&&audioPackets>0);
  assert.ok(live.active.gate.openedOnce);assert.equal(live.control(owner,answer.key,true).status,'stopped');assert.equal(live.active,null);assert.equal(stops,1);
 }finally{live.close();await browser.close();}
});
test('codec filtering selects the Ring codec and rejects incompatible H264 profiles',()=>{
 const {compatibleOffer}=require('../lib/live-video');
 const ring='v=0\r\nm=video 9 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\na=fmtp:96 packetization-mode=1;profile-level-id=640029\r\nm=audio 9 RTP/AVP 111\r\na=rtpmap:111 opus/48000/2\r\n';
 const offer='v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 98 99\r\na=recvonly\r\na=rtpmap:98 H264/90000\r\na=fmtp:98 packetization-mode=1;profile-level-id=42e01f\r\na=rtpmap:99 H264/90000\r\na=fmtp:99 packetization-mode=1;profile-level-id=640029\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111 0\r\na=recvonly\r\na=rtpmap:111 opus/48000/2\r\na=rtpmap:0 PCMU/8000\r\n';
 const selected=compatibleOffer(offer,ring);assert.ok(selected.opus);assert.match(selected.sdp,/m=video 9 UDP\/TLS\/RTP\/SAVPF 99/);assert.ok(!selected.sdp.includes('rtpmap:98'));assert.ok(!selected.sdp.includes('rtpmap:0'));
 assert.equal(compatibleOffer(offer.replaceAll('640029','42e01f'),ring),null);
 const pcmu=compatibleOffer(offer,ring.replace('opus/48000/2','PCMU/8000'));assert.equal(pcmu.opus,false);assert.ok(pcmu.sdp.includes('SAVPF 0'));
});
test('live control bounds its reported remaining time and stops idempotently',async()=>{
 let now=0;const live=new LiveVideo({now:()=>now,leaseMs:1000,maxMs:2000});
 let stops=0;const a={owner,key:owner,started:0,last:0,subs:[],timers:[],session:{stop(){stops++;}}};live.active=a;
 assert.equal(live.control(owner,owner).seconds,2);now=1500;assert.equal(live.control(owner,owner).seconds,1);assert.equal(a.last,1500);
 live.close();assert.equal(stops,1);assert.equal(live.control(owner,owner).status,'stopped');live.close();assert.equal(stops,1);
});
