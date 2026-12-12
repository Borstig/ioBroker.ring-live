// Shared by Admin and VIS-2. No microphone, recording or persistent media URLs.
export class LiveController {
    constructor({video,command,status=()=>{},change=()=>{},env=globalThis}) {
        Object.assign(this,{video,command,status,change,env});this.generation=0;this.active=false;
        this.visibility=()=>{if(env.document.hidden)this.stop();};
        this.pagehide=()=>this.stop();
        env.document.addEventListener('visibilitychange',this.visibility);
        env.addEventListener('pagehide',this.pagehide);
    }
    async start(id) {
        if(this.active)return;
        const E=this.env;
        if(!E.RTCPeerConnection||!E.MediaStream||!E.crypto?.getRandomValues){this.status('unsupported');return;}
        this.active=true;const generation=++this.generation;this.change(true);this.status('starting');
        let owner,pc;
        try {
        const bytes=E.crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
        const hex=[...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');
        owner=`${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;this.owner=owner;this.id=id;
        pc=new E.RTCPeerConnection({iceServers:[],bundlePolicy:'max-bundle'});this.pc=pc;
        const stream=new E.MediaStream();this.video.srcObject=stream;this.video.hidden=false;
        pc.addTransceiver('video',{direction:'recvonly'});pc.addTransceiver('audio',{direction:'recvonly'});
        pc.ontrack=event=>{if(generation===this.generation){stream.addTrack(event.track);this.video.play().catch(()=>{if(generation===this.generation)this.status('playRequired');});}};
        pc.onconnectionstatechange=()=>{
            if(generation!==this.generation)return;
            if(pc.connectionState==='connected')this.status('playing');
            if(['failed','disconnected','closed'].includes(pc.connectionState)){this.stop();this.status('disconnected');}
        };
            await pc.setLocalDescription(await pc.createOffer());
            await this.gather(pc);
            if(generation!==this.generation)return;
            const answer=await this.request('ringLiveStart',{id,owner,sdp:pc.localDescription.sdp},25000);
            if(generation!==this.generation){if(answer.key)void this.command('ringLiveStop',{id,owner,key:answer.key}).catch(()=>{});return;}
            if(answer.status!=='ready'||typeof answer.sdp!=='string'||answer.sdp.length>65536||!/^[a-f0-9-]{36}$/.test(answer.key||'')) {this.stop();this.status(answer.status||'failed');return;}
            this.key=answer.key;await pc.setRemoteDescription({type:'answer',sdp:answer.sdp});
            if(generation!==this.generation)return;
            this.limit=E.setTimeout(()=>{this.stop();this.status('ended');},120000);
            const pulse=async()=>{
                if(generation!==this.generation)return;
                try{
                    const result=await this.request('ringLivePulse',{id,owner,key:answer.key});
                    if(generation!==this.generation)return;
                    if(!['starting','playing'].includes(result.status)){this.stop();this.status('ended');return;}
                }catch{if(generation===this.generation){this.stop();this.status('disconnected');return;}}
                if(generation===this.generation)this.timer=E.setTimeout(pulse,5000);
            };
            this.timer=E.setTimeout(pulse,5000);
        } catch {if(generation===this.generation){this.stop();this.status('failed');}}
    }
    request(name,data,ms=8000){
        let timer;return Promise.race([this.command(name,data),new Promise((_,reject)=>{timer=this.env.setTimeout(()=>reject(Error('timeout')),ms);})]).finally(()=>this.env.clearTimeout(timer));
    }
    gather(pc){
        if(pc.iceGatheringState==='complete')return Promise.resolve();
        return new Promise(resolve=>{
            const done=()=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',changed);resolve();};
            const changed=()=>{if(pc.iceGatheringState==='complete')done();};
            const timer=setTimeout(done,3000);pc.addEventListener('icegatheringstatechange',changed);
        });
    }
    stop(){
        this.generation++;this.active=false;this.env.clearTimeout(this.timer);this.env.clearTimeout(this.limit);
        const {id,owner,key}=this;if(key)void this.command('ringLiveStop',{id,owner,key}).catch(()=>{});
        this.key=null;
        if(this.pc){this.pc.ontrack=null;this.pc.onconnectionstatechange=null;this.pc.close();this.pc=null;}
        try{this.video.pause();}catch{}
        for(const track of this.video.srcObject?.getTracks()||[])track.stop();
        this.video.srcObject=null;this.video.hidden=true;this.change(false);this.status('idle');
    }
    destroy(){this.stop();this.env.document.removeEventListener('visibilitychange',this.visibility);this.env.removeEventListener('pagehide',this.pagehide);}
}
export const liveMessages={
 de:{idle:'Livevideo mit Ton · endet nach spätestens 2 Minuten.',starting:'Liveverbindung wird aufgebaut …',playing:'Live · mit Kameraton',playRequired:'Bitte die Wiedergabe am Player starten, um Bild und Ton zu hören.',busy:'Ein anderer Live- oder Aufnahmeabruf läuft bereits.',unsupported:'Livevideo wird von diesem Browser oder der Kamera nicht unterstützt.',offline:'Die Kamera ist offline.',blocked:'Ring blockiert das Livebild.',ended:'Livevideo beendet.',disconnected:'Liveverbindung unterbrochen. Bitte erneut starten.',failed:'Liveverbindung fehlgeschlagen. Direkte Netzwerkverbindung zur Kamera-Bridge prüfen.',unavailable:'Der Ring-Empfang ist noch nicht verfügbar.',timeout:'Zeitlimit beim Verbindungsaufbau erreicht.',ffmpegMissing:'Für dieses Kamera-/Browserprofil wird FFmpeg benötigt.'},
 en:{idle:'Live video with audio · ends after at most 2 minutes.',starting:'Connecting live video …',playing:'Live · camera audio',playRequired:'Press play in the player to enable video and audio.',busy:'Another live or recording session is active.',unsupported:'Live video is not supported by this browser or camera.',offline:'Camera is offline.',blocked:'Ring blocks live view.',ended:'Live video ended.',disconnected:'Live connection interrupted. Start again.',failed:'Live connection failed. Check direct network access to the camera bridge.',unavailable:'Ring receiver is not available yet.',timeout:'Connection timed out.',ffmpegMissing:'This camera/browser profile requires FFmpeg.'}
};
