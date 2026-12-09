[English](FORMAT.md) · Türkçe

# `.tattoo` dosya biçimi: sürüm 1

Bir dövme taslağını (seçilen vücut, ten rengi, fırça çizgileri ve yerleştirilmiş şablonlar)
tek bir dosyada saklar. Dosya tek başına taşınabilir: kullanıcının yüklediği görseller dosyanın
içine gömülür, yerleşik şablonlara ise kimlikleriyle başvurulur.

Aynı baytlar paylaşım bağlantısında da kullanılır: `index.html#t=<base64url>`.

## Genel yapı

| Bayt | Uzunluk | İçerik |
|------|---------|--------|
| 0    | 4       | Sihirli baytlar: ASCII `TATU` |
| 4    | 1       | Biçim sürümü (`1`) |
| 5    | 1       | Bayraklar. bit 0: gövde `deflate-raw` (RFC 1951) ile sıkıştırılmış |
| 6    | 2       | Ayrılmış, `0` |
| 8    | …       | Gövde (bayrak bit 0 ise sıkıştırılmış) |

Gövde (açıldıktan sonra):

| Uzunluk | İçerik |
|---------|--------|
| 4       | JSON uzunluğu, `uint32`, little-endian |
| n       | JSON başlığı, UTF-8 |
| …       | İkili bloklar; JSON'daki `blobs` dizisinin sırasıyla, art arda |

## JSON başlığı

```json
{
  "format": "tattool",
  "version": 1,
  "name": "Sol önkol",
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
  "images": [ { "key": "image:8f593a41cfb8372c", "mime": "image/png", "name": "Çizim", "blob": 1 } ],
  "items": [ … ],
  "blobs": [ { "length": 1932 }, { "length": 20412 } ]
}
```

- `body`: `mannequin` (kodla üretilen manken), `female`, `male`.
- Koordinatlar metre cinsindendir; vücut koordinat sisteminde y yukarı, +z vücudun önü,
  ayak tabanı y = 0, x/z ekseninde vücudun ortası 0'dır.
- `heightCm`: vücudun boyu, cm (140-210). `null` ise modelin kendi boyu kullanılır.
- `build`: `thin`, `medium` ya da `large`. Gövde ve uzuvlar bölge bölge inceltilir ya da kalınlaştırılır.
- `healed`: `true` ise mürekkep iyileşmiş dövme görünümüyle gösterilir. Yalnızca görünümü etkiler.
- `view`: dosya açıldığında kameranın konumu ve baktığı nokta.

## Öğeler (`items`)

Öğeler çizim sırasıyla saklanır; sonraki öğe öncekinin üzerine işlenir.

### Fırça çizgisi

```json
{ "type": "stroke", "color": "#151515", "erase": false, "count": 161, "blob": 0 }
```

`erase: true` silgi çizgisidir: altındaki mürekkebi kaldırır. Noktalar `blob` numaralı ikili
blokta, art arda üç bölüm hâlinde durur (`n = count`):

| Bölüm   | Tür            | Değer |
|---------|----------------|-------|
| Konum   | `int16` × 3n   | `(metre − positionOffset) × positionScale` (0,05 mm adım) |
| Normal  | `int8` × 3n    | `normal × 127`; ardından toplam bayt sayısı çift olacak şekilde 1 bayt dolgu |
| Yarıçap | `uint16` × n   | `metre × radiusScale` (0,01 mm adım) |

Tüm çok baytlı sayılar little-endian'dır. Ardışık iki nokta arası, iki uçtaki yarıçaplar arasında
doğrusal değişen bir kapsül olarak çizilir.

### Şablon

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

- `source`: `builtin:<id>` (uygulamadaki yerleşik şablon, bkz. `js/templates.js`) ya da
  `image:<anahtar>` (aynı dosyadaki `images` listesinden).
- `center`, `normal`: yüzeydeki yerleşim noktası ve normal.
- `up`: şablonun "yukarı" yönü (normale dik düzleme izdüşürülür); `angle` derece cinsinden,
  normal etrafında ek dönüş.
- `width`: genişlik (metre); yükseklik `width × aspect`.
- `wrap: false`: düz izdüşüm: şablon, normal yönünde yüzeye yansıtılır.
- `wrap: true`: silindirik sarma: eksen `up` yönündedir ve yüzeyin `wrapRadius` kadar
  içinden geçer; şablonun genişliği silindir çevresi boyunca ölçülür.
- `original: true` ise görselin kendi renkleri kullanılır; değilse yalnızca saydamlığı kullanılır
  ve `color` ile boyanır.
- `erase`: isteğe bağlı. Silginin bu şablona düşen parçaları; şablonla birlikte taşınır, döner ve ölçeklenir.
  Her parça `{ "pts": [s, t, ...], "rs": [...], "k": oran }` biçimindedir. `pts` şablonun st koordinatlarıdır
  (0-1, t aşağıdan yukarı), `rs` her noktanın yarıçapının genişliğe oranıdır, `k` parçanın bağlandığı andaki
  genişlik/yükseklik oranıdır; t yönündeki yarıçap `rs × k` olur.

## Görseller (`images`)

`key` içerikten türetilir (iki FNV-1a 32 bit karmanın onaltılık yazımı), aynı görsel iki kez
saklanmaz. `mime`: `image/png`, `image/jpeg`, `image/webp` ya da `image/svg+xml`.
Görselin baytları `blob` numaralı blokta durur.

## Uyumluluk

- `format` alanı `tattool` olmalıdır. Projenin eski adıyla yazılmış `tattoo-sketch` değeri de kabul edilir.
- Okuyucu, tanımadığı JSON alanlarını yok saymalıdır.
- Sürüm baytı okuyucunun bildiğinden büyükse dosya açılmaz.
- Yerleşik şablon kimlikleri kalıcıdır; yeni sürümlerde değiştirilmez ya da kaldırılmaz.
