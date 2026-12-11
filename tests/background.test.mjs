// The background script against a stand-in for the browser's extension API: what it registers, what
// it stores, and the orderings that the implementation review found could go wrong when two things
// happen at once.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SERVICES } from '../extension/sites.js';

const manifest = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'));
const ID = 'abcdefghijklmnopabcdefghijklmnop';
const BASE = `chrome-extension://${ID}/`;
const SETTINGS = { id: ID, url: BASE + 'settings.html' };
const tick = () => new Promise((r) => setTimeout(r, 0));
const event = () => {
	const fns = [];
	return { addListener: (f) => fns.push(f), fire: (...a) => fns.map((f) => f(...a)) };
};

// A browser with the add-on just installed: the required hosts granted, nothing stored, nothing
// registered. `fail` makes the named scripting calls reject once.
function browser({ granted = manifest.host_permissions, stored, registered = [] } = {}) {
	const held = new Set(granted);
	const store = stored === undefined ? {} : { choice: stored };
	const regs = new Map(registered.map((r) => [r.id, r]));
	const fail = new Set();
	const ev = {
		installed: event(),
		startup: event(),
		message: event(),
		removed: event(),
		added: event(),
		clicked: event(),
	};
	const chrome = {
		runtime: {
			id: ID,
			getURL: (p) => BASE + p,
			getManifest: () => manifest,
			onInstalled: ev.installed,
			onStartup: ev.startup,
			onMessage: ev.message,
			openOptionsPage: () => {},
		},
		action: { onClicked: ev.clicked },
		storage: {
			local: {
				get: async (k) => (k in store ? { [k]: structuredClone(store[k]) } : {}),
				set: async (o) => Object.assign(store, structuredClone(o)),
			},
		},
		permissions: {
			contains: async ({ origins }) => origins.every((o) => held.has(o)),
			remove: async ({ origins }) => {
				if (fail.delete('remove')) throw new Error('remove failed');
				for (const o of origins) held.delete(o);
				// The browser tells listeners afterwards, as an event of its own.
				setTimeout(() => ev.removed.fire({ origins }), 0);
				return true;
			},
			onRemoved: ev.removed,
			onAdded: ev.added,
		},
		scripting: {
			getRegisteredContentScripts: async () => [...regs.values()].map((r) => structuredClone(r)),
			registerContentScripts: async (list) => {
				if (fail.delete('register')) throw new Error('register failed');
				for (const r of list) regs.set(r.id, structuredClone(r));
			},
			updateContentScripts: async (list) => {
				if (fail.delete('update')) throw new Error('update failed');
				for (const r of list) regs.set(r.id, { ...regs.get(r.id), ...structuredClone(r) });
			},
			unregisterContentScripts: async ({ ids }) => ids.forEach((i) => regs.delete(i)),
		},
	};
	return { chrome, held, store, regs, fail, ev };
}

// Loads a fresh copy of the background script into the given browser.
let n = 0;
async function start(b) {
	globalThis.chrome = b.chrome;
	await import(`../extension/background.js?copy=${++n}`);
	return {
		...b,
		// A message as the settings page sends it; resolves with the answer.
		send: (message, sender = SETTINGS) =>
			new Promise((resolve) => {
				const [async] = b.ev.message.fire(message, sender, resolve);
				if (!async) resolve('ignored');
			}),
		settle: async () => {
			for (let i = 0; i < 20; i++) await tick();
		},
	};
}

const marker = (b) => [...(b.regs.get('scrobble-marker')?.matches ?? [])].sort();
const matches = (...ids) => ids.flatMap((id) => SERVICES.find((s) => s.id === id).matches).sort();
const RADIO = 'https://radio.example.org/*';
const OTHER = 'https://other.example.org/*';
const change = (kind, key, value, on) => ({ type: 'change', request: { kind, [key]: value, on } });

test('on install: the first three registered, nothing stored', async () => {
	const b = await start(browser());
	b.ev.installed.fire();
	await b.settle();
	assert.deepEqual(marker(b), matches('tidal', 'youtube-music', 'bandcamp'));
	assert.deepEqual(b.regs.get('media-info').matches.sort(), matches('bandcamp'));
	assert.equal(b.regs.get('media-info').world, 'MAIN');
	assert.deepEqual(b.store, {});
});

