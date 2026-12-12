'use strict';
const assert=require('node:assert/strict');
const {LiveVideo}=require('../../lib/live-video');
const {RTCPeerConnection,RTCRtpCodecParameters,RtpPacket,RtpHeader}=require('werift');
const {createRequire}=require('node:module');const req=createRequire(require.resolve('@tsightler/ring-client-api'));const {Subject,ReplaySubject}=req('rxjs');
const owner='11111111-1111-4111-8111-111111111111';let stage='init';
const until=async fn=>{for(let n=0;n<150;n++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error('condition timed out');};
const watchdog=setTimeout(()=>{console.log(JSON.stringify({ok:false,stage,error:'timeout'}));process.exit(1);},15000);
(async()=>{
 const transcode=process.argv[2]==='transcode';let ff,audioTimer;

 const codecs={audio:[new RTCRtpCodecParameters({mimeType:'audio/opus',clockRate:48000,channels:2})],video:[new RTCRtpCodecParameters({mimeType:'video/H264',clockRate:90000,parameters:`packetization-mode=1;profile-level-id=${transcode?'42e01f':'640029'};level-asymmetry-allowed=1`})]};
 const browser=new RTCPeerConnection({iceServers:[],bundlePolicy:'max-bundle',codecs});
 browser.addTransceiver('video',{direction:'recvonly'});browser.addTransceiver('audio',{direction:'recvonly'});
 let videoPackets=0,audioPackets=0,stops=0;const profiles=[];
 browser.onTrack.subscribe(track=>track.onReceiveRtp.subscribe(packet=>{if(track.kind==='video'){const frame=require('../../lib/video-start-gate').inspectFrame([{payload:packet.payload}]);const sps=frame?.parameters.get(7);if(sps)profiles.push(sps[1]);}if(track.kind==='video')videoPackets++;else audioPackets++;}));
 const answered=new ReplaySubject(1);answered.next('v=0\r\nm=video 9 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\na=fmtp:96 packetization-mode=1;profile-level-id=640029;level-asymmetry-allowed=1\r\nm=audio 9 RTP/AVP 111\r\na=rtpmap:111 opus/48000/2\r\n');
 const session={videoSplitter:{send:async()=>{}},audioSplitter:{send:async()=>{}},connection:{onCallAnswered:answered},onVideoRtp:new Subject(),onAudioRtp:new Subject(),onCallEnded:new Subject(),stop(){stops++;clearInterval(audioTimer);ff?.kill();},requestKeyFrame(){}};
 session.startTranscoding=async options=>{
    const {pathToFileURL}=require('node:url');const {defaultFfmpegPath}=await import(pathToFileURL(req.resolve('@homebridge/camera-utils')).href);
    const {spawn}=require('node:child_process');
    ff=spawn(defaultFfmpegPath,['-hide_banner','-loglevel','error','-re','-f','lavfi','-i','color=c=blue:s=160x120:r=15',...options.video,...options.audio,...options.output],{stdio:['ignore','ignore','pipe']});
    ff.stderr.on('data',()=>{});
    let n=0;audioTimer=setInterval(()=>session.onAudioRtp.next(new RtpPacket(new RtpHeader({version:2,sequenceNumber:n++,timestamp:n*960,ssrc:43,payloadType:111}),Buffer.from([0xf8,0xff,0xfe]))),20);
 };
 const live=new LiveVideo();
 try{
  stage='browser-offer';await browser.setLocalDescription(await browser.createOffer());
  stage='ring-answer';const answer=await live.start({startLiveCall:async()=>session},owner,browser.localDescription.sdp);
  assert.equal(answer.status,'ready');assert.ok(answer.key);assert.ok(!('sdp' in live.control(owner,answer.key)));
  stage='browser-answer';await browser.setRemoteDescription({type:'answer',sdp:answer.sdp});stage='connection';await until(()=>live.active?.status==='playing');
  await new Promise(r=>setTimeout(r,550));
  const packet=(sequence,timestamp,payload,kind='video')=>new RtpPacket(new RtpHeader({version:2,sequenceNumber:sequence,timestamp,ssrc:kind==='video'?42:43,marker:true,payloadType:kind==='video'?96:111}),Buffer.from(payload));
  if(!transcode){session.onVideoRtp.next(packet(1,1000,[0x61,0]));
  session.onVideoRtp.next(packet(2,7000,[24,0,2,0x67,1,0,2,0x68,1,0,2,0x65,1]));
  for(let n=3;n<10;n++){session.onVideoRtp.next(packet(n,7000+n*6000,[0x61,1]));session.onAudioRtp.next(packet(n,48000+n*960,[0xf8,0xff,0xfe],'audio'));}
  }stage='media';await until(()=>videoPackets>0&&audioPackets>0);
  if(transcode){assert.ok(profiles.length>0);assert.ok(profiles.every(p=>p===0x42),'transcoded stream must publish only its own baseline parameter sets');}
  assert.ok(live.active.gate.openedOnce);assert.equal(live.control(owner,answer.key,true).status,'stopped');assert.equal(live.active,null);assert.equal(stops,1);
 }finally{clearInterval(audioTimer);ff?.kill();live.close();await Promise.race([browser.close(),new Promise(r=>setTimeout(r,500))]);}
 await new Promise(r=>setTimeout(r,150));
 assert.equal(process._getActiveHandles().filter(h=>h instanceof require('node:dgram').Socket).length,0,'all live UDP sockets must close');
})().then(()=>{clearTimeout(watchdog);console.log(JSON.stringify({ok:true}));process.exit(0);},error=>{clearTimeout(watchdog);console.log(JSON.stringify({ok:false,stage,error:error.message}));process.exit(1);});
