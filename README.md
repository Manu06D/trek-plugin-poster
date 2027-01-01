# Trip Poster

A plugin for [TREK](https://github.com/liketrek/TREK), the self-hosted trip planner. It turns a trip into a poster you can print: a map with your route, your photos around it, and your own texts.

![Three posters of the same trip: the map cut to a heart, a light map with photos, and the Autumn theme](docs/hero.jpg)

**[Install](#installation-and-setup)** · **[Configure](#configuration)** · **[Use](#quick-start)** · **[Privacy](#data-and-privacy)** · **[Limits](#known-limits)** · **[Changelog](CHANGELOG.md)**

## What it does

- **Map**: framed on your trip, in 7 classic styles or 17 [poster themes](#poster-themes). Drag to move it, scroll to zoom.
- **Route**: drawn from the trip's places in day order, or from a route you recorded (Dawarich or GPX).
- **[Lines](#lines-between-steps)**: each one can have its own start, shape, colour, thickness and stroke.
- **[Labels on the lines](#labels-on-the-lines)**: a transport icon, a short text or both between two steps.
- **Photos**: from your computer, the trip's files or your own [Immich](#photos-from-immich-optional). A photo with a GPS position goes beside the spot where it was taken; the others go near their step.
- **[Blank posters](#blank-posters)**: no trip needed. You choose the title, the area and the steps.
- **[Shapes](#shapes)**: cut the map to a heart, a circle, a star, a map pin and more, or show the whole world.
- **Texts**: title, subtitle, dates, coordinates and description, in six bundled fonts.
- **Print**: PDF or PNG, from A4 to 50 × 70 cm, portrait or landscape.

It opens as a tab in each trip and as its own page in TREK's navigation. The interface is in English and French, in light and dark theme.

## Screenshots

The editor, inside a trip:

![The editor with a poster and the Photos tab](docs/screenshot.png)

| Dark theme, choosing a poster theme | An exported poster ([full A4 PDF](docs/poster-a4.pdf)) |
| --- | --- |
| ![The editor in dark theme, Map tab](docs/editor-dark.png) | ![Exported poster](docs/poster.jpg) |

Choosing photos in Immich:

![The window that lists the Immich photos taken during the trip](docs/immich.png)

## Installation and setup

You need TREK 5.3.1 or a later 5.x, and an administrator account.

1. Download `plugin.zip` from the [latest release](https://github.com/Manu06D/trek-plugin-poster/releases/latest). Do not unzip it.
2. In TREK, open **Admin → Plugins**. Press **Upload plugin**, the cloud icon at the top right, and choose the file. You can also drop it on the panel.
3. The plugin arrives switched off. Turn on its **Enable plugin** switch: the row then shows **Active**.
4. Open a trip and choose the **Trip Poster** tab.

![Trip Poster active in Admin → Plugins](docs/install.png)

TREK marks it **Sideloaded**, because it was uploaded by hand and did not come from TREK's plugin registry. The orange **Add allowed host** label only matters for [Immich and Dawarich](#configuration); you can ignore it otherwise.

**To update**, upload the new `plugin.zip` the same way, then **turn the plugin on again**: TREK switches it off each time it replaces it. Posters, photos and settings are kept.

**From 0.9.3 to 0.12.0**, TREK says that the update needs new permissions, because of one new host: `photon.komoot.io`, which [finds places by name](#blank-posters) for blank posters. Choose **Approve & turn on**; the plugin stays off until then. [What Photon receives](#data-and-privacy) is listed below. Read the [changelog](CHANGELOG.md#0120---2027-01-01) before going back to an older version.

TREK's own guide: [Admin: Plugins](https://github.com/liketrek/TREK/wiki/Admin-Plugins).

## Configuration

**Nothing is required.** The plugin works as soon as it is active. Immich and Dawarich are two optional connections, independent of each other. Each takes one step by an administrator and one by each user.

### Photos from Immich (optional)

Works with Immich 2.x to 4.x; tested with 2.0.0 and 4.0.1.

TREK does not let plugins use the Immich connection it already has: it offers them no call for it, and it removes your session from the requests that reach them. So the plugin needs its own address and key. The address can be the one you gave TREK.

1. **In Immich**, open **Account Settings → API Keys** and create a key with only these permissions:

   | Permission | Why |
   | --- | --- |
   | `user.read` | Know which photos are yours |
   | `asset.read` | Find the photos by date, with their position |
   | `asset.view` | Show the thumbnails and previews |
   | `asset.download` | Optional: originals, for large prints. Without it, photos come in Immich's reduced version |
   | `album.read` | Optional: the list of albums |

2. **TREK administrator:** in **Admin → Plugins**, open the ⋯ menu of Trip Poster, then **Allowed hosts**, and add your Immich host alone, such as `immich.example.com`, without `https://` or a port.
3. **TREK administrator, only if Immich has a private or home-network address:** see [Private addresses](#private-addresses).
4. **Each user:** in **Settings → Plugins → Trip Poster**, enter the Immich address (with `https://` or `http://`, and the port if there is one) and your own API key.
5. In the editor, open **Photos**, then **From Immich**.

The window opens on the photos taken during the trip, by the date and time where they were taken. You can change the dates, choose an album or keep only favourites. Click to select, or hold Shift to select a range. Photos already on the poster are marked.

- Only your own photos are listed. Those a partner shares with you, or that other people put in a shared album, are left out and counted. So are videos.
- Each photo is copied into the poster, at up to 2600 pixels. The poster still opens and exports if Immich is stopped or the photo is deleted there.
- On A4 the plugin takes Immich's preview, which is enough for that size. Above, it takes the original. HEIC and RAW files come through Immich's own conversion: turn on **full-size images** in Immich's image settings to get them larger than the preview.
- If you enlarge a photo until it falls under 150 dpi, a button fetches a larger version.
- The plugin only reads. It never changes or deletes anything in Immich.

### Recorded route from Dawarich (optional)

TREK gives plugins no access to its own Dawarich connection, so this plugin has a separate one. Nothing else depends on it.

1. **Administrator:** in **Admin → Plugins**, open the ⋯ menu of Trip Poster, then **Allowed hosts**, and add your Dawarich host. Enter the host alone, such as `dawarich.example.com`, without `https://` or a port.
2. **Administrator, only if Dawarich has a private or home-network address:** see [Private addresses](#private-addresses).
3. **Each user:** in **Settings → Plugins → Trip Poster**, enter the Dawarich address (with `https://`, and the port if there is one) and your own API key.
4. In the editor, open **Route**, choose **Recorded route**, then **Get it from my Dawarich**.

A certificate that Node.js does not trust, such as a self-signed one, is refused.

Only the trip's dates are requested from Dawarich. The line is simplified for print and cut where the recording has gaps, and flights are drawn as one light arc, which you can turn off.

### Private addresses

TREK stops plugins from reaching private addresses such as `192.168.x.x`. To allow it, start TREK with the environment variable `TREK_PLUGIN_ALLOW_PRIVATE_EGRESS=on`. `ALLOW_INTERNAL_NETWORK`, which TREK uses for its own Immich connection, has no effect on plugins.

Think before turning it on: it applies to **every** plugin on the server and lifts this protection entirely. A plugin's allowed host may then lead to any internal address, and local sockets such as Docker's can be reached if they are mounted in TREK's container. Use it only if you trust all the plugins you installed. If Immich also has a public address, using that one avoids the setting.

## Quick start

1. Open a trip in TREK, then the **Trip Poster** tab. The poster starts with the trip's map, route, title and dates.
2. **Photos**: add photos, or drop them on the poster. Drag a photo to move it; select it to resize, turn, crop, reorder or hide it, and to give it a caption or a shape. They appear one by one while they are added: you can go on editing, or cancel.
3. **Route**: hide, rename or caption a step, choose the look of [all the lines or of each one](#lines-between-steps), or use a recorded route. Put an [icon or a text](#labels-on-the-lines) on the lines.
4. **Map** and **Shape**: choose the look and the outline of the map. The photos follow when you move or zoom it.
5. **Texts**: edit each text, its font, size, colour and alignment. Drag it on the poster to move it.
6. **Page**: choose the format, the orientation and a thin or wide border in any colour.
7. Press **Export**.

The poster is saved as you go, with undo and redo. With the keyboard: arrow keys move the selected photo (hold Shift for bigger steps), `+` and `-` resize it, Delete removes it, Ctrl+Z undoes.

**Good to know about photos**

- **Default frame** sets the shape, outline and size of the photos you add next. **Apply to all photos** gives it to those already there, in one step you can undo.
- A photo that would print under 150 dpi is flagged.
- Untick **Place at the GPS position** to keep photos near their step instead, for the whole poster or for one photo.

### Export

| Format | Resolution |
| --- | --- |
| A4, A3, 30 × 40 cm | 300 dpi |
| 40 × 50 cm | 250 dpi |
| 50 × 70 cm | 200 dpi |

The PDF downloads normally. For a PNG, the finished image is shown and you right-click it, then **Save image as**: TREK does not let a plugin start that download.

On a phone you can view a poster, edit its lines and their labels, and export it. In a blank poster you can also change the name, the dates, the steps and the area. The rest is edited on a computer.

## Blank posters

![Two blank posters: a train journey with four steps, and a map of Iceland with only a title](docs/blank.jpg)

Open **Trip Poster** from TREK's navigation, not from a trip, and choose **Blank poster**. Give it a name; the dates are optional. Your blank posters are listed above your trips, where you can open, rename or delete them.

- **Steps**: in the **Route** tab, search for a town, a place or an address, or press **Choose on the map** and click where the step is. You can also type a position, such as `48.636, -1.511`. Rename, reorder or remove steps in the list below. A poster holds up to 100.
- **No step at all** works too: in the **Map** tab, search for a place to move the map there, then drag and zoom.
- **Keyboard**: after **Choose on the map**, the arrow keys move the map, Enter adds a step at the cross, Escape stops.
- **Immich and Dawarich** look for photos and routes between two dates. If the poster has none, you are asked for them.

Everything else works as for a trip: photos from your computer, labels on the lines, themes, shapes and export. The trip's files are not offered, since there is no trip.

Only you can open, change or delete your blank posters. They cannot be shared. Each person can have 60.

## Poster themes

![The 17 themes on the same map](docs/themes.jpg)

In the **Map** tab, under **Poster**. A theme sets the map, the text layout, the font and the colours in one step you can undo. Everything can then be adjusted, and your texts, photos and framing are kept. Your previous look comes back when you return to a classic style.

The roads shown depend on the zoom: down to small streets for a city, main roads only for several countries.

| | |
| --- | --- |
| ![Autumn theme with photos](docs/autumn-photos.jpg) | The **Autumn** theme with four photos, each beside the place where it was taken. |

## Shapes

![Ten posters, each with a different shape](docs/shapes.jpg)

In the **Shape** tab: rounded, circle, oval, heart, star, hexagon, arch, map pin, house and world map. They work with every style. The trip is framed inside the shape, and you can still move and zoom the map. **None** brings back the framing you had.

The world map draws all the lands in one colour. It suits long trips: the steps of a short one end up on top of each other.

## Lines between steps

![A poster where five lines start from the first step, each with its own colour, stroke and icon](docs/lines.jpg)

In the **Route** tab, **All lines** sets the shape, colour, thickness, stroke and labels of every line at once. **Line by line** lists the line that arrives at each step. To change only one, pick it in the list or click it on the poster. Where lines lie on top of one another, click again to get the one under it.

- **Starts from**: the step before, unless you choose another one. Choosing the first step several times draws day trips from one base. The start follows its step when you change the order. If that step is hidden or removed, the line starts from the step before again.
- **Shape** (straight, curved or hidden), **colour**, **thickness** and **stroke** (solid, dashed or dotted).
- Its [label](#labels-on-the-lines).

A setting follows **All lines** until you change it for one line. The list says which lines have their own settings. Each of them can be put back with its arrow, or all together with **Back to the general settings**, which keeps the chosen start.

A recorded route shows the way actually taken, so only the labels can be changed line by line there.

## Labels on the lines

![A poster with a transport icon and a text on each line](docs/labels.jpg)

In the **Route** tab, under **All lines**. Nothing is shown until you choose **Icon**, **Text** or **Both**. Then [pick a line](#lines-between-steps), or its label on the poster, to give that one another icon, its own text (30 characters at most), or nothing.

- The icon follows the transport TREK knows: first a booking (flight, train, ferry…) whose departure and arrival are near both ends of the line, then the travel mode you chose in TREK for that leg or that day. If you choose another start, the icon is looked for again from there. Where TREK knows nothing, a route sign is used. You can always choose another icon.
- A label sits in the middle of its line, and moves a little by itself to keep off the step names, the markers and the photos. Drag it along the line to put it elsewhere, or use the arrow keys.
- With a recorded route, a label goes on the part of the recording between its two steps. A leg that was not recorded, like a hidden line, cannot carry one.

## Languages

English and French. The plugin follows the language of TREK and uses English for all the others. The four fields in TREK's plugin settings show both languages, because TREK does not translate them.

## Data and privacy

What leaves your server or your browser, and where it goes:

| To | Sent by | What it can see |
| --- | --- | --- |
| OpenFreeMap (`tiles.openfreemap.org`) | Your browser | Your IP address and the map tiles you load, so roughly the area of the poster. No trip name, place list, photo or route |
| Photon (`photon.komoot.io`), only when you search for a place | The TREK server | Your server's IP address, the words you typed and the language, English or French. Nothing about you or the poster |
| Your Immich, if you set it up | The TREK server | Your API key, and the dates, album and photos you ask for. Nothing about the trip |
| Your Dawarich, if you set it up | The TREK server | Your API key and the trip's dates |

Nothing else is contacted. Fonts are bundled, and there is no analytics.

- TREK stores the API keys encrypted. They are never sent to the page.
- A poster is visible only to the person who made it, even on a shared trip, and only while they can open that trip. A blank poster is visible only to its author.
- Photos added from a computer or from Immich are reduced to 2600 pixels at most and saved without their hidden data, such as the position. The plugin keeps the position apart, to place the photo.
- When TREK asks the plugin to erase the data of a deleted account, it removes that person's posters and added photos. It also hands them over when TREK exports a person's data.

### Permissions

| Permission | Why |
| --- | --- |
| `db:own` | Keep your posters, the photos you add, the recorded line and your default frame in the plugin's own database |
| `db:read:trips` | Read the trip's title, dates, days and places, and its transport bookings to suggest an icon |
| `db:read:files` | List the pictures in the trip's files |
| `db:read:files:content` | Put the pictures you choose on the poster |
| `hook:user-data` | Delete or export a person's posters when TREK asks for it |
| `http:outbound:tiles.openfreemap.org` | Load the map |
| `http:outbound:photon.komoot.io` | Find a place by name, in a blank poster |
| Hosts allowed by the administrator | Optional, for your own Dawarich and Immich |

## Known limits

- **Some photos have no position.** Messaging apps and some phones remove it. For photos added from a computer, the trip's files or a phone, it is read from JPEG files only.
- **Journey photos cannot be used directly.** TREK 5.3.1 gives plugins no way to read them. Save them to your computer first, then add them.
- **The place search can be unavailable.** It uses a free public server meant for occasional use, without any guarantee. You can then click on the map or type a position. Searches are spaced a second apart for the whole TREK server, and answers are kept for a day at most.
- **No road-following route.** TREK offers plugins no supported way to get one. A recorded route follows the road actually taken.
- **The PDF contains one large image**, not separate text and shapes. It uses RGB colours and has no bleed or crop marks, so check what your print shop expects.
- Trip files over 10 MB cannot be read. A poster holds up to 80 photos, and each person has 80 MB for added photos, roughly 60 to 80 photos in all.
- Immich originals over 12 MB are replaced by Immich's reduced version, because TREK limits the memory of plugins.
- A browser that cannot draw the full size lowers the resolution, to no less than 200 dpi, and says so, or reports that the export failed. This mostly concerns phones and tablets.

## Build and test

```
npm install
npm run samples    # writes the made-up trip used by the preview
npm run dev        # builds, then opens the SDK preview
npm test           # unit tests
npm run test:ui    # browser tests; needs Chrome and a network connection
npm run pack       # builds and writes plugin.zip
```

Developed and tested with Node.js 26. The tests use made-up Immich and Dawarich servers and made-up search answers, so you need none of them.

`client/app.js`, `client/fonts.css` and `client/LICENSES.txt` are generated from `src/` by `npm run build`. They are committed because TREK does not build plugins.

## Credits and licences

The plugin is under the [MIT licence](LICENSE). It also contains or uses:

- **Map**: [OpenFreeMap](https://openfreemap.org) © [OpenMapTiles](https://openmaptiles.org), data from [OpenStreetMap](https://www.openstreetmap.org/copyright). This credit is printed on every poster and must stay there; the **Page** tab puts it at the bottom or the top.
- **Poster themes**: the palettes come from [maptoposter](https://github.com/originalankur/maptoposter) by Ankur Gupta, under the MIT licence, and are used unchanged. Its notice is in [src/themes/LICENSE](src/themes/LICENSE). The drawing, the layout and the route colours are this plugin's own.
- **Fonts**: Inter, Outfit, Lora, Oswald, Caveat and Playfair Display, under the SIL Open Font License.
- **Transport icons**: [Lucide](https://lucide.dev), under the ISC licence, used unchanged. Its notice is in [src/icons/LICENSE](src/icons/LICENSE).
- **Place search**: [Photon](https://photon.komoot.io) by komoot, with data from [OpenStreetMap](https://www.openstreetmap.org/copyright).
- **Map reading**: `pbf` and `@mapbox/vector-tile` (BSD 3-Clause), `@mapbox/point-geometry` (ISC).
- **Photos in the images above**: by Terry Kearney, Londonjackbooks, Jebulon and Wzwz, and a 19th-century lithograph after Tenison, all CC0 or in the public domain, from Wikimedia Commons. Details in [test/samples/CREDITS.md](test/samples/CREDITS.md). The trips and the recorded route are made up.

The full licence texts of everything bundled are in [client/LICENSES.txt](client/LICENSES.txt).

This is an independent project. It is not affiliated with TREK, Immich or Dawarich.
