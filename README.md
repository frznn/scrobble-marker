# Scrobble marker

Scrobble to Last.fm or ListenBrainz only from the music sites you choose, with a Chromium browser (Brave, Chrome, Chromium…) and [rescrobbled](https://github.com/InputUsername/rescrobbled) on Linux.

Rescrobbled scrobbles whatever the browser plays, but the browser doesn't say which site is playing, so a YouTube video is scrobbled along with your music. Scrobble marker fixes that in two parts:

1. **In the browser**, a script puts an invisible character at the start of the title of every track played on the sites you turn on.
2. **In rescrobbled**, a filter scrobbles only the titles that start with that character, and removes it.

It knows **Tidal**, **YouTube Music**, **Bandcamp**, **Spotify**, **Apple Music**, **Amazon Music**, **Deezer**, **SoundCloud** and **Qobuz**, and you can [add others](#adding-a-site). In the add-on you turn each on or off; Tidal, YouTube Music and Bandcamp are on at first.

**Don't turn on a service that already scrobbles by a Last.fm link of its own**, as Spotify can, or each track is counted twice.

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
4. To choose the sites, press the add-on's button in the toolbar (under the puzzle-piece icon until you pin it), or **Extension options** on its **Details** page. Turning a service on asks the browser for access to its address.

To update it, run `git pull` in the `scrobble-marker` folder, or unzip the new `scrobble-marker.zip` where you unzipped the first, replacing its files. Then press **Reload** on the add-on in `brave://extensions`, and reload the music tabs. Your choice of sites is kept, as long as the add-on stays in the same folder.

### The browser part, as userscripts

With a userscript manager such as [Violentmonkey](https://violentmonkey.github.io/):

1. Let the manager run scripts: on its **Details** page in `brave://extensions`, turn on **Allow User Scripts** (before Chrome 138, turn on **Developer mode** instead).
2. Install [Scrobble marker](https://greasyfork.org/en/scripts/610159-scrobble-marker).
3. For Bandcamp, also install [Media info for music sites](https://greasyfork.org/en/scripts/610160-media-info-for-music-sites).
4. Reload any music tab already open. If Bandcamp's first page after installing shows no details, reload that one too.

The script runs on every service it knows. To leave one out, add its address as an exclude in the script's settings in your userscript manager, such as `https://open.spotify.com/*` for Spotify.

The add-on runs only on the sites you turn on. It asks for access to one site at a time, when you turn it on, and gives it back when you turn the site off; Tidal, YouTube Music and Bandcamp it can reach from installation, as before. A userscript manager, by contrast, can usually reach every site you visit.

## Is it working?

Play a track and watch rescrobbled's log: `journalctl --user -u rescrobbled -f` if it runs as a service, otherwise the terminal it runs in. A track from a site that is on shows "Status updated", then "Track submitted" after half the track or 4 minutes, whichever comes first; any other shows "Track ignored".

If a site's tracks are ignored, check that the site is on and the browser part enabled in that browser profile, and that a userscript manager is allowed to run scripts, then reload the tab. If nothing is logged, rescrobbled isn't following your browser: check `player-whitelist` in its configuration.

## Adding a site

Play something on the site and look at your desktop's media controls. If they show the track's title and artist, the site needs only its address:

- **Add-on:** in its settings, paste the site's address under **Other sites** and press **Add**, then reload the site's tab. An artist's Bandcamp page on an address of its own is added the same way.
- **Userscripts:** add the site's address as a match in Scrobble marker's settings in your userscript manager, and for an artist's Bandcamp page in Media info's too.

If they show the page's title instead, the site also needs a function in `SITES`, in `extension/media-info.user.js`, that finds the track playing; Bandcamp's is the example. [Ask for it](https://github.com/frznn/scrobble-marker/issues) or send a pull request. A service added to `extension/sites.js` comes to everyone with the next release.

## Limits

- Media info covers only Bandcamp's album and track pages. An artist's page on an address of its own, rather than `bandcamp.com`, has to be [added](#adding-a-site).
- SoundCloud gives the uploader as the artist, so a track uploaded by a label or a fan is scrobbled under their name.
- Amazon Music is listed under its main country addresses; another can be [added](#adding-a-site).
- Bandcamp's details come from its pages, so a redesign can break them until the script is updated.
- Media info notices a track when an audio or video element on the page starts playing. A player that works differently needs more than a function in `SITES`.
- Players embedded in another site's page aren't covered.
- Any other scrobbler on the same desktop receives the titles with the invisible character, unless it uses the filter too.
- Firefox is untested.

## Privacy

The scripts run only on the sites that are on, and send nothing anywhere. The add-on stores only your choice of sites, and any access it still has to give back, in your browser.

## Development

Run the tests with `node --test` (Node 22.7 or later, which loads `extension/sites.js` as a module; no dependencies).

The services are listed once, in `extension/sites.js`, with their addresses; the tests hold the manifest's required sites and the scripts' `@match` lines to that list.

To release a version:

1. Set it in the manifest and in both scripts' headers, and commit. Say in the release notes what changes for the users of the scripts, who get it unasked.
2. Tag it, build the ZIP, and push:

   ```sh
   git tag -a v<version> -m "v<version>"
   git archive --format=zip --prefix=scrobble-marker/ -o scrobble-marker.zip v<version>
   git push origin master v<version>
   ```
3. Create a GitHub release from the tag, with the ZIP attached.

Greasy Fork picks up the new scripts from `master` by itself.

## Licence

[MIT](LICENSE). Not affiliated with rescrobbled or with the services it lists.
