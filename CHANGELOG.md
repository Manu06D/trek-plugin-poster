# Changelog

What changes for people who use Trip Poster, newest version first. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

Only 0.9.3 and 0.12.0 were released on GitHub. Versions 0.10.0 and 0.11.0 had no release of their own: updating from 0.9.3 to 0.12.0 brings everything they added. The versions before 0.9.3 were never published; they are listed for the record.

## [0.12.0] - 2027-01-01

### Updating from 0.9.3

- Upload the new `plugin.zip`, then **turn the plugin on again**. TREK switches it off each time it replaces it.
- TREK then says that the update needs new permissions and names a new outbound connection, **`photon.komoot.io`**. An administrator has to choose **Approve & turn on**; until then the plugin stays off. It is the place search of [blank posters](README.md#blank-posters), added in 0.11.0. Photon is contacted only when someone searches for a place, by the TREK server. It receives the server's IP address, the words typed and the language (English or French), and nothing about the person or the poster.
- Your posters, photos and settings are kept, and posters made before look the same.
- **Be careful if you go back to an older version.** In 0.9.3, blank posters appear as posters of trips that cannot be reached: do not delete them there, or they are lost. The labels, starts and styles you gave to lines are not shown in versions that do not know them. Back up TREK first.

### Added

- Each line between two steps has its own menu: shape, colour, thickness, stroke (solid, dashed or dotted) and label. Open it from the list in the **Route** tab, or click the line or its label on the poster. Click again to reach the line underneath.
- A line can start from any step shown on the poster, not only the one before. Use it to draw day trips from one base.
- Each setting of a line can be put back to the general one, or all of them at once.
- Lines can be edited on a phone.

### Changed

- The **Route** tab now has two parts: **All lines** for the general settings and **Line by line** for the exceptions.

## [0.11.0] - 2027-01-01

Not released separately; included in 0.12.0.

### Added

- Blank posters, which need no trip. Open **Trip Poster** from TREK's navigation and choose **Blank poster**. They are listed above your trips, and only you can see them. Each person can have 60, with up to 100 steps each.
- Steps for blank posters: search for a place, click on the map or type a position. A poster without any step works too.
- Immich and Dawarich in blank posters: you are asked for the dates when the poster has none.

### Security

- One more allowed host, `photon.komoot.io`, for the place search. An administrator has to approve it. See [Data and privacy](README.md#data-and-privacy).

## [0.10.0] - 2027-01-01

Not released separately; included in 0.12.0.

### Added

- Labels on the lines between steps: a transport icon, a short text or both. They are off until you turn them on.
- The icon is suggested from the trip's bookings and travel modes in TREK, and you can choose another.
- Labels keep off step names, markers and photos. You can drag them along their line.

## [0.9.3] - 2026-12-30

First public release.

### Changed

- The README is in English, with new pictures made from sample trips.

## 0.9.2 - 2026-12-30

### Added

- Progress while photos are added, and a button to cancel.

### Changed

- Adding photos is about seven times faster. They appear one by one, and adding them stays a single step to undo.

## 0.9.1 - 2026-12-30

### Added

- The plugin's version is shown beside the title on every screen.

## 0.9.0 - 2026-12-30

### Removed

- The framed style added in 0.6.0. A wide border does the same with any style. Posters made with it open in the style they had before, or in Light, with their border and all their content.

## 0.8.0 - 2026-12-29

### Added

- Shapes for the map, in a new **Shape** tab: heart, circle, star, map pin and more, or the whole world.
- The map credit can go at the top or the bottom of the poster.

## 0.7.0 - 2026-12-29

### Changed

- Photos follow the map when you move, zoom or frame it again.

## 0.6.0 - 2026-12-29

### Added

- A framed style, with the map inside a white margin. It was removed in 0.9.0.

### Changed

- The coordinates on the poster give the middle of the visible map when a plain text area covers part of the page.

## 0.5.1 - 2026-12-29

### Fixed

- The editor no longer scrolls out of sight when you choose the text area.

## 0.5.0 - 2026-12-29

### Added

- Photos go beside the spot where they were taken, marked by a dot, when they hold a GPS position. This is on for new posters and off for existing ones. It can be turned off for a poster or for one photo.

## 0.4.0 - 2026-12-29

### Added

- 17 poster themes, with fine coloured roads, faded edges and centred text.

## 0.3.0 - 2026-12-29

### Added

- A default frame for new photos, and a button to give it to all the photos of the poster.
- A square shape for photos.

## 0.2.0 - 2026-12-29

### Added

- Photos from your own Immich, chosen by the trip's dates or by album and copied into the poster.

## 0.1.0 - 2026-12-29

### Added

- First version: a map framed on the trip in seven styles, the planned route or a recorded one (Dawarich or GPX), photos from the computer or the trip's files, editable texts, and export to PDF or PNG from A4 to 50 × 70 cm. In English and French.

[0.12.0]: https://github.com/Manu06D/trek-plugin-poster/releases/tag/v0.12.0
[0.11.0]: https://github.com/Manu06D/trek-plugin-poster/releases/tag/v0.12.0
[0.10.0]: https://github.com/Manu06D/trek-plugin-poster/releases/tag/v0.12.0
[0.9.3]: https://github.com/Manu06D/trek-plugin-poster/releases/tag/v0.9.3
