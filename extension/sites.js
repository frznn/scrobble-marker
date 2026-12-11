// The services the add-on knows, and the rules that turn the user's choice into the sites its two
// scripts run on. A module shared by the background script, the settings page and the tests; it
// calls no browser API, so the tests run it as it is.
//
// The marker script's @match lines list every service's addresses, Media info's those of the
// services marked `mediaInfo`, and the manifest's required hosts those of the services `on` at
// first (tests/manifest.test.mjs holds the three to this list).

// --- The services ----------------------------------------------------------------------------
// `on`: on at first, as in 1.0.0; the manifest requires their hosts, so the browser asks nothing.
// The others are asked for, address by address, when the user turns them on.
// `mediaInfo`: the site does not announce its tracks, and Media info does it for them.
export const SERVICES = [
	{ id: 'tidal', name: 'Tidal', on: true, matches: ['https://tidal.com/*', 'https://listen.tidal.com/*'] },
	{ id: 'youtube-music', name: 'YouTube Music', on: true, matches: ['https://music.youtube.com/*'] },
	{
		id: 'bandcamp',
		name: 'Bandcamp',
		on: true,
		mediaInfo: true,
		matches: ['https://bandcamp.com/*', 'https://*.bandcamp.com/*'],
	},
	{ id: 'spotify', name: 'Spotify', matches: ['https://open.spotify.com/*'] },
	{ id: 'apple-music', name: 'Apple Music', matches: ['https://music.apple.com/*'] },
	{
		id: 'amazon-music',
		name: 'Amazon Music',
		matches: ['com', 'co.uk', 'de', 'fr', 'it', 'es', 'ca', 'com.au', 'co.jp', 'in', 'com.br', 'com.mx'].map(
			(tld) => `https://music.amazon.${tld}/*`,
		),
	},
	{ id: 'deezer', name: 'Deezer', matches: ['https://www.deezer.com/*'] },
	{ id: 'soundcloud', name: 'SoundCloud', matches: ['https://soundcloud.com/*'] },
	{ id: 'qobuz', name: 'Qobuz', matches: ['https://play.qobuz.com/*'] },
];

// --- The user's choice -------------------------------------------------------------------------
// Stored as {services: [id…], hosts: [host…]} under this key in chrome.storage.local. With nothing
// stored, the services `on` at first are on.
export const KEY = 'choice';

export const defaultChoice = () => ({ services: SERVICES.filter((s) => s.on).map((s) => s.id), hosts: [] });

// A stored value, made safe to use: unknown services and malformed hosts are left out.
export const readChoice = (stored) => {
	if (!stored || typeof stored !== 'object') return defaultChoice();
	const ids = new Set(SERVICES.map((s) => s.id));
	const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
	return {
		services: [...new Set(list(stored.services).filter((id) => ids.has(id)))],
		hosts: [...new Set(list(stored.hosts).filter((h) => parseHost(h).host === h))],
	};
};

// --- Added sites -------------------------------------------------------------------------------

export const hostPattern = (host) => `https://${host}/*`;

// Whether a match pattern's host covers a host: `bandcamp.com` only itself, `*.bandcamp.com` its
// subdomains. Only the patterns in SERVICES are passed here.
const covers = (pattern, host) => {
	const h = new URL(pattern.replace('*.', 'wildcard.')).hostname;
	return pattern.includes('://*.') ? host.endsWith(h.slice('wildcard'.length)) : host === h;
};

export const serviceCovering = (host) => SERVICES.find((s) => s.matches.some((p) => covers(p, host)));

// An address typed or pasted by the user, to the one host it names: {host} or {error}. Only an
// https host of letters, digits, hyphens and dots passes, so that no wildcard or other character
// reaches the match pattern built from it, and the browser is asked for exactly that host.
export const parseHost = (input) => {
	let text = String(input ?? '').trim();
	if (!text) return { error: 'Type the address of the site.' };
	// A scheme only where `//` follows it, so that `radio.example.com:8443` is a host with a port.
	if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = 'https://' + text;
	let url;
	try {
		url = new URL(text);
	} catch {
		return { error: 'That is not an address.' };
	}
	if (url.protocol !== 'https:') return { error: 'Only https addresses can be added.' };
	const host = url.hostname;
	if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return { error: 'That is not the address of one site.' };
	return { host };
};

