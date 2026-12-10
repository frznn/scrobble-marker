import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MARK, newPage } from './page.mjs';

const marker = () => {
	const page = newPage();
	page.load('scrobble-marker.user.js');
	return page;
};

test('marks a track the page announces, and hides the marker from the page', () => {
	const page = marker();
	page.run(`navigator.mediaSession.metadata = new MediaMetadata({ title: 'Song', artist: 'Band' })`);
	assert.deepEqual(page.seen(), { title: MARK + 'Song', artist: 'Band', album: '' });
	assert.equal(page.run('navigator.mediaSession.metadata.title'), 'Song');
});

test('marks a title changed in place', () => {
	const page = marker();
	page.run(`navigator.mediaSession.metadata = new MediaMetadata({ title: 'One' })`);
	page.run(`navigator.mediaSession.metadata.title = 'Two'`);
	assert.equal(page.seen().title, MARK + 'Two');
});

test('marks a title once, however often it is assigned', () => {
	const page = marker();
	page.run(`const m = new MediaMetadata({ title: 'Song' });
		navigator.mediaSession.metadata = m; navigator.mediaSession.metadata = m; m.title = m.title;`);
	assert.equal(page.seen().title, MARK + 'Song');
});

test('marks once where the script runs twice, as with both the add-on and the userscript', () => {
	const page = marker();
	page.load('scrobble-marker.user.js');
	page.run(`navigator.mediaSession.metadata = new MediaMetadata({ title: 'Song' })`);
	assert.equal(page.seen().title, MARK + 'Song');
	assert.equal(page.run('navigator.mediaSession.metadata.title'), 'Song');
});

test('marks a track announced before the script ran', () => {
	const page = newPage();
	page.run(`navigator.mediaSession.metadata = new MediaMetadata({ title: 'Early' })`);
	page.load('scrobble-marker.user.js');
	assert.equal(page.seen().title, MARK + 'Early');
});

test('lets the page clear its track', () => {
	const page = marker();
	page.run(`navigator.mediaSession.metadata = new MediaMetadata({ title: 'Song' });
		navigator.mediaSession.metadata = null;`);
	assert.equal(page.seen(), null);
});
