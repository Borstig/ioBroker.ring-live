'use strict';
// Interactive only: never accept passwords/tokens as arguments or environment.
const path = require('node:path');
const readline = require('node:readline/promises');
const { Writable } = require('node:stream');
const { execFileSync } = require('node:child_process');
const { SessionStore } = require('./session-store');
const { loginFlow } = require('./login-flow');

async function main() {
    const number = process.argv[2];
    if (!/^\d+$/.test(number || '') || !process.stdin.isTTY || !process.stdout.isTTY) {
        throw new Error('usage');
    }
    const instance = `ring-live.${number}`;
    const readController = args => JSON.parse(execFileSync('iobroker', args, {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000,
    }));
    const alive = readController(['state', 'get', `system.adapter.${instance}.alive`]);
    if (alive?.val !== false) throw new Error('notStopped');
    const config = readController(['object', 'get', `system.adapter.${instance}`]);
    const system = readController(['object', 'get', 'system.config']);
    const common = require('@iobroker/js-controller-common');
    const encrypt = common.tools?.encrypt || common.encrypt;
    const decrypt = common.tools?.decrypt || common.decrypt;
    if (!system?.native?.secret || !encrypt || !decrypt) throw new Error('controller');
    const configuredToken = config.native?.refreshToken
        ? decrypt(system.native.secret, config.native.refreshToken).trim().replace(/^"|"$/g, '') : '';
    const store = new SessionStore(
        path.join(require('@iobroker/adapter-core').getAbsoluteInstanceDataDir(instance), 'session.json'),
        value => encrypt(system.native.secret, value), value => decrypt(system.native.secret, value),
    );
    const { RingRestClient } = await import('@tsightler/ring-client-api/rest-client');
    const { useLogger } = await import('@tsightler/ring-client-api/util');
    useLogger({ logInfo() {}, logError() {} });
    let hidden = false;
    const output = new Writable({ write(chunk, encoding, done) {
        if (!hidden) process.stdout.write(chunk, encoding);
        done();
    } });
    const input = readline.createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
    const ask = async (label, secret = false) => {
        // readline redraws the current line; keep the label on its own line.
        process.stdout.write(`${label}\n`);
        hidden = secret;
        try { return await input.question(''); }
        finally { hidden = false; if (secret) process.stdout.write('\n'); }
    };
    input.on('SIGINT', () => { input.close(); process.exit(130); });
    try {
        process.stdout.write(`Neue unabhängige Anmeldung für ${instance}. Die bisherige Sitzung wird erst nach erfolgreicher Anmeldung ersetzt.\n`);
        const credentials = { email: (await ask('E-Mail: ')).trim(), password: await ask('Passwort (unsichtbar): ', true) };
        await loginFlow({
            credentials, store, configuredToken,
            createClient: options => new RingRestClient(options),
            requestCode: async attempt => (await ask(attempt ? 'Code nicht akzeptiert. Neuer 2FA-Code: ' : '2FA-Code: ', true)).trim(),
        });
        process.stdout.write(`Sitzung verschlüsselt gespeichert. Kein Token muss kopiert werden.\nJetzt starten: iobroker start ${instance}\n`);
    } finally { input.close(); }
}
main().catch(error => {
    const messages = {
        usage: 'Interaktiv aufrufen: node lib/login.cjs 0',
        notStopped: 'Bitte zuerst nur die Ring-Live-Instanz stoppen. Es wurde nichts geändert.',
        loginCancelled: 'Anmeldung abgebrochen. Die bisherige Sitzung bleibt erhalten.',
    };
    console.error(messages[error?.message] || 'Anmeldung oder Speicherung fehlgeschlagen. Keine privaten Fehlerdetails ausgegeben.');
    process.exitCode = 1;
});
