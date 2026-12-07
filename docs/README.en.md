# ioBroker Ring Live

Independent community adapter for Ring doorbells and cameras. Public preview 0.13.0; not an official Ring/Amazon product and not yet published to npm or the ioBroker adapter repository.

Features include doorbell and motion pulses, event-ID deduplication, login with 2FA in ioBroker Admin, encrypted session persistence, device information, snapshots, an optional image archive.

Requirements: Node.js >=22.19.0, js-controller >=7.0.0, Admin >=7.7.22, an accessible Ring account and internet connectivity. FFmpeg is required only for images from a short live session (labelled HD); actual source resolution is retained without upscaling or a guaranteed minimum resolution.

Download the preview `.tgz` from a released GitHub version, install through Admin's manual adapter installation, add/start an instance, then open its settings. Enter Ring credentials and the requested 2FA code. Passwords and codes are not saved as settings; the renewable session token is encrypted using ioBroker's system secret. Back up both instance data and the original ioBroker system configuration.

The archive is off by default. Select cameras for doorbell/motion images in settings. Defaults are 7 days, 250 MiB per instance and a 30-second motion-image interval, with an additional 1000-image cap. Manual snapshots are separate. Source capture time may be unknown or older than the event.

Only a Battery Doorbell Plus installation has been hardware-tested so far. Continuous live video viewing, two-way audio, alarm devices, Intercom, location modes and light/siren control are not implemented. Included upstream device classes do not imply support.

`info.connection` confirms device discovery, not push delivery. Test an actual press to verify reception.

See the [German guide](../README.md), [data points](DATAPOINTS.md), [architecture](ARCHITECTURE.md), [security policy](../SECURITY.md) and [third-party notices](../THIRD-PARTY-NOTICES.txt). The configuration UI is currently German; this English introduction does not imply a translated interface.

The project logo was created for this project; embedded brands remain the property of their respective owners. Version 0.9.4 corrects the reported `tar` and `ip` dependency findings; source and independently installed package audits reported zero known vulnerabilities on 2026-12-04. See the [dependency review](DEPENDENCY_REVIEW.md) for scope and limitations.

Version 0.10.0 adds local day/calendar-week image filters, checkboxes and confirmed batch deletion limited to explicitly selected images or the visible page. Short MP4 recording with received audio is available manually and optionally on events. Defaults: 10 seconds, 7 days, 250 MiB separate video storage; maximum 25 MiB per clip and 200 clips. Automatic recording is off by default. It starts after event image capture, without pre-roll, and may be delayed. One recording at a time; live-image capture can report busy. No browser microphone access. Hardware verification of the new video feature is still pending.

Version 0.10.1 retains media elements across UI refreshes and adds a separate open link. New recordings normalize frame timing at 15 fps using H.264/AAC, requiring extra CPU during capture. Bounded startup key-frame retries help recovery after early packet loss. Existing clips are not modified; Ring hardware verification is still pending.

Version 0.10.2 aligns the first three control rows to a shared three-column grid with 48-pixel controls, clear action styling and responsive stacking. Empty archives hide selection controls; pagination appears only when required. Reception and recording are unchanged from 0.10.1.

0.10.3 groups secondary image metadata under expandable details while retaining the complete original timestamps.

Version 0.13.0 increases the per-recording SDP/RTP reorder queue and waiting time, requests a larger FFmpeg socket buffer and exposes numeric-only video packet/decoder counters. No NAS-wide kernel or network configuration is changed. Local UDP integration tests recover delayed and duplicated packets without decoder errors; actual Ring/NAS verification is still required.

## Camera image widget (0.13.0)

An included ioBroker web component shows stored camera images and optionally requests a standard snapshot after a click. Requires a host with ioBroker Web Component support (VIS 1.6.1 or a compatible VIS-2 version). No periodic camera polling and no write actions in edit mode. Actual VIS integration is pending; see [widget setup](WIDGETS.md).

The included **Ring Live – Video archive** component selects stored recordings and uses native video/audio controls. No automatic recording or playback; new entries do not interrupt the selected clip. The read-only `Video.archive` state provides bounded metadata without credentials. Actual browser playback validation remains pending.
