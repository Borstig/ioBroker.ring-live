'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { dashboard } = require('../lib/dashboard');
const { safeImageUrl, statusText, dateText, imageMetadata } = require('../admin/cameras');

test('dashboard reads only registered device fields and never returns arbitrary states or remote image URLs', async () => {
    const calls = [];
    const values = {
        'doorbell_1.Info.description': '<script>not executable</script>',
        'doorbell_1.Info.battery_percentage': 0,
        'doorbell_1.Snapshot.url': '/files/ring-live.0/snapshots/doorbell_1_a.jpg?123',
        'camera_2.Snapshot.url': 'https://external.invalid/private',
        'info.connection': true, 'token': 'must-not-be-read',
    };
    const result = await dashboard({ namespace: 'ring-live.0', knownDevices: new Set(['doorbell_1', 'camera_2', '../escape']),
        async getStateAsync(id) { calls.push(id); return { val: values[id] }; },
    });
    assert.equal(result.connected, true);
    assert.deepEqual(result.cameras.map(x => x.id), ['doorbell_1', 'camera_2']);
    assert.equal(result.cameras[0].info.battery_percentage, 0);
    assert.equal(result.cameras[0].snapshot.url, values['doorbell_1.Snapshot.url']);
    assert.equal(result.cameras[1].snapshot.url, null);
    assert.equal(calls.includes('token'), false);
    assert.equal(JSON.stringify(result).includes('must-not-be-read'), false);
    assert.equal(JSON.stringify(result).includes('external.invalid'), false);
});

test('image labels never substitute event or receipt time for an unknown capture time', () => {
    const live = imageMetadata({ eventAt: 1700000000000, capturedAt: null, receivedAt: 1700000005000, quality: 'hd', width: 1080, height: 1080 });
    assert.deepEqual(live[0], ['Bildaufnahme', 'Von Ring nicht gemeldet']);
    assert.deepEqual(live[1], ['Bildempfang', dateText(1700000005000)]);
    assert.deepEqual(live[2], ['Quelle', 'Livebild']);
    assert.deepEqual(live[3], ['Auflösung', '1080 × 1080 Pixel']);
    const standard = imageMetadata({ capturedAt: 1700000000000, receivedAt: 1700000005000, quality: 'standard', width: 512, height: 512 });
    assert.deepEqual(standard[0], ['Bildaufnahme', dateText(1700000000000)]);
    assert.deepEqual(standard.map(row => row[0]), live.map(row => row[0]));
});

test('frontend accepts only instance-owned image paths and presents clear bounded statuses', () => {
    const origin = 'http://localhost:8081';
    assert.equal(safeImageUrl('/files/ring-live.0/snapshots/doorbell_1_a.jpg?123', 'ring-live.0', 'doorbell_1', origin),
        `${origin}/files/ring-live.0/snapshots/doorbell_1_a.jpg?123`);
    for (const value of ['javascript:alert(1)', '//external.invalid/x.jpg', '/files/ring-live.1/snapshots/doorbell_1_a.jpg?123', '/files/ring-live.0/snapshots/doorbell_1_a.jpg?123#x']) {
        assert.equal(safeImageUrl(value, 'ring-live.0', 'doorbell_1', origin), null);
    }
    assert.equal(dateText(null), 'Noch kein Ereignis');
    assert.match(statusText('failed'), /vorheriges Bild bleibt/);
    assert.equal(statusText('private token'), 'Bildstatus unbekannt.');
});
