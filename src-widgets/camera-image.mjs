import { IobWebComponent, defineWebComponent } from '@iobroker/web-components/element';
import { stateIds, validCamera, selectImage, imageUrl } from './image-model.mjs';

const messages = {
    de: { sourceLabel: 'Bildquelle', latest: 'Neuestes', doorbell: 'Klingeln', motion: 'Bewegung', manual: 'Schnappschuss', camera: 'Ring-Kamera', choose: 'Bitte in den Widget-Einstellungen eine Ring-Live-Kamera auswählen.', empty: 'Noch kein passendes Bild vorhanden.', waiting: 'Warte auf die Verbindung zu ioBroker …', snapshot: 'Schnappschuss anfordern', loading: 'Bild wird angefordert …', failed: 'Bild konnte nicht geladen werden. Dateizugriff und Web-Adapter prüfen.', requestFailed: 'Schnappschuss konnte nicht angefordert werden.', unknown: 'Aufnahmezeit nicht gemeldet', received: 'Empfangen', captured: 'Aufgenommen', preview: 'Vorschau – keine Bildanforderung im Editor', snapshotFailed: 'Die Kamera hat kein neues Bild geliefert. Das bisherige Bild bleibt erhalten.' },
    en: { sourceLabel: 'Image source', latest: 'Newest', doorbell: 'Doorbell', motion: 'Motion', manual: 'Snapshot', camera: 'Ring camera', choose: 'Select a Ring Live camera in the widget settings.', empty: 'No matching image available yet.', waiting: 'Waiting for the ioBroker connection …', snapshot: 'Request snapshot', loading: 'Requesting image …', failed: 'Image could not be loaded. Check file access and the web adapter.', requestFailed: 'Could not request a snapshot.', unknown: 'Capture time not reported', received: 'Received', captured: 'Captured', preview: 'Preview – no image requests in the editor', snapshotFailed: 'The camera did not supply a new image. The previous image is retained.' },
};

