'use strict';
const { validId } = require('./device-info');
const { validEntry } = require('./event-archive');
const fields = {
    available: ['boolean', 'indicator', 'Bild vorhanden'],
    url: ['string', 'url', 'Bildadresse relativ zu ioBroker Admin'],
    file: ['string', 'text', 'Bilddatei im ioBroker-Dateispeicher'],
    kind: ['string', 'text', 'Ereignisart (ding oder motion)'],
    eventAt: ['number', 'value.time', 'Ereignis empfangen am'],
    capturedAt: ['number', 'value.time', 'Bildaufnahme laut Ring (falls bekannt)'],
    receivedAt: ['number', 'value.time', 'Bild empfangen am'],
    quality: ['string', 'text', 'Bildquelle (standard oder hd/Livebild)'],
    width: ['number', 'value', 'Bildbreite in Pixeln'],
    height: ['number', 'value', 'Bildhöhe in Pixeln'],
};
const groups = { latest: ['Neuestes Ereignisbild', null], doorbell: ['Neuestes Klingelbild', 'ding'], motion: ['Neuestes Bewegungsbild', 'motion'] };

class ArchiveStates {
    constructor(adapter) { this.adapter = adapter; this.devices = new Set(); this.values = new Map(); }
    async create(id) {
        if (!validId(id)) throw Error('Invalid camera');
        const a = this.adapter;
        await a.extendObjectAsync(`${id}.Archive`, { type: 'channel', common: { name: 'Ereignisbilder für VIS' }, native: {} });
        await a.extendObjectAsync(`${id}.Archive.count`, { type: 'state', common: { name: 'Gespeicherte Ereignisbilder', type: 'number', role: 'value', read: true, write: false }, native: {} });
        for (const [group, [name]] of Object.entries(groups)) {
            await a.extendObjectAsync(`${id}.Archive.${group}`, { type: 'channel', common: { name }, native: {} });
            for (const [key, [type, role, label]] of Object.entries(fields)) {
                await a.extendObjectAsync(`${id}.Archive.${group}.${key}`, { type: 'state', common: { name: label, type, role, read: true, write: false }, native: {} });
            }
        }
        this.devices.add(id);
    }
    async write(id, value) {
        if (this.values.has(id) && this.values.get(id) === value) return;
        await this.adapter.setStateAsync(id, value, true); this.values.set(id, value);
    }
    async sync(archive) {
        for (const id of this.devices) {
            const entries = archive.available ? archive.entries.filter(e => e.deviceId === id && validEntry(e) && e.eventAt >= archive.now() - archive.settings.days * 86400000) : [];
            await this.write(`${id}.Archive.count`, entries.length);
            for (const [group, [, kind]] of Object.entries(groups)) {
                const entry = entries.reduce((latest, e) => (!kind || e.kind === kind) && (!latest || e.eventAt >= latest.eventAt) ? e : latest, null);
                const values = entry ? {
                    available: true, url: `/files/${this.adapter.namespace}/${entry.file}`,
                    file: `${this.adapter.namespace}/${entry.file}`, kind: entry.kind,
                    eventAt: entry.eventAt, capturedAt: entry.capturedAt, receivedAt: entry.receivedAt,
                    quality: entry.quality === 'hd' ? 'hd' : 'standard', width: entry.width ?? null, height: entry.height ?? null,
                } : { available: false, url: '', file: '', kind: '', eventAt: null, capturedAt: null, receivedAt: null, quality: '', width: null, height: null };
                // Publish metadata before the URL; a VIS image switches after file storage has completed.
                for (const key of Object.keys(fields).filter(key => key !== 'url')) await this.write(`${id}.Archive.${group}.${key}`, values[key]);
                await this.write(`${id}.Archive.${group}.url`, values.url);
            }
        }
    }
}
module.exports = { ArchiveStates };
