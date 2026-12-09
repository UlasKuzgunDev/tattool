English · [Türkçe](FORMAT.tr.md)

# The `.tattoo` file format: version 1

Stores a tattoo sketch (the chosen body, skin tone, brush strokes and placed templates) in a
single file. The file is self-contained: images uploaded by the user are embedded in it, while
built-in templates are referenced by their id.

The same bytes are used in share links: `index.html#t=<base64url>`.

## Overall layout

| Byte | Length | Content |
|------|--------|---------|
| 0    | 4      | Magic bytes: ASCII `TATU` |
| 4    | 1      | Format version (`1`) |
| 5    | 1      | Flags. Bit 0: the body is compressed with `deflate-raw` (RFC 1951) |
| 6    | 2      | Reserved, `0` |
| 8    | …      | Body (compressed if flag bit 0 is set) |

Body (after decompression):

| Length | Content |
|--------|---------|
| 4      | JSON length, `uint32`, little-endian |
| n      | JSON header, UTF-8 |
| …      | Binary blobs, back to back, in the order of the JSON `blobs` array |

## JSON header

```json
{
  "format": "tattool",
  "version": 1,
  "name": "Left forearm",
  "body": "female",
  "skin": "#c68e6b",
  "swimwear": true,
  "heightCm": 172,
  "build": "medium",
  "healed": false,
  "created": "2026-12-09T14:02:11.000Z",
  "modified": "2026-12-09T14:30:45.000Z",
  "view": { "position": [0.6, 1.1, 0.7], "target": [0.27, 1.0, 0] },
  "positionScale": 20000,
  "positionOffset": [0, 0.9, 0],
  "radiusScale": 100000,
  "images": [ { "key": "image:8f593a41cfb8372c", "mime": "image/png", "name": "Drawing", "blob": 1 } ],
  "items": [ … ],
  "blobs": [ { "length": 1932 }, { "length": 20412 } ]
}
```

- `body`: `mannequin` (the procedurally generated mannequin), `female`, `male`.
- Coordinates are in metres. In the body coordinate system y points up, +z is the front of the
  body, the soles of the feet are at y = 0, and the body is centred at 0 on the x and z axes.
- `heightCm`: body height in cm (140-210). If `null`, the model's own height is used.
- `build`: `thin`, `medium` or `large`. The torso and limbs are made thinner or thicker region by region.
- `healed`: if `true`, the ink is shown with the healed-tattoo look. Affects display only.
- `view`: camera position and target when the file is opened.

## Items (`items`)

Items are stored in drawing order; each item is painted over the ones before it.

### Brush stroke

```json
{ "type": "stroke", "color": "#151515", "erase": false, "count": 161, "blob": 0 }
```

`erase: true` marks an eraser stroke, which removes the ink beneath it. The points are stored in
blob number `blob` as three consecutive sections (`n = count`):

| Section  | Type          | Value |
|----------|---------------|-------|
| Position | `int16` × 3n  | `(metres − positionOffset) × positionScale` (0.05 mm steps) |
| Normal   | `int8` × 3n   | `normal × 127`, followed by 1 padding byte if needed to make the byte count even |
| Radius   | `uint16` × n  | `metres × radiusScale` (0.01 mm steps) |

All multi-byte numbers are little-endian. Each pair of consecutive points is drawn as a capsule
whose radius changes linearly between the radii at its two ends.

### Template

```json
{
  "type": "decal",
  "source": "builtin:daisy",
  "center": [0.01, 1.02, 0.11],
  "normal": [0.0, 0.1, 0.99],
  "up": [0, 1, 0],
  "angle": 0,
  "width": 0.07,
  "aspect": 1,
  "wrap": false,
  "wrapRadius": 0.05,
  "color": "#151515",
  "original": false
}
```

- `source`: `builtin:<id>` (a built-in template in the app, see `js/templates.js`) or
  `image:<key>` (from the `images` list in the same file).
- `center`, `normal`: the placement point on the surface and its normal.
- `up`: the template's "up" direction (projected onto the plane perpendicular to the normal);
  `angle` is an extra rotation around the normal, in degrees.
- `width`: width in metres; the height is `width × aspect`.
- `wrap: false`: planar projection: the template is projected onto the surface along the normal.
- `wrap: true`: cylindrical wrap: the axis runs along `up` and passes `wrapRadius` below the
  surface; the template's width is measured along the cylinder's circumference.
- `original: true` uses the image's own colours; otherwise only its transparency is used and it is
  painted with `color`.
- `erase`: optional. The parts of eraser strokes that fall on this template; they move, rotate and
  scale with it. Each part has the form `{ "pts": [s, t, ...], "rs": [...], "k": ratio }`. `pts` are
  the template's st coordinates (0-1, t from bottom to top), `rs` is each point's radius relative to
  the width, and `k` is the width/height ratio at the time the part was bound; the radius along t is
  `rs × k`.

## Images (`images`)

`key` is derived from the content (the hexadecimal form of two 32-bit FNV-1a hashes), so the same
image is never stored twice. `mime`: `image/png`, `image/jpeg`, `image/webp` or `image/svg+xml`.
The image bytes are in blob number `blob`.

## Compatibility

- The `format` field must be `tattool`. The value `tattoo-sketch`, written under the project's
  earlier name, is also accepted.
- Readers should ignore JSON fields they do not recognise.
- If the version byte is higher than the reader supports, the file is not opened.
- Built-in template ids are permanent; they are not changed or removed in later versions.
