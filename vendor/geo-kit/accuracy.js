/**
 * Heading accuracy for an accuracy cone (F-022), like the cone around the dot in map apps.
 *
 * iPhone reports how sure its compass is (`webkitCompassAccuracy`). Android browsers report
 * nothing, so it is estimated from how much the heading wavers: the spread of the readings of
 * the last 1.5 s around a straight-line trend (so a steady turn does not count as spread).
 * The estimate cannot see a compass that is steadily wrong (a magnet, no calibration), so it is
 * never narrower than ESTIMATE_MIN_DEGREES (owner's decision 2026-12-08), and games should not
 * rely on it before the field test has checked it. Pure: time is passed in.
 */
import { angleDelta } from './math.js';
/** The narrowest an estimated accuracy gets, in ± degrees. */
export const ESTIMATE_MIN_DEGREES = 10;
/** The widest accuracy reported, in ± degrees (a half circle either way says "no idea"). */
export const ACCURACY_MAX_DEGREES = 90;
const WINDOW_MS = 1500;
const MIN_READINGS = 6;
/** A falling estimate follows with this time constant; a rising one follows at once. */
const FALL_MS = 2000;
export class HeadingAccuracyEstimator {
    constructor() {
        this.readings = [];
        this.value = null;
        this.lastTime = null;
    }
    reset() { this.readings = []; this.value = null; this.lastTime = null; }
    /**
     * Feed one unsmoothed heading reading (or null when the pose gives none). Returns the
     * current estimate in ± degrees, or null until there are enough readings.
     */
    push(heading, time) {
        if (heading === null) {
            this.readings = [];
            return this.value;
        }
        // Unwrap so 359° → 1° is a 2° step, not 358°.
        const last = this.readings[this.readings.length - 1];
        const h = last ? last.h + angleDelta(normalize(last.h), heading) : heading;
        this.readings.push({ t: time, h });
        while (this.readings.length && time - this.readings[0].t > WINDOW_MS)
            this.readings.shift();
        if (this.readings.length < MIN_READINGS)
            return this.value;
        // Spread around a least-squares line through the window.
        const n = this.readings.length;
        let st = 0, sh = 0;
        for (const r of this.readings) {
            st += r.t;
            sh += r.h;
        }
        const mt = st / n, mh = sh / n;
        let stt = 0, sth = 0;
        for (const r of this.readings) {
            stt += (r.t - mt) ** 2;
            sth += (r.t - mt) * (r.h - mh);
        }
        const slope = stt > 0 ? sth / stt : 0;
        let ss = 0;
        for (const r of this.readings)
            ss += (r.h - (mh + slope * (r.t - mt))) ** 2;
        const sigma = Math.sqrt(ss / Math.max(1, n - 2));
        // About 95 % of readings lie within two standard deviations.
        const raw = Math.min(ACCURACY_MAX_DEGREES, Math.max(ESTIMATE_MIN_DEGREES, 2 * sigma));
        const dt = this.lastTime === null ? Infinity : Math.max(0, time - this.lastTime);
        this.lastTime = time;
        if (this.value === null || raw >= this.value || !Number.isFinite(dt))
            this.value = raw;
        else
            this.value += (raw - this.value) * (1 - Math.exp(-dt / FALL_MS));
        return this.get();
    }
    /** The current estimate in ± degrees, rounded, or null. */
    get() { return this.value === null ? null : Math.round(this.value); }
}
const normalize = (d) => ((d % 360) + 360) % 360;
/**
 * The cone to draw around a heading: `direction` is `kit.getState().direction` (or anything
 * with `heading` and `accuracy`). The half angle is the accuracy clamped to `min`..`max`.
 * Null when there is no heading or no accuracy.
 */
export function accuracyCone(direction, options = {}) {
    const { heading, accuracy } = direction;
    if (heading === null || accuracy === null || accuracy === undefined || !Number.isFinite(accuracy))
        return null;
    const halfAngle = Math.min(options.max ?? ACCURACY_MAX_DEGREES, Math.max(options.min ?? ESTIMATE_MIN_DEGREES, accuracy));
    return { from: normalize(heading - halfAngle), to: normalize(heading + halfAngle), halfAngle };
}
