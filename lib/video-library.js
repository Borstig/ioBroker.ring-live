'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { validId } = require('./device-info');
const { safeVideoReport } = require('./video-packets');
const { mp4Info, MAX_VIDEO_BYTES, durationValue } = require('./video-capture');
const DAY = 86400000;
const FILE = /^videos\/(doorbell_[0-9]+|camera_[0-9]+)_([0-9]{10,16})_[a-f0-9-]{36}\.mp4$/;
const bounded = (v, fallback, min, max) => Number.isInteger(v) && v >= min && v <= max ? v : fallback;
function validEntry(e) {
    const m = typeof e?.file === 'string' && FILE.exec(e.file);
    return !!m && m[1] === e.deviceId && Number(m[2]) === e.eventAt && ['manual', 'ding', 'motion'].includes(e.kind) &&
        Number.isSafeInteger(e.eventAt) && e.eventAt > 0 && Number.isSafeInteger(e.receivedAt) && e.receivedAt >= e.eventAt &&
        Number.isFinite(e.duration) && e.duration > 0 && e.duration <= 65 && typeof e.hasAudio === 'boolean' &&
        Number.isSafeInteger(e.bytes) && e.bytes >= 24 && e.bytes <= MAX_VIDEO_BYTES;
}
class VideoLibrary {
    constructor(adapter, directory, request, config = {}, options = {}) {
        this.adapter = adapter; this.directory = directory; this.request = request; this.now = options.now || Date.now;
        this.days = bounded(config.videoRetentionDays, 7, 1, 365);
        this.bytes = bounded(config.videoMaxMegabytes, 250, 50, 2000) * 1024 * 1024;
        this.seconds = durationValue(config.videoDurationSeconds);
        this.cooldown = bounded(config.videoCooldownSeconds, 60, 30, 3600) * 1000;
        this.enabled = Object.fromEntries(['ding', 'motion'].map(kind => [kind, new Set((Array.isArray(config[kind === 'ding' ? 'videoDingCameras' : 'videoMotionCameras']) ? config[kind === 'ding' ? 'videoDingCameras' : 'videoMotionCameras'] : []).filter(validId))]));
        this.diagnostics = new Map(); this.entries = []; this.devices = new Set(); this.status = new Map(); this.last = new Map();
        this.available = false; this.stopped = false; this.busy = false; this.queue = Promise.resolve();
    }
    async open() {
        try {
            await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
            const filename = path.join(this.directory, 'video-archive.json');
            try {
                if ((await fs.stat(filename)).size > 256000) throw Error();
                const data = JSON.parse(await fs.readFile(filename, 'utf8'));
                if (data.version !== 1 || !Array.isArray(data.entries) || data.entries.length > 200 || !data.entries.every(validEntry) || new Set(data.entries.map(e => e.file)).size !== data.entries.length) throw Error();
                this.entries = data.entries.map(e => Object.fromEntries(['file','deviceId','eventAt','receivedAt','kind','duration','hasAudio','bytes'].map(k => [k,e[k]]))).sort((a,b) => a.eventAt-b.eventAt);
            } catch (error) { if (error.code !== 'ENOENT') throw error; }
            let files = [];
            try { files = await this.adapter.readDirAsync(this.adapter.namespace, 'videos'); }
            catch (error) { if (!/ENOENT|not exist|not found/i.test(`${error.code} ${error.message}`)) throw error; }
            const present = new Set(files.filter(f => !f.isDir).map(f => `videos/${f.file}`));
            const keep = new Set(this.entries.map(e => e.file));
            for (const file of present) if (FILE.test(file) && !keep.has(file)) await this.remove(file);
            this.entries = this.entries.filter(e => present.has(e.file));
            const sizes = new Map(files.filter(f => !f.isDir && Number.isSafeInteger(f.stats?.size)).map(f => [`videos/${f.file}`, f.stats.size]));
            for (const entry of this.entries) if (sizes.has(entry.file)) {
                const size = sizes.get(entry.file); if (size < 24 || size > MAX_VIDEO_BYTES) throw Error(); entry.bytes = size;
            }
            for (const e of this.entries) this.last.set(e.deviceId, e.eventAt);
            await this.prune(); await this.save(); this.available = true;
        } catch { this.adapter.log.warn('Videoarchiv nicht verfügbar. Klingeln und Bilder laufen weiter.'); }
    }
    async create(id) {
        if (!validId(id)) throw Error(); this.devices.add(id);
        await this.adapter.extendObjectAsync(`${id}.Video`, { type:'channel', common:{name:'Kurze Videoaufnahmen'},native:{} });
        const definitions = { request:['boolean','button','Video aufnehmen',true], status:['string','text','Aufnahmestatus'], url:['string','url','Neueste Videoaufnahme'], receivedAt:['number','value.time','Video gespeichert am'], duration:['number','value','Tatsächliche Dauer (Sekunden)'], hasAudio:['boolean','indicator','Tonspur enthalten'], archive:['string','json','Gespeicherte Videos für Visualisierungen (Metadaten)'], diagnostics:['string','json','Letzter Videoabruf: Paketzähler ohne Bilddaten oder Zugangsdaten'] };
        for (const [key,[type,role,name,write]] of Object.entries(definitions)) await this.adapter.extendObjectAsync(`${id}.Video.${key}`,{type:'state',common:{type,role,name,read:true,write:!!write},native:{}});
        await this.adapter.setStateAsync(`${id}.Video.request`,false,true); await this.publish(id);
    }
    async publish(id) {
        if (this.stopped || !this.devices.has(id)) return;
        const entry = this.entries.filter(e => e.deviceId === id && e.eventAt >= this.now()-this.days*DAY).at(-1);
        const archive = { version:1, available:this.available, entries:this.available ? this.entries.filter(e=>e.deviceId===id&&validEntry(e)&&e.eventAt>=this.now()-this.days*DAY).slice(-200).reverse().map(e=>({file:`${this.adapter.namespace}/${e.file}`,eventAt:e.eventAt,receivedAt:e.receivedAt,kind:e.kind,duration:e.duration,hasAudio:e.hasAudio})) : [] };
        const values = {diagnostics:JSON.stringify(this.diagnostics.get(id)||{}),status:this.status.get(id)||(entry?'saved':'idle'),duration:entry?.duration??null,hasAudio:entry?.hasAudio??false,receivedAt:entry?.receivedAt??null,url:entry?`/files/${this.adapter.namespace}/${entry.file}`:'',archive:JSON.stringify(archive)};
        try { for (const [key,value] of Object.entries(values)) await this.adapter.setStateAsync(`${id}.Video.${key}`,value,true); }
        catch { this.adapter.log.debug('Video-Datenpunkte konnten nicht aktualisiert werden.'); }
    }
    async save() {
        const filename=path.join(this.directory,'video-archive.json'),tmp=`${filename}.${randomUUID()}.tmp`;
        try { await fs.writeFile(tmp,JSON.stringify({version:1,entries:this.entries}),{mode:0o600,flag:'wx'});await fs.rename(tmp,filename); }
        finally { await fs.unlink(tmp).catch(()=>{}); }
    }
    async remove(file) {
        if(!FILE.test(file))throw Error();
        try { await this.adapter.delFileAsync(this.adapter.namespace,file); }
        catch(error){if(!/ENOENT|not exist|not found/i.test(`${error.code} ${error.message}`))throw error;}
    }
    async prune(reserve=0) {
        let bytes=this.entries.reduce((n,e)=>n+e.bytes,0);
        while(this.entries.length&&(this.entries[0].eventAt<this.now()-this.days*DAY||bytes+reserve>this.bytes||this.entries.length+(reserve?1:0)>200)){
            const entry=this.entries[0];await this.remove(entry.file);this.entries.shift();bytes-=entry.bytes;
        }
    }
    schedule(id,kind,eventAt,after=Promise.resolve()) {
        if(this.stopped||this.busy||!this.available||!this.enabled[kind]?.has(id)||eventAt-(this.last.get(id)||0)<this.cooldown)return;
        // Reserve one slot before waiting for this event's image. No unbounded queue.
        this.busy=true;this.last.set(id,eventAt);this.status.set(id,'queued');
        this.queue=this.queue.then(async()=>{
            // Include images queued while an earlier image was still being fetched.
            for (let attempt=0;attempt<4;attempt++) {
                const waiting=typeof after==='function'?after():after;
                await Promise.resolve(waiting).catch(()=>{});
                if(this.stopped)return;
                if(typeof after!=='function'||after()===waiting)break;
            }
            if(!this.stopped)await this.capture(id,kind,eventAt);
        }).finally(()=>{this.busy=false;});
        this.queue=this.queue.catch(()=>{});
    }
    trigger(id) {
        if(this.stopped||!this.available||!this.devices.has(id))return Promise.resolve({status:'unavailable'});
        if(this.busy)return Promise.resolve({status:'busy'});
        this.busy=true;
        const operation=this.queue.then(()=>this.capture(id,'manual',this.now())).finally(()=>{this.busy=false;});
        this.queue=operation.catch(()=>{});return operation;
    }
    async capture(id,kind,eventAt) {
        if(this.stopped)return {status:'stopped'};
        this.status.set(id,'recording');await this.publish(id);
        try {
            const result=await this.request(id,this.seconds);
            const report=safeVideoReport(result?.diagnostics);this.diagnostics.set(id,report);
            if(report.decoderErrors||report.ffmpegMissed||report.jitterOverruns)this.adapter.log.warn(`Videoübertragung: ${report.unrecovered||0} nicht nachgelieferte Sequenzlücken, ${report.ffmpegMissed||0} von FFmpeg vermisste Pakete, ${report.decoderErrors||0} Decoderfehler. Details unter Video.diagnostics.`);
            if(this.stopped)return {status:'stopped'};
            const info=mp4Info(result?.buffer);
            if(result?.status!=='ready'||!info){this.status.set(id,result?.status==='ready'?'invalidVideo':result?.status||'failed');return {status:this.status.get(id)};}
            const receivedAt=this.now();if(eventAt>receivedAt||eventAt<receivedAt-this.days*DAY)return {status:'expired'};
            await this.prune(result.buffer.length);await this.save();
            await this.adapter.setForeignObjectNotExistsAsync(this.adapter.namespace,{type:'meta',common:{name:'Ring Live media',type:'meta.user'},native:{}});
            const entry={file:`videos/${id}_${eventAt}_${randomUUID()}.mp4`,deviceId:id,kind,eventAt,receivedAt,bytes:result.buffer.length,...info};
            await this.adapter.writeFileAsync(this.adapter.namespace,entry.file,result.buffer);this.entries.push(entry);
            try{await this.save();}catch{this.entries.pop();await this.remove(entry.file);throw Error();}
            this.status.set(id,'saved');return {status:'saved'};
        } catch { this.status.set(id,'failed');this.available=false;this.adapter.log.warn('Videoarchiv angehalten. Klingeln und Bilder laufen weiter.');return {status:'failed'}; }
        finally { for(const device of this.devices)await this.publish(device); }
    }
    view(id,page=0) {
        const entries=this.entries.filter(e=>e.deviceId===id&&e.eventAt>=this.now()-this.days*DAY).slice().reverse();
        const index=Math.min(Number.isInteger(page)&&page>=0&&page<20?page:0,Math.max(0,Math.ceil(entries.length/10)-1));
        return {available:this.available,status:this.status.get(id)||(entries.length?'saved':'idle'),seconds:this.seconds,days:this.days,maxMegabytes:this.bytes/1024/1024,enabled:{ding:this.enabled.ding.has(id),motion:this.enabled.motion.has(id)},total:entries.length,page:index,
            entries:entries.slice(index*10,index*10+10).map(e=>({...e,key:e.file.slice(7),url:`/files/${this.adapter.namespace}/${e.file}`,file:undefined,deviceId:undefined}))};
    }
    async deleteEntry(id,key,confirmed) {
        if(this.stopped||!this.available||confirmed!==true||!validId(id)||typeof key!=='string'||!FILE.test(`videos/${key}`))throw Error();
        const operation=this.queue.then(async()=>{
            const entry=this.entries.find(e=>e.deviceId===id&&e.file===`videos/${key}`);if(!entry||this.stopped||!this.available)throw Error();
            await this.remove(entry.file);this.entries=this.entries.filter(e=>e!==entry);
            try{await this.save();}catch{this.available=false;await this.publish(id);throw Error();}
            await this.publish(id);
        });this.queue=operation.catch(()=>{});return operation;
    }
    cleanup() {
        if(this.stopped||!this.available||this.busy)return;
        this.queue=this.queue.then(async()=>{await this.prune();await this.save();for(const id of this.devices)await this.publish(id);}).catch(async()=>{this.available=false;for(const id of this.devices)await this.publish(id);});
    }
    async stop(){this.stopped=true;await this.queue;}
}
module.exports={VideoLibrary,validEntry,FILE};
