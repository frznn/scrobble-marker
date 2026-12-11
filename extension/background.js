// The add-on's background script: the only writer of the user's choice of sites, and the keeper of
// the two scripts' registrations.
//
// The manifest lists no content scripts. A site is on when the user turned it on and the browser
// grants it (sites.js); this script registers the scripts there through chrome.scripting. Everything
// that changes the choice or the registrations runs in one queue, reading the state afresh each
// time: the settings page's requests, the browser's permission removals, and the reconciliation. So
// no change is made from a stale read, and a removal is never lost to a later grant.
//
// The browser drops run-time registrations when the add-on is reloaded or updated and keeps them
// across a restart, so they are worked out again on install, update and start, after every change,
// and whenever the settings page opens. They are changed only where they differ, in place where they
// exist, each script on its own: a call that fails leaves the previous registration running, and the
// tabs restored at start are not missed.
//
// Turning a site off gives its grant back. A grant owed is written down before the choice drops it
// and leaves the list only once given back, so that a call the browser refuses is tried again by the
// next run instead of being forgotten. The browser announces each give-back as a removal, perhaps
// after the user's next click: the add-on notes its own, so that their announcements are not taken
// for the user taking a grant away, which would undo a site turned on again meanwhile.
//
// It takes messages only from the add-on's own pages; web pages cannot reach it (no
// externally_connectable, and the scripts run in the page's world without the extension's API).

import { KEY, SERVICES, change, dropRemoved, hostPattern, parseHost, plan, readChoice, registrations } from './sites.js';

const required = new Set(chrome.runtime.getManifest().host_permissions ?? []);

// --- The queue -----------------------------------------------------------------------------------
// One job at a time; a job that fails does not stop the ones after it. Each returns its result.
let tail = Promise.resolve();
const enqueue = (job) => {
	const result = tail.then(job);
	tail = result.catch(() => {});
	return result;
};

// --- The state -----------------------------------------------------------------------------------

const load = async () => readChoice((await chrome.storage.local.get(KEY))[KEY]);

const same = (a, b) => sameList(a.services, b.services) && sameList(a.hosts, b.hosts);

// Nothing is stored while the first choice holds, so that it stays the default.
const save = async (before, after) => {
	if (!same(before, after)) await chrome.storage.local.set({ [KEY]: after });
};

// The grants of every pattern the job can use, read once per job: the services', the added hosts',
// and that of a host the page asks to add.
const grantsFor = async (choice, hosts = []) => {
	const patterns = [...new Set([...SERVICES.flatMap((s) => s.matches), ...[...choice.hosts, ...hosts].map(hostPattern)])];
	const held = new Set();
	await Promise.all(
		patterns.map(async (p) => (await chrome.permissions.contains({ origins: [p] })) && held.add(p)),
	);
	return (list) => list.every((p) => held.has(p));
};

// --- Grants given back ---------------------------------------------------------------------------

const OWED = 'owed';
const loadOwed = async () => {
	const v = (await chrome.storage.local.get(OWED))[OWED];
	return Array.isArray(v) ? v.filter((p) => typeof p === 'string' && !required.has(p)) : [];
};
const saveOwed = (list) => chrome.storage.local.set({ [OWED]: [...new Set(list)] });

// Written down before the choice that held them is saved without them.
const owe = async (patterns) => {
	if (patterns.length) await saveOwed([...(await loadOwed()), ...patterns]);
};

// The removals the add-on made itself and the browser has not yet announced. Kept in memory: the
// announcement follows within moments, while the worker is still awake, and is handled in the queue
// after the job that gave the grant back.
const ownRemovals = [];

// Gives back every grant owed that the plan does not use; one in use again (the site turned back on)
// or no longer held just leaves the list. Each is given back on its own, so that one refused leaves
// the others done. Returns the errors met.
async function payOwed(using) {
	const errors = [];
	const left = [];
	const owed = await loadOwed();
	for (const p of owed) {
		if (using.has(p) || !(await chrome.permissions.contains({ origins: [p] }))) continue;
		ownRemovals.push(p);
		try {
			await chrome.permissions.remove({ origins: [p] });
		} catch (e) {
			ownRemovals.splice(ownRemovals.lastIndexOf(p), 1);
			left.push(p);
			errors.push(`${p}: ${e?.message ?? e}`);
		}
	}
	if (!sameList(owed, left)) await saveOwed(left);
	return errors;
}

