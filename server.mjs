#!/usr/bin/env node
/**
 * A virtual WLED controller.
 *
 * Speaks the JSON API a client actually sends, and draws the resulting strip in a
 * browser so the lights can be seen without hardware.
 *
 * Most WLED client bugs are invisible rather than wrong: a payload the strip accepted
 * and did not show. Master power is the usual one — a colour, palette, effect or
 * segment write carries no `on`, so it is accepted over a dark strip and displays
 * nothing, with no error anywhere. This models that exactly: with `on: false` the
 * pixels keep their colours and the strip renders dark, and the page says why.
 *
 * Usage:  node server.mjs [--port 8080] [--host 127.0.0.1] [--leds 150] [--strip 248]
 *                         [--name "Desk"] [--ver 0.15.0]
 *                         [--board stock|dig2go] [--fs 983] [--release ESP32]
 */

import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDevice } from './src/device.mjs';
import { PAGE } from './src/page.mjs';

const STATE_POST_PATHS = new Set([
    '/json', '/json/state', '/json/info', '/json/si', '/json/eff', '/json/pal',
]);

function parseArgs(argv) {
    const opt = (name, fallback) => {
        const i = argv.indexOf(`--${name}`);
        return i === -1 ? fallback : argv[i + 1];
    };

    return {
        port: Number(opt('port', 8080)),
        host: String(opt('host', '127.0.0.1')),
        leds: Number(opt('leds', 150)),
        strip: opt('strip', null),
        name: opt('name', null),
        ver: String(opt('ver', '0.15.0')),
        board: opt('board', null),
        fs: Number(opt('fs', 983)),
        release: opt('release', null),
    };
}

function cors(res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function json(res, body, code = 200) {
    const payload = JSON.stringify(body);
    cors(res);
    res.writeHead(code, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) });
    res.end(payload);
}

function readBody(req) {
    return new Promise((resolveBody, reject) => {
        const chunks = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => resolveBody(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}

/**
 * A firmware upload. Only the file name matters here — `WLED_16.0.1_ESP32.bin` is what
 * the board "boots" — so the body is read for that and otherwise counted, not kept.
 */
function acceptFirmware(device, req, res) {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
        const body = Buffer.concat(chunks);
        const name = /filename="([^"]+)"/.exec(body.subarray(0, 4096).toString('latin1'))?.[1] ?? '';
        const parsed = /^WLED_(\d+\.\d+\.\d+)_(.+)\.bin$/.exec(name);

        setTimeout(() => {
            if (!parsed) {
                cors(res);
                res.writeHead(500, { 'content-type': 'text/html' });
                return res.end('Update failed!');
            }

            cors(res);
            res.writeHead(200, { 'content-type': 'text/html' });
            res.end('Update successful! Rebooting...');

            device.firmware.flashes++;
            device.firmware.rebootingUntil = Date.now() + 12000;
            device.firmware.ver = parsed[1];
            device.firmware.release = Number(parsed[1].split('.')[0]) >= 16 ? parsed[2] : null;
            console.log(`flashed ${name} (${body.length} bytes) — rebooting`);
        }, 6000);
    });
}

export function createVirtualWled(options = {}) {
    const parsed = {
        port: 8080,
        host: '127.0.0.1',
        leds: 150,
        ver: '0.15.0',
        fs: 983,
        ...options,
    };
    if (parsed.strip == null) parsed.strip = parsed.leds;
    if (parsed.name == null) parsed.name = `Virtual WLED :${parsed.port}`;

    const device = createDevice(parsed);

    const server = createServer(async (req, res) => {
        const url = new URL(req.url, `http://localhost:${parsed.port}`);

        if (req.method === 'OPTIONS') {
            cors(res);
            res.writeHead(204);
            return res.end();
        }

        if (Date.now() < device.firmware.rebootingUntil && url.pathname !== '/' && url.pathname !== '/pixels') {
            req.socket.destroy();
            return;
        }

        if (req.method === 'GET' && url.pathname === '/json') return json(res, device.combined());
        if (req.method === 'GET' && url.pathname === '/json/info') return json(res, device.wledInfo());
        if (req.method === 'GET' && url.pathname === '/json/state') return json(res, device.wledState());
        if (req.method === 'GET' && url.pathname === '/json/si') {
            return json(res, { state: device.wledState(), info: device.wledInfo() });
        }
        if (req.method === 'GET' && url.pathname === '/json/eff') return json(res, device.EFFECTS);
        if (req.method === 'GET' && url.pathname === '/json/pal') return json(res, device.PALETTES);
        if (req.method === 'GET' && url.pathname === '/json/cfg') return json(res, device.wledConfig());
        if (req.method === 'GET' && url.pathname === '/pixels') return json(res, device.pixels());

        if (req.method === 'POST' && url.pathname === '/json/cfg') {
            try {
                const raw = (await readBody(req)).toString('utf8');
                const led = JSON.parse(raw || '{}')?.hw?.led ?? {};
                const ins = Array.isArray(led.ins) ? led.ins : [];
                const last = ins[ins.length - 1];
                const count = Number(led.total ?? (last ? Number(last.start ?? 0) + Number(last.len ?? 0) : device.leds));
                device.applyLedCount(count);
                device.record({ method: 'POST', path: '/json/cfg', body: raw });
                return json(res, { success: true });
            } catch (e) {
                return json(res, { success: false, error: String(e) }, 400);
            }
        }

        if (device.board && req.method === 'GET' && url.pathname === '/cfg.json') return json(res, device.wledConfig());
        if (device.board && req.method === 'GET' && url.pathname === '/presets.json') return json(res, { 0: {} });
        if (device.board && req.method === 'POST' && url.pathname === '/update') return acceptFirmware(device, req, res);

        if (req.method === 'POST' && STATE_POST_PATHS.has(url.pathname)) {
            try {
                const raw = (await readBody(req)).toString('utf8');
                const body = JSON.parse(raw || '{}');
                device.applyBody(body);
                device.record({ method: 'POST', path: url.pathname, body: raw });
                if (body.v) return json(res, device.verboseFor(url.pathname));
                return json(res, { success: true });
            } catch (e) {
                return json(res, { success: false, error: String(e) }, 400);
            }
        }

        if (req.method === 'GET' && url.pathname === '/') {
            cors(res);
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
            return res.end(PAGE);
        }

        json(res, { error: 'not found' }, 404);
    });

    return {
        device,
        server,
        options: parsed,
        listen() {
            return new Promise((resolveListen) => {
                server.listen(parsed.port, parsed.host, () => resolveListen(server.address()));
            });
        },
        close() {
            return new Promise((resolveClose, reject) => {
                server.close((err) => (err ? reject(err) : resolveClose()));
            });
        },
    };
}

function isMain() {
    if (!process.argv[1]) return false;
    return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
}

if (isMain()) {
    const options = parseArgs(process.argv.slice(2));
    if (options.strip == null) options.strip = options.leds;
    if (options.name == null) options.name = `Virtual WLED :${options.port}`;

    const app = createVirtualWled(options);
    app.listen().then(() => {
        console.log(`virtual WLED "${app.device.name}" — set to ${app.device.leds} LEDs, ${app.device.strip} on the strip, on http://${options.host}:${options.port}`);
        console.log(`  open http://${options.host}:${options.port} to watch the strip`);
    });
}
