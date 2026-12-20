import { clamp, isColor, parseColor } from './color.mjs';

/** WLED's own effect list, truncated to the ones worth naming. Index IS the fx id. */
export const EFFECTS = [
    'Solid', 'Blink', 'Breathe', 'Wipe', 'Wipe Random', 'Random Colors', 'Sweep',
    'Dynamic', 'Colorloop', 'Rainbow', 'Scan', 'Scan Dual', 'Fade', 'Theater',
    'Theater Rainbow', 'Running', 'Saw', 'Twinkle', 'Dissolve', 'Dissolve Rnd',
    'Sparkle', 'Sparkle Dark', 'Sparkle+', 'Strobe', 'Strobe Rainbow',
];

/** Built-in palette names. Index IS the pal id. Rendering still uses the segment's primary colour. */
export const PALETTES = [
    'Default', 'Random Cycle', 'Color 1', 'Colors 1&2', 'Color Gradient', 'Colors Only',
    'Party', 'Cloud', 'Lava', 'Ocean', 'Forest', 'Rainbow', 'Rainbow Bands', 'Sunset',
    'Rivendell', 'Breeze', 'Red & Blue', 'Yellowout', 'Analogous', 'Splash', 'Pastel',
    'Sunset 2', 'Beech', 'Vintage', 'Departure', 'Landscape', 'Beach', 'Sherbet',
    'Hult', 'Hult 64', 'Drywet', 'Jul', 'Grintage', 'Rewhi', 'Tertiary', 'Fire',
    'Icefire', 'Cyane', 'Light Pink', 'Autumn', 'Magenta', 'Magma', 'Pastel 2',
    'Retro Clown', 'Candy', 'Toxy Reaf', 'Fairy Reaf', 'Semi Blue', 'Pink Candy',
    'Red Reaf', 'Aqua Flash', 'Yelblu Hot', 'Lite Light', 'Red Flash', 'Blink Red',
    'Red Shift', 'Red Tide', 'Candy2',
];

const LOG_LIMIT = 40;

function applyOn(current, value) {
    if (value === 't' || value === 'T') return !current;
    return Boolean(value);
}

function defaultSegment(leds) {
    return {
        start: 0,
        stop: leds,
        on: true,
        bri: 255,
        col: [[255, 160, 0], [0, 0, 0], [0, 0, 0]],
        fx: 0,
        pal: 0,
        frz: false,
    };
}

/**
 * One virtual WLED controller: JSON state, a pixel buffer, and a short request log.
 *
 * `pixels` keeps the colour that was written even when master power is off. Real hardware
 * does the same, and that is the trap this tool exists to show: the write succeeded and
 * the strip still displays nothing.
 */
