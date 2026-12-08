/**
 * GeoKit: one object a game creates to get location and phone direction.
 * Framework-free. React projects can use `useSyncExternalStore(kit.subscribe, kit.getState)`.
 */
import { HeadingController, needsMotionPermission } from './heading.js';
import { FrozenWindows, SessionTrace } from './diagnostics.js';
import { LocationController } from './location.js';
import { magneticDeclination } from './wmm.js';
import { angleDelta, distanceMeters, normalizeDegrees } from './math.js';
import { ACCURACY_MAX_DEGREES } from './accuracy.js';
/** A single heading change at least this large freezes the dense readings around it (F-019). */
const LARGE_STEP_DEGREES = 15;
function detectDevice() {
    if (typeof navigator === 'undefined')
        return { ios: false, android: false, mobile: false, secure: false, motionNeedsTap: false };
    const ua = navigator.userAgent;
    const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const android = /Android/i.test(ua);
    const uaMobile = navigator.userAgentData?.mobile;
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    return { ios, android, mobile: uaMobile ?? (ios || android || coarse), secure: window.isSecureContext, motionNeedsTap: needsMotionPermission() };
}
/**
 * F-022: the phone's own figure when it gives one (iPhone), otherwise geo-kit's estimate.
 * An uncalibrated compass is at least 45°; a stale one gets the widest value.
 */
