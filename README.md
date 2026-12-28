<p align="center">
  <a href="https://chennai-diorama.pages.dev/"><img src="docs/screenshots/flight.webp" alt="A flight over the 3D model of Chennai, from Chennai Central to the temple tank at Mylapore" width="100%"></a>
</p>

<h1 align="center">நம்ம சென்னை<br>Namma Chennai</h1>

<p align="center">
  <b>Fly over the real Chennai in your browser, then draw a kolam for a doorstep.</b><br>
  Built from OpenStreetMap, from the harbour down the Marina to Mylapore and out to the airport.
</p>

<p align="center">
  <a href="https://chennai-diorama.pages.dev/"><b>Open the city</b></a> &nbsp;&nbsp;
  <a href="https://chennai-diorama.pages.dev/blog/"><b>Read the build story</b></a> &nbsp;&nbsp;
  <a href="docs/Namma-Chennai-Guide.pdf"><b>Hackathon guide (PDF)</b></a>
</p>

<p align="center">
  🥉 3rd place in the Cloudinary <a href="https://cloudinarycreators.com/hackathons/november-mini-hack-2026">November Mini-Hack: Celebrate Where You're From</a>
</p>

A city map tells you where things are. It doesn't tell you what happens on the threshold of a house at five in the morning, or what a temple gate looks like at dusk. This is a map that tries to.

You can fly over the city, tap a landmark and read its history with photographs from Wikimedia Commons, step inside a temple or a family courtyard, and change the season: an ordinary day, the monsoon, a Margazhi dawn, Pongal, or Deepavali night. In the Kolam Studio you weave loops into one unbroken line, and Cloudinary turns the result into a postcard you can send.

The PDF guide documents the original hackathon version. The city was rebuilt afterwards, and this page describes the rebuild.

## A look around

![Chennai Central, its platforms and the streets of George Town in evening light](docs/screenshots/hero.jpg)

| | |
|---|---|
| ![Marina Beach with fishing boats, stalls and people](docs/screenshots/marina.jpg)<br>**The Marina.** Waves that break, fishing boats, and people near the water. | ![The Kapaleeshwarar temple and its tank](docs/screenshots/mylapore.jpg)<br>**Mylapore.** The Kapaleeshwarar temple and its tank, where they really are. |
| ![Napier Bridge over the Cooum](docs/screenshots/napier.jpg)<br>**Napier Bridge**, where the Cooum meets the sea. | ![Aircraft at the terminals of Chennai Airport](docs/screenshots/airport.jpg)<br>**The airport**, from its mapped runways, taxiways and aprons. |
| ![Autos and cars on a tree-lined road](docs/screenshots/street.jpg)<br>**Street level.** Autos, cars, buses, scooters and people. | ![A bus and cars at night under street lamps](docs/screenshots/street-night.jpg)<br>**The same road at night**, lit by its own lamps. |
| ![Fireworks over the city on Deepavali](docs/screenshots/deepavali.jpg)<br>**Deepavali night**, with fireworks over the open grounds. | ![Chennai Central in heavy rain](docs/screenshots/monsoon.jpg)<br>**The monsoon.** Roads go wet and start to reflect. |
| ![A puja room lit by oil lamps](docs/screenshots/in-deepavali.jpg)<br>**Deepavali before dawn.** One of four places to walk into. | ![A tiled courtyard with a pot of pongal on the fire](docs/screenshots/in-pongal.jpg)<br>**A Pongal courtyard**, day by day from Bhogi to Kaanum Pongal. |
| ![Temple courtyard with a pillared hall and gopuram](docs/screenshots/in-temple.jpg)<br>**Kandha Kottam at dusk.** The deity is not shown, on purpose. | ![A landmark with its story panel open](docs/screenshots/story.jpg)<br>**Every landmark has a story**, with credited photographs. |
| ![The metro tunnels under Central](docs/screenshots/metro.jpg)<br>**Metro view.** The real Blue and Green Line tunnels. | ![An 1880 photograph beside a recent one](docs/screenshots/then.jpg)<br>**Then and now**, using genuine old photographs. |

### Kolam Studio and postcards

<p align="center"><img src="docs/screenshots/kolam.gif" alt="A kolam being drawn as one unbroken line" width="640"></p>

Every dot starts with its own loop. Drag across the gap between two dots and their loops join. The studio counts the loops you have left, and tells you when you have made one line that comes home to where it started.

| | |
|---|---|
| ![The Kolam Studio with a finished diamond kolam](docs/screenshots/studio.jpg) | ![A postcard with a kolam, Tamil lettering and a postmark](docs/screenshots/postcard.jpg) |

### On a phone

<p align="center">
  <img src="docs/screenshots/m-home.jpg" alt="The city on a phone" width="240">
  <img src="docs/screenshots/m-story.jpg" alt="A temple story on a phone" width="240">
  <img src="docs/screenshots/m-studio.jpg" alt="The Kolam Studio on a phone" width="240">
