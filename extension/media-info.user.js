// ==UserScript==
// @name         Media info for music sites
// @namespace    https://github.com/frznn/scrobble-marker
// @version      1.0.0
// @description  Gives the browser the title, artist and album of the track playing on sites that do not announce it themselves. Bandcamp for now.
// @author       frznn
// @license      MIT
// @homepageURL  https://github.com/frznn/scrobble-marker
// @supportURL   https://github.com/frznn/scrobble-marker/issues
// @match        https://bandcamp.com/*
// @match        https://*.bandcamp.com/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// @noframes
// ==/UserScript==

// Announces, through the Media Session API, the track playing on a site that does not announce it
// itself, so that the desktop's media controls and scrobblers show the track and its artist instead
// of the page's title. The same file is a userscript and a content script of the add-on, which
// registers it on Bandcamp and on the sites added in its settings (background.js); both run it in
// the page's own world. It works with or without
// scrobble-marker.user.js, which marks whatever the page announces, this script's tracks included.
//
// To add a site: write its function in SITES, mark its service `mediaInfo` in sites.js, and add its
// address to the @match lines above (a test holds them to sites.js).

(() => {
	'use strict';

	if (!('mediaSession' in navigator) || typeof MediaMetadata !== 'function') return;

	// --- The sites -----------------------------------------------------------------------------
	// One function per site: given the <audio> or <video> element that started playing, it returns
	// the track as {title, artist, album}, or null when the page is not its own or it does not know
	// the track. It recognises its pages by their content rather than their address, so a site
	// served from a custom domain works once that domain is matched.
	const SITES = {
		// Album and track pages hold their data as JSON in a `data-tralbum` attribute (artist, album,
		// tracks), and every stream's path ends in `/mp3-128/<track id>`.
		bandcamp(media) {
			const el = document.querySelector('[data-tralbum]');
			if (!el) return null;
			const data = JSON.parse(el.getAttribute('data-tralbum'));

			const stream = new URL(media.currentSrc || media.src, location.href);
			const id = Number(stream.pathname.match(/\/mp3-[^/]+\/(\d+)$/)?.[1]);
			const track = data.trackinfo?.find((t) => t.track_id === id || t.id === id);
			if (!track) return null;

			// An album page names its own album; a track page names it in its "from" line, if any.
			const album =
				data.item_type === 'album'
					? data.current?.title
					: document.querySelector('#name-section .fromAlbum')?.textContent.trim();

			return { title: track.title, artist: track.artist || data.artist, album };
		},
	};

	// --- The shared part -----------------------------------------------------------------------

	// The first site that knows the track. A site function that fails, as after a redesign of its
	// pages, counts as not knowing it.
	const findTrack = (media) => {
		for (const site of Object.values(SITES)) {
			try {
				const track = site(media);
				if (track?.title) return track;
			} catch {
				// Not this site's page, or no longer in the form it knows.
			}
		}
		return null;
	};

	// Tracks this script announced; anything else in the session is the page's own.
	const ours = new WeakSet();

	// On every play: announce the track that started, unless the page announced one itself. A track
	// no site knows withdraws the previous announcement, which would otherwise name the wrong track.
	const onPlay = ({ target }) => {
		if (!(target instanceof HTMLMediaElement)) return;

		const session = navigator.mediaSession;
		if (session.metadata && !ours.has(session.metadata)) return;

		const track = findTrack(target);
		if (!track) {
			session.metadata = null;
			return;
		}
		const metadata = new MediaMetadata({
			title: track.title,
			artist: track.artist || '',
			album: track.album || '',
		});
		ours.add(metadata);
		session.metadata = metadata;
	};

	// `play` does not bubble, so it is caught on the way down, for every media element on the page.
	document.addEventListener('play', onPlay, true);
})();