test('adding and removing a site, with the grant given back', async () => {
	const b = await start(browser());
	b.held.add(RADIO); // the page's prompt, accepted
	assert.deepEqual(await b.send(change('host', 'host', 'radio.example.org', true)), { made: true, error: undefined });
	assert.deepEqual(marker(b), [...matches('tidal', 'youtube-music', 'bandcamp'), RADIO].sort());
	assert.deepEqual(b.regs.get('media-info').matches.sort(), [...matches('bandcamp'), RADIO].sort());
	assert.deepEqual(await b.send(change('host', 'host', 'radio.example.org', false)), { made: true, error: undefined });
	await b.settle();
	assert.deepEqual(marker(b), matches('tidal', 'youtube-music', 'bandcamp'));
	assert.ok(!b.held.has(RADIO));
});

test('turning one of the first three off stops its scripts, and keeps its grant', async () => {
	const b = await start(browser());
	assert.deepEqual(await b.send(change('service', 'id', 'tidal', false)), { made: true, error: undefined });
	assert.deepEqual(marker(b), matches('youtube-music', 'bandcamp'));
	assert.ok(b.held.has('https://listen.tidal.com/*'));
	assert.deepEqual(b.store.choice, { services: ['youtube-music', 'bandcamp'], hosts: [] });
});

test('messages from anything but its own pages are ignored', async () => {
	const b = await start(browser());
	b.held.add(RADIO);
	for (const sender of [
		{ id: 'someotherextensionidxxxxxxxxxxxx', url: 'chrome-extension://someotherextensionidxxxxxxxxxxxx/x.html' },
		{ id: ID, url: 'https://evil.example/' },
		{ id: ID },
		null,
	]) {
		assert.equal(await b.send(change('host', 'host', 'radio.example.org', true), sender), 'ignored');
	}
	assert.equal(await b.send({ type: 'other' }), 'ignored');
	await b.settle();
	assert.deepEqual(b.store, {});
});

// The implementation review, Codex M1: a cleanup run and the user's change both wrote the choice
// from their own earlier reads, and Tidal came back on.
test('a removal and a change at once: Tidal stays off', async () => {
	const b = await start(browser({ stored: { services: ['tidal'], hosts: ['radio.example.org'] } }));
	b.ev.removed.fire({ origins: [RADIO] }); // the grant taken away on the browser's page
	const answer = b.send(change('service', 'id', 'tidal', false));
	assert.equal((await answer).made, true);
	await b.settle();
	assert.deepEqual(b.store.choice, { services: [], hosts: [] });
	assert.deepEqual(marker(b), []);
});

// Codex M2: a removal followed by a regrant, before the removal was handled, kept the site on.
test('a removal is not forgotten when the grant comes back before it is handled', async () => {
	const b = await start(browser({ stored: { services: ['tidal'], hosts: ['radio.example.org'] } }));
	b.ev.removed.fire({ origins: [RADIO] }); // taken away…
	b.held.add(RADIO); // …and back before the queue reaches it
	await b.settle();
	assert.deepEqual(b.store.choice, { services: ['tidal'], hosts: [] });
	assert.deepEqual(marker(b), matches('tidal'));
});

// Codex M3: a failed registration left the script unregistered, with nothing to recover it.
test('a failed update leaves the previous registration, is reported, and is retried', async () => {
	const b = await start(browser());
	b.ev.installed.fire();
	await b.settle();
	b.fail.add('update');
	const answer = await b.send(change('service', 'id', 'tidal', false));
	assert.match(answer.error, /scrobble-marker: update failed/);
	assert.deepEqual(marker(b), matches('tidal', 'youtube-music', 'bandcamp')); // still the old one
	assert.deepEqual(await b.send({ type: 'sync' }), { made: true, error: undefined }); // the page reopened
	assert.deepEqual(marker(b), matches('youtube-music', 'bandcamp'));
});

