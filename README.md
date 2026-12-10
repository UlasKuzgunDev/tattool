![logo](logo.jpeg)
![Tattool demo](demo.gif)

English | [Türkçe](README.tr.md)

### Try tattoo designs on a 3D body

> [!NOTE]
> Tattool is a browser app for planning a tattoo before it is made. You choose a design from a catalog that works like a small shop and place it anywhere on a 3D body. Its size is set in real centimetres. You can also draw directly on the skin with a brush. Your sketches are kept in the browser, and you can save them as `.tattoo` files or share them with a link. Nothing is sent to a server. The project was built with vibe coding.

> Version: 1.0

**Live:** https://ulaskuzgundev.github.io/tattool/

## Features

- **Catalog:** 17 original templates drawn for this project, grouped by category. You can also upload your own drawing as PNG, JPEG, WebP or SVG.
- **Image preparation:** Before an upload is added to the catalog, you can crop it and make a light background transparent. Faint pencil lines can be darkened as well.
- **Bodies:** A procedurally generated mannequin opens by default. Realistic female and male models are one click away.
- **Height and build:** Body height can be set between 140 and 210 cm. The build can be slim, medium or large. Existing drawings stay in place when the body changes.
- **Moving between bodies:** When you switch between the female and male models, the drawing moves to exactly the same spots. Switching between the mannequin and a realistic body moves it approximately.
- **Brush and eraser:** You can draw anywhere on the body and zoom in for detail work. The brush size is shown in millimetres as a ring on the skin. Pen pressure is supported.
- **Template editing:** Templates have handles for size and rotation on the body itself. On touch screens they can be resized and rotated with two fingers. Width and height can be changed separately.
- **Wrapping:** Bands and similar designs can be wrapped around an arm or a leg. The app finds the direction of the limb and measures its circumference.
- **Erasing on templates:** What you erase on a template becomes part of it. The edit stays with the template wherever you move it, and it also follows rotation and resizing.
- **Real size:** Template sizes are shown in centimetres, and a scale bar on the scene shows the size at the depth under the cursor.
- **Look:** There are six skin tones and an optional healed look that softens the ink and blends it into the skin. The realistic models wear swimwear by default, which can be turned off.
- **My drafts:** Every sketch is saved in the browser as you work. Starting a new sketch or opening a file does not remove the previous one.
- **Sharing:** A sketch can be saved as a `.tattoo` file or shared as a link. The current view can also be exported as a PNG image.
- **Language and theme:** The interface is available in English and Turkish, with a light and a dark theme.

> [!TIP]
> The finest line you can draw depends on the resolution of the ink texture. It is about 0.4 mm on desktop and about 0.9 mm on touch devices. The panel shows the value for your device.

## Usage

Open the live link above. There is nothing to install.

| Action | Mouse | Touch |
|--------|-------|-------|
| Draw or erase | Drag on the body | Choose the Brush tool, then drag on the body with one finger |
| Orbit | Drag on empty space, or hold `Space` | Drag with one finger in the Orbit tool |
| Zoom | Mouse wheel, toward the cursor | Two fingers |
| Pan | Right-click and drag | Two fingers |
| Resize or rotate a template | Handles on the selected template | Hold the template and add a second finger |

Keyboard shortcuts:

| Key | Action |
|:---:|--------|
| `B` | Brush |
| `E` | Eraser |
| `V` | Template tool |
| `R` | Orbit |
| `Ctrl+Z` | Undo |
| `Ctrl+Shift+Z` or `Ctrl+Y` | Redo |
| `Ctrl+S` | Save to file |
| `Enter` | Finish editing a template |
| `Delete` | Delete the selected template |
| `Esc` | Cancel |

`.tattoo` files can also be opened by dropping them onto the scene.

## Running Locally

```bash
git clone https://github.com/UlasKuzgunDev/tattool
cd tattool
python3 -m http.server 8000
```

Then open http://localhost:8000. There is no build step, and all dependencies are in `vendor/`.

> [!WARNING]
> Opening `index.html` directly as a file does not work. Browsers block JavaScript modules and model files on pages opened from the file system, so the page has to be served over HTTP. Any static file server works.

The app needs WebGL 2 and `CompressionStream`. So far it has only been tested in Chromium-based browsers.

## The `.tattoo` File

A sketch is stored as a single compressed file. Uploaded images are embedded in it, so the file can be opened on another computer as it is. The same bytes are used in share links. The format is described in [FORMAT.md](FORMAT.md).

## Project Structure

```
tattool
├── css
│   └── style.css
├── js
│   ├── app.js
│   ├── bodies.js
│   ├── catalog.js
│   ├── constants.js
│   ├── drafts.js
│   ├── eraser.js
│   ├── fileformat.js
│   ├── i18n.js
│   ├── mannequin.js
│   ├── paint.js
│   ├── storage.js
│   ├── surface.js
│   ├── templates.js
│   ├── textures.js
│   ├── theme.js
│   ├── transfer.js
│   └── upload.js
├── models
│   ├── female.glb
│   └── male.glb
├── tools
│   ├── export_bodies.py
│   └── render_previews.py
├── vendor
│   └── three
├── index.html
├── FORMAT.md
└── FORMAT.tr.md
```

- `index.html`: The page itself.
- `css/style.css`: All styles, including the dark theme.
- `js/app.js`: The scene, tools, undo, files and the main interface.
- `js/bodies.js`: Loading the bodies, the skin material, and the height and build adjustment.
- `js/mannequin.js`: The procedurally generated mannequin.
- `js/surface.js`: Ray and closest point queries on the body surface.
- `js/paint.js`: Painting the ink onto the body texture.
- `js/transfer.js`: Moving a drawing between bodies.
- `js/eraser.js`: Binding eraser strokes to templates.
- `js/templates.js`: The built-in templates, drawn as SVG in code.
- `js/catalog.js`: The catalog.
- `js/upload.js`: Preparing uploaded images.
- `js/textures.js`: Turning templates and images into textures.
- `js/drafts.js`: The My drafts window.
- `js/fileformat.js`: Reading and writing `.tattoo` files and share links.
- `js/storage.js`: Browser storage (IndexedDB).
- `js/i18n.js`: English and Turkish texts.
- `js/theme.js`: The light and dark theme.
- `js/constants.js`: Ink colors, skin tones and brush limits.
- `models/`: The realistic body models (GLB, Draco compressed).
- `tools/`: Blender scripts that rebuild the models.
- `vendor/three/`: three.js and the add-ons it uses.
- `FORMAT.md`, `FORMAT.tr.md`: The `.tattoo` file format.

## Rebuilding the Models

`models/female.glb` and `models/male.glb` are made from the *Human Base Meshes* bundle (version 1.4.1) by Blender Studio:

```bash
blender -b --python tools/export_bodies.py -- <human_base_meshes_bundle.blend> models
```

What the script does:

- Lowers the detail level for the web.
- Packs the UV map into a single texture.
- Keeps the original UV map as a second channel, which is used to move drawings between the two models.
- Adds the swimwear area as a mask.
- Compresses the result with Draco.

## Credits

- **Body models:** Blender Studio, *Human Base Meshes* asset bundle v1.4.1, CC0 (public domain).
- **three.js** 0.187.0: MIT license, see `vendor/three/LICENSE`.
- **Draco decoder** (distributed with three.js): Apache License 2.0, see `vendor/three/addons/libs/draco/README.md`.
- **Templates and mannequin:** generated in code for this project.
