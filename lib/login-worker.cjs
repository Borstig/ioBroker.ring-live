'use strict';
const { loginFlow } = require('./login-flow');
let started = false, acceptCode;
const send = message => { if (process.connected) process.send(message); };
process.on('disconnect', () => process.exit(0));
process.on('message', message => {
    if (message?.type === 'code' && acceptCode) {
        const resolve = acceptCode; acceptCode = null; resolve(message.code);
    } else if (message?.type === 'login' && !started) {
        started = true;
        run(message).catch(() => send({ type: 'failure' }));
    }
});
async function run(message) {
    const { RingRestClient } = await import('@tsightler/ring-client-api/rest-client');
    const { useLogger } = await import('@tsightler/ring-client-api/util');
    useLogger({ logInfo() {}, logError() {} });
    const credentials = { email: message.email, password: message.password };
    message.password = '';
    await loginFlow({
        credentials,
        createClient: options => new RingRestClient(options),
        requestCode: attempt => new Promise(resolve => {
            acceptCode = resolve; send({ type: 'challenge', retry: attempt > 0 });
        }),
        store: { createFromLogin: async (token, systemId) => send({ type: 'authenticated', token, systemId }) },
    });
}
