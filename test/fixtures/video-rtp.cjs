'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');const{createRequire}=require('node:module');const{pathToFileURL}=require('node:url');const{createSocket}=require('node:dgram');const{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'../..');const req=createRequire(path.join(root,'main.js'));const ring=createRequire(req.resolve('@tsightler/ring-client-api'));const{VideoCapture,mp4Info}=req('./lib/video-capture');
(async()=>{
 const{Subject,ReplaySubject}=ring('rxjs');const{RtpPacket}=ring('werift');const{StreamingSession}=await import(pathToFileURL(ring.resolve('@tsightler/ring-client-api/streaming/streaming-session')).href);const{defaultFfmpegPath}=await import(pathToFileURL(ring.resolve('@homebridge/camera-utils')).href);const{setFfmpegPath}=await import(pathToFileURL(ring.resolve('@tsightler/ring-client-api/ffmpeg')).href);setFfmpegPath(defaultFfmpegPath);
 const reports=[];
 for(const tuned of[false,true]){
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'ring-rtp-compare-'));const output=path.join(directory,'clip.mp4');const v=createSocket('udp4'),a=createSocket('udp4');await Promise.all([new Promise(r=>v.bind(0,'127.0.0.1',r)),new Promise(r=>a.bind(0,'127.0.0.1',r))]);
  const timers=new Set();let sender,count=0,damaged=false,senderError='';const conn={onVideoRtp:new Subject(),onAudioRtp:new Subject(),onCallAnswered:new ReplaySubject(1),onCallEnded:new Subject(),onError:new Subject(),requestKeyFrame(){},stop(){this.onCallEnded.next();}};
  v.on('message',buffer=>{const packet=RtpPacket.deSerialize(buffer);count++;if(!damaged&&(packet.payload[0]&31)===28&&(packet.payload[1]&31)===5&&!(packet.payload[1]&128)){damaged=true;return;}const deliver=()=>conn.onVideoRtp.next(packet);if(count%15===0){const t=setTimeout(()=>{timers.delete(t);deliver();},300);timers.add(t);}else deliver();if(count%30===0){const t=setTimeout(()=>{timers.delete(t);deliver();},1100);timers.add(t);}});
  a.on('message',buffer=>conn.onAudioRtp.next(RtpPacket.deSerialize(buffer)));
  const camera={name:'Synthetic RTP',async startLiveCall(){const session=new StreamingSession(camera,conn);if(!tuned){const original=session.startTranscoding;session.startTranscoding=function(options){return original.call(this,{...options,input:['-fflags','+genpts+discardcorrupt']});};}
   conn.onCallAnswered.next('v=0\r\no=- 0 0 IN IP4 127.0.0.1\r\ns=Test\r\nt=0 0\r\nm=video 1 RTP/AVP 96\r\nc=IN IP4 127.0.0.1\r\na=rtpmap:96 H264/90000\r\na=fmtp:96 packetization-mode=1\r\nm=audio 1 RTP/AVP 0\r\nc=IN IP4 127.0.0.1\r\na=rtpmap:0 PCMU/8000\r\n');
   const timer=setTimeout(()=>{timers.delete(timer);sender=spawn(defaultFfmpegPath,['-hide_banner','-loglevel','error','-re','-f','lavfi','-i','testsrc2=s=320x240:r=15','-re','-f','lavfi','-i','sine=frequency=440:sample_rate=8000','-map','0:v','-c:v','libx264','-preset','ultrafast','-tune','zerolatency','-g','15','-bf','0','-pix_fmt','yuv420p','-t','7','-f','rtp','-payload_type','96',`rtp://127.0.0.1:${v.address().port}`,'-map','1:a','-c:a','pcm_mulaw','-ar','8000','-ac','1','-t','7','-f','rtp','-payload_type','0',`rtp://127.0.0.1:${a.address().port}`],{stdio:['ignore','ignore','pipe']});sender.stderr.on('data',data=>{senderError+=data.toString();});},600);timers.add(timer);return session;}};
  const capture=new VideoCapture({startGate:tuned,prepare:async()=>true,extraTimeout:8000});let result;
  try{result=await capture.capture(camera,output,5);const stat=await fs.stat(output).catch(()=>null);const info=stat?.size?mp4Info(await fs.readFile(output)):null;const report={tuned,status:result.status,info,packets:count,diagnostics:result.diagnostics,senderError};reports.push(report);}
  finally{capture.stop();for(const t of timers)clearTimeout(t);sender?.kill('SIGKILL');v.close();a.close();await fs.rm(directory,{recursive:true,force:true});}
 }
 const assert=require('node:assert/strict');
 for(const report of reports){assert.equal(report.status,'ready');assert.equal(report.info?.hasAudio,true);assert.ok(report.info.duration>=4.8&&report.info.duration<=5.4);assert.equal(report.senderError,'');}
 assert.ok(reports[0].diagnostics.ffmpegMissed>0||reports[0].diagnostics.decoderErrors>0,'Baseline must expose delayed-packet damage');
 assert.equal(reports[1].diagnostics.ffmpegMissed,0);assert.equal(reports[1].diagnostics.decoderErrors,0);assert.ok(reports[1].diagnostics.outOfOrder>0);assert.ok(reports[1].diagnostics.duplicates>0);assert.ok(reports[1].diagnostics.gateKeyFrames>0);assert.ok(reports[1].diagnostics.gateDroppedFrames>0);assert.ok(reports[1].diagnostics.gateDuplicates>0);assert.ok(reports[1].diagnostics.gateStartMs>=500);
 console.log(JSON.stringify(reports));process.exit(0);
})().catch(error=>{console.error(error.message);process.exit(1);});
