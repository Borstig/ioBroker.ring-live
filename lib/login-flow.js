'use strict';
const { randomUUID } = require('node:crypto');

// Matches the original init-ring-mqtt authentication sequence. The same identity
// is subsequently handed to the original runtime through SessionStore.
async function loginFlow({ createClient, credentials, requestCode, store, configuredToken = '', identity = randomUUID() }) {
    const options = {
        email: credentials.email, password: credentials.password,
        systemId: identity, controlCenterDisplayName: `ring-live-${identity.slice(-5)}`,
    };
    const client = createClient(options);
    try {
        let auth;
        try { auth = await client.getCurrentAuth(); }
        catch {
            if (!client.using2fa) throw new Error('loginFailed');
        }
        // A wrong code must not allocate a different hardware identity or client.
        for (let attempt = 0; !auth && attempt < 3; attempt++) {
            const code = await requestCode(attempt);
            if (!code) throw new Error('loginCancelled');
            try { auth = await client.getAuth(code); }
            catch { if (!client.using2fa) throw new Error('loginFailed'); }
        }
        if (typeof auth?.refresh_token !== 'string' || !auth.refresh_token) throw new Error('loginFailed');
        await store.createFromLogin(auth.refresh_token, identity, configuredToken);
        return { systemId: identity };
    } finally {
        // Best effort: JS strings cannot be securely erased, but no credentials
        // survive in configuration, session files, arguments or console output.
        options.password = '';
        credentials.password = '';
    }
}
module.exports = { loginFlow };
