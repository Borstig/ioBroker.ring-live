// No media server or YAML configuration in the event-only milestone.
// Original source is preserved in upstream-go2rtc.js.
export default {
    started: true,
    async init() { throw new Error('Video is not implemented in the event-only runtime'); },
    async shutdown() {},
};