// --- Reconciling ---------------------------------------------------------------------------------
// Stores what is left of the choice, gives back what is owed, and brings the registrations to the
// plan. Returns the errors met, so that the page can show them.

async function reconcile() {
	const choice = await load();
	const next = plan(choice, await grantsFor(choice), required);
	await owe(next.giveBack);
	await save(choice, next.choice);
	const using = new Set([...next.marker, ...required]);
	return [...(await payOwed(using)), ...(await apply(registrations(next)))];
}

async function apply(wanted) {
	const errors = [];
	const current = new Map((await chrome.scripting.getRegisteredContentScripts()).map((r) => [r.id, r]));
	for (const id of ['scrobble-marker', 'media-info']) {
		const want = wanted.find((r) => r.id === id);
		const have = current.get(id);
		try {
			if (want && have) {
				if (!sameRegistration(want, have)) await chrome.scripting.updateContentScripts([want]);
			} else if (want) {
				await chrome.scripting.registerContentScripts([want]);
			} else if (have) {
				await chrome.scripting.unregisterContentScripts({ ids: [id] });
			}
		} catch (e) {
			errors.push(`${id}: ${e?.message ?? e}`);
		}
	}
	if (errors.length) console.error('Scrobble marker: could not update its sites', errors);
	return errors;
}

const sorted = (a) => [...(a ?? [])].sort();
const sameList = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const sameRegistration = (a, b) =>
	sameList(a.matches, b.matches) &&
	sameList(a.js, b.js) &&
	a.runAt === b.runAt &&
	a.world === b.world &&
	!b.allFrames &&
	b.persistAcrossSessions !== false;

// --- The jobs ------------------------------------------------------------------------------------

// A change from the settings page. The page asked the browser for the grant before sending it; if
// the grant is gone by now, the change is answered as not made.
const applyChange = (request) =>
	enqueue(async () => {
		const choice = await load();
		const asked = typeof request?.host === 'string' && parseHost(request.host).host === request.host ? [request.host] : [];
		const result = change(choice, request, await grantsFor(choice, asked), required);
		if (result.error) return { made: false, error: result.error };
		await owe(result.giveBack);
		await save(choice, result.choice);
		const errors = await reconcile();
		return { made: result.made, error: errors.join('; ') || undefined };
	});

// The browser took grants away. Those the add-on gave back itself are only crossed off; any other
// was taken away by the user, and drops the choices that use it.
const onRemoved = ({ origins = [] }) =>
	enqueue(async () => {
		const theirs = origins.filter((p) => {
			const i = ownRemovals.indexOf(p);
			if (i < 0) return true;
			ownRemovals.splice(i, 1);
			return false;
		});
		const choice = await load();
		await save(choice, dropRemoved(choice, theirs));
		return reconcile();
	});

const sync = () => enqueue(reconcile);

// --- Listeners -----------------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(() => sync().catch(() => {}));
chrome.runtime.onStartup.addListener(() => sync().catch(() => {}));
chrome.permissions.onRemoved.addListener((p) => onRemoved(p).catch(() => {}));
// Not on a permission added: the page sends its change after the grant, and a grant with no
// choice turns nothing on.

// Messages: only from this add-on's own pages.
const ownPage = (sender) =>
	sender?.id === chrome.runtime.id && typeof sender.url === 'string' && sender.url.startsWith(chrome.runtime.getURL(''));

chrome.runtime.onMessage.addListener((message, sender, respond) => {
	if (!ownPage(sender) || !message || typeof message !== 'object') return false;
	const job =
		message.type === 'change'
			? applyChange(message.request)
			: message.type === 'sync'
				? sync().then((errors) => ({ made: true, error: errors.join('; ') || undefined }))
				: null;
	if (!job) return false;
	job.then(respond, (e) => respond({ made: false, error: String(e?.message ?? e) }));
	return true; // the answer comes later
});

// The toolbar button opens the settings page.
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
