// The rules that turn the user's choice and the browser's grants into the scripts' sites.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SERVICES, change, defaultChoice, dropRemoved, parseHost, plan, readChoice, serviceCovering } from '../extension/sites.js';

const service = (id) => SERVICES.find((s) => s.id === id);
const FIRST = ['tidal', 'youtube-music', 'bandcamp'];

// The browser's grants: exactly the patterns given.
const grants =
	(...patterns) =>
	(list) =>
		list.every((p) => patterns.includes(p));
// The manifest's required hosts, which the browser grants at install.
const REQUIRED = SERVICES.filter((s) => s.on).flatMap((s) => s.matches);

// --- Added sites ---------------------------------------------------------------------------------

test('an address gives its one host, typed or pasted', () => {
	assert.deepEqual(parseHost('radio.example.com'), { host: 'radio.example.com' });
	assert.deepEqual(parseHost('  https://Radio.Example.com/live?x=1#y '), { host: 'radio.example.com' });
	assert.deepEqual(parseHost('https://radio.example.com:8443/'), { host: 'radio.example.com' });
	assert.deepEqual(parseHost('radio.example.com:8443'), { host: 'radio.example.com' });
	assert.deepEqual(parseHost('bücher.example'), { host: 'xn--bcher-kva.example' });
});

test('no address that would reach more than one host, or none, passes', () => {
	for (const bad of [
		'',
		'*',
		'*.example.com',
		'https://*.example.com/',
		'https://*/',
		'http://radio.example.com',
		'ftp://example.com',
		'localhost',
		'https://[::1]/',
		'exa mple.com',
		'example.com%2F*',
	]) {
		assert.ok(parseHost(bad).error, `passed: ${JSON.stringify(bad)}`);
	}
});

test('a host a service covers is that service', () => {
	assert.equal(serviceCovering('artist.bandcamp.com').id, 'bandcamp');
	assert.equal(serviceCovering('bandcamp.com').id, 'bandcamp');
	assert.equal(serviceCovering('listen.tidal.com').id, 'tidal');
	assert.equal(serviceCovering('notbandcamp.com'), undefined);
	assert.equal(serviceCovering('tidal.com.example.org'), undefined);
	assert.equal(serviceCovering('www.tidal.com'), undefined);
});

// --- The stored choice ---------------------------------------------------------------------------

test('with nothing stored, the first three are on, as in 1.0.0', () => {
	assert.deepEqual(defaultChoice(), { services: FIRST, hosts: [] });
	assert.deepEqual(readChoice(undefined), defaultChoice());
});

test('a stored choice is read safely', () => {
	assert.deepEqual(
		readChoice({ services: ['tidal', 'nonsense', 'tidal', 3], hosts: ['ok.example.com', '*.evil.com', 'x', null] }),
		{ services: ['tidal'], hosts: ['ok.example.com'] },
	);
	assert.deepEqual(readChoice({}), { services: [], hosts: [] });
});

// --- What runs where -----------------------------------------------------------------------------

test('at first: the marker on the three, Media info on Bandcamp', () => {
	const p = plan(defaultChoice(), grants(...REQUIRED));
	assert.deepEqual(p.choice, defaultChoice());
	assert.deepEqual(p.marker, FIRST.flatMap((id) => service(id).matches));
	assert.deepEqual(p.mediaInfo, service('bandcamp').matches);
});

test('a service turned off is off, though its hosts stay granted', () => {
	const p = plan({ services: ['tidal'], hosts: [] }, grants(...REQUIRED));
	assert.deepEqual(p.marker, service('tidal').matches);
	assert.deepEqual(p.mediaInfo, []);
});

test('a service is on only when all its addresses are granted', () => {
	const tidal = service('tidal').matches;
	const part = plan({ services: ['tidal'], hosts: [] }, grants(tidal[1]));
	assert.deepEqual([part.marker, part.choice.services], [[], []]);
});

test('a grant with no choice turns nothing on', () => {
	const p = plan({ services: [], hosts: [] }, grants(...REQUIRED, 'https://radio.example.com/*'));
	assert.deepEqual([p.marker, p.mediaInfo], [[], []]);
});

test('a choice whose grant is gone is dropped', () => {
	const p = plan({ services: ['tidal', 'bandcamp'], hosts: ['radio.example.com'] }, grants(...service('tidal').matches));
	assert.deepEqual(p.choice, { services: ['tidal'], hosts: [] });
});

test('an added host runs both scripts', () => {
	const p = plan({ services: [], hosts: ['music.artist.example'] }, grants('https://music.artist.example/*'));
	assert.deepEqual(p.marker, ['https://music.artist.example/*']);
	assert.deepEqual(p.mediaInfo, ['https://music.artist.example/*']);
});