// Implementation review round 2, Codex M5: a give-back the browser refused was forgotten.
test('a refused give-back is tried again, unless the site is turned on again first', async () => {
	const b = await start(browser({ stored: { services: ['tidal'], hosts: ['radio.example.org', 'other.example.org'] } }));
	b.held.add(RADIO);
	b.held.add(OTHER);
	b.fail.add('remove');
	const answer = await b.send(change('host', 'host', 'radio.example.org', false));
	assert.deepEqual([answer.made, /remove failed/.test(answer.error)], [true, true]);
	assert.ok(b.held.has(RADIO));
	assert.deepEqual(await b.send({ type: 'sync' }), { made: true, error: undefined }); // the page reopened
	assert.ok(!b.held.has(RADIO));
	// Refused again, then turned back on before any retry: it leaves the list and keeps its grant.
	b.fail.add('remove');
	await b.send(change('host', 'host', 'other.example.org', false));
	assert.deepEqual(await b.send(change('host', 'host', 'other.example.org', true)), { made: true, error: undefined });
	await b.send({ type: 'sync' });
	await b.settle();
	assert.ok(b.held.has(OTHER));
	assert.deepEqual(b.store.choice.hosts, ['other.example.org']);
	assert.deepEqual(b.store.owed, []);
});

// Implementation review round 2, Claude m8: the browser announced the add-on's own give-back after
// the user's next click, and it was taken for the user taking the grant away.
test('turned off and straight back on: the announcement of its give-back does not turn it off', async () => {
	const b = await start(browser({ stored: { services: ['tidal'], hosts: ['radio.example.org'] } }));
	b.held.add(RADIO);
	await b.send(change('host', 'host', 'radio.example.org', false)); // its removal not yet announced
	b.held.add(RADIO); // the page's prompt, accepted again
	assert.equal((await b.send(change('host', 'host', 'radio.example.org', true))).made, true);
	await b.settle();
	assert.deepEqual(b.store.choice.hosts, ['radio.example.org']);
	assert.ok(marker(b).includes(RADIO));
	// A removal the user makes on the browser's page still turns it off.
	b.held.delete(RADIO);
	b.ev.removed.fire({ origins: [RADIO] });
	await b.settle();
	assert.deepEqual(b.store.choice.hosts, []);
});

// Implementation review round 2, Claude m7 and Codex m8: two changes at once each read the choice
// before the other saved it, and one was lost. Red against a queue that starts every job at once.
test('two changes at once: both are kept', async () => {
	const b = await start(browser());
	b.held.add(RADIO);
	b.held.add(OTHER);
	const answers = await Promise.all([
		b.send(change('host', 'host', 'radio.example.org', true)),
		b.send(change('host', 'host', 'other.example.org', true)),
	]);
	assert.deepEqual(answers.map((a) => a.made), [true, true]);
	assert.deepEqual([...b.store.choice.hosts].sort(), ['other.example.org', 'radio.example.org']);
	assert.deepEqual(marker(b), [...matches('tidal', 'youtube-music', 'bandcamp'), OTHER, RADIO].sort());
});

test('a turn-on whose grant is gone by the time it is handled is answered as not made', async () => {
	const b = await start(browser());
	assert.deepEqual(await b.send(change('host', 'host', 'radio.example.org', true)), { made: false, error: undefined });
	assert.deepEqual(b.store, {});
});

test('a malformed change is refused', async () => {
	const b = await start(browser());
	const answer = await b.send(change('host', 'host', '*.example.com', true));
	assert.equal(answer.made, false);
	assert.ok(answer.error);
	assert.deepEqual(b.store, {});
});

test('at start, registrations that are right are left alone', async () => {
	const b = await start(browser());
	b.ev.installed.fire();
	await b.settle();
	let calls = 0;
	for (const k of ['registerContentScripts', 'updateContentScripts', 'unregisterContentScripts']) {
		const f = b.chrome.scripting[k];
		b.chrome.scripting[k] = (...a) => (calls++, f(...a));
	}
	b.ev.startup.fire();
	await b.settle();
	assert.equal(calls, 0);
});