</p>

## Tech stack

| Layer | Tool | What it does here |
|---|---|---|
| 3D | **three.js r169** | Draws the whole city. No 3D models are downloaded. Every building, car, person and temple is generated in code. |
| Animation | **GSAP 3** | Camera flights, season changes, the guided film |
| Build | **Vite 5** | Dev server and a static production build |
| Map data | **OpenStreetMap** | 220,247 building footprints, streets, railways, rivers, coast, runways and real names, packed into about 2 MB |
| Media | **Cloudinary** | Photographs, uploads, tags, postcards and the share card |
| Photographs | **Wikimedia Commons** | Openly licensed, credited wherever they appear |
| Sound | **Web Audio API** | City hum, temple bells, train horns, rain and thunder, all made in the browser |
| Type | **Arima** and **Anek** | Tamil and Latin drawn to sit together, self-hosted |
| Hosting | **Cloudflare Pages** | Static hosting, deployed on every push to `main` |
| Language | **Plain JavaScript** | No framework and no backend |

### How the city is drawn

| Technique | Where |
|---|---|
| Instancing by tile, with distance culling and lighter meshes far away | `src/world/scatter.js`, `src/world/crowd.js` |
| Procedural PBR materials: colour, relief and gloss for wood, stone, clay, plaster and brass, all from noise | `src/core/surface.js`, `src/core/glsl.js` |
| Interior mapping, so windows have rooms and cars have seats and a driver | `src/world/facade.js`, `src/world/vehicles.js` |
| Simulated ocean, breaking waves and foam | `src/world/ocean.js`, `src/world/sea.js` |
| HDR sky with raymarched clouds, which also lights the city | `src/world/sky.js` |
| Ambient occlusion, contact shadows, bounced light, volumetric sunlight, reflections and motion blur | `src/core/postfx.js` |
| Light through leaves and skin | `src/world/nature.js`, `src/world/people.js` |
| Rooms lit by their own surroundings, with soft shadows and a mirrored floor | `src/interior/interior.js` |
| Resolution that steps down when frames take too long | `src/core/engine.js` |

## How we use Cloudinary

There is no server. The browser talks to Cloudinary directly, with only a cloud name and an **unsigned** upload preset.

| Feature | Cloudinary feature | How it works | Where |
|---|---|---|---|
| **Archive photos** | Fetch delivery and transformations | Wikimedia originals are fetched through Cloudinary and sized for each place they appear, with `f_auto,q_auto` and `g_auto` crops. | `src/media/cloudinary.js` |
| **Responsive images** | `srcset` with width transforms | Each preset has several widths, so phones download small files. | `img()`, `srcset()` |
| **Visitor memories** | Unsigned upload API | Photos, video and audio upload with tags for festival and place, and a caption as context metadata. | `upload()` |
| **Memories on the map** | Client-side resource list | Tagged uploads are listed on load, and each becomes a pin next to its place. | `listTagged()` |
| **Auto tagging** | Google or Amazon auto-tagging add-on | Tags such as *oil lamp* or *cattle* file a memory under Deepavali or Pongal when the visitor didn't choose. | `aiTagsOf()`, `festivalFromTags()` |
| **Kolam postcards** | Padding, text layers, rotation | The kolam uploads once as a PNG. The card, the Tamil and English lettering in Arima Madurai and the tilted postmark are all written in the URL. | `src/media/postcard.js` |
| **Shared kolams** | Upload and context metadata | A kolam placed on a doorstep carries its pattern, so other visitors see it in their city too. | `src/kolam/studio.js` |
| **Video** | Video delivery | Automatic format and quality, with a generated poster frame. | `src/media/cloudinary.js` |
| **Share card** | Fetch, `c_fill`, `c_pad`, text layers | A render of the city, titled in Tamil and English by the URL in the Open Graph tags. | `index.html` |
| **Fallback** | None needed | If fetch delivery is blocked on an account, photos load straight from Wikimedia and nothing breaks. | `probeFetch()` |

### Setting it up

1. **Cloud name.** It's at the top left of your Cloudinary dashboard.
2. **Unsigned upload preset.** Settings, then Upload, then Upload presets, then Add. Set *Signing mode* to **Unsigned**.
3. **Allow the resource list.** Settings, then Security, then untick **Resource list** under restricted media types.
4. **Allow fetched URLs.** On the same page, untick **Fetched URL**. You can also limit fetch to `upload.wikimedia.org` and `commons.wikimedia.org`.
5. **AI auto-tagging (optional).** Register Google Automatic Image Tagging or Amazon Rekognition under Add-ons, then enable it in your upload preset with a confidence threshold of about 0.6.
6. **Add the values:**

```bash
cp .env.example .env.local
```

