'use strict';
const { randomUUID } = require('node:crypto');
const { prepareFfmpeg } = require('./hd-snapshot');
const dgram = require('node:dgram');
const { VideoStartGate } = require('./video-start-gate');
const KEY = /^[a-f0-9-]{36}$/;
function validOffer(sdp) {
    if (typeof sdp !== 'string' || sdp.length > 65536 || !sdp.startsWith('v=0')) return false;
    const sections = sdp.split(/\r?\nm=/).slice(1);
    return sections.length === 2 && sections.every(s => /^(audio|video) [1-9][0-9]* /.test(s) && (s.match(/(?:^|\r?\n)a=(?:recvonly|sendrecv|sendonly|inactive)(?=\r?\n|$)/g)||[]).length===1 && /(?:^|\r?\n)a=recvonly(?:\r?\n|$)/.test(s)) && sections.some(s=>s.startsWith('video ')) && sections.some(s=>s.startsWith('audio '));
}
// Keep only codecs whose encoded payload can be forwarded without transcoding.
// Werift's matcher compares MIME names, so explicitly remove other H.264
// profiles rather than announcing a baseline profile for a High-profile stream.
function compatibleOffer(offer, ringSdp) {
    const parts=offer.split(/\r?\nm=/);
    const ringVideo=ringSdp.split(/\r?\nm=/).find(s=>s.startsWith('video '))||'';
    const ringPt=/a=rtpmap:(\d+) H264\/90000/i.exec(ringVideo)?.[1];
    const ringFmtp=ringPt&&new RegExp(`a=fmtp:${ringPt} ([^\\r\\n]+)`).exec(ringVideo)?.[1]||'';
    const profile=/profile-level-id=([a-f0-9]{6})/i.exec(ringFmtp)?.[1]?.toLowerCase();
    if(!ringPt||!profile||!/packetization-mode=1/.test(ringFmtp))return null;
    const opus=/ opus\//i.test(ringSdp);
    let transcode=false,outputFmtp=ringFmtp;
    for(let i=1;i<parts.length;i++) {
        const section=parts[i],kind=section.split(' ')[0];
        const maps=[...section.matchAll(/a=rtpmap:(\d+) ([^\r\n]+)/gi)];
        let selected=maps.find(([,pt,codec])=>{
            if(kind==='audio')return opus?/^opus\/48000\/2$/i.test(codec):/^PCMU\/8000(?:\/1)?$/i.test(codec);
            if(!/^H264\/90000$/i.test(codec))return false;
            const fmtp=new RegExp(`a=fmtp:${pt} ([^\\r\\n]+)`).exec(section)?.[1]||'';
            const offered=/profile-level-id=([a-f0-9]{6})/i.exec(fmtp)?.[1]?.toLowerCase();
            return offered?.slice(0,4)===profile.slice(0,4)&&/packetization-mode=1/.test(fmtp)&&
                (parseInt(offered.slice(4),16)>=parseInt(profile.slice(4),16)||/level-asymmetry-allowed=1/.test(fmtp));
        });
        if(!selected&&kind==='video') {
            selected=maps.find(([,pt,codec])=>{
                const fmtp=new RegExp(`a=fmtp:${pt} ([^\\r\\n]+)`).exec(section)?.[1]||'';
                return /^H264\/90000$/i.test(codec)&&/packetization-mode=1/.test(fmtp)&&/profile-level-id=42[a-f0-9]{2}(?:1f|2[0-9a-f]|3[0-9a-f])/i.test(fmtp);
            });
            if(selected){transcode=true;outputFmtp=new RegExp(`a=fmtp:${selected[1]} ([^\\r\\n]+)`).exec(section)[1];}
        }
        if(!selected)return null;
        const pt=selected[1],lines=section.split(/\r?\n/);lines[0]=lines[0].split(' ').slice(0,3).join(' ')+' '+pt;
        parts[i]=lines.filter(line=>{const m=/^a=(?:rtpmap|fmtp|rtcp-fb):(\d+) /.exec(line);return !m||m[1]===pt;}).join('\r\n');
    }
    return {sdp:parts.join('\r\nm='),opus,fmtp:outputFmtp,transcode};
}
// One ephemeral, receive-only browser session. SDP and media never enter files,
// states or logs. Existing doorbell reception does not depend on this lifetime.
class LiveVideo {
    constructor(options={}) { this.rtc=options.rtc||require('werift'); this.prepare=options.prepare||prepareFfmpeg; this.now=options.now||Date.now; this.active=null; this.maxMs=options.maxMs||120000; this.leaseMs=options.leaseMs||20000; }
    async start(camera, owner, offer) {
        if (!KEY.test(owner||'') || !validOffer(offer)) return {status:'invalidRequest'};
        if (this.active) return {status:'busy'};
        if (!camera?.startLiveCall) return {status:'unsupported'};
        if (camera.isOffline) return {status:'offline'};
        if (camera.data?.settings?.live_view_disabled) return {status:'blocked'};
        const a={owner,key:randomUUID(),started:this.now(),last:this.now(),subs:[],status:'starting',timers:[]}; this.active=a;
        a.timer=setInterval(()=>{if(this.now()-a.started>=this.maxMs||this.now()-a.last>=this.leaseMs)this.close(a);},1000); a.timer.unref?.();
        let rejectCancel;
        const cancel = new Promise((_,reject)=>{rejectCancel=reject;}); a.cancel=()=>rejectCancel(Error('cancelled'));
        const deadline=setTimeout(()=>this.close(a),18000);
        try {
            // A late Ring call is stopped even when the browser has already gone.
            const pending=Promise.resolve(camera.startLiveCall()).then(s=>{if(this.active!==a){s.stop();throw Error();}a.session=s;return s;});
            const session=await Promise.race([pending,cancel]);
            const ringSdp=await Promise.race([new Promise(resolve=>a.subs.push(session.connection.onCallAnswered.subscribe(resolve))),cancel]);
            if(typeof ringSdp!=='string'||ringSdp.length>65536)throw Error();
            const {RTCPeerConnection,RTCRtpCodecParameters,MediaStreamTrack}=this.rtc;
            const selected=compatibleOffer(offer,ringSdp);
            if(!selected){this.close(a);return {status:'unsupported'};}
            const {opus,fmtp}=selected;
            if(selected.transcode&&!await Promise.race([this.prepare(),cancel])){this.close(a);return {status:'ffmpegMissing'};}
            if(this.active!==a)throw Error();
            a.pc=new RTCPeerConnection({iceServers:[],bundlePolicy:'max-bundle',codecs:{audio:[new RTCRtpCodecParameters(opus?{mimeType:'audio/opus',clockRate:48000,channels:2}:{mimeType:'audio/PCMU',clockRate:8000,channels:1,payloadType:0})],video:[new RTCRtpCodecParameters({mimeType:'video/H264',clockRate:90000,parameters:fmtp||'packetization-mode=1;profile-level-id=640029;level-asymmetry-allowed=1',rtcpFeedback:[{type:'nack'},{type:'nack',parameter:'pli'}]})]}});
            const audio=new MediaStreamTrack({kind:'audio'}), video=new MediaStreamTrack({kind:'video'});
            a.pc.addTransceiver(audio,{direction:'sendonly'});const transceiver=a.pc.addTransceiver(video,{direction:'sendonly'});
            a.subs.push(a.pc.connectionStateChange.subscribe(state=>{
                if(this.active!==a)return;
                if(state==='connected'){a.status='playing';a.gate.arm();session.requestKeyFrame();}
                if(['failed','closed'].includes(state))this.close(a);
            }));
            let lastPli=0;
            a.subs.push(transceiver.sender.onRtcp.subscribe(()=>{if(this.now()-lastPli<1000)return;lastPli=this.now();try{session.requestKeyFrame();}catch{}}));
            const feed={videoSplitter:{send:buffer=>video.writeRtp(buffer)},audioSplitter:{send:buffer=>audio.writeRtp(buffer)},connection:selected.transcode?undefined:session.connection,requestKeyFrame:()=>session.requestKeyFrame()};
            a.gate=new VideoStartGate({onError:()=>this.close(a)});a.gate.attach(feed);
            if(!selected.transcode)a.subs.push(session.onVideoRtp.subscribe(packet=>{if(this.active===a&&a.status==='playing')void feed.videoSplitter.send(packet.serialize());}));
            a.subs.push(session.onAudioRtp.subscribe(packet=>{if(this.active===a&&a.status==='playing')void feed.audioSplitter.send(packet.serialize());}));
            a.subs.push(session.onCallEnded.subscribe(()=>this.close(a)));
            await Promise.race([a.pc.setRemoteDescription({type:'offer',sdp:selected.sdp}),cancel]);
            const answer=await a.pc.createAnswer();await Promise.race([a.pc.setLocalDescription(answer),cancel]);
            if(this.active!==a)throw Error();
            if(selected.transcode){
                // Only a loopback UDP socket; no extra HTTP service or external listener.
                a.udp=dgram.createSocket('udp4');
                a.udp.on('error',()=>this.close(a));
                a.udp.on('message',buffer=>{if(this.active===a&&a.status==='playing')void feed.videoSplitter.send(buffer);});
                await Promise.race([new Promise(resolve=>a.udp.bind(0,'127.0.0.1',resolve)),cancel]);
                if(this.active!==a)throw Error();
                a.inputGate=new VideoStartGate({onError:()=>this.close(a)});
                if(!a.inputGate.attach(session))throw Error();
                await Promise.race([session.startTranscoding({
                    input:['-fflags','+genpts+discardcorrupt','-err_detect:v','explode','-ec:v','0','-reorder_queue_size','2048','-max_delay','1000000','-buffer_size','4194304'],
                    video:['-vf',"scale=w='min(1280,iw)':h='min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,fps=15",'-c:v','libx264','-preset','ultrafast','-tune','zerolatency','-profile:v','baseline','-x264-params','repeat-headers=1','-level:v','3.1','-pix_fmt','yuv420p','-bf','0','-g','15','-crf','25','-maxrate','2M','-bufsize','4M'],
                    audio:['-an'],output:['-f','rtp',`rtp://127.0.0.1:${a.udp.address().port}?pkt_size=1200`]
                }),cancel]);
                if(this.active!==a)throw Error();
                a.inputGate.arm();
            }
            const sdp=a.pc.localDescription.sdp;
            if(!/m=video [1-9]/.test(sdp)||!/m=audio [1-9]/.test(sdp)) {this.close(a);return {status:'unsupported'};}
            a.timers.push(setTimeout(()=>{if(a.status!=='playing')this.close(a);},15000));
            a.timers.push(setInterval(()=>{if(this.active===a&&a.status==='playing')try{session.requestKeyFrame();}catch{}},4000));
            return {status:'ready',key:a.key,sdp,seconds:Math.ceil(this.maxMs/1000)};
        } catch {this.close(a);return {status:'failed'};}
        finally {clearTimeout(deadline);}
    }
    control(owner,key,stop=false) {
        const a=this.active;
        if(!a||a.owner!==owner||!KEY.test(key||'')||key!==a.key)return {status:'stopped'};
        if(stop){this.close(a);return {status:'stopped'};}
        a.last=this.now();return {status:a.status,seconds:Math.max(0,Math.ceil((this.maxMs-(this.now()-a.started))/1000))};
    }
    close(a=this.active) {
        if(!a||this.active!==a)return;
        this.active=null;clearInterval(a.timer);a.cancel?.();
        for(const timer of a.timers){clearTimeout(timer);clearInterval(timer);}
        for(const sub of a.subs)try{sub.unsubscribe?.();sub.unSubscribe?.();}catch{}
        a.inputGate?.stop();a.gate?.stop();try{a.udp?.close();}catch{}try{a.session?.stop();}catch{}
        try{Promise.resolve(a.pc?.close()).catch(()=>{});}catch{}
    }
}
module.exports={LiveVideo,validOffer,compatibleOffer};
