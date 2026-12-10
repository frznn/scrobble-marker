import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MARK, newPage } from './page.mjs';

const ALBUM = {
	item_type: 'album',
	artist: 'Label',
	current: { title: 'The Album' },
	trackinfo: [
		{ track_id: 11, title: 'First', artist: null },
		{ track_id: 22, title: 'Second', artist: 'Guest' },
	],
};
const stream = (id) => `https://t4.bcbits.com/stream/abc/mp3-128/${id}?p=0&token=x`;

const bandcamp = (options = { tralbum: ALBUM }) => {
	const page = newPage(options);
	page.load('media-info.user.js');
	return page;
};

test('Bandcamp: announces the track playing on an album page', () => {
	const page = bandcamp();
	page.play(stream(11));
	assert.deepEqual(page.seen(), { title: 'First', artist: 'Label', album: 'The Album' });
});

test('Bandcamp: follows the next track, and prefers its own artist', () => {
	const page = bandcamp();
	page.play(stream(11));
	page.play(stream(22));
	assert.deepEqual(page.seen(), { title: 'Second', artist: 'Guest', album: 'The Album' });
});

test('Bandcamp: a track page names its album in the "from" line', () => {
	const tralbum = { ...ALBUM, item_type: 'track' };
	const page = bandcamp({ tralbum, fromAlbum: ' Parent Album\n' });
	page.play(stream(11));
	assert.equal(page.seen().album, 'Parent Album');
});

test('Bandcamp: a track with no album has an empty one', () => {
	const page = bandcamp({ tralbum: { ...ALBUM, item_type: 'track' } });
	page.play(stream(11));
	assert.equal(page.seen().album, '');
});

test('never overrides a track the page announced', () => {
	const page = bandcamp();
	page.run(`navigator.mediaSession.metadata = new MediaMetadata({ title: 'Own' })`);
	page.play(stream(11));
	assert.equal(page.seen().title, 'Own');
});

test('withdraws its track when an unknown one starts', () => {
	const page = bandcamp();
	page.play(stream(11));
	page.play(stream(99));
	assert.equal(page.seen(), null);
});

test('announces nothing on a page no site knows, or whose data it cannot read', () => {
	const other = bandcamp({});
	other.play(stream(11));
	assert.equal(other.seen(), null);
	const broken = bandcamp({ tralbum: 'redesigned' });
	broken.play(stream(11));
	assert.equal(broken.seen(), null);
});

for (const order of [
	['scrobble-marker.user.js', 'media-info.user.js'],
	['media-info.user.js', 'scrobble-marker.user.js'],
]) {
	test(`its tracks are marked too: ${order.join(', then ')}`, () => {
		const page = newPage({ tralbum: ALBUM });
		order.forEach(page.load);
		page.play(stream(11));
		page.play(stream(22));
		assert.equal(page.seen().title, MARK + 'Second');
	});
}
