import {IobWebComponent,defineWebComponent} from '@iobroker/web-components/element';
import {validCamera} from './image-model.mjs';
import {LiveController,liveMessages} from './live-controller.mjs';
export class RingLiveVideo extends IobWebComponent {
    constructor(){
        super();const root=this.attachShadow({mode:'open'});
        root.innerHTML=`<style>
        :host{display:block;width:100%;height:100%;color:inherit;font:inherit}[hidden]{display:none!important}*{box-sizing:border-box}
        article{height:100%;display:flex;flex-direction:column;gap:10px;padding:12px;border:1px solid var(--iob-divider,#cbd5e1);border-radius:12px}
        header{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}h2{font:inherit;font-weight:600;margin:0}
        button{font:inherit;color:var(--iob-primary,#1769aa);background:var(--iob-paper,#fff);border:1px solid currentColor;border-radius:8px;min-height:44px;padding:8px 14px;cursor:pointer}button:disabled{opacity:.55;cursor:default}
        button:focus-visible,video:focus-visible{outline:3px solid var(--iob-primary,#1769aa);outline-offset:3px}
        video{display:block;flex:1;min-height:80px;width:100%;min-width:0;object-fit:contain;background:#090e18;border-radius:8px}p{font-size:.9em;margin:0;overflow-wrap:anywhere}
        </style><article><header><h2></h2><button type="button"></button></header><video controls playsinline hidden aria-label="Livevideo"></video><p role="status" aria-live="polite"></p></article>`;
        this.heading=root.querySelector('h2');this.button=root.querySelector('button');this.video=root.querySelector('video');this.statusNode=root.querySelector('p');this.code='idle';this.context='';
        this.button.addEventListener('click',()=>{
            if(this.editMode)return;
            if(this.player?.active)this.player.stop();else if(this.player)void this.player.start(this.settings.camera.split('.').at(-1));
        });
    }
    getStateIds(s){return validCamera(s.camera)?[`${s.camera}.Info.description`]:[];}
    disconnectedCallback(){this.player?.destroy();this.player=null;super.disconnectedCallback();}
    render(){
        if(!this.button)return;
        const s=this.settings,de=this.systemLang==='de',camera=validCamera(s.camera),context=`${s.camera}/${this.editMode}`;
        if(this.context!==context){this.player?.destroy();this.player=null;this.context=context;this.code='idle';}
        if(camera&&!this.editMode&&this.socket&&!this.player){
            const namespace=s.camera.split('.').slice(0,2).join('.');
            this.player=new LiveController({video:this.video,command:(command,data)=>this.socket.sendTo(namespace,command,data),status:code=>{this.code=code;this.labels();},change:()=>this.labels()});
        }
        if(this.editMode||!this.socket)this.player?.stop();
        this.heading.hidden=s.showTitle===false;
        this.heading.textContent=String(s.caption||this.states[`${s.camera}.Info.description`]?.val||(de?'Livevideo mit Ton':'Live video with audio'));
        this.button.disabled=!camera||this.editMode||!this.socket;this.labels();
        if(!camera)this.statusNode.textContent=de?'Bitte eine Ring-Live-Kamera auswählen.':'Select a Ring Live camera.';
        else if(this.editMode)this.statusNode.textContent=de?'Vorschau – Livevideo im Editor deaktiviert.':'Preview – live video is disabled in the editor.';
    }
    labels(){const de=this.systemLang==='de';this.button.textContent=this.player?.active?(de?'Live beenden':'Stop live'):(de?'Live ansehen':'Watch live');this.statusNode.textContent=liveMessages[de?'de':'en'][this.code]||liveMessages[de?'de':'en'].failed;}
}
defineWebComponent('iob-ring-live-stream',RingLiveVideo);
