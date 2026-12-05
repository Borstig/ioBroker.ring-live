// Event-only prototype: original camera reception stays intact; video is disabled.
import { EventEmitter } from 'node:events';
export default null;
export class Worker extends EventEmitter {
    postMessage() { throw new Error('Video is not implemented in the event-only runtime'); }
    async terminate() { this.removeAllListeners(); }
}
