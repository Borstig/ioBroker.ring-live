import { IobWebComponent, defineWebComponent } from '@iobroker/web-components/element';
import { validCamera } from './image-model.mjs';
import { videoStateIds, videoUrl, parseVideoArchive } from './video-model.mjs';
const messages = {
    de: { title:'Videoarchiv', chooseCamera:'Bitte eine Ring-Live-Kamera auswählen.', choose:'Aufnahme auswählen', empty:'Noch keine Videoaufnahmen vorhanden.', unavailable:'Das Videoarchiv ist derzeit nicht verfügbar.', waiting:'Warte auf das Videoarchiv …', preview:'Vorschau – Wiedergabe im Editor deaktiviert', failed:'Video konnte nicht geladen werden. Dateizugriff prüfen oder Video separat öffnen.', removed:'Die ausgewählte Aufnahme ist nicht mehr verfügbar.', open:'Video öffnen', audio:'Mit Tonspur', silent:'Ohne Tonspur', ding:'Klingeln', motion:'Bewegung', manual:'Manuell', player:'Gespeicherte Videoaufnahme' },
    en: { title:'Video archive', chooseCamera:'Select a Ring Live camera.', choose:'Select recording', empty:'No video recordings available yet.', unavailable:'The video archive is currently unavailable.', waiting:'Waiting for the video archive …', preview:'Preview – playback is disabled in the editor', failed:'Video could not be loaded. Check file access or open it separately.', removed:'The selected recording is no longer available.', open:'Open video', audio:'Audio track included', silent:'No audio track', ding:'Doorbell', motion:'Motion', manual:'Manual', player:'Stored video recording' },
};
export class RingVideoArchive extends IobWebComponent {
    #video; #heading; #select; #label; #status; #info; #link;
    #context=''; #selected=''; #initial=true; #removed=false; #shown=''; #signature=''; #failed=false; #entries=[];
    constructor() {
        super();
        const root=this.attachShadow({mode:'open'});
        root.innerHTML=`<style>
            :host{display:block;width:100%;height:100%;font:inherit;color:inherit;container-type:inline-size}:host([hidden]){display:none}*{box-sizing:border-box}[hidden]{display:none!important}
            article{display:flex;flex-direction:column;gap:10px;height:100%;min-height:0;padding:12px;border:1px solid var(--iob-divider,#cbd5e1);border-radius:12px;background:transparent}
            h2{font:inherit;font-weight:600;margin:0}label{display:flex;flex-direction:column;gap:6px;min-width:0;font-size:.9em}
            select{font:inherit;width:100%;min-width:0;min-height:44px;padding:8px;border:1px solid var(--iob-divider,#cbd5e1);border-radius:8px;color:inherit;background:var(--iob-paper,#fff)}
            video{display:block;flex:1;min-width:0;min-height:80px;width:100%;height:100%;object-fit:contain;background:#090e18;border-radius:8px}
            footer{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:.85em}footer span{color:var(--iob-text-secondary,#64748b)}
            a{display:inline-flex;align-items:center;min-height:44px;color:var(--iob-primary,#1769aa)}a:focus-visible,select:focus-visible,video:focus-visible{outline:3px solid var(--iob-primary,#1769aa);outline-offset:3px}
            p{margin:0;font-size:.9em;overflow-wrap:anywhere}
        </style><article><h2></h2><label><span></span><select></select></label><video controls playsinline preload="none" width="640" height="360"></video><footer><span></span><a target="_blank" rel="noopener noreferrer" hidden></a></footer><p role="status" aria-live="polite"></p></article>`;
        this.#heading=root.querySelector('h2');this.#video=root.querySelector('video');this.#select=root.querySelector('select');this.#label=root.querySelector('label span');this.#info=root.querySelector('footer span');this.#link=root.querySelector('a');this.#status=root.querySelector('p');
        this.#select.addEventListener('change',()=>{
            if(this.editMode)return;
            this.#selected=this.#entries.some(e=>e.file===this.#select.value)?this.#select.value:'';
            this.#removed=false;this.#initial=false;this.render();
        });
        this.#video.addEventListener('error',()=>{this.#failed=true;this.render();});
        this.#video.addEventListener('loadeddata',()=>{this.#failed=false;this.render();});
    }
    getStateIds(settings){return videoStateIds(settings);}
    #resetMedia(){
        try{this.#video.pause();}catch{}
        this.#video.removeAttribute('src');
        try{this.#video.load();}catch{}
        this.#shown='';this.#failed=false;
    }
    disconnectedCallback(){this.#resetMedia();super.disconnectedCallback();}
    render(){
        if(!this.#video)return;
        const s=this.settings,w=messages[this.systemLang==='de'?'de':'en'];
        const context=`${s.camera}/${s.fileServer}`;
        if(context!==this.#context){this.#context=context;this.#selected='';this.#initial=true;this.#removed=false;this.#signature='';this.#resetMedia();}
        const archive=parseVideoArchive(this.states[`${s.camera}.Video.archive`]?.val,s.camera);
        this.#entries=archive.entries;
        if(this.#initial&&archive.entries.length){this.#selected=archive.entries[0].file;this.#initial=false;}
        if(archive.known&&this.#selected&&!archive.entries.some(e=>e.file===this.#selected)){this.#selected='';this.#removed=true;}
        const entry=archive.entries.find(e=>e.file===this.#selected);
        const formatter=new Intl.DateTimeFormat(this.systemLang,{dateStyle:'short',timeStyle:'medium'});
        const signature=JSON.stringify([archive.entries,this.systemLang]);
        if(signature!==this.#signature){
            this.#signature=signature;
            const option=(text,value)=>{const node=document.createElement('option');node.textContent=text;node.value=value;return node;};
            const options=[option(w.choose,'')];
            for(const e of archive.entries)options.push(option(`${w[e.kind]} · ${formatter.format(e.eventAt)} · ${Math.round(e.duration)} s`,e.file));
            this.#select.replaceChildren(...options);
        }
        this.#select.value=this.#selected;
        this.#select.disabled=this.editMode||!archive.entries.length;
        this.#label.textContent=w.choose;
        const name=this.states[`${s.camera}.Info.description`]?.val;
        this.#heading.textContent=String(s.caption||`${name||''}${name?' · ':''}${w.title}`);
        this.#heading.hidden=s.showTitle===false;
        const url=entry&&videoUrl(s.camera,entry.file,import.meta.url,s.fileServer);
        const mediaUrl=this.editMode?null:url;
        if((mediaUrl||'')!==this.#shown){this.#resetMedia();if(mediaUrl){this.#shown=mediaUrl;this.#video.src=mediaUrl;}}
        this.#video.hidden=!url||this.editMode;
        this.#video.controls=!this.editMode;
        this.#video.setAttribute('aria-label',`${w.player}${name?` – ${name}`:''}`);
        this.#info.textContent=entry?`${entry.hasAudio?w.audio:w.silent} · ${Math.round(entry.duration)} s`:'';
        this.#info.hidden=s.showInfo===false||!entry;
        this.#link.textContent=w.open;
        this.#link.hidden=s.showOpen===false||!url||this.editMode;
        if(url&&!this.editMode)this.#link.href=url;else this.#link.removeAttribute('href');
        this.#status.textContent=!validCamera(s.camera)?w.chooseCamera:!this.socket?w.waiting:this.editMode?w.preview:!archive.known?w.waiting:!archive.available?w.unavailable:this.#failed?w.failed:this.#removed?w.removed:!archive.entries.length?w.empty:!entry?w.choose:'';
    }
}
defineWebComponent('iob-ring-live-videos',RingVideoArchive);
