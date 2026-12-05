'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

class SessionStore {
    constructor(filename, encrypt, decrypt) {
        this.filename = filename;
        this.encrypt = encrypt;
        this.decrypt = decrypt;
        this.pending = Promise.resolve();
    }

    async open(configuredToken) {
        configuredToken ||= '';
        let saved;
        try {
            saved = JSON.parse(await fs.readFile(this.filename, 'utf8'));
        } catch (error) {
            if (error.code !== 'ENOENT') throw new Error('Stored session cannot be read');
        }
        const fingerprint = createHash('sha256').update(configuredToken).digest('hex');
        if (saved && (saved.version !== 1 || typeof saved.systemId !== 'string' ||
            typeof saved.token !== 'string' || !Array.isArray(saved.events) ||
            (saved.motionEvents !== undefined && !Array.isArray(saved.motionEvents)))) {
            throw new Error('Stored session format is invalid');
        }
        if (!saved && !configuredToken) return null;
        this.data = saved || { version: 1, systemId: randomUUID(), events: [] };
        if (!saved || saved.fingerprint !== fingerprint) {
            // A deliberately changed login starts a separate client registration.
            this.data = {
                version: 1, systemId: randomUUID(), events: [],
                fingerprint, token: this.encrypt(configuredToken),
            };
            await this.save();
        }
        return this.decrypt(this.data.token);
    }

    async createFromLogin(token, systemId, configuredToken = '') {
        if (!token || !systemId) throw new Error('Missing login session');
        // Keep only our own prior encrypted test session for local rollback.
        // Never read or copy the productive Ring-MQTT state.
        let previous;
        try { previous = await fs.readFile(this.filename, 'utf8'); }
        catch (error) { if (error.code !== 'ENOENT') throw new Error('Cannot preserve previous test session'); }
        if (previous !== undefined) {
            JSON.parse(previous); // Do not silently overwrite an unreadable session.
            await fs.writeFile(`${this.filename}.before-login-${randomUUID()}.bak`, previous, { mode: 0o600, flag: 'wx' });
        }
        this.data = {
            version: 1, systemId, events: [],
            fingerprint: createHash('sha256').update(configuredToken).digest('hex'),
            token: this.encrypt(token),
        };
        await this.save();
    }

    save() {
        const content = JSON.stringify(this.data);
        const write = this.pending.then(async () => {
            await fs.mkdir(path.dirname(this.filename), { recursive: true, mode: 0o700 });
            const temporary = `${this.filename}.tmp`;
            const file = await fs.open(temporary, 'w', 0o600);
            try {
                await file.writeFile(content);
                await file.sync();
            } finally {
                await file.close();
            }
            await fs.rename(temporary, this.filename);
        });
        this.pending = write.catch(() => {});
        return write;
    }

    async updateToken(token) {
        this.data.token = this.encrypt(token);
        await this.save();
    }

    async acceptEvent(id, kind = 'ding') {
        const key = kind === 'motion' ? 'motionEvents' : 'events';
        this.data[key] ||= [];
        if (this.data[key].includes(id)) return false;
        this.data[key].push(id);
        this.data[key] = this.data[key].slice(-128);
        await this.save();
        return true;
    }
}
module.exports = { SessionStore };
