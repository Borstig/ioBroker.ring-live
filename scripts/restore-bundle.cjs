'use strict';
const fs = require('node:fs');
const path = require('node:path');
const marker = path.join(__dirname, '../.pack-restore.json');
if (fs.existsSync(marker)) {
    const { temporary, saved } = JSON.parse(fs.readFileSync(marker, 'utf8'));
    for (const { source, destination } of saved) {
        if (fs.existsSync(destination)) fs.renameSync(destination, source);
    }
    if (temporary) fs.rmdirSync(temporary);
    fs.unlinkSync(marker);
}