test('an added host that a service covers stays, until the service is on', () => {
	const tidal = service('tidal').matches;
	// Only the user's own grant: the host keeps running, Tidal stays off.
	const own = plan({ services: [], hosts: ['listen.tidal.com'] }, grants('https://listen.tidal.com/*'));
	assert.deepEqual(own.choice, { services: [], hosts: ['listen.tidal.com'] });
	assert.deepEqual([own.marker, own.giveBack], [['https://listen.tidal.com/*'], []]);
	// Everything granted but Tidal not chosen: still the host alone.
	assert.deepEqual(plan({ services: [], hosts: ['listen.tidal.com'] }, grants(...tidal)).choice.services, []);
	// Tidal on: the host gives way, and its grant, one of Tidal's addresses, stays.
	const taken = plan({ services: ['tidal'], hosts: ['listen.tidal.com'] }, grants(...tidal));
	assert.deepEqual(taken.choice, { services: ['tidal'], hosts: [] });
	assert.deepEqual([taken.marker, taken.giveBack], [tidal, []]);
});

test('a host under a service\'s wildcard gives its own grant back when it gives way', () => {
	const own = 'https://artist.bandcamp.com/*';
	const p = plan({ services: ['bandcamp'], hosts: ['artist.bandcamp.com'] }, grants(...REQUIRED, own));
	assert.deepEqual([p.choice.hosts, p.giveBack], [[], [own]]);
	// Never a required host.
	const q = plan({ services: ['bandcamp'], hosts: ['artist.bandcamp.com'] }, grants(...REQUIRED, own), new Set([own]));
	assert.deepEqual(q.giveBack, []);
});

// --- The page's changes, and the browser's removals ---------------------------------------------------

const REQ = new Set(REQUIRED);

test('turning a service on is made only with its grant', () => {
	const tidal = service('tidal').matches;
	const none = { services: [], hosts: [] };
	assert.deepEqual(change(none, { kind: 'service', id: 'tidal', on: true }, grants(...tidal), REQ).choice.services, ['tidal']);
	const lost = change(none, { kind: 'service', id: 'tidal', on: true }, grants(tidal[0]), REQ);
	assert.deepEqual([lost.made, lost.choice], [false, none]);
});

test('turning a service off gives back only what a prompt granted', () => {
	const off = change(defaultChoice(), { kind: 'service', id: 'tidal', on: false }, grants(...REQUIRED), REQ);
	assert.deepEqual([off.made, off.choice.services, off.giveBack], [true, ['youtube-music', 'bandcamp'], []]);
});

test('adding and removing a host', () => {
	const none = { services: [], hosts: [] };
	const p = 'https://radio.example.org/*';
	const add = change(none, { kind: 'host', host: 'radio.example.org', on: true }, grants(p), REQ);
	assert.deepEqual([add.made, add.choice.hosts], [true, ['radio.example.org']]);
	const rm = change(add.choice, { kind: 'host', host: 'radio.example.org', on: false }, grants(p), REQ);
	assert.deepEqual([rm.made, rm.choice.hosts, rm.giveBack], [true, [], [p]]);
});

test('a malformed or covered change is refused, and changes nothing', () => {
	const c = defaultChoice();
	for (const request of [
		null,
		{},
		{ kind: 'service', id: 'nope', on: true },
		{ kind: 'service', id: 'tidal', on: 'yes' },
		{ kind: 'host', host: '*.example.com', on: true },
		{ kind: 'host', host: 'Radio.Example.org', on: true },
		{ kind: 'host', host: 'artist.bandcamp.com', on: true },
		{ kind: 'other', on: true },
	]) {
		const r = change(c, request, () => true, REQ);
		assert.deepEqual([r.made, r.choice, r.giveBack], [false, c, []], JSON.stringify(request));
		assert.ok(r.error, JSON.stringify(request));
	}
});

test('a removal drops every choice that uses the same pattern, and only those', () => {
	const c = { services: ['tidal', 'bandcamp'], hosts: ['radio.example.org', 'other.example.org'] };
	assert.deepEqual(dropRemoved(c, ['https://listen.tidal.com/*', 'https://radio.example.org/*']), {
		services: ['bandcamp'],
		hosts: ['other.example.org'],
	});
	// "All sites" taken away is not the same pattern as any of them.
	assert.deepEqual(dropRemoved(c, ['https://*/*']), c);
});

// --- The services added in 1.1.0 -----------------------------------------------------------------

test('the services added in 1.1.0 start off, and are asked for', () => {
	const added = ['spotify', 'apple-music', 'amazon-music', 'deezer', 'soundcloud', 'qobuz'];
	assert.deepEqual(
		SERVICES.map((s) => s.id),
		[...FIRST, ...added],
	);
	for (const id of added) assert.ok(!service(id).on && !service(id).mediaInfo, id);
	assert.equal(serviceCovering('music.amazon.de').id, 'amazon-music');
	assert.equal(serviceCovering('play.qobuz.com').id, 'qobuz');
});

test('Amazon Music is on only with all twelve addresses', () => {
	const amazon = service('amazon-music').matches;
	assert.equal(amazon.length, 12);
	const choice = { services: ['amazon-music'], hosts: [] };
	assert.deepEqual(plan(choice, grants(...amazon)).marker, amazon);
	assert.deepEqual(plan(choice, grants(...amazon.slice(1))).marker, []);
});

test('a Qobuz host added by hand gives way to Qobuz once it is on, keeping the grant', () => {
	const qobuz = service('qobuz').matches;
	const p = plan({ services: ['qobuz'], hosts: ['play.qobuz.com'] }, grants(...qobuz));
	assert.deepEqual([p.choice, p.marker, p.giveBack], [{ services: ['qobuz'], hosts: [] }, qobuz, []]);
});