```ini
# .env.example
# Your Cloudinary cloud name (Dashboard, then top left)
VITE_CLOUDINARY_CLOUD_NAME=

# An UNSIGNED upload preset (Settings, then Upload, then Upload presets)
VITE_CLOUDINARY_UPLOAD_PRESET=

# Folder uploads land in (optional)
VITE_CLOUDINARY_FOLDER=namma-chennai
```

> **Never put your API key or API secret here.** Anything starting with `VITE_` is bundled into browser code. The app is designed so it never needs them.

The app works without Cloudinary too. Photos come straight from Wikimedia, and the upload button explains why it is off.

## Running it

You need Node 18 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:5173.

```bash
npm run build         # static site in dist/
npm run preview       # serve dist/ locally
npm run screenshots   # capture the images above from a build (needs Google Chrome)
```

Deep links: [Central](https://chennai-diorama.pages.dev/#place=central), [Kapaleeshwarar](https://chennai-diorama.pages.dev/#place=kapaleeshwarar), [Marina](https://chennai-diorama.pages.dev/#place=marina), [the airport](https://chennai-diorama.pages.dev/#place=airport), [Kolam Studio](https://chennai-diorama.pages.dev/#studio).

### Deploying on Cloudflare Pages

| Setting | Value |
|---|---|
| Build command | `npm run build` |
| Output directory | `dist` |
| Environment variables | `VITE_CLOUDINARY_CLOUD_NAME`, `VITE_CLOUDINARY_UPLOAD_PRESET`, `VITE_CLOUDINARY_FOLDER`, `NODE_VERSION=20` |

`VITE_` values are baked in at build time, so redeploy after changing them.

### Search and AI discovery

| File | Purpose |
|---|---|
| `index.html` | Title, description, canonical URL, Open Graph and Twitter cards, JSON-LD |
| [`robots.txt`](https://chennai-diorama.pages.dev/robots.txt), [`sitemap.xml`](https://chennai-diorama.pages.dev/sitemap.xml) | Open to all crawlers |
| [`llms.txt`](https://chennai-diorama.pages.dev/llms.txt) | A short, honest summary for AI assistants |
| [`llms-full.txt`](https://chennai-diorama.pages.dev/llms-full.txt) | Every story as plain text, regenerated on each build |

## What's real and what isn't

- **Real:** streets, building footprints, railways, rivers, coast, runways, metro tunnels, and the names of buildings, shops and streets. From OpenStreetMap, 2026.
- **Estimated:** most building heights, and about 199,000 plain low houses on streets where no buildings are mapped yet.
- **Stylised:** every landmark. Each follows its outline and photographs, not a survey.
- **Painted:** façade, brick, ground and foliage textures are AI-generated images, not photographs of the real walls.
- **Illustrative:** the family homes. Their stories are composites and are marked as such.
- **Left out on purpose:** the deity in the sanctum, and metro lines that aren't built yet.
- **Privacy:** memories attach only to public places, never to houses.

## Project layout

```
index.html            page markup, SEO and Open Graph tags
public/               packed city data, textures, fonts, blog, llms.txt, robots, sitemap, 404
src/
  main.js             starts everything and wires the interface
  core/               renderer, post-processing, materials, textures
  world/              city, region, coast, airport, vehicles, trains, people, temples, sky, sea, weather
  interior/           the rooms you can step into
  kolam/              kolam engine, patterns, studio
  content/            places, stories, tours, photo registry
  media/              Cloudinary delivery, uploads, postcards
  audio/              the soundscape
  ui/                 icons, story panel, search, menus, film
scripts/
  build-region.mjs    OpenStreetMap extract to packed city data
  build-geo.mjs       the detailed centre
  build-textures.py   source paintings to tiling textures
  build-llms.mjs      stories to llms-full.txt
  screenshots.mjs     images for this page
```

## Developer

<table>
  <tr>
    <td width="120" align="center">
      <img src="https://github.com/prodhosh.png" width="100" alt="Prodhosh">
    </td>
    <td>
      <b>Prodhosh VS</b><br>
      Designed and built Namma Chennai.<br><br>
      <a href="https://prodhosh.me">prodhosh.me</a><br>
      <a href="https://www.linkedin.com/in/prodhoshvs">linkedin.com/in/prodhoshvs</a><br>
      <a href="https://github.com/prodhosh">github.com/prodhosh</a>
    </td>
  </tr>
</table>

---

## Credits

- Map data © OpenStreetMap contributors, under the Open Database License.
- Photographs from Wikimedia Commons, each credited where it appears. The full list is in `src/content/media.js`.
- Arima and Anek, under the SIL Open Font License.

<p align="center"><i>யாதும் ஊரே யாவரும் கேளிர்</i><br><sub>Every town is our town, everyone our kin. Kaniyan Pungundranar, Purananuru 192</sub></p>