// --- What runs where -----------------------------------------------------------------------------
// The functions below are pure: `granted(patterns)` says whether the browser grants every pattern,
// and `required` is the set of the manifest's required hosts, which cannot be given back. The
// background script applies what they return, in its one queue (background.js).

// Given the choice and the grants: the choice to keep, the sites each script runs on, and the grants
// to give back. A service is on only when all its addresses are granted, and a choice whose grant is
// gone is dropped, so that a later grant turns nothing on by itself. A host the user added that a
// service now covers gives way to it once that service is on; its grant is given back only where it
// is not also one of the service's addresses.
export const plan = (choice, granted, required = new Set()) => {
	const on = SERVICES.filter((s) => choice.services.includes(s.id) && granted(s.matches));
	const hosts = [];
	const giveBack = [];
	for (const host of choice.hosts) {
		const pattern = hostPattern(host);
		const service = serviceCovering(host);
		if (service && on.includes(service)) {
			if (!service.matches.includes(pattern) && !required.has(pattern)) giveBack.push(pattern);
		} else if (granted([pattern])) hosts.push(host);
	}
	const added = hosts.map(hostPattern);
	return {
		choice: { services: on.map((s) => s.id), hosts },
		marker: [...on.flatMap((s) => s.matches), ...added],
		mediaInfo: [...on.filter((s) => s.mediaInfo).flatMap((s) => s.matches), ...added],
		giveBack,
	};
};

// A change the settings page asks for, applied to the choice: {choice, made, giveBack, error}.
// Turning on is made only where the page's grant is still there when the change is handled;
// turning off always is, and gives back what a prompt granted. The request comes from the page as a
// message, so every field is checked here.
export const change = (choice, request, granted, required = new Set()) => {
	const next = { services: [...choice.services], hosts: [...choice.hosts] };
	const optional = (patterns) => patterns.filter((p) => !required.has(p));
	const { kind, id, host, on } = request ?? {};
	if (typeof on !== 'boolean') return { choice, made: false, giveBack: [], error: 'Not a change.' };

	if (kind === 'service') {
		const service = SERVICES.find((s) => s.id === id);
		if (!service) return { choice, made: false, giveBack: [], error: 'No such service.' };
		next.services = next.services.filter((x) => x !== id);
		if (!on) return { choice: next, made: true, giveBack: optional(service.matches) };
		if (!granted(service.matches)) return { choice, made: false, giveBack: [] };
		next.services.push(id);
		return { choice: next, made: true, giveBack: [] };
	}

	if (kind === 'host') {
		if (typeof host !== 'string' || parseHost(host).host !== host) {
			return { choice, made: false, giveBack: [], error: 'Not the address of one site.' };
		}
		next.hosts = next.hosts.filter((h) => h !== host);
		if (!on) return { choice: next, made: true, giveBack: optional([hostPattern(host)]) };
		if (serviceCovering(host)) return { choice, made: false, giveBack: [], error: 'A service covers it.' };
		if (!granted([hostPattern(host)])) return { choice, made: false, giveBack: [] };
		next.hosts.push(host);
		return { choice: next, made: true, giveBack: [] };
	}

	return { choice, made: false, giveBack: [], error: 'Not a change.' };
};

// The browser took grants away: every choice that uses one of them, the same pattern, is dropped,
// whatever the grant is by the time this runs.
export const dropRemoved = (choice, removed) => {
	const gone = new Set(removed);
	return {
		services: choice.services.filter((id) => !SERVICES.find((s) => s.id === id).matches.some((p) => gone.has(p))),
		hosts: choice.hosts.filter((h) => !gone.has(hostPattern(h))),
	};
};

// The two scripts' registrations for a plan: the page's own world, from the start of the page, in
// the top frame, as the userscripts run. A script with no site is not registered.
export const registrations = ({ marker, mediaInfo }) =>
	[
		{ id: 'scrobble-marker', js: ['scrobble-marker.user.js'], matches: marker },
		{ id: 'media-info', js: ['media-info.user.js'], matches: mediaInfo },
	]
		.filter((r) => r.matches.length)
		.map((r) => ({ ...r, runAt: 'document_start', world: 'MAIN', allFrames: false, persistAcrossSessions: true }));
