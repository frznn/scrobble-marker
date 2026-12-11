// The settings page: turns services on and off, and adds or removes other sites.
//
// It never writes the choice itself: it asks the browser for a grant, since only a click can, and
// sends the change to the background script, the only writer (background.js), then shows its
// answer. To turn a site on, the grant comes first and the change after, so a declined or
// interrupted prompt changes nothing. One change at a time: the page takes no other click until the
// answer comes, so a grant it asks for is never given back by an earlier change still waiting. It
// redraws whenever the stored choice or a grant changes, whoever changed it, and a drawing that a
// newer one has started is discarded.

import { KEY, SERVICES, hostPattern, parseHost, readChoice, serviceCovering } from './sites.js';

const $ = (id) => document.getElementById(id);
const say = (text) => ($('message').textContent = text);

// --- Talking to the background script --------------------------------------------------------------

const send = async (message) => {
	const answer = await chrome.runtime.sendMessage(message);
	if (answer?.error) say(`Something went wrong: ${answer.error}. Open this page again to retry.`);
	return answer ?? { made: false };
};

// One change at a time: every control is off while one is under way.
let busy = false;
const oneAtATime = async (work) => {
	if (busy) return;
	busy = true;
	document.body.classList.add('busy');
	for (const el of document.querySelectorAll('input, button')) el.disabled = true;
	try {
		await work();
	} catch (e) {
		say(`Something went wrong: ${e?.message ?? e}. Open this page again to retry.`);
	} finally {
		busy = false;
		document.body.classList.remove('busy');
		await render();
	}
};

// --- The changes ---------------------------------------------------------------------------------
// chrome.permissions.request is the first call, while the click still counts as the user's.

const turnService = (service, on) =>
	oneAtATime(async () => {
		say('');
		if (on && !(await chrome.permissions.request({ origins: service.matches }))) {
			return say(`${service.name} stays off: the browser was not allowed to reach it.`);
		}
		const answer = await send({ type: 'change', request: { kind: 'service', id: service.id, on } });
		if (on && !answer.made && !answer.error) say(`${service.name} stays off: its access was taken away meanwhile.`);
	});

const addHost = (input) =>
	oneAtATime(async () => {
		const { host, error } = parseHost(input);
		if (error) return say(error);
		const service = serviceCovering(host);
		if (service) return say(`${host} is part of ${service.name}: turn ${service.name} on above.`);
		if (!(await chrome.permissions.request({ origins: [hostPattern(host)] }))) {
			return say(`${host} was not added: the browser was not allowed to reach it.`);
		}
		const answer = await send({ type: 'change', request: { kind: 'host', host, on: true } });
		if (answer.made) $('address').value = '';
		// The worker's error, already shown, stays: the site may be saved without its script running.
		if (answer.error) return;
		say(answer.made ? `${host} added. Reload its open tabs.` : `${host} was not added: its access was taken away meanwhile.`);
	});

const removeHost = (host) =>
	oneAtATime(async () => {
		say('');
		await send({ type: 'change', request: { kind: 'host', host, on: false } });
	});

// --- Drawing the state ---------------------------------------------------------------------------
// What is shown on is what runs: chosen, and every address of it granted.

const granted = (origins) => chrome.permissions.contains({ origins });
let drawing = 0;

async function render() {
	const mine = ++drawing;
	const choice = readChoice((await chrome.storage.local.get(KEY))[KEY]);
	const on = await Promise.all(SERVICES.map(async (s) => choice.services.includes(s.id) && (await granted(s.matches))));
	const hosts = [];
	for (const host of choice.hosts) if (await granted([hostPattern(host)])) hosts.push(host);
	if (mine !== drawing) return; // a newer drawing has started

	$('services').replaceChildren(
		...SERVICES.map((s, i) => {
			const li = document.createElement('li');
			const box = document.createElement('input');
			box.type = 'checkbox';
			box.id = `service-${s.id}`;
			box.checked = on[i];
			box.disabled = busy;
			box.addEventListener('change', () => turnService(s, box.checked));
			const label = document.createElement('label');
			label.htmlFor = box.id;
			label.textContent = s.name;
			li.append(box, label);
			return li;
		}),
	);
	$('hosts').replaceChildren(
		...hosts.map((host) => {
			const li = document.createElement('li');
			const name = document.createElement('span');
			name.textContent = host; // text, never markup: the host is the user's own input
			const remove = document.createElement('button');
			remove.type = 'button';
			remove.textContent = 'Remove';
			remove.disabled = busy;
			remove.addEventListener('click', () => removeHost(host));
			li.append(name, remove);
			return li;
		}),
	);
	for (const el of $('add').elements) el.disabled = busy;
}

// --- Start ---------------------------------------------------------------------------------------

$('add').addEventListener('submit', (event) => {
	event.preventDefault();
	addHost($('address').value);
});
chrome.storage.onChanged.addListener((changes, area) => area === 'local' && KEY in changes && render());
chrome.permissions.onAdded.addListener(() => render());
chrome.permissions.onRemoved.addListener(() => render());
render();
// Opening the page also retries a run that failed before.
send({ type: 'sync' }).catch(() => {});
