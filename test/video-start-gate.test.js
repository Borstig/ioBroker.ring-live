'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {VideoStartGate,parseRtp,inspectFrame}=require('../lib/video-start-gate');
function rtp(sequence,timestamp,payload,marker=false){const b=Buffer.alloc(12+payload.length);b[0]=128;b[1]=96|(marker?128:0);b.writeUInt16BE(sequence&65535,2);b.writeUInt32BE(timestamp,4);b.writeUInt32BE(42,8);Buffer.from(payload).copy(b,12);return b;}
const params=[24,0,2,0x67,1,0,2,0x68,1];
function fixture(options={}){const sent=[];let audio=0,requests=0;const videoSend=async b=>{sent.push(b);},audioSend=async()=>{audio++;};const session={videoSplitter:{send:videoSend},audioSplitter:{send:audioSend},requestKeyFrame(){requests++;}};const gate=new VideoStartGate({warmupMs:0,...options});assert.equal(gate.attach(session),true);gate.arm();return{gate,session,sent,videoSend,audioSend,audio:()=>audio,requests:()=>requests,send:(...args)=>session.videoSplitter.send(rtp(...args),{port:1})};}
test('complete IDR gate deduplicates and reorders across sequence wrap and starts audio only with a clean frame',async()=>{
 const f=fixture();try{
  await f.session.audioSplitter.send(Buffer.from('audio'));assert.equal(f.audio(),0);
  await f.send(65534,1,[0x41,1],true); // only a boundary, not a decodable starting picture
  const original=rtp(65535,2,params);const copy=Buffer.from(original);await f.session.videoSplitter.send(original,{port:1});
  await f.send(1,2,[0x7c,0x45,2],true);assert.equal(f.sent.length,0);
  await f.send(0,2,[0x7c,0x85,1]);assert.equal(f.sent.length,3);assert.equal(f.gate.openedOnce,true);
  assert.deepEqual(original,copy);assert.deepEqual(f.sent.map(b=>b.readUInt16BE(2)),[0,1,2]);
  await f.send(1,2,[0x7c,0x45,2],true);await f.send(65533,0,[0x41,1],true);assert.equal(f.sent.length,3);
  await f.session.audioSplitter.send(Buffer.from('audio'));assert.equal(f.audio(),1);
  assert.equal(f.gate.report().gateDuplicates,1);assert.equal(f.gate.report().gateLate,1);assert.equal(f.gate.report().gateKeyFrames,1);
 }finally{f.gate.stop();}
 assert.equal(f.session.videoSplitter.send,f.videoSend);assert.equal(f.session.audioSplitter.send,f.audioSend);assert.equal(f.gate.pending.size,0);
});
test('missing IDR fragments and dependent pictures are discarded until a later complete key frame',async()=>{
 const f=fixture({reorderMs:8});try{
  await f.send(1,1,[0x41,1],true);await f.send(2,2,params);await f.send(3,2,[0x7c,0x85,1]);
  await f.send(5,2,[0x7c,0x45,2],true);await f.send(6,3,[0x41,1],true);
  await new Promise(resolve=>setTimeout(resolve,25));assert.equal(f.sent.length,0);
  await f.send(7,4,params);await f.send(8,4,[0x65,1],true);assert.equal(f.gate.openedOnce,true);assert.equal(f.sent.length,2);
  await f.send(9,5,[0x7c,0x81,1]);await f.send(11,5,[0x7c,0x41,2],true);
  await new Promise(resolve=>setTimeout(resolve,25));const before=f.sent.length;
  await f.send(12,6,[0x41,1],true);assert.equal(f.sent.length,before);
  await f.send(13,7,params);await f.send(14,7,[0x65,1],true);assert.equal(f.gate.report().gateKeyFrames,2);assert.ok(f.gate.report().gateDroppedFrames>=4);
 }finally{f.gate.stop();}
});
test('warmup, bounded storage and malformed payloads fail closed without retaining private data',async()=>{
 let now=0;const f=fixture({now:()=>now,warmupMs:500});try{
  await f.send(1,1,[0x41,1],true);await f.send(2,2,params);await f.send(3,2,[0x65,1],true);assert.equal(f.sent.length,0);
  now=600;await f.send(4,3,params);await f.send(5,3,[0x65,1],true);assert.equal(f.gate.report().gateStartMs,600);
  assert.equal(parseRtp(Buffer.from('private')),null);
  assert.equal(inspectFrame([{payload:Buffer.from([24,0,10,1])}]),null);
  assert.equal(inspectFrame([{payload:Buffer.from([0x7c,0x45,1])}]),null);
  await f.send(6,4,[0x41,1],true);
  for(let n=8;n<2100;n++)await f.send(n,5,[0x41,1]);
  assert.ok(f.gate.pending.size<=2048);assert.ok(f.gate.bytes<=2*1024*1024);assert.ok(f.gate.report().gateResyncs>0);
  assert.ok(Object.values(f.gate.report()).every(Number.isSafeInteger));
 }finally{f.gate.stop();}
});
test('startup audio is aligned with the accepted frame rather than its later reordered delivery',async()=>{
 let now=0;const f=fixture({now:()=>now});try{
  await f.send(1,1,[0x41,1],true);
  await f.session.audioSplitter.send(rtp(1,1,[1],true));
  now=20;await f.send(3,2,[0x7c,0x85,1]);await f.send(4,2,[0x7c,0x45,1],true);
  now=25;await f.session.audioSplitter.send(rtp(2,2,[2],true));assert.equal(f.audio(),0);
  now=300;await f.send(2,2,params);assert.equal(f.audio(),1);
  assert.equal(f.gate.audioQueue.length,0);assert.equal(f.gate.audioBytes,0);
 }finally{f.gate.stop();}
});
