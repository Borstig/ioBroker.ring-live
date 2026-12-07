'use strict';
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');
const FIELDS = ['packets','duplicates','outOfOrder','gaps','recovered','unrecovered','keyFrames','forwarded','sendErrors','ffmpegMissed','decoderErrors','jitterOverruns','delayFlushes','bufferLimited','gateDuplicates','gateLate','gateDroppedFrames','gateKeyFrames','gateResyncs','gateStartMs'];
function safeVideoReport(value) {
    if (!value || typeof value !== 'object') return {};
    return Object.fromEntries(FIELDS.filter(key => Number.isSafeInteger(value[key]) && value[key] >= 0 && value[key] <= 100000000).map(key => [key, value[key]]));
}
class VideoPackets {
    constructor() { this.counts=Object.fromEntries(FIELDS.map(key=>[key,0]));this.streams=new Map();this.cleanup=[];this.stopped=false; }
    packet(packet) {
        if(this.stopped)return;
        const h=packet?.header;if(!Number.isInteger(h?.sequenceNumber)||h.sequenceNumber<0||h.sequenceNumber>65535||!Number.isInteger(h.ssrc))return;
        this.counts.packets++;
        let stream=this.streams.get(h.ssrc);
        if(!stream){if(this.streams.size>=4)return;stream={high:null,seen:new Set(),missing:new Set(),keyTime:null};this.streams.set(h.ssrc,stream);}
        let number=h.sequenceNumber;
        if(stream.high!==null){let delta=(number-(stream.high&65535)+65536)%65536;if(delta>32767)delta-=65536;number=stream.high+delta;}
        if(stream.seen.has(number)){this.counts.duplicates++;return;}
        stream.seen.add(number);
        if(stream.high!==null&&number<stream.high){this.counts.outOfOrder++;if(stream.missing.delete(number))this.counts.recovered++;}
        if(stream.high!==null&&number>stream.high+1){this.counts.gaps+=number-stream.high-1;for(let n=Math.max(stream.high+1,number-4096);n<number;n++)stream.missing.add(n);}
        if(stream.high===null||number>stream.high)stream.high=number;
        if(stream.seen.size>8192)for(const n of stream.seen)if(n<stream.high-4096)stream.seen.delete(n);
        if(stream.missing.size>8192)for(const n of stream.missing)if(n<stream.high-4096)stream.missing.delete(n);
        const payload=packet.payload;
        if(Buffer.isBuffer(payload)&&payload.length){const type=payload[0]&31;const idr=type===5||(type===28&&payload.length>1&&(payload[1]&128)&&(payload[1]&31)===5);if(idr&&stream.keyTime!==h.timestamp){this.counts.keyFrames++;stream.keyTime=h.timestamp;}}
    }
    log(value) {
        if(this.stopped)return;
        const text=Buffer.isBuffer(value)?value.toString('utf8'):typeof value==='string'?value:'';
        for(const match of text.matchAll(/RTP: missed (\d+) packets/gi))this.counts.ffmpegMissed+=Math.min(Number(match[1]),1000000);
        this.counts.decoderErrors+=(text.match(/error while decoding|non-existing PPS|decode_slice_header error/gi)||[]).length;
        this.counts.jitterOverruns+=(text.match(/jitter buffer full/gi)||[]).length;
        this.counts.delayFlushes+=(text.match(/max delay reached/gi)||[]).length;
        this.counts.bufferLimited+=(text.match(/attempted to set receive buffer[\s\S]{0,150}only ended up/gi)||[]).length;
        // Never retain raw FFmpeg output, device names, SDP or media payloads.
    }
    async attach(session, file) {
        if(session.onVideoRtp?.subscribe){const subscription=session.onVideoRtp.subscribe(packet=>{try{this.packet(packet);}catch{}});this.cleanup.push(()=>subscription.unsubscribe());}
        const splitter=session.videoSplitter;
        if(splitter&&typeof splitter.send==='function'){
            const original=splitter.send,observer=this;
            const hook=function(...args){observer.counts.forwarded++;return original.apply(this,args);};
            splitter.send=hook;this.cleanup.push(()=>{if(splitter.send===hook)splitter.send=original;});
            if(splitter.socket?.on){const listener=()=>{this.counts.sendErrors++;};splitter.socket.on('error',listener);this.cleanup.push(()=>splitter.socket.removeListener('error',listener));}
        }
        const req=createRequire(require.resolve('@tsightler/ring-client-api'));
        const {FfmpegProcess}=await import(pathToFileURL(req.resolve('@homebridge/camera-utils')).href);
        if(this.stopped)return;
        const original=FfmpegProcess.prototype.writeStdin,observer=this;
        const hook=function(...args){
            if(this.options?.ffmpegArgs?.includes(file)&&this.ff?.stderr){
                const stream=this.ff.stderr,listener=chunk=>{try{observer.log(chunk);}catch{}};
                stream.on('data',listener);observer.cleanup.push(()=>stream.removeListener('data',listener));
            }
            return original.apply(this,args);
        };
        FfmpegProcess.prototype.writeStdin=hook;
        this.cleanup.push(()=>{if(FfmpegProcess.prototype.writeStdin===hook)FfmpegProcess.prototype.writeStdin=original;});
    }
    report() { return safeVideoReport({...this.counts,unrecovered:Math.max(0,this.counts.gaps-this.counts.recovered)}); }
    stop(){this.stopped=true;for(const cleanup of this.cleanup.splice(0).reverse())cleanup();this.streams.clear();}
}
module.exports={VideoPackets,safeVideoReport};
