'use strict';
const definitions = {
    kind: ['string', 'text', 'Ring model identifier'],
    model: ['string', 'text', 'Ring model name'],
    description: ['string', 'text', 'Device name'],
    battery_percentage: ['number', 'value.battery', 'Battery 1', '%'],
    second_battery_percentage: ['number', 'value.battery', 'Battery 2', '%'],
    wifi_name: ['string', 'text', 'Wireless network'],
    latest_signal_strength: ['number', 'value', 'Wireless signal strength', 'dBm'],
    latest_signal_category: ['string', 'text', 'Wireless signal category'],
    firmware: ['string', 'text', 'Firmware'],
    external_connection: ['boolean', 'indicator', 'External power'],
    hasBattery: ['boolean', 'indicator', 'Has battery'],
    hasLight: ['boolean', 'indicator', 'Has light'],
    hasSiren: ['boolean', 'indicator', 'Has siren'],
};
const deviceId = camera => `${camera.isDoorbot ? 'doorbell' : 'camera'}_${camera.id}`;
const validId = id => typeof id === 'string' && /^(doorbell|camera)_[0-9]+$/.test(id);
const number = value => {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && !value.trim()) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
};
const percentage = value => { const n = number(value); return n !== null && n >= 0 && n <= 100 ? n : null; };

function sanitizeInfo(input = {}) {
    input = input && typeof input === 'object' ? input : {};
    const result = {};
    for (const [key, [type]] of Object.entries(definitions)) {
        const value = input[key];
        result[key] = typeof value === type && (type !== 'number' || Number.isFinite(value))
            ? type === 'string' ? value.slice(0, 256) : value : null;
    }
    for (const key of ['battery_percentage', 'second_battery_percentage']) result[key] = percentage(result[key]);
    return result;
}

function projectInfo(camera, health) {
    const data = camera.data || {};
    const currentHealth = health || data.health || {};
    // Keep individual slots separate. batteryLevel in this client returns the
    // minimum of the two, which is not the first battery percentage.
    return sanitizeInfo({
        kind: data.kind, model: camera.model, description: camera.name,
        battery_percentage: percentage(currentHealth.battery_percentage ?? data.battery_life),
        second_battery_percentage: percentage(currentHealth.second_battery_percentage ?? data.battery_life_2),
        wifi_name: currentHealth.wifi_name,
        latest_signal_strength: number(currentHealth.latest_signal_strength),
        latest_signal_category: currentHealth.latest_signal_category,
        firmware: currentHealth.firmware ?? data.firmware_version,
        external_connection: data.external_connection,
        hasBattery: ['battery_life', 'battery_life_2', 'battery_voltage', 'battery_voltage_2'].some(key => Object.hasOwn(data, key)) ? true : camera.hasBattery,
        hasLight: camera.hasLight, hasSiren: camera.hasSiren,
    });
}

module.exports = { definitions, deviceId, validId, sanitizeInfo, projectInfo };
