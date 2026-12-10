// The add-on and the userscripts are the same files with two sets of metadata, manifest.json and
// each script's header. These tests keep the two in agreement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (file) => readFileSync(new URL(`../extension/${file}`, import.meta.url), 'utf8');
const manifest = JSON.parse(read('manifest.json'));

const header = (source) => {
	const block = source.match(/^\/\/ ==UserScript==\n([\s\S]*?)^\/\/ ==\/UserScript==$/m)[1];
	const fields = {};
	for (const [, key, value] of block.matchAll(/^\/\/ @(\S+)[ \t]*(.*)$/gm)) (fields[key] ??= []).push(value);
	return fields;
};

test('the add-on loads the two scripts', () => {
	assert.deepEqual(
		manifest.content_scripts.flatMap((c) => c.js),
		['scrobble-marker.user.js', 'media-info.user.js'],
	);
});

for (const entry of manifest.content_scripts) {
	const [file] = entry.js;
	const source = read(file);
	const fields = header(source);

	test(`${file}: the same sites in its header and in the manifest`, () => {
		assert.deepEqual([...fields.match].sort(), [...entry.matches].sort());
	});

	test(`${file}: the same version in its header and in the manifest`, () => {
		assert.deepEqual(fields.version, [manifest.version]);
	});

	test(`${file}: runs at the start of the page, in the page's own world, both ways`, () => {
		assert.deepEqual([entry.run_at, entry.world], ['document_start', 'MAIN']);
		assert.deepEqual([fields['run-at'], fields['inject-into'], fields.grant], [['document-start'], ['page'], ['none']]);
	});

	test(`${file}: holds no invisible character`, () => {
		assert.doesNotMatch(source, /\p{Cf}/u);
	});
}