export function createDevice(options = {}) {
    const port = Number(options.port ?? 8080);
    let leds = Number(options.leds ?? 150);
    const strip = Number(options.strip ?? leds);
    const name = String(options.name ?? `Virtual WLED :${port}`);
    const board = options.board ?? null;
    const firmware = {
        ver: String(options.ver ?? '0.15.0'),
        release: options.release ?? null,
        fsKb: Number(options.fs ?? 983),
        rebootingUntil: 0,
        flashes: 0,
    };

    const lit = (px) => px >= 0 && px < Math.min(leds, strip);

    const state = {
        on: false,
        bri: 128,
        pixels: Array.from({ length: strip }, () => [0, 0, 0]),
        segments: new Map([[0, defaultSegment(leds)]]),
        lastWriteAt: null,
        writes: 0,
        cfgWrites: 0,
        log: [],
    };

    function fillSegment(seg, colour) {
        for (let i = seg.start; i < seg.stop; i++) {
            if (lit(i)) state.pixels[i] = [...colour];
        }
    }

    function applyIndividual(seg, items) {
        let at = 0;

        for (let k = 0; k < items.length; k++) {
            const entry = items[k];

            if (typeof entry === 'number') {
                if (typeof items[k + 1] === 'number' && isColor(items[k + 2])) {
                    const colour = parseColor(items[k + 2]);
                    for (let n = entry; n < items[k + 1]; n++) {
                        const px = seg.start + n;
                        if (lit(px)) state.pixels[px] = [...colour];
                    }
                    at = items[k + 1];
                    k += 2;
                    continue;
                }

                at = entry;
                continue;
            }

            if (!isColor(entry)) continue;

            const px = seg.start + at;
            if (lit(px)) state.pixels[px] = parseColor(entry);
            at++;
        }
    }

    /**
     * Apply one segment object.
     *
     * `stop: 0` (or stop <= start) deletes the segment. Nothing else in the object is
     * honoured then. Per-pixel `i` indices are segment-relative and accept the three
     * documented shapes: a run, a range fill, and individually addressed pixels.
     */
    function applySegment(raw, fallbackId = 0) {
        const id = Number(raw.id ?? fallbackId);
        const stopValue = raw.stop !== undefined
            ? Number(raw.stop)
            : (raw.len !== undefined ? Number(raw.start ?? 0) + Number(raw.len) : undefined);

        if (stopValue !== undefined && stopValue <= Number(raw.start ?? state.segments.get(id)?.start ?? 0)) {
            const gone = state.segments.get(id);
            if (gone) fillSegment(gone, [0, 0, 0]);
            state.segments.delete(id);
            return;
        }

        const seg = state.segments.get(id) ?? defaultSegment(leds);

        if (raw.start !== undefined) seg.start = Number(raw.start);
        if (raw.stop !== undefined) seg.stop = Number(raw.stop);
        else if (raw.len !== undefined) seg.stop = seg.start + Number(raw.len);
        if (raw.on !== undefined) seg.on = applyOn(seg.on, raw.on);
        if (raw.bri !== undefined) seg.bri = clamp(raw.bri);
        if (raw.fx !== undefined) seg.fx = Number(raw.fx);
        if (raw.pal !== undefined) seg.pal = Number(raw.pal);
        if (raw.frz !== undefined) seg.frz = Boolean(raw.frz);
        if (raw.col !== undefined) {
            seg.col = raw.col.map(parseColor);
            fillSegment(seg, seg.on ? seg.col[0] : [0, 0, 0]);
        } else if (raw.on !== undefined && !seg.on) {
            fillSegment(seg, [0, 0, 0]);
        }

        if (Array.isArray(raw.i)) applyIndividual(seg, raw.i);

        state.segments.set(id, seg);
    }

    function applyBody(body) {
        if (body.on !== undefined) state.on = applyOn(state.on, body.on);
        if (body.bri !== undefined) state.bri = clamp(body.bri);

        if (body.seg !== undefined) {
            const segs = Array.isArray(body.seg) ? body.seg : [body.seg];
            segs.forEach((seg, index) => applySegment(seg ?? {}, index));
        }

        state.lastWriteAt = new Date().toISOString();
        state.writes++;
    }

    function applyLedCount(count) {
        if (count < 1) return;
        leds = count;
        state.pixels = state.pixels.map(() => [0, 0, 0]);
        const main = state.segments.get(0) ?? defaultSegment(leds);
        main.start = 0;
        main.stop = leds;
        state.segments.set(0, main);
        state.cfgWrites++;
    }

    function wledState() {
        return {
            on: state.on,
            bri: state.bri,
            transition: 7,
            ps: -1,
            pl: -1,
            nl: { on: false, dur: 60, mode: 1, tbri: 0, rem: -1 },
            udpn: { send: false, recv: true },
            mainseg: 0,
            seg: [...state.segments.entries()].map(([id, s]) => ({
                id,
                start: s.start,
                stop: s.stop,
                len: Math.max(0, s.stop - s.start),
                on: s.on,
                bri: s.bri ?? 255,
                col: s.col,
                fx: s.fx,
                pal: s.pal ?? 0,
                frz: s.frz,
                sel: id === 0,
            })),
        };
    }

    function wledInfo() {
        const v16 = Number(firmware.ver.split('.')[0]) >= 16;
        return {
            ver: firmware.ver,
            vid: 2405090,
            leds: {
                count: leds,
                fps: 42,
                rgbw: false,
                pwr: state.on ? 800 : 0,
                maxpwr: 850,
                maxseg: 16,
            },
            name: board ? (board === 'dig2go' ? 'dig2go' : 'WLED') : name,
            udpport: 21324,
            live: false,
            ws: 0,
            fxcount: EFFECTS.length,
            palcount: PALETTES.length,
            wifi: { signal: 100, channel: 1 },
            fs: { u: 12, t: firmware.fsKb, pmt: 0 },
            ndc: 0,
            arch: 'esp32',
            core: 'v3.3.6-16-gcc5440f6a2',
            freeheap: 180000,
            uptime: 1,
            brand: 'WLED',
            product: 'FOSS',
            mac: 'de' + String(port).padStart(10, '0'),
            ip: '127.0.0.1',
            ...(firmware.release || v16 ? { release: firmware.release ?? 'ESP32', repo: 'wled/WLED' } : {}),
        };
    }

    function wledConfig() {
        const dig2go = board === 'dig2go';
        const v16 = Number(firmware.ver.split('.')[0]) >= 16;
        const bus = { start: 0, len: leds, pin: [16], order: 0, type: 22 };

        return {
            hw: {
                led: v16
                    ? { total: leds, maxpwr: 850, ins: [{ ...bus, ledma: 55 }] }
                    : { total: leds, maxpwr: 850, ledma: 55, ins: [bus] },
                relay: { pin: dig2go ? 12 : -1, rev: false },
                ir: { pin: dig2go ? 5 : -1, type: 0 },
            },
            light: { tr: v16 ? { dur: 7 } : { mode: true, dur: 7 } },
            def: { ps: 0, on: false, bri: 128 },
            if: { sync: { port0: 21324, port1: 65506, recv: { bri: true, col: true, fx: true, grp: 1 }, send: { dir: false, btn: false, grp: 1 } } },
            ota: { lock: false, 'lock-wifi': false, aota: true },
        };
    }

    function combined() {
        return {
            state: wledState(),
            info: wledInfo(),
            effects: EFFECTS,
            palettes: PALETTES,
        };
    }

    function verboseFor(pathname) {
        if (pathname === '/json/state') return wledState();
        if (pathname === '/json/info') return wledInfo();
        if (pathname === '/json/si') return { state: wledState(), info: wledInfo() };
        if (pathname === '/json/eff') return EFFECTS;
        if (pathname === '/json/pal') return PALETTES;
        return combined();
    }

    function record(entry) {
        state.log.unshift({ at: new Date().toISOString(), ...entry });
        if (state.log.length > LOG_LIMIT) state.log.length = LOG_LIMIT;
    }

    function pixels() {
        return {
            on: state.on,
            bri: state.bri,
            leds: strip,
            count: leds,
            cfgWrites: state.cfgWrites,
            name,
            firmware: firmware.ver,
            rebooting: Date.now() < firmware.rebootingUntil,
            pixels: state.pixels,
            writes: state.writes,
            lastWriteAt: state.lastWriteAt,
            segments: [...state.segments.entries()].map(([id, s]) => ({
                id,
                start: s.start,
                stop: s.stop,
                on: s.on,
                fx: s.fx,
                fxName: EFFECTS[s.fx] ?? `fx ${s.fx}`,
            })),
            log: state.log,
        };
    }

    return {
        get port() { return port; },
        get leds() { return leds; },
        get strip() { return strip; },
        get name() { return name; },
        get board() { return board; },
        firmware,
        applyBody,
        applyLedCount,
        wledState,
        wledInfo,
        wledConfig,
        combined,
        verboseFor,
        record,
        pixels,
        EFFECTS,
        PALETTES,
    };
}
