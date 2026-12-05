'use strict';
function dimensions(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 4 || buffer[0] !== 255 || buffer[1] !== 216 || buffer[2] !== 255) return null;
    let offset = 2;
    while (offset + 3 < buffer.length) {
        if (buffer[offset++] !== 0xff) return null;
        while (buffer[offset] === 0xff) offset++;
        const marker = buffer[offset++];
        if (marker === 0xda || marker === 0xd9) return null;
        if (marker === 1 || (marker >= 0xd0 && marker <= 0xd7)) continue;
        if (offset + 2 > buffer.length) return null;
        const length = buffer.readUInt16BE(offset);
        if (length < 2 || offset + length > buffer.length) return null;
        if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
            if (length < 8) return null;
            const height = buffer.readUInt16BE(offset + 3), width = buffer.readUInt16BE(offset + 5);
            return width && height ? { width, height } : null;
        }
        offset += length;
    }
    return null;
}
module.exports = { dimensions };
