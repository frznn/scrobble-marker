# Scrobble marker

Scrobble to Last.fm or ListenBrainz only from the music sites you choose, with a Chromium browser (Brave, Chrome, Chromium…) and [rescrobbled](https://github.com/InputUsername/rescrobbled) on Linux.

Rescrobbled scrobbles whatever the browser plays, but the browser doesn't say which site is playing, so a YouTube video is scrobbled along with your music. Scrobble marker fixes that in two parts:

1. **In the browser**, a script puts an invisible character at the start of the title of every track played on the sites it lists.
2. **In rescrobbled**, a filter scrobbles only the titles that start with that character, and removes it.

The sites listed are **Tidal**, **YouTube Music** and **Bandcamp**; you can [add others](#adding-a-site).

A second script, **Media info**, supplies the title, artist and album on sites that don't give them to the browser: Bandcamp's album and track pages, for now. Installed as a userscript, it is useful without rescrobbled too, since your desktop's media controls then show the right track.

## Install

You need the filter, plus the browser part as either userscripts or an add-on, not both.

### The filter

1. Get this repository's files: `git clone https://github.com/frznn/scrobble-marker`, or download `scrobble-marker.zip` from [Releases](https://github.com/frznn/scrobble-marker/releases) and unzip it. Either way you get a `scrobble-marker` folder; put it where it can stay.
2. Add this line to `~/.config/rescrobbled/config.toml`, above any `[[listenbrainz]]` section, with the full path of the `filter-script` file in that folder:

   ```toml
   filter-script = "/home/<user>/scrobble-marker/filter-script"
   ```
3. Restart rescrobbled: `systemctl --user restart rescrobbled`, if it runs as a service.

From then on, rescrobbled scrobbles only marked tracks. That goes for every player it follows, so a desktop music player's tracks are ignored too.

### The browser part, as an add-on

1. Open `brave://extensions` (`chrome://extensions` in Chrome) in the profile you play music in, and turn on **Developer mode**.
2. Press **Load unpacked** and pick the `extension` folder inside the `scrobble-marker` folder. The browser runs the add-on from that folder, so it must stay there.
3. Reload any music tab already open.

To update it, run `git pull` in the `scrobble-marker` folder, or unzip the new `scrobble-marker.zip` where you unzipped the first, replacing its files. Then press **Reload** on the add-on in `brave://extensions`, and reload the music tabs.

### The browser part, as userscripts

With a userscript manager such as [Violentmonkey](https://violentmonkey.github.io/):

1. Let the manager run scripts: on its **Details** page in `brave://extensions`, turn on **Allow User Scripts** (before Chrome 138, turn on **Developer mode** instead).
2. Install [scrobble-marker.user.js](https://raw.githubusercontent.com/frznn/scrobble-marker/master/extension/scrobble-marker.user.js).
3. For Bandcamp, also install [media-info.user.js](https://raw.githubusercontent.com/frznn/scrobble-marker/master/extension/media-info.user.js).
4. Reload any music tab already open. If Bandcamp's first page after installing shows no details, reload that one too.

The add-on reaches only the sites it lists, whereas a userscript manager can usually reach every site you visit.

## Is it working?

Play a track and watch rescrobbled's log: `journalctl --user -u rescrobbled -f` if it runs as a service, otherwise the terminal it runs in. A track from a listed site shows "Status updated", then "Track submitted" after half the track or 4 minutes, whichever comes first; any other shows "Track ignored".

If a listed site's tracks are ignored, check that the browser part is enabled in that browser profile, and that a userscript manager is allowed to run scripts, then reload the tab. If nothing is logged, rescrobbled isn't following your browser: check `player-whitelist` in its configuration.

## Adding a site

Play something on the site and look at your desktop's media controls.

- **They show the track's title and artist:** the site needs only the marker. Add its address to the `@match` lines of `extension/scrobble-marker.user.js` and to `extension/manifest.json`.
- **They show the page's title:** the site also needs a function in `SITES`, in `extension/media-info.user.js`, that finds the track playing. Bandcamp's is the example. Add the address to that script's `@match` lines and manifest entry as well.
- **It's an artist's Bandcamp page on an address of its own:** no function is needed. Add its address for both scripts.

For the add-on, then press **Reload** on it in `brave://extensions` and reload the site's tab.

**The easiest way to keep a site is to [ask for it](https://github.com/frznn/scrobble-marker/issues) or send a pull request**: it then comes with the next release. If you add one for yourself only, keep it through updates like this:

- **Add-on, with git:** run `git stash`, `git pull` and `git stash pop`.
- **Add-on, from the ZIP:** make the changes again after unzipping, since it overwrites them.
- **Userscripts:** don't edit the script. Add the site's address as a match in the script's settings in your userscript manager. A site that needs a new function has to be asked for, as above.

## Limits

- Media info covers only Bandcamp's album and track pages. An artist's page on an address of its own, rather than `bandcamp.com`, has to be [added](#adding-a-site).
- Bandcamp's details come from its pages, so a redesign can break them until the script is updated.
- Media info notices a track when an audio or video element on the page starts playing. A player that works differently needs more than a function in `SITES`.
- Players embedded in another site's page aren't covered.
- Any other scrobbler on the same desktop receives the titles with the invisible character, unless it uses the filter too.
- Firefox is untested.

## Privacy

The scripts run only on the listed sites, send nothing anywhere and store nothing.

## Development

Run the tests with `node --test` (Node 20 or later; no dependencies).

To release a version:

1. Set it in the manifest and in both scripts' headers, and commit.
2. Tag it, build the ZIP, and push:

   ```sh
   git tag -a v<version> -m "v<version>"
   git archive --format=zip --prefix=scrobble-marker/ -o scrobble-marker.zip v<version>
   git push origin master v<version>
   ```
3. Create a GitHub release from the tag, with the ZIP attached.

## Licence

[MIT](LICENSE). Not affiliated with rescrobbled or with the sites it lists.
