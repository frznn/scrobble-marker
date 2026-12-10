// A stand-in for a web page: just enough of the Media Session API and the DOM to run the two
// scripts outside a browser, each page in a JavaScript world of its own.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (file) => readFileSync(new URL(`../extension/${file}`, import.meta.url), 'utf8');

export const MARK = String.fromCharCode(0x2063);

export function newPage({ tralbum, fromAlbum } = {}) {
	const page = vm.createContext({ URL, location: { href: 'https://artist.bandcamp.com/album/x' } });
	vm.runInContext(
		`
		globalThis.announced = new WeakMap(); // what the browser sees, by MediaMetadata object
		class MediaMetadata {
			constructor({ title = '', artist = '', album = '' } = {}) {
				announced.set(this, title);
				Object.assign(this, { artist, album });
			}
			get title() { return announced.get(this); }
			set title(v) { announced.set(this, String(v)); }
		}
		class MediaSession {
			#m = null;
			get metadata() { return this.#m; }
			set metadata(m) { this.#m = m; }
		}
		class HTMLMediaElement { constructor(src) { this.currentSrc = src; } }
		Object.assign(globalThis, { MediaMetadata, MediaSession, HTMLMediaElement });
		globalThis.navigator = { mediaSession: new MediaSession() };
		globalThis.document = {
			nodes: {},
			querySelector(s) { return this.nodes[s] ?? null; },
			addEventListener(type, f) { this['on' + type] = f; },
		};
		globalThis.play = (src) => document.onplay({ target: new HTMLMediaElement(src) });
		globalThis.seen = () => navigator.mediaSession.metadata && {
			title: announced.get(navigator.mediaSession.metadata),
			artist: navigator.mediaSession.metadata.artist,
			album: navigator.mediaSession.metadata.album,
		};
		`,
		page,
	);
	if (tralbum) page.document.nodes['[data-tralbum]'] = { getAttribute: () => JSON.stringify(tralbum) };
	if (fromAlbum) page.document.nodes['#name-section .fromAlbum'] = { textContent: fromAlbum };
	return {
		load: (file) => vm.runInContext(read(file), page),
		run: (code) => vm.runInContext(code, page),
		play: (src) => page.play(src),
		// The track as the browser announces it, or null; copied out of the page's world.
		seen: () => JSON.parse(JSON.stringify(page.seen())),
	};
}
