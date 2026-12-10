import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MARK } from './page.mjs';

// Run the way rescrobbled does: the file itself, artist, title, album and genres on stdin.
const filter = (...lines) => {
	const script = fileURLToPath(new URL('../filter-script', import.meta.url));
	const { status, stdout } = spawnSync(script, { input: lines.join('\n') + '\n', encoding: 'utf8' });
	assert.equal(status, 0);
	return stdout;
};

test('keeps a marked track, without the marker', () => {
	assert.equal(filter('Rubén', MARK + 'Pregón', 'Álbum', 'salsa'), 'Rubén\nPregón\nÁlbum\n');
});

test('keeps a marked track with no album', () => {
	assert.equal(filter('Band', MARK + 'Song', '', ''), 'Band\nSong\n\n');
});

test('ignores an unmarked track', () => {
	assert.equal(filter('Channel', 'Video', '', ''), '');
});

test('ignores a track whose marker is not at the start', () => {
	assert.equal(filter('Channel', 'Video' + MARK, '', ''), '');
});

test('ignores a marker with no title', () => {
	assert.equal(filter('Band', MARK, '', ''), '');
});
