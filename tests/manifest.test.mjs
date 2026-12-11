// The add-on and the userscripts are the same files with two sets of metadata: the services in
// sites.js, which the add-on registers the scripts on, and each script's header. These tests keep
// the two in agreement, and the manifest's fixed permissions with them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SERVICES, plan, registrations } from '../extension/sites.js';

const read = (file) => readFileSync(new URL(`../extension/${file}`, import.meta.url), 'utf8');
const manifest = JSON.parse(read('manifest.json'));

const header = (source) => {
	const block = source.match(/^\/\/ ==UserScript==\n([\s\S]*?)^\/\/ ==\/UserScript==$/m)[1];
	const fields = {};
	for (const [, key, value] of block.matchAll(/^\/\/ @(\S+)[ \t]*(.*)$/gm)) (fields[key] ??= []).push(value);
	return fields;
};
const sorted = (a) => [...a].sort();

// Every service on: what the add-on would register.
const all = registrations(plan({ services: SERVICES.map((s) => s.id), hosts: [] }, () => true));

test('the add-on registers the two scripts, and declares none in its manifest', () => {
	assert.deepEqual(
		all.map((r) => r.js),
		[['scrobble-marker.user.js'], ['media-info.user.js']],
	);
	assert.equal(manifest.content_scripts, undefined);
});

test('the manifest requires the hosts of the services on at first, and no others', () => {
	assert.deepEqual(sorted(manifest.host_permissions), sorted(SERVICES.filter((s) => s.on).flatMap((s) => s.matches)));
	assert.deepEqual(manifest.optional_host_permissions, ['https://*/*']);
	assert.deepEqual(sorted(manifest.permissions), ['scripting', 'storage']);
});

for (const reg of all) {
	const [file] = reg.js;
	const source = read(file);
	const fields = header(source);

	test(`${file}: the same sites in its header and in sites.js`, () => {
		assert.deepEqual(sorted(fields.match), sorted(reg.matches));
	});

	test(`${file}: the same version in its header and in the manifest`, () => {
		assert.deepEqual(fields.version, [manifest.version]);
	});

	test(`${file}: runs at the start of the page, in the page's own world, top frame only, both ways`, () => {
		assert.deepEqual([reg.runAt, reg.world, reg.allFrames], ['document_start', 'MAIN', false]);
		assert.deepEqual(
			[fields['run-at'], fields['inject-into'], fields.grant, fields.noframes],
			[['document-start'], ['page'], ['none'], ['']],
		);
	});

	test(`${file}: holds no invisible character`, () => {
		assert.doesNotMatch(source, /\p{Cf}/u);
	});
}

test('every file the manifest and the settings page name is there', () => {
	const page = read(manifest.options_ui.page);
	const assets = [...page.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
	assert.deepEqual(assets.sort(), ['settings.css', 'settings.js']);
	for (const file of [manifest.background.service_worker, ...assets]) assert.ok(read(file).length > 0, file);
});

test('web pages cannot reach the add-on: no messages from them, no files for them', () => {
	assert.equal(manifest.externally_connectable, undefined);
	assert.equal(manifest.web_accessible_resources, undefined);
});