export class RingCameraImage extends IobWebComponent {
    #image; #heading; #time; #status; #button; #select; #source = 'latest'; #optionSignature = ''; #shown = ''; #failed = false; #sending = false; #requestError = false; #context = '';
    constructor() {
        super();
        const root = this.attachShadow({ mode: 'open' });
        // Static template only. All data from ioBroker is assigned with textContent.
        root.innerHTML = `<style>
            :host{display:block;width:100%;height:100%;font:inherit;color:inherit;container-type:inline-size}
            :host([hidden]){display:none} *{box-sizing:border-box}[hidden]{display:none!important}
            article{display:flex;flex-direction:column;gap:10px;height:100%;min-height:0;padding:12px;border:1px solid var(--iob-divider,#cbd5e1);border-radius:12px;background:transparent}
            h2{font:inherit;font-weight:600;margin:0;overflow-wrap:anywhere}
            select{font:inherit;width:100%;min-height:44px;padding:8px 12px;border:1px solid var(--iob-divider,#cbd5e1);border-radius:8px;color:inherit;background:var(--iob-paper,#fff)}
            .picture{flex:1;min-height:60px;display:grid;place-items:center;overflow:hidden;border-radius:8px;background:var(--iob-paper,#f1f5f9)}
            img{display:block;width:100%;height:100%;min-height:0;object-fit:contain}footer{display:flex;align-items:center;flex-wrap:wrap;gap:10px}
            time{flex:1;font-size:.85em;color:var(--iob-text-secondary,#64748b);overflow-wrap:anywhere}
            button{font:inherit;min-height:44px;padding:8px 14px;border:1px solid var(--iob-divider,#cbd5e1);border-radius:8px;color:var(--iob-primary,#1769aa);background:var(--iob-paper,#fff);cursor:pointer}
            button:focus-visible,select:focus-visible{outline:3px solid var(--iob-primary,#1769aa);outline-offset:3px}button:disabled{opacity:.6;cursor:default}
            p{margin:0;font-size:.9em;overflow-wrap:anywhere} @container (max-width:320px){footer{align-items:stretch;flex-direction:column}}
        </style><article><h2></h2><select hidden></select><div class="picture"><img hidden referrerpolicy="no-referrer"></div><footer><time></time><button type="button"></button></footer><p role="status" aria-live="polite"></p></article>`;
        this.#image = root.querySelector('img'); this.#heading = root.querySelector('h2');
        this.#time = root.querySelector('time'); this.#status = root.querySelector('p'); this.#button = root.querySelector('button');
        this.#select = root.querySelector('select');
        this.#select.addEventListener('change', () => {
            if (this.editMode || !['latest','doorbell','motion','snapshot'].includes(this.#select.value)) return;
            this.#source = this.#select.value; this.render();
        });
        this.#button.addEventListener('click', () => void this.#request());
        this.#image.addEventListener('error', () => { this.#failed = true; this.render(); });
        this.#image.addEventListener('load', () => { this.#failed = false; this.render(); });
    }
    getStateIds(settings) { return stateIds(settings); }
    get #words() { return messages[this.systemLang === 'de' ? 'de' : 'en']; }
    async #request() {
        const camera = this.settings.camera;
        if (this.editMode || !this.socket || !validCamera(camera) || this.#sending) return;
        if (this.settings.showSourcePicker === true) this.#source = 'latest';
        this.#sending = true; this.#requestError = false; this.render();
        const context = this.#context;
        try { await this.setState(`${camera}.Snapshot.request`, true); }
        catch { if (context === this.#context) this.#requestError = true; }
        finally { if (context === this.#context) { this.#sending = false; if (this.isConnected) this.render(); } }
    }
    render() {
        if (!this.#image) return;
        const settings = this.settings, words = this.#words, camera = settings.camera;
        const context = `${camera}/${settings.source}/${settings.fileServer}/${settings.showSourcePicker}`;
        if (context !== this.#context) { this.#context = context; this.#sending = false; this.#requestError = false; this.#source = ['latest','doorbell','motion','snapshot'].includes(settings.source) ? settings.source : 'latest'; }
        const name = validCamera(camera) ? this.states[`${camera}.Info.description`]?.val : '';
        this.#heading.textContent = String(settings.caption || name || words.camera);
        this.#heading.hidden = settings.showTitle === false;
        this.#image.alt = String(settings.caption || name || words.camera);
        this.#image.style.objectFit = settings.fit === 'cover' ? 'cover' : 'contain';
        this.#select.hidden = settings.showSourcePicker !== true;
        this.#select.disabled = this.editMode || !validCamera(camera);
        this.#select.setAttribute('aria-label', words.sourceLabel);
        const sources = ['latest','doorbell','motion', ...(settings.source === 'snapshot' ? ['snapshot'] : [])];
        const signature = `${this.systemLang}/${sources.join(',')}`;
        if (signature !== this.#optionSignature) {
            this.#optionSignature = signature;
            this.#select.replaceChildren(...sources.map(value => {
                const option = document.createElement('option'); option.value = value;
                option.textContent = value === 'snapshot' ? words.manual : words[value]; return option;
            }));
        }
        this.#select.value = this.#source;
        const image = selectImage({ ...settings, source: this.#source }, this.states);
        const url = image && imageUrl(camera, image.file, image.receivedAt, import.meta.url, settings.fileServer);
        if ((url || '') !== this.#shown) {
            this.#shown = url || ''; this.#failed = false;
            if (url) this.#image.src = url;
            else this.#image.removeAttribute('src');
        }
        this.#image.hidden = !url || this.#failed;
        const captured = image?.capturedAt;
        this.#time.hidden = settings.showTime === false || !url;
        const at = captured || image?.receivedAt;
        this.#time.textContent = at ? `${captured ? words.captured : words.received}: ${new Intl.DateTimeFormat(this.systemLang, { dateStyle: 'short', timeStyle: 'medium' }).format(at)}` : '';
        this.#time.dateTime = at ? new Date(at).toISOString() : '';
        this.#time.title = captured ? '' : words.unknown;
        const status = this.states[`${camera}.Snapshot.status`]?.val;
        const loading = this.#sending || status === 'requesting';
        this.#button.textContent = loading ? words.loading : words.snapshot;
        this.#button.hidden = settings.showSnapshot === false;
        this.#button.disabled = this.editMode || !this.socket || !validCamera(camera) || loading;
        this.#image.parentElement.setAttribute('aria-busy', loading ? 'true' : 'false');
        this.#status.textContent = !validCamera(camera) ? words.choose : !this.socket ? words.waiting : this.editMode ? words.preview : this.#failed ? words.failed : this.#requestError ? words.requestFailed : loading ? words.loading : status && !['idle','ready'].includes(status) ? words.snapshotFailed : !url ? words.empty : '';
    }
}
defineWebComponent('iob-ring-live-image', RingCameraImage);
