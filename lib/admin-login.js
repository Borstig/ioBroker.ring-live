'use strict';
const { fork } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const path = require('node:path');

const texts = {
    code: 'Ring hat einen Bestätigungscode angefordert. Bitte den zugesandten 2FA-Code eingeben.',
    retry: 'Der Code wurde nicht akzeptiert. Bitte erneut eingeben.',
    complete: 'Anmeldung erfolgreich. Die Sitzung wurde verschlüsselt gespeichert und der Empfang gestartet.',
    saved: 'Anmeldung gespeichert. Der Empfang konnte noch nicht starten. Bitte das Adapter-Protokoll prüfen.',
    failed: 'Anmeldung fehlgeschlagen. Bitte die Zugangsdaten prüfen und erneut versuchen.',
    expired: 'Der Anmeldeversuch ist abgelaufen. Bitte erneut anmelden.',
    cancelled: 'Anmeldung abgebrochen. Die bisherige Sitzung bleibt erhalten.',
    busy: 'Es läuft bereits ein Anmeldeversuch. Bitte diesen abschließen oder abbrechen.',
    invalid: 'Bitte E-Mail, Passwort und die Bestätigung zum Ersetzen der Sitzung angeben.',
    invalidCode: 'Bitte den sechsstelligen Bestätigungscode eingeben.',
};

// Credentials exist only in the transient message and a short-lived child. No
// password/code/token is returned to Admin, written to native or logged.
class AdminLogin {
    constructor(commit, options = {}) {
        this.commit = commit;
        this.fork = options.fork || fork;
        this.workerFile = options.workerFile || path.join(__dirname, 'login-worker.cjs');
        this.requestMs = options.requestMs || 90000;
        this.codeMs = options.codeMs || 300000;
        this.closed = false;
    }

    result(stage, id = '', extra = {}) {
        return { native: {
            _loginStage: stage === 'code' || stage === 'retry' ? 'code' : 'credentials',
            _loginId: id, _loginPassword: '', _loginCode: '',
            _loginConfirm: false, _loginMessage: texts[stage] || texts.failed,
        }, ...extra };
    }

    begin(data) {
        if (this.closed) return Promise.resolve(this.result('failed'));
        if (this.active) return Promise.resolve({ error: texts.busy });
        if (data?.confirmed !== true || typeof data.email !== 'string' ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim()) ||
            data.email.length > 320 || typeof data.password !== 'string' || !data.password || data.password.length > 4096) {
            return Promise.resolve(this.result('invalid'));
        }
        const active = { id: randomUUID(), phase: 'request' };
        this.active = active;
        const response = this.wait(active, this.requestMs);
        try {
            active.child = this.fork(this.workerFile, [], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], env: { ...process.env, DEBUG: '' } });
            active.child.on('message', message => { void this.message(active, message); });
            active.child.on('error', () => this.finish(active, 'failed'));
            active.child.on('exit', () => { if (active.phase !== 'applying') this.finish(active, 'failed'); });
            active.child.send({ type: 'login', email: data.email.trim(), password: data.password });
        } catch { this.finish(active, 'failed'); }
        return response;
    }

    code(data) {
        const active = this.active;
        if (!active || active.id !== data?.id) return Promise.resolve(this.result('expired'));
        if (active.phase !== 'code') return Promise.resolve({ error: texts.busy });
        if (typeof data.code !== 'string' || !/^\d{6}$/.test(data.code.trim())) {
            return Promise.resolve(this.result('code', active.id, { result: texts.invalidCode }));
        }
        active.phase = 'request';
        const response = this.wait(active, this.requestMs);
        active.child.send({ type: 'code', code: data.code.trim() });
        return response;
    }

    wait(active, ms) {
        clearTimeout(active.timer);
        active.timer = setTimeout(() => this.finish(active, 'expired'), ms);
        return new Promise(resolve => { active.resolve = resolve; });
    }

    async message(active, message) {
        if (this.active !== active || this.closed) return;
        if (message?.type === 'challenge' && active.phase === 'request') {
            active.phase = 'code';
            clearTimeout(active.timer);
            active.timer = setTimeout(() => this.finish(active, 'expired'), this.codeMs);
            active.resolve?.(this.result(message.retry ? 'retry' : 'code', active.id));
            active.resolve = null;
        } else if (message?.type === 'authenticated' && active.phase === 'request') {
            if (typeof message.token !== 'string' || !message.token || typeof message.systemId !== 'string') {
                this.finish(active, 'failed'); return;
            }
            active.phase = 'applying';
            clearTimeout(active.timer);
            // After this boundary cancellation cannot race with a session write.
            this.applying = Promise.resolve().then(() => this.commit(message.token, message.systemId));
            try {
                const connected = await this.applying;
                this.finish(active, connected === false ? 'saved' : 'complete');
            } catch { this.finish(active, 'failed'); }
            finally { this.applying = null; }
        } else if (message?.type === 'failure') this.finish(active, 'failed');
    }

    finish(active, stage) {
        if (this.active !== active) return;
        this.active = null;
        clearTimeout(active.timer);
        active.resolve?.(this.result(stage));
        active.resolve = null;
        active.child?.kill('SIGKILL');
    }

    cancel(id) {
        const active = this.active;
        if (!active || active.id !== id) return this.result('expired');
        if (active.phase === 'applying') return { error: texts.busy };
        this.finish(active, 'cancelled');
        return this.result('cancelled');
    }

    async stop() {
        this.closed = true;
        if (this.active?.phase === 'applying') await this.applying?.catch(() => {});
        if (this.active) this.finish(this.active, 'cancelled');
    }
}
module.exports = { AdminLogin };
