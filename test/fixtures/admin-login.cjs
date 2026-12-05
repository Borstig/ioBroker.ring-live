'use strict';
process.on('message', message => {
    if (message.type === 'login') process.send({ type: 'challenge' });
    if (message.type === 'code' && message.code === '012345') {
        process.send({ type: 'authenticated', token: 'fixture-token', systemId: 'fixture-identity' });
    }
});
process.on('disconnect', () => process.exit());
