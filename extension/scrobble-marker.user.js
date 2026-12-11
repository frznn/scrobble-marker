// ==UserScript==
// @name         Scrobble marker
// @namespace    https://github.com/frznn/scrobble-marker
// @version      1.0.0
// @description  Marks the tracks played on Tidal, YouTube Music, Bandcamp, Spotify, Apple Music, Amazon Music, Deezer, SoundCloud and Qobuz, so that rescrobbled's filter can scrobble only those (Linux).
// @author       frznn
// @license      MIT
// @homepageURL  https://github.com/frznn/scrobble-marker
// @supportURL   https://github.com/frznn/scrobble-marker/issues
// @match        https://tidal.com/*
// @match        https://listen.tidal.com/*
// @match        https://music.youtube.com/*
// @match        https://bandcamp.com/*
// @match        https://*.bandcamp.com/*
// @match        https://open.spotify.com/*
// @match        https://music.apple.com/*
// @match        https://music.amazon.com/*
// @match        https://music.amazon.co.uk/*
// @match        https://music.amazon.de/*
// @match        https://music.amazon.fr/*
// @match        https://music.amazon.it/*
// @match        https://music.amazon.es/*
// @match        https://music.amazon.ca/*
// @match        https://music.amazon.com.au/*
// @match        https://music.amazon.co.jp/*
// @match        https://music.amazon.in/*
// @match        https://music.amazon.com.br/*
// @match        https://music.amazon.com.mx/*
// @match        https://www.deezer.com/*
// @match        https://soundcloud.com/*
// @match        https://play.qobuz.com/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// @noframes
// ==/UserScript==

// Puts an invisible marker, U+2063 INVISIBLE SEPARATOR, at the start of every track title the page
// announces through the Media Session API. The same file is a userscript and a content script of
// the add-on, which registers it on the sites turned on in its settings (background.js); both run
// it in the page's own world.
//
// Why: a Chromium browser announces over MPRIS, the Linux desktop's "now playing" interface, the
// track a page is playing but not the site it comes from, and all its tabs and profiles share one
// player. An MPRIS scrobbler such as rescrobbled therefore cannot tell Tidal from YouTube. The
// filter (filter-script) keeps only titles that start with the marker, and strips it.
//
// The @match lines above are every service in sites.js, which a test holds them to. A site that
// announces no track also needs a function in media-info.user.js.

(() => {
	'use strict';

	const MARK = String.fromCharCode(0x2063); // U+2063 INVISIBLE SEPARATOR

	// --- The originals: without them there is nothing to wrap, and the page is left alone. ---
	const title = Object.getOwnPropertyDescriptor(globalThis.MediaMetadata?.prototype ?? {}, 'title');
	const metadata = Object.getOwnPropertyDescriptor(globalThis.MediaSession?.prototype ?? {}, 'metadata');
	if (!title?.get || !title?.set || !metadata?.get || !metadata?.set) return;

	// Marking is idempotent, so a title set twice, or an object assigned twice, carries one marker.
	const mark = (v) => {
		const s = String(v ?? '');
		return s.startsWith(MARK) ? s : MARK + s;
	};
	const unmark = (v) => (typeof v === 'string' && v.startsWith(MARK) ? v.slice(MARK.length) : v);

	// A title reaches the browser by two routes: `metadata.title = ...` on an object already set, and
	// `mediaSession.metadata = new MediaMetadata({title, ...})`, whose constructor bypasses the title
	// setter. Both are wrapped.

	// --- metadata.title = ...: store the marked title, show the page its own, so that a site which
	// compares it with its own copy sees no change. ---
	Object.defineProperty(MediaMetadata.prototype, 'title', {
		configurable: true,
		enumerable: title.enumerable,
		get() {
			return unmark(title.get.call(this));
		},
		set(v) {
			title.set.call(this, mark(v));
		},
	});

	// --- mediaSession.metadata = new MediaMetadata(...): mark the title it was built with. ---
	Object.defineProperty(MediaSession.prototype, 'metadata', {
		configurable: true,
		enumerable: metadata.enumerable,
		get() {
			return metadata.get.call(this);
		},
		set(m) {
			if (m instanceof MediaMetadata) title.set.call(m, mark(title.get.call(m)));
			metadata.set.call(this, m);
		},
	});

	// --- A track announced before this script ran: a userscript manager may start it late. ---
	const current = navigator.mediaSession?.metadata;
	if (current) title.set.call(current, mark(title.get.call(current)));
})();
