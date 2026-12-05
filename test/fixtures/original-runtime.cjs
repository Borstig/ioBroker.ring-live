'use strict';
// No network. Exercise the real child-process IPC/persistence handshake.
process.on('message', message => {
    if (message.type === 'start') process.send({ type: 'token', id: 1, token: 'fixture-rotated-token' });
    if (message.type === 'tokenSaved') {
        process.send({ type: 'registration', report: { label: 'deviceSubscriptionFlags', doorbellSubscribed: true, motionSubscribed: true, privateToken: 'must-not-be-logged' } });
        process.send({ type: 'devices', devices: [{ id: 'doorbell_1', name: 'Test fixture' }, { id: 'camera_2', name: 'Camera fixture' }] });
        process.send({ type: 'deviceInfo', id: 'camera_2', info: { battery_percentage: 0, second_battery_percentage: 61, wifi_name: 'fixture-wifi', firmware: 'test-version', secretToken: 'must-not-be-exported' } });
        process.send({ type: 'ready' });
        process.send({ type: 'notification', id: 'camera_2', kind: 'motion', eventId: '9007199254740993000' });
        process.send({ type: 'notification', id: 'camera_2', kind: 'motion', eventId: '9007199254740993000' });
        process.send({ type: 'notification', id: 'doorbell_1', kind: 'ding', eventId: '9007199254740993001' });
    }
    if (message.type === 'stop') process.exit(0);
    if (message.type === 'snapshot') process.send({ type: 'snapshotResult', requestId: message.requestId,
        result: { status: 'ready', image: Buffer.from([255, 216, 255, 219, 255, 217]).toString('base64'), capturedAt: 1700000000000 } });
});
