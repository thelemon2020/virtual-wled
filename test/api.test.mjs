import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createVirtualWled } from '../server.mjs';

async function withServer(options, run) {
    const app = createVirtualWled({ port: 0, host: '127.0.0.1', leds: 10, strip: 12, name: 'Test strip', ...options });
    const address = await app.listen();
    const base = `http://127.0.0.1:${address.port}`;

    try {
        await run({ app, base });
    } finally {
        await app.close();
    }
}

async function get(base, path) {
    const res = await fetch(base + path);
    return { res, body: await res.json() };
}

async function post(base, path, body) {
    const res = await fetch(base + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });
    return { res, body: await res.json() };
}

describe('virtual WLED JSON API', () => {
    it('answers GET /json with state, info, effects and palettes', async () => {
        await withServer({}, async ({ base }) => {
            const { res, body } = await get(base, '/json');
            assert.equal(res.status, 200);
            assert.equal(body.state.on, false);
            assert.equal(body.info.leds.count, 10);
            assert.equal(body.info.name, 'Test strip');
            assert.ok(Array.isArray(body.effects));
            assert.equal(body.effects[0], 'Solid');
            assert.ok(Array.isArray(body.palettes));
            assert.equal(body.palettes[0], 'Default');
        });
    });

    it('accepts CollectShine writes on POST /json and keeps colour while power is off', async () => {
        await withServer({}, async ({ base }) => {
            const write = await post(base, '/json', {
                seg: [{ id: 0, start: 0, stop: 10, i: [0, 10, [255, 0, 0]] }],
            });
            assert.deepEqual(write.body, { success: true });

            const pixels = await get(base, '/pixels');
            assert.equal(pixels.body.on, false);
            assert.deepEqual(pixels.body.pixels[0], [255, 0, 0]);
            assert.deepEqual(pixels.body.pixels[9], [255, 0, 0]);
            assert.deepEqual(pixels.body.pixels[10], [0, 0, 0]);
        });
    });

    it('accepts community writes on POST /json/state, including toggle, hex and verbose replies', async () => {
        await withServer({}, async ({ base }) => {
            const on = await post(base, '/json/state', { on: true, bri: 200, v: true });
            assert.equal(on.body.on, true);
            assert.equal(on.body.bri, 200);

            const hex = await post(base, '/json/state', { seg: { i: ['00FF00', '0000FF'] } });
            assert.deepEqual(hex.body, { success: true });

            const pixels = await get(base, '/pixels');
            assert.deepEqual(pixels.body.pixels[0], [0, 255, 0]);
            assert.deepEqual(pixels.body.pixels[1], [0, 0, 255]);

            const toggled = await post(base, '/json/state', { on: 't', v: true });
            assert.equal(toggled.body.on, false);
        });
    });

    it('lights only the configured LED count, even when the physical strip is longer', async () => {
        await withServer({ leds: 8, strip: 12 }, async ({ base }) => {
            await post(base, '/json', { on: true, seg: [{ id: 0, start: 0, stop: 12, col: [[255, 255, 255]] }] });
            const pixels = await get(base, '/pixels');
            assert.equal(pixels.body.count, 8);
            assert.equal(pixels.body.leds, 12);
            assert.deepEqual(pixels.body.pixels[7], [255, 255, 255]);
            assert.deepEqual(pixels.body.pixels[8], [0, 0, 0]);
        });
    });

    it('updates the LED count over POST /json/cfg', async () => {
        await withServer({ leds: 10, strip: 12 }, async ({ base }) => {
            const write = await post(base, '/json/cfg', { hw: { led: { total: 6, ins: [{ start: 0, len: 6 }] } } });
            assert.deepEqual(write.body, { success: true });

            const info = await get(base, '/json/info');
            assert.equal(info.body.leds.count, 6);
        });
    });

    it('deletes a segment when stop is 0', async () => {
        await withServer({}, async ({ base }) => {
            await post(base, '/json', { seg: [{ id: 1, start: 4, stop: 8, col: [[0, 0, 255]] }] });
            await post(base, '/json', { seg: [{ id: 1, stop: 0 }] });
            const state = await get(base, '/json/state');
            assert.equal(state.body.seg.some((seg) => seg.id === 1), false);
        });
    });

    it('allows browser clients from another origin', async () => {
        await withServer({}, async ({ base }) => {
            const res = await fetch(base + '/json/state', { method: 'OPTIONS' });
            assert.equal(res.status, 204);
            assert.equal(res.headers.get('access-control-allow-origin'), '*');
        });
    });
});
