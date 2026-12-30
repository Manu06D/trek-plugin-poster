# Trip Poster

A plugin for [TREK](https://github.com/liketrek/TREK), the self-hosted trip planner. It turns a trip into a poster you can print: a map with your route, your photos around it, and your own texts.

![Three posters of the same trip: the map cut to a heart, a light map with photos, and the Autumn theme](docs/hero.jpg)

**[Install](#installation-and-setup)** · **[Configure](#configuration)** · **[Use](#quick-start)** · **[Privacy](#data-and-privacy)** · **[Limits](#known-limits)**

## What it does

- **Map**: framed on your trip, in 7 classic styles or 17 [poster themes](#poster-themes). Drag to move it, scroll to zoom.
- **Route**: drawn from the trip's places in day order, or from a route you recorded (Dawarich or GPX).
- **Photos**: from your computer, the trip's files or your own [Immich](#photos-from-immich-optional). A photo with a GPS position goes beside the spot where it was taken; the others go near their step.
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
3. **Route**: hide, rename or caption a step, choose straight, curved or hidden lines, or use a recorded route.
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

On a phone you can view and export a poster, not edit it.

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

## Languages

English and French. The plugin follows the language of TREK and uses English for all the others. The four fields in TREK's plugin settings show both languages, because TREK does not translate them.

## Data and privacy

What leaves your server or your browser, and where it goes:

| To | Sent by | What it can see |
| --- | --- | --- |
| OpenFreeMap (`tiles.openfreemap.org`) | Your browser | Your IP address and the map tiles you load, so roughly the area of the poster. No trip name, place list, photo or route |
| Your Immich, if you set it up | The TREK server | Your API key, and the dates, album and photos you ask for. Nothing about the trip |
| Your Dawarich, if you set it up | The TREK server | Your API key and the trip's dates |

Nothing else is contacted. Fonts are bundled, and there is no analytics.

- TREK stores the API keys encrypted. They are never sent to the page.
- A poster is visible only to the person who made it, even on a shared trip, and only while they can open that trip.
- Photos added from a computer or from Immich are reduced to 2600 pixels at most and saved without their hidden data, such as the position. The plugin keeps the position apart, to place the photo.
- If your TREK account is deleted, so are your posters. They are also part of TREK's export of your data.

### Permissions

| Permission | Why |
| --- | --- |
| `db:own` | Keep your posters, the photos you add, the recorded line and your default frame in the plugin's own database |
| `db:read:trips` | Read the trip's title, dates, days and places |
| `db:read:files` | List the pictures in the trip's files |
| `db:read:files:content` | Put the pictures you choose on the poster |
| `hook:user-data` | Delete or export your posters along with your TREK account |
| `http:outbound:tiles.openfreemap.org` | Load the map |
| Hosts allowed by the administrator | Optional, for your own Dawarich and Immich |

## Known limits

- **Some photos have no position.** Messaging apps and some phones remove it. For photos added from a computer, the trip's files or a phone, it is read from JPEG files only.
- **Journey photos cannot be used directly.** TREK 5.3.1 gives plugins no way to read them. Save them to your computer first, then add them.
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

Developed and tested with Node.js 26. The tests use made-up Immich and Dawarich servers, so you need neither.

`client/app.js`, `client/fonts.css` and `client/LICENSES.txt` are generated from `src/` by `npm run build`. They are committed because TREK does not build plugins.

## Credits and licences

The plugin is under the [MIT licence](LICENSE). It also contains or uses:

- **Map**: [OpenFreeMap](https://openfreemap.org) © [OpenMapTiles](https://openmaptiles.org), data from [OpenStreetMap](https://www.openstreetmap.org/copyright). This credit is printed on every poster and must stay there; the **Page** tab puts it at the bottom or the top.
- **Poster themes**: the palettes come from [maptoposter](https://github.com/originalankur/maptoposter) by Ankur Gupta, under the MIT licence, and are used unchanged. Its notice is in [src/themes/LICENSE](src/themes/LICENSE). The drawing, the layout and the route colours are this plugin's own.
- **Fonts**: Inter, Outfit, Lora, Oswald, Caveat and Playfair Display, under the SIL Open Font License.
- **Map reading**: `pbf` and `@mapbox/vector-tile` (BSD 3-Clause), `@mapbox/point-geometry` (ISC).
- **Photos in the images above**: by Terry Kearney, Londonjackbooks, Jebulon and Wzwz, and a 19th-century lithograph after Tenison, all CC0 or in the public domain, from Wikimedia Commons. Details in [test/samples/CREDITS.md](test/samples/CREDITS.md). The trips and the recorded route are made up.

The full licence texts of everything bundled are in [client/LICENSES.txt](client/LICENSES.txt).

This is an independent project. It is not affiliated with TREK, Immich or Dawarich.
