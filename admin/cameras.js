'use strict';
(function () {
    function safeImageUrl(value, namespace, id, origin) {
        if (typeof value !== 'string' || !/^ring-live\.[0-9]+$/.test(namespace) || !/^(doorbell|camera)_[0-9]+$/.test(id)) return null;
        const prefix = `/files/${namespace}/snapshots/${id}_`;
        if (!value.startsWith(prefix) || !/^[ab]\.jpg\?[0-9]+$/.test(value.slice(prefix.length))) return null;
        const url = new URL(value, origin);
        return url.origin === origin ? url.href : null;
    }
    function safeArchiveUrl(value, namespace, id, origin) {
        if (typeof value !== 'string' || !/^ring-live\.[0-9]+$/.test(namespace) || !/^(doorbell|camera)_[0-9]+$/.test(id)) return null;
        const prefix = `/files/${namespace}/events/${id}_`;
        if (!value.startsWith(prefix) || !/^[0-9]{10,16}_[a-f0-9-]{36}\.jpg$/.test(value.slice(prefix.length))) return null;
        const url = new URL(value, origin);
        return url.origin === origin ? url.href : null;
    }
    function periodRange(mode, value) {
        if (mode === 'all') return null;
        if (!['day', 'week'].includes(mode) || !/^\d{4}-\d{2}-\d{2}$/.test(value || '')) throw Error('Invalid date');
        const [year, month, day] = value.split('-').map(Number);
        const from = new Date(year, month - 1, day);
        if (year < 1970 || from.getFullYear() !== year || from.getMonth() !== month - 1 || from.getDate() !== day) throw Error('Invalid date');
        if (mode === 'week') from.setDate(from.getDate() - (from.getDay() + 6) % 7);
        const to = new Date(from); to.setDate(to.getDate() + (mode === 'week' ? 7 : 1));
        return { from: from.getTime(), to: to.getTime() };
    }
    function safeVideoUrl(value, namespace, id, origin) {
        if (typeof value !== 'string' || !/^ring-live\.[0-9]+$/.test(namespace) || !/^(doorbell|camera)_[0-9]+$/.test(id)) return null;
        const prefix = `/files/${namespace}/videos/${id}_`;
        if (!value.startsWith(prefix) || !/^[0-9]{10,16}_[a-f0-9-]{36}\.mp4$/.test(value.slice(prefix.length))) return null;
        const url = new URL(value, origin); return url.origin === origin ? url.href : null;
    }
    const statusText = status => ({
        ffmpegMissing: 'HD benötigt FFmpeg. Im ioBroker-Container wurde kein ausführbares FFmpeg gefunden.',
        unsupported: 'Diese Kamera unterstützt den HD-Abruf nicht.',
        lowResolution: 'Die vorherige Version hat dieses Bild wegen seiner Auflösung abgelehnt. Bitte erneut anfordern.',
        idle: 'Noch kein Bild angefordert.', ready: 'Bild verfügbar.', requesting: 'Bild wird angefordert …',
        blocked: 'Ring blockiert den Abruf. Bewegungserkennung und Modi prüfen.',
        offline: 'Die Kamera wird von Ring als offline gemeldet.', busy: 'Es läuft bereits ein Bildabruf. Bitte kurz warten.',
        unavailable: 'Der Empfang ist noch nicht verfügbar.', timeout: 'Das Zeitlimit ist erreicht. Du kannst es erneut versuchen.',
        invalidImage: 'Ring hat kein gültiges Bild geliefert.', failed: 'Der Abruf ist fehlgeschlagen. Ein vorheriges Bild bleibt erhalten.',
        stopped: 'Der Abruf wurde beim Beenden des Adapters abgebrochen.',
    }[status] || 'Bildstatus unbekannt.');
    const dateText = value => typeof value === 'number' && Number.isFinite(value) && value > 0
        ? new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(value)) : 'Noch kein Ereignis';
    function imageMetadata(image = {}) {
        return [
            ['Bildaufnahme', image.capturedAt ? dateText(image.capturedAt) : 'Von Ring nicht gemeldet'],
            ['Bildempfang', image.receivedAt ? dateText(image.receivedAt) : 'Nicht bekannt'],
            ['Quelle', image.quality === 'hd' ? 'Livebild' : 'Standard-Schnappschuss'],
            ['Auflösung', image.width && image.height ? `${image.width} × ${image.height} Pixel` : 'Nicht bekannt'],
        ];
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { safeImageUrl, safeArchiveUrl, safeVideoUrl, periodRange, statusText, dateText, imageMetadata }; return;
    }
    if (window.parent !== window) window.parent.postMessage('iobLoaded', location.origin);
    const instance = new URLSearchParams(location.search).get('instance') || '0';
    const namespace = `ring-live.${/^\d+$/.test(instance) ? instance : '0'}`;
    const root = document.querySelector('#cameras'), cards = new Map(), pending = new Set();
    const error = document.querySelector('#error'), connection = document.querySelector('#connection');
    let connected = false, refreshing = false, closed = false, timer, deleting = false;
    const videoPending = new Set();
    function showError(text) { error.textContent = text; error.hidden = !text; }
    if (typeof io === 'undefined') { showError('Die Verbindung zu ioBroker konnte nicht geladen werden. Bitte die Seite über ioBroker Admin öffnen.'); return; }
    const parts = location.pathname.split('/'); parts.splice(-3);
    const socket = io.connect(window.socketPath || '/', { path: `${parts.join('/')}/socket.io` });
    function command(name, data = {}, timeout = 10000) {
        return new Promise((resolve, reject) => {
            if (!socket.connected) { reject(new Error('disconnected')); return; }
            const timeoutId = setTimeout(() => reject(new Error('timeout')), timeout);
            socket.emit('sendTo', namespace, name, data, response => {
                clearTimeout(timeoutId);
                if (!response || response.error || typeof response !== 'object') reject(new Error('requestFailed'));
                else resolve(response);
            });
        });
    }
    function text(card, selector, value) { card.querySelector(selector).textContent = value; }
    function renderMetadata(list, rows) {
        const signature = JSON.stringify(rows);
        if (list.dataset.signature === signature) return;
        list.replaceChildren();
        for (const [label, value] of rows) {
            const row = document.createElement('div'), term = document.createElement('dt'), description = document.createElement('dd');
            term.textContent = label; description.textContent = value; row.append(term, description); list.append(row);
        }
        list.dataset.signature = signature;
    }
    function render(data) {
        connected = data.connected === true;
        connection.textContent = connected ? 'Empfang geladen · Ereignisbilder nach deinen Einstellungen' : 'Empfang nicht bereit · Prüfe die Ring-Live-Instanz';
        const cameras = Array.isArray(data.cameras) ? data.cameras : [];
        document.querySelector('#empty').hidden = cameras.length !== 0;
        const seen = new Set();
        for (const camera of cameras) {
            if (!/^(doorbell|camera)_[0-9]+$/.test(camera.id)) continue;
            seen.add(camera.id);
            let card = cards.get(camera.id);
            if (!card) {
                card = document.querySelector('#camera-template').content.firstElementChild.cloneNode(true);
                card.querySelector('h2').id = `name-${camera.id}`;
                card.setAttribute('aria-labelledby', `name-${camera.id}`);
                card.querySelector('.archive-prev').addEventListener('click', () => { void archivePage(camera.id, Math.max(0, Number(card.dataset.archivePage || 0) - 1)); });
                card.querySelector('.archive-next').addEventListener('click', () => { void archivePage(camera.id, Number(card.dataset.archivePage || 0) + 1); });
                const period = card.querySelector('.period'), date = card.querySelector('.period-date');
                const today = new Date(); date.value = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
                for (const [node, suffix] of [[period, 'period'], [date, 'date']]) { node.id = `${suffix}-${camera.id}`; node.parentElement.htmlFor = node.id; }
                period.addEventListener('change', () => { date.disabled = period.value === 'all'; date.required = !date.disabled; });
                card.querySelector('.archive-filter').addEventListener('submit', event => {
                    event.preventDefault();
                    try { card.archiveFilter = periodRange(period.value, date.value); void archivePage(camera.id, 0, false); }
                    catch { showError('Bitte ein gültiges Datum auswählen.'); date.focus(); }
                });
                card.querySelector('.select-visible').addEventListener('change', event => {
                    for (const checkbox of card.querySelectorAll('.archive-list input[data-key]')) checkbox.checked = event.target.checked;
                    selectionState(card);
                });
                card.querySelector('.delete-selected').addEventListener('click', event => { void deleteImages(camera.id, visibleKeys(card, true), event.currentTarget); });
                card.querySelector('.delete-visible').addEventListener('click', event => { void deleteImages(camera.id, visibleKeys(card), event.currentTarget); });
                if(window.RingLivePlayer){
                    const {LiveController,messages}=window.RingLivePlayer;
                    card.livePlayer=new LiveController({video:card.querySelector('.live-player'),command:(name,data)=>command(name,data,25000),status:value=>text(card,'.live-status',messages[value]||messages.failed),change:active=>{
                        card.querySelector('.live-start').hidden=active;card.querySelector('.live-stop').hidden=!active;
                    }});
                    card.querySelector('.live-start').addEventListener('click',()=>{void card.livePlayer.start(camera.id);});
                    card.querySelector('.live-stop').addEventListener('click',()=>card.livePlayer.stop());
                }
                card.querySelector('.record-video').addEventListener('click', () => { void recordVideo(camera.id); });
                card.querySelector('.video-prev').addEventListener('click', () => { void videoPage(camera.id, Math.max(0, Number(card.dataset.videoPage || 0)-1)); });
                card.querySelector('.video-next').addEventListener('click', () => { void videoPage(camera.id, Number(card.dataset.videoPage || 0)+1); });
                card.querySelector('.quality').id = `quality-${camera.id}`;
                card.querySelector('.quality-label').htmlFor = `quality-${camera.id}`;
                card.querySelector('.quality').addEventListener('change', () => { card.querySelector('.hd-help').hidden = card.querySelector('.quality').value !== 'hd'; });
                card.querySelector('.capture').addEventListener('click', () => { void takeSnapshot(camera.id); });
                card.querySelector('img').addEventListener('error', () => {
                    card.querySelector('img').hidden = true;
                    text(card, '.placeholder', 'Das gespeicherte Bild konnte nicht geladen werden.');
                    card.querySelector('.placeholder').hidden = false;
                });
                cards.set(camera.id, card); root.append(card);
            }
            const info = camera.info || {}, snapshot = camera.snapshot || {};
            if (!card.archiveFilter && !Number(card.dataset.archivePage || 0)) renderArchive(card, camera.archive, camera.id);
            if (!Number(card.dataset.videoPage || 0)) renderVideos(card, camera.videos, camera.id);
            const name = info.description || camera.id;
            card.querySelector('.archive-filter').setAttribute('aria-label', `Bilder filtern: ${name}`);
            text(card, 'h2', name); text(card, '.model', info.model || 'Ring-Kamera');
            card.querySelector('.quality').setAttribute('aria-label', `Bildqualität: ${name}`);
            card.querySelector('.quality').disabled = pending.has(camera.id);
            card.querySelector('.capture').setAttribute('aria-label', `Schnappschuss anfordern: ${name}`);
            card.querySelector('.capture').disabled = !connected || pending.has(camera.id) || snapshot.status === 'requesting';
            const battery = typeof info.battery_percentage === 'number' ? `${info.battery_percentage} %` : 'Nicht gemeldet';
            text(card, '.battery', battery + (typeof info.second_battery_percentage === 'number' ? ` · Akku 2: ${info.second_battery_percentage} %` : ''));
            text(card, '.wifi', typeof info.latest_signal_strength === 'number' ? `${info.latest_signal_strength} dBm` : 'Nicht gemeldet');
            text(card, '.firmware', info.firmware === 'Up to Date' ? 'Aktuell' : info.firmware || 'Nicht gemeldet');
            text(card, '.press', camera.id.startsWith('doorbell_') ? dateText(camera.lastPress) : 'Keine Türklingel');
            text(card, '.motion', dateText(camera.lastMotion));
            const status = pending.has(camera.id) ? 'requesting' : snapshot.status;
            const statusNode = card.querySelector('.snapshot-status');
            if (statusNode.textContent !== statusText(status)) statusNode.textContent = statusText(status);
            const url = safeImageUrl(snapshot.url, namespace, camera.id, location.origin);
            const img = card.querySelector('img'), link = card.querySelector('.open');
            if (url) {
                if (img.getAttribute('src') !== url) { img.src = url; img.hidden = false; }
                img.alt = `Letzter Schnappschuss: ${name}`;
                link.href = url; link.hidden = false;
                link.setAttribute('aria-label', `Bild öffnen: ${name} (neuer Tab)`);
                card.querySelector('.placeholder').hidden = !img.hidden;
                renderMetadata(card.querySelector('.preview-details'), imageMetadata({ ...snapshot, capturedAt: snapshot.moment }));
            } else {
                img.hidden = true; img.removeAttribute('src'); link.hidden = true; link.removeAttribute('href');
                card.querySelector('.placeholder').hidden = false;
                renderMetadata(card.querySelector('.preview-details'), [['Bild', 'Noch kein gespeicherter Schnappschuss']]);
            }
        }
        for (const [id, card] of cards) if (!seen.has(id)) { card.livePlayer?.destroy(); card.remove(); cards.delete(id); }
    }
    function renderArchive(card, archive, id) {
        const data = archive || { enabled: {}, entries: [], total: 0, page: 0 };
        card.dataset.archiveAvailable = String(data.available !== false);
        const enabled = data.enabled || {};
        const modes = [enabled.ding ? 'Klingeln' : '', enabled.motion ? 'Bewegung' : ''].filter(Boolean).join(' und ');
        text(card, '.archive-info', modes ? `Speichern bei ${modes} · ${data.quality === 'hd' ? 'Livebild' : 'Standard'} · ${data.days} Tage · ${data.maxMegabytes} MiB insgesamt` : 'Automatische Ereignisbilder sind ausgeschaltet. Einschalten in den Adaptereinstellungen.');
        const states = { idle: '', queued: 'Bildabruf vorgemerkt.', requesting: 'Ereignisbild wird angefordert …', saved: 'Ereignisbild gespeichert.', deleted: '', cooldown: 'Bewegungsbild innerhalb des Mindestabstands ausgelassen.', busy: 'Bildabruf ausgelassen: bereits ausgelastet.' };
        text(card, '.archive-status', data.available === false ? 'Archiv nicht verfügbar. Der Klingelempfang läuft weiter.' : (states[data.status] ?? statusText(data.status)));
        const list = card.querySelector('.archive-list');
        const selected = new Set(visibleKeys(card, true));
        const expanded = new Set([...list.querySelectorAll('.image-extra[open]')].map(details => details.dataset.key));
        const entries = Array.isArray(data.entries) ? data.entries : [];
        const signature = JSON.stringify(entries);
        // Polling must not remove a link while a keyboard user is on it.
        if (card.dataset.archiveSignature !== signature && !deleting && !list.contains(document.activeElement)) {
            list.replaceChildren();
            for (const entry of entries) {
                const url = safeArchiveUrl(entry.url, namespace, id, location.origin);
                if (!url || !['ding', 'motion'].includes(entry.kind)) continue;
                const item = document.createElement('li'), figure = document.createElement('figure');
                const link = document.createElement('a'), image = document.createElement('img'), caption = document.createElement('figcaption');
                const kind = entry.kind === 'ding' ? 'Klingeln' : 'Bewegung';
                link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
                image.width = 240; image.height = 240; image.loading = 'lazy'; image.alt = `${kind}: ${dateText(entry.eventAt)} (neuer Tab)`; image.src = url;
                image.addEventListener('error', () => { image.hidden = true; link.textContent = 'Bild nicht mehr verfügbar'; });
                const metadata = document.createElement('dl'); metadata.className = 'image-details';
                renderMetadata(metadata, [['Ereignis', `${kind} · ${dateText(entry.eventAt)}`], ...imageMetadata(entry)]);
                const details = document.createElement('details'), summary = document.createElement('summary');
                details.className = 'image-extra'; details.dataset.key = entry.key; details.open = expanded.has(entry.key);
                summary.textContent = 'Details';summary.setAttribute('aria-label',`Bilddetails: ${kind}, ${dateText(entry.eventAt)}`);
                details.append(summary, metadata);caption.append(details);
                const note = document.createElement('p'); note.className = 'image-note';
                if (entry.capturedAt && entry.capturedAt < entry.eventAt - 1000) note.textContent = 'Das Bild wurde vor dem Ereignis aufgenommen.';
                note.hidden = !note.textContent; details.append(note);
                link.append(image); figure.append(link, caption); item.append(figure);
                if (typeof entry.key === 'string') {
                    const choice = document.createElement('label'), checkbox = document.createElement('input');
                    choice.className = 'image-choice'; checkbox.type = 'checkbox'; checkbox.dataset.key = entry.key;
                    checkbox.checked = selected.has(entry.key); checkbox.disabled = data.available === false;
                    checkbox.setAttribute('aria-label',`Auswählen: ${kind}, ${dateText(entry.eventAt)}`);
                    choice.append(checkbox, document.createTextNode('Auswählen'));
                    checkbox.addEventListener('change', () => selectionState(card));
                    const heading = document.createElement('div'), title = document.createElement('p');
                    heading.className='image-card-heading';title.className='image-event';
                    const when = new Intl.DateTimeFormat('de-DE',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(entry.eventAt));
                    title.textContent=`${kind} · ${when}`;
                    heading.append(title,choice);item.prepend(heading);
                    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'delete-image';
                    remove.textContent = 'Bild löschen'; remove.setAttribute('aria-label', `Bild löschen: ${kind}, ${dateText(entry.eventAt)}`);
                    remove.disabled = data.available === false;
                    remove.addEventListener('click', () => { void deleteImages(id, [entry.key], remove); });
                    const controls = document.createElement('div'), open = document.createElement('a');
                    controls.className='item-actions';open.href=url;open.target='_blank';open.rel='noopener noreferrer';open.textContent='Bild öffnen ↗';
                    controls.append(open,remove);item.append(controls);
                }
                list.append(item);
            }
            card.dataset.archiveSignature = signature;
        }
        card.querySelector('.archive-pages').hidden = data.total <= 20;
        const empty = card.querySelector('.archive-empty');
        empty.hidden = data.total !== 0;
        empty.textContent = card.archiveFilter ? 'Keine Bilder in diesem Zeitraum.' : 'Noch keine Ereignisbilder vorhanden.';
        card.dataset.archivePage = String(data.page || 0);
        selectionState(card);
        text(card, '.filter-description', card.archiveFilter ? `${new Intl.DateTimeFormat('de-DE',{dateStyle:'medium'}).format(card.archiveFilter.from)} bis ${new Intl.DateTimeFormat('de-DE',{dateStyle:'medium'}).format(card.archiveFilter.to-1)} · Ereigniszeit in deiner Zeitzone` : 'Alle aufbewahrten Tage');
        text(card, '.archive-page', data.total ? `Seite ${(data.page || 0) + 1} · ${data.total} ${data.total === 1 ? 'Bild' : 'Bilder'}` : (card.archiveFilter ? 'Keine Bilder in diesem Zeitraum' : 'Noch keine Ereignisbilder'));
        card.querySelector('.archive-prev').disabled = !(data.page > 0);
        card.querySelector('.archive-next').disabled = ((data.page || 0) + 1) * 20 >= data.total;
    }
    function visibleKeys(card, checked = false) {
        return [...card.querySelectorAll('.archive-list input[data-key]')].filter(input => !checked || input.checked).map(input => input.dataset.key);
    }
    function selectionState(card) {
        if (!card) return;
        const unavailable = card.dataset.archiveAvailable === 'false';
        for (const input of card.querySelectorAll('.archive-list input[data-key]')) input.disabled = unavailable;
        const count = visibleKeys(card).length, selected = visibleKeys(card, true).length;
        card.querySelector('.selection-count').textContent = `${selected} von ${count} markiert`;
        card.querySelector('.archive-selection').hidden = !count;
        const all = card.querySelector('.select-visible'); all.checked = count > 0 && selected === count; all.indeterminate = selected > 0 && selected < count; all.disabled = !count || unavailable;
        card.querySelector('.delete-selected').textContent = `Auswahl löschen (${selected})`;
        card.querySelector('.delete-selected').disabled = !selected || deleting || unavailable;
        card.querySelector('.delete-visible').disabled = !count || deleting || unavailable;
    }
    async function confirmDelete(title, description) {
        const dialog = document.querySelector('#delete-dialog');
        dialog.querySelector('#delete-title').textContent = title;
        dialog.querySelector('#delete-description').textContent = description;
        dialog.returnValue = '';
        return new Promise(resolve => {
            dialog.addEventListener('close', () => { const yes = dialog.returnValue === 'delete'; dialog.returnValue = ''; resolve(yes); }, { once: true });
            dialog.showModal();
        });
    }
    async function deleteImages(id, keys, trigger) {
        if (deleting || !keys.length) return;
        deleting = true;
        try {
            if (!await confirmDelete(`${keys.length === 1 ? '1 Bild' : `${keys.length} Bilder`} löschen?`, 'Nur diese Auswahl wird gelöscht. Andere Seiten, Zeiträume und neu eintreffende Bilder bleiben erhalten.') || closed) return;
            trigger.disabled = true;
            const card = cards.get(id);
            const result = await command('ringArchiveDeleteMany', { id, keys, confirmed: true, page: Number(card.dataset.archivePage || 0), filter: card.archiveFilter }, 35000);
            card.querySelector('summary').focus(); deleting = false;
            renderArchive(card, result, id); showError(''); text(card, '.archive-status', '');
        } catch { showError('Das Löschen konnte nicht vollständig bestätigt werden. Bitte die Ansicht aktualisieren.'); }
        finally { deleting = false; if (trigger.isConnected) trigger.disabled = false; selectionState(cards.get(id)); }
    }
    async function archivePage(id, page, focus = true) {
        const card = cards.get(id), request = (card.archiveRequest || 0) + 1; card.archiveRequest = request;
        try {
            const data = await command('ringArchive', { id, page, filter: card.archiveFilter });
            if (request !== card.archiveRequest || closed) return;
            renderArchive(card, data, id);
            if (focus) card.querySelector('.archive-list a')?.focus();
        } catch { showError('Die Ereignisbilder konnten nicht geladen werden.'); }
    }
    const videoStatus = status => ({idle:'Noch kein Video angefordert.',queued:'Video wartet auf den Bildabruf.',recording:'Video wird aufgenommen …',saved:'Aufnahme verfügbar.',busy:'Es läuft bereits ein Livestream-Abruf. Bitte kurz warten.',ffmpegMissing:'Für Videoaufnahmen wird FFmpeg benötigt.',invalidVideo:'Die Aufnahme war keine gültige MP4-Datei.',blocked:'Ring blockiert die Liveaufnahme.',offline:'Die Kamera ist offline.',timeout:'Zeitlimit bei der Aufnahme erreicht.',unavailable:'Videoaufnahme noch nicht verfügbar.',stopped:'Aufnahme abgebrochen.',failed:'Aufnahme oder Speicherung fehlgeschlagen.'}[status] || 'Aufnahme nicht verfügbar.');
    function renderVideos(card, data, id) {
        data ||= {entries:[],total:0,page:0,available:false};
        const enabled = [data.enabled?.ding ? 'Klingeln' : '',data.enabled?.motion ? 'Bewegung' : ''].filter(Boolean).join(' und ');
        text(card,'.video-info',`${data.seconds || 10} Sekunden · ${data.days || 7} Tage · ${data.maxMegabytes || 250} MiB insgesamt · Automatisch: ${enabled || 'aus'}`);
        if (!videoPending.has(id)) text(card,'.video-status',data.available === false ? 'Videoarchiv nicht verfügbar.' : videoStatus(data.status));
        card.querySelector('.record-video').disabled = !connected || data.available === false || videoPending.has(id) || ['recording','queued'].includes(data.status);
        const list = card.querySelector('.video-list'), entries = Array.isArray(data.entries) ? data.entries : [];
        // A media element is retained for its entire clip lifetime. Polling must
        // never reassign src, detach/reinsert an existing player or pause it.
        const present = new Map([...list.children].map(item => [item.dataset.key, item]));
        const wanted = new Set();
        for (const entry of entries) {
            const url = safeVideoUrl(entry.url,namespace,id,location.origin);
            if (!url || typeof entry.key !== 'string') continue;
            wanted.add(entry.key);
            let item = present.get(entry.key);
            if (!item) {
                item=document.createElement('li');item.dataset.key=entry.key;
                const player=document.createElement('video'),label=document.createElement('p'),remove=document.createElement('button'),open=document.createElement('a');
                player.controls=true;player.preload='none';player.playsInline=true;player.width=1080;player.height=1080;player.src=url;
                player.setAttribute('aria-label',`Video vom ${dateText(entry.eventAt)}`);
                label.className='video-caption';
                open.href=url;open.target='_blank';open.rel='noopener noreferrer';open.textContent='Video öffnen ↗';
                open.setAttribute('aria-label',`Video öffnen: ${dateText(entry.eventAt)} (neuer Tab)`);
                remove.type='button';remove.className='delete-image';remove.textContent='Video löschen';
                remove.addEventListener('click',()=>{void deleteVideo(id,entry,remove);});const controls=document.createElement('div');controls.className='item-actions';controls.append(open,remove);item.append(player,label,controls);
                // Insert only new nodes. Existing players are never moved.
                const following=entries.slice(entries.indexOf(entry)+1).map(next=>present.get(next.key)).find(Boolean);
                list.insertBefore(item,following||null);
            }
            const caption=`${entry.kind === 'manual' ? 'Manuell' : entry.kind === 'ding' ? 'Klingeln' : 'Bewegung'} · ${dateText(entry.eventAt)} · ${Number(entry.duration).toFixed(1)} Sekunden · ${entry.hasAudio ? 'Mit Tonspur' : 'Ohne Tonspur geliefert'}`;
            if(item.querySelector('.video-caption').textContent!==caption)item.querySelector('.video-caption').textContent=caption;
        }
        for(const [key,item] of present) if(!wanted.has(key)&&!deleting&&!item.contains(document.activeElement)&&item.querySelector('video').paused)item.remove();
        card.querySelector('.video-pages').hidden = data.total <= 10;
        card.dataset.videoPage=String(data.page || 0);text(card,'.video-page',data.total ? `Seite ${(data.page||0)+1} · ${data.total} ${data.total === 1 ? 'Video' : 'Videos'}` : 'Noch keine Videoaufnahmen');
        card.querySelector('.video-prev').disabled=!(data.page>0);card.querySelector('.video-next').disabled=((data.page||0)+1)*10>=data.total;
    }
    async function videoPage(id,page) {
        const card=cards.get(id);try{const data=await command('ringVideos',{id,page});renderVideos(card,data,id);}catch{showError('Videos konnten nicht geladen werden.');}
    }
    async function recordVideo(id) {
        if(videoPending.has(id))return;videoPending.add(id);const card=cards.get(id);let status;card.querySelector('.record-video').disabled=true;text(card,'.video-status',videoStatus('recording'));
        try{const result=await command('ringVideoRecord',{id},70000);status=result.status;text(card,'.video-status',videoStatus(status));}
        catch{showError('Die Aufnahme konnte nicht bestätigt werden. Bitte den Aufnahmestatus prüfen.');}
        finally{videoPending.delete(id);await videoPage(id,0);if(status&&status!=='saved')text(card,'.video-status',videoStatus(status));}
    }
    async function deleteVideo(id,entry,trigger) {
        if(deleting)return;deleting=true;
        try{if(!await confirmDelete('Video löschen?',`Aufnahme vom ${dateText(entry.eventAt)}`)||closed)return;
            trigger.disabled=true;const card=cards.get(id),data=await command('ringVideoDelete',{id,key:entry.key,confirmed:true,page:Number(card.dataset.videoPage||0)},70000);
            for (const player of card.querySelectorAll('video')) player.pause();
            card.querySelector('.videos summary').focus();deleting=false;renderVideos(card,data,id);
        }catch{showError('Das Video konnte nicht gelöscht werden.');}finally{deleting=false;if(trigger.isConnected)trigger.disabled=false;}
    }
    async function refresh() {
        if (refreshing || closed) return;
        refreshing = true;
        try { const data = await command('ringDashboard'); if (!closed) { render(data); showError('');
            for (const [id,card] of cards) {
                if (card.querySelector('.archive').open && (card.archiveFilter || Number(card.dataset.archivePage||0))) await archivePage(id,Number(card.dataset.archivePage||0),false);
                if (card.querySelector('.videos').open && Number(card.dataset.videoPage||0)) await videoPage(id,Number(card.dataset.videoPage||0));
            } } }
        catch { connected = false; connection.textContent = 'Verbindung unterbrochen'; showError('Die Übersicht konnte nicht aktualisiert werden. Der Klingelempfang läuft unabhängig von dieser Seite.'); for (const card of cards.values()) card.querySelector('.capture').disabled = true; }
        finally { refreshing = false; }
    }
    async function takeSnapshot(id) {
        if (pending.has(id) || !connected) return;
        pending.add(id);
        const card = cards.get(id); card.querySelector('.capture').disabled = true;
        text(card, '.snapshot-status', statusText('requesting'));
        try { await command('ringDashboardSnapshot', { id, quality: card.querySelector('.quality').value }, 35000); }
        catch { showError('Der Bildabruf konnte nicht bestätigt werden. Bitte den Bildstatus prüfen.'); }
        finally { pending.delete(id); await refresh(); }
    }
    function poll() { clearTimeout(timer); if (closed) return; timer = setTimeout(async () => { if (!document.hidden) await refresh(); poll(); }, 5000); }
    document.querySelector('#refresh').addEventListener('click', () => { void refresh(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
    socket.on('connect', () => { void refresh(); });
    socket.on('disconnect', () => { for(const card of cards.values())card.livePlayer?.stop(); connected = false; connection.textContent = 'Verbindung zu ioBroker getrennt'; for (const card of cards.values()) card.querySelector('.capture').disabled = true; });
    window.addEventListener('pagehide', () => { for(const card of cards.values())card.livePlayer?.destroy(); closed = true; clearTimeout(timer); socket.disconnect(); });
    if (socket.connected) void refresh();
    poll();
}());