function compassAccuracy(compass) {
    const reported = compass.accuracy !== null && compass.accuracy >= 0;
    const source = reported ? 'reported' : compass.accuracyEstimate !== null ? 'estimated' : null;
    if (compass.status === 'stale')
        return { accuracy: ACCURACY_MAX_DEGREES, accuracySource: source ?? 'estimated' };
    if (reported)
        return { accuracy: Math.min(ACCURACY_MAX_DEGREES, Math.round(compass.accuracy)), accuracySource: 'reported' };
    if (compass.accuracyEstimate === null)
        return { accuracy: null, accuracySource: null };
    const floor = compass.needsCalibration ? 45 : 0;
    return { accuracy: Math.max(floor, compass.accuracyEstimate), accuracySource: 'estimated' };
}
export class GeoKit {
    constructor(options = {}) {
        this.options = options;
        this.listeners = new Set();
        this.log = [];
        this.createdAt = Date.now();
        this.device = detectDevice();
        this.started = false;
        this.notifyQueued = false;
        this.declination = null;
        this.declinationAt = null;
        this.traceTimer = null;
        /** Current state. Same object until something changes (safe for useSyncExternalStore). */
        this.getState = () => this.state;
        this.subscribe = (listener) => {
            this.listeners.add(listener);
            return () => { this.listeners.delete(listener); };
        };
        this.logEnabled = options.diagnostics !== false;
        // The timer fires once a second; the lower limit leaves room for timer jitter.
        this.trace = this.logEnabled ? new SessionTrace(900) : null;
        this.windows = this.logEnabled ? new FrozenWindows() : null;
        const record = this.logEnabled ? (entry) => this.record(entry) : undefined;
        const onChange = () => this.changed();
        const locOptions = typeof options.location === 'object' ? options.location : {};
        this.loc = options.location === false ? null : new LocationController(locOptions, onChange, record);
        const mode = options.heading || null;
        this.head = mode ? new HeadingController({ mode, pitch: options.pitch, smoothingMs: options.smoothingMs }, options.headingTiming ?? {}, onChange, record) : null;
        this.courseFallback = options.courseFallback ?? mode === 'map';
        this.state = this.compute();
        if (options.autoStart !== false && this.loc)
            void this.tryAutoStart();
    }
    /**
     * Ask for everything the game needs and start. MUST be called directly in a tap/click
     * handler: iOS only shows its questions in response to a tap.
     */
    start() {
        this.started = true;
        this.head?.start(); // iOS motion question first, synchronously in the tap.
        this.loc?.start();
        this.startTrace();
        this.changed();
    }
    /** Retry only the compass (call from a tap). */
    retryCompass() { this.started = true; this.head?.start(); this.startTrace(); }
    /** Retry only GPS (call from a tap). */
    retryLocation() { this.started = true; this.loc?.start(); this.startTrace(); }
    stop() { this.started = false; this.head?.stop(); this.loc?.stop(); this.stopTrace(); this.changed(); }
    destroy() { this.stopTrace(); this.head?.destroy(); this.loc?.destroy(); this.listeners.clear(); }
    /**
     * Live diagnostic values (difference between the browser's two orientation streams, iOS
     * offset). For test pages and bug hunting; never needed for game logic.
     */
    getDiagnostics() { return this.head ? this.head.diagnostics() : null; }
    /** Treat the direction the phone points now as north. Returns false if no heading yet. */
    alignNorth() {
        if (!this.head?.alignNorth())
            return false;
        // The player points at true north: compensate for the declination added later.
        if (this.useTrueNorth() && this.declination !== null)
            this.head.setOffset(this.head.getOffset() - this.declination);
        return true;
    }
    /** Fixed correction in degrees on top of the automatic true-north correction (e.g. a known device offset). */
    setHeadingOffset(degrees) { this.head?.setOffset(degrees); }
    resetAlignment() { this.head?.resetAlignment(); }
    /**
     * Keep the detailed readings around this moment in the report (F-019), e.g. from a
     * "something looks wrong" button. Notable moments (the compass going stale or missing, a
     * bad pose, a sudden large heading change) are kept automatically.
     */
    markProblem(note) {
        this.freeze(note ? `marked: ${String(note).slice(0, 80)}` : 'marked', true);
    }
    /** Diagnostic report for bug hunting. Contains sensor values and GPS accuracy, never coordinates. */
    exportReport() {
        const s = this.state;
        return {
            library: 'geo-kit', reportVersion: 3, createdAt: new Date().toISOString(),
            sessionSeconds: Math.round((Date.now() - this.createdAt) / 1000),
            // The same clock as `t` in trace, transitions and samples (ms since the page loaded).
            now: typeof performance === 'undefined' ? null : Math.round(performance.now()),
            userAgent: typeof navigator === 'undefined' ? null : navigator.userAgent,
            options: { ...this.options, location: this.options.location === false ? false : true },
            device: s.device, mode: s.mode, pitchEnabled: s.pitchEnabled,
            location: s.location && { status: s.location.status, permission: s.location.permission, accuracy: s.location.fix?.accuracy ?? null },
            compass: s.compass, direction: s.direction,
            diagnostics: this.getDiagnostics(),
            // About one row per second for the last ten minutes, and every state change.
            ...(this.trace ? this.trace.export() : {}),
            // Dense readings frozen around notable moments: the first one and the newest ones.
            ...(this.windows ? this.windows.export() : {}),
            // Every sensor reading for the last seconds.
            samples: [...this.log],
        };
    }
    /** Report as a downloadable JSON file (call from a tap). */
    downloadReport(fileName = 'geo-kit-report.json') {
        const url = URL.createObjectURL(new Blob([JSON.stringify(this.exportReport(), null, 2)], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    async tryAutoStart() {
        const permission = await this.loc.checkPermission();
        if (permission !== 'granted' || this.started)
            return;
        this.started = true;
        this.loc.start();
        // Android needs no motion prompt, so the compass can start too. iOS waits for a tap.
        this.head?.startSilently();
        this.startTrace();
        this.changed();
    }
    startTrace() {
        if (!this.trace || this.traceTimer !== null)
            return;
        this.sampleTrace();
        this.traceTimer = setInterval(() => this.sampleTrace(), 1000);
    }
    stopTrace() {
        if (this.traceTimer !== null)
            clearInterval(this.traceTimer);
        this.traceTimer = null;
    }
    /** One row of the sparse session trace. No coordinates. */
    sampleTrace() {
        this.trace?.sample(performance.now(), () => {
            const { location, compass, direction } = this.state;
            const diag = this.getDiagnostics();
            return {
                hidden: typeof document !== 'undefined' && document.hidden,
                location: location?.status ?? null,
                gpsAccuracy: location?.fix ? Math.round(location.fix.accuracy) : null,
                compass: compass?.status ?? null,
                hint: compass?.hint ?? null,
                source: direction.source,
                heading: direction.heading,
                magnetic: compass?.heading ?? null,
                pitch: direction.pitch,
                compassAccuracy: compass?.accuracy ?? null,
                headingAccuracy: direction.accuracy,
                relOffset: diag?.offset ?? null,
                relPitch: diag?.pitchDifference ?? null,
                iosOffset: diag?.iosOffset ?? null,
            };
        });
    }
    record(entry) {
        const now = performance.now();
        const sample = { t: Math.round(now), ...entry };
        this.log.push(sample);
        if (this.log.length > 800)
            this.log.splice(0, this.log.length - 800);
        this.windows?.noteSample(sample, now);
    }
    freeze(reason, own = false) {
        this.windows?.freeze(typeof performance === 'undefined' ? 0 : performance.now(), reason, this.log, own);
    }
    compute() {
        const location = this.loc ? this.loc.state : null;
        const compass = this.head ? this.head.state : null;
        this.updateDeclination(location?.fix ?? null);
        const decl = this.useTrueNorth() ? this.declination : null;
        const fromCompass = (heading, pitch) => ({
            heading: decl === null ? heading : Math.round(normalizeDegrees(heading + decl) * 10) / 10 % 360,
            pitch, source: 'compass', north: decl === null ? 'magnetic' : 'true', declination: decl,
            ...compassAccuracy(compass),
        });
        let direction = { heading: null, pitch: null, source: null, north: null, declination: null, accuracy: null, accuracySource: null };
        if (compass && compass.heading !== null && ['ok', 'pose'].includes(compass.status)) {
            direction = fromCompass(compass.heading, compass.pitch);
        }
        else if (this.courseFallback && location?.fix?.course != null && (location.status === 'ok' || location.status === 'weak')) {
            direction = { heading: location.fix.course, pitch: null, source: 'course', north: 'true', declination: null, accuracy: null, accuracySource: null };
        }
        else if (compass && compass.heading !== null && compass.status === 'stale') {
            direction = fromCompass(compass.heading, compass.pitch);
        }
        return {
            started: this.started, location, compass, direction, device: this.device,
            mode: this.options.heading || null, pitchEnabled: this.options.heading === 'aim' && this.options.pitch === true,
        };
    }
    /** Feed the session trace: heading changes and state transitions. */
    noteChange(before, after) {
        const trace = this.trace;
        const now = typeof performance === 'undefined' ? 0 : performance.now();
        trace.noteHeading(after.compass && ['ok', 'pose'].includes(after.compass.status) ? after.compass.heading : null);
        trace.transition(now, 'started', before.started, after.started);
        trace.transition(now, 'location', before.location?.status ?? null, after.location?.status ?? null);
        trace.transition(now, 'compass', before.compass?.status ?? null, after.compass?.status ?? null);
        trace.transition(now, 'hint', before.compass?.hint ?? null, after.compass?.hint ?? null);
        trace.transition(now, 'sensor', before.compass?.source ?? null, after.compass?.source ?? null);
        trace.transition(now, 'calibration', before.compass?.needsCalibration ?? null, after.compass?.needsCalibration ?? null);
        trace.transition(now, 'aligned', before.compass?.aligned ?? null, after.compass?.aligned ?? null);
        trace.transition(now, 'direction', before.direction.source, after.direction.source);
        trace.transition(now, 'north', before.direction.north, after.direction.north);
        // F-019: freeze the dense readings around notable moments.
        const was = before.compass, is = after.compass;
        if (is && was?.status !== is.status && ['pose', 'stale', 'missing', 'no-north'].includes(is.status))
            this.freeze(`compass:${is.status}`);
        if (is?.source && was?.source && was.source !== is.source)
            this.freeze(`sensor:${is.source}`);
        if (was && is && was.heading !== null && is.heading !== null && ['ok', 'pose'].includes(was.status) && ['ok', 'pose'].includes(is.status)) {
            const step = Math.abs(angleDelta(was.heading, is.heading));
            if (step >= LARGE_STEP_DEGREES)
                this.freeze(`heading-step ${Math.round(step)}°`);
        }
    }
    useTrueNorth() { return this.options.trueNorth !== false; }
    /** Recompute the declination for the first fix and after moving more than 5 km. */
    updateDeclination(fix) {
        if (!this.useTrueNorth() || !fix)
            return;
        if (this.declinationAt && distanceMeters(this.declinationAt, fix) < 5000)
            return;
        try {
            const value = magneticDeclination(fix.lat, fix.lon);
            if (Number.isFinite(value)) {
                this.declination = Math.round(value * 10) / 10;
                this.declinationAt = { lat: fix.lat, lon: fix.lon };
            }
        }
        catch { /* keep magnetic headings */ }
    }
    changed() {
        const before = this.state;
        this.state = this.compute();
        if (this.trace)
            this.noteChange(before, this.state);
        // Batch bursts of sensor events into one notification per microtask.
        if (this.notifyQueued)
            return;
        this.notifyQueued = true;
        queueMicrotask(() => {
            this.notifyQueued = false;
            for (const listener of [...this.listeners])
                listener();
        });
    }
}
