![logo](logo.jpeg)
![Tattool demo](demo.gif)

[English](README.md) | Türkçe

### Dövme tasarımlarını üç boyutlu bir vücutta dene

> [!NOTE]
> Tattool, bir dövmeyi yaptırmadan önce planlamak için tarayıcıda çalışan bir uygulama. Küçük bir mağaza gibi çalışan katalogdan bir tasarım seçip üç boyutlu bir vücudun istediğin yerine yerleştiriyorsun. Boyutu gerçek santimetre cinsinden ayarlanıyor. Fırçayla doğrudan deriye de çizebiliyorsun. Taslakların tarayıcıda saklanıyor; istersen `.tattoo` dosyası olarak kaydedebilir ya da bağlantıyla paylaşabilirsin. Hiçbir veri bir sunucuya gönderilmez. Proje vibe coding ile geliştirildi.

> Versiyon: 1.0

**Canlı:** https://ulaskuzgundev.github.io/tattool/

## Özellikler

- **Katalog:** Bu proje için çizilmiş, kategorilere ayrılmış 17 özgün şablon. Kendi çizimini de PNG, JPEG, WebP ya da SVG olarak yükleyebilirsin.
- **Görsel hazırlama:** Yüklediğin görsel kataloğa eklenmeden önce kırpılabilir ve açık renkli zemini saydam yapılabilir. Silik kurşun kalem çizgileri de koyulaştırılabilir.
- **Vücutlar:** Varsayılan olarak kodla üretilmiş bir manken açılır. Gerçekçi kadın ve erkek modellere tek tıkla geçilir.
- **Boy ve yapı:** Vücudun boyu 140 ile 210 cm arasında ayarlanabilir. Yapı ince, orta ya da iri seçilebilir. Vücut değiştiğinde mevcut çizimler yerinde kalır.
- **Vücutlar arası taşıma:** Kadın ve erkek model arasında geçince çizim birebir aynı noktalara taşınır. Mankenle gerçekçi bir vücut arasında geçişte taşıma yaklaşıktır.
- **Fırça ve silgi:** Vücudun her yerine çizilebilir, ince işler için yakınlaştırılabilir. Fırçanın çapı milimetre cinsinden, deri üzerinde bir halka olarak görünür. Kalem basıncı desteklenir.
- **Şablon düzenleme:** Seçili şablonun üzerinde boyut ve döndürme tutamakları vardır. Dokunmatik ekranda iki parmakla büyütülüp döndürülebilir. Genişlik ve yükseklik ayrı ayrı değiştirilebilir.
- **Sarma:** Bant gibi tasarımlar kolun ya da bacağın çevresine sarılabilir. Uygulama uzvun yönünü bulur ve çevresini ölçer.
- **Şablon üzerinde silme:** Bir şablondan sildiğin kısım şablonun parçası olur. Şablonu nereye taşırsan düzeltme de oraya gider, döndürme ve büyütmede de şablonla birlikte değişir.
- **Gerçek ölçü:** Şablonların boyutu santimetre cinsinden gösterilir. Sahnedeki ölçek çubuğu, imlecin altındaki derinlikteki boyutu gösterir.
- **Görünüm:** Altı ten rengi ve isteğe bağlı bir iyileşmiş dövme görünümü vardır. İyileşmiş görünümde mürekkep yumuşar ve tene karışır. Gerçekçi modellerde mayo varsayılan olarak açıktır, kapatılabilir.
- **Taslaklarım:** Her taslak çalışırken tarayıcıda saklanır. Yeni taslak başlatmak ya da bir dosya açmak öncekini silmez.
- **Paylaşım:** Bir taslak `.tattoo` dosyası olarak kaydedilebilir ya da bağlantıyla paylaşılabilir. Ekrandaki görünüm PNG görsel olarak da dışa aktarılabilir.
- **Dil ve tema:** Arayüz İngilizce ve Türkçe kullanılabilir, açık ve koyu tema vardır.

> [!TIP]
> Çizilebilecek en ince çizgi, mürekkep dokusunun çözünürlüğüne bağlıdır. Masaüstünde yaklaşık 0,4 mm, dokunmatik cihazlarda yaklaşık 0,9 mm'dir. Panel, kullandığın cihazdaki değeri gösterir.

## Kullanım

Yukarıdaki canlı bağlantıyı aç. Kurulum gerektirmez.

| İşlem | Fare | Dokunmatik |
|-------|------|------------|
| Çizme ya da silme | Vücutta sürükle | Önce Fırça aracını seç, sonra vücutta tek parmakla sürükle |
| Döndürme | Boşlukta sürükle ya da `Boşluk` tuşunu basılı tut | Döndür aracıyla tek parmakla sürükle |
| Yakınlaştırma | Fare tekerleği, imlecin olduğu yere doğru | İki parmak |
| Kaydırma | Sağ tıkla sürükle | İki parmak |
| Şablonu büyütme ya da döndürme | Seçili şablondaki tutamaklar | Şablonu tutup ikinci parmağı ekle |

Klavye kısayolları:

| Tuş | İşlem |
|:---:|-------|
| `B` | Fırça |
| `E` | Silgi |
| `V` | Şablon aracı |
| `R` | Döndür |
| `Ctrl+Z` | Geri al |
| `Ctrl+Shift+Z` ya da `Ctrl+Y` | Yinele |
| `Ctrl+S` | Dosyaya kaydet |
| `Enter` | Şablon düzenlemeyi bitir |
| `Delete` | Seçili şablonu sil |
| `Esc` | Vazgeç |

`.tattoo` dosyaları sahneye sürükleyip bırakılarak da açılabilir.

## Yerelde Çalıştırma

```bash
git clone https://github.com/UlasKuzgunDev/tattool
cd tattool
python3 -m http.server 8000
```

Ardından http://localhost:8000 adresini aç. Derleme adımı yoktur, tüm bağımlılıklar `vendor/` klasöründedir.

> [!WARNING]
> `index.html` dosyasını doğrudan dosya olarak açmak çalışmaz. Tarayıcılar, dosya sisteminden açılan sayfalarda JavaScript modüllerini ve model dosyalarını engeller; bu yüzden sayfanın HTTP üzerinden sunulması gerekir. Herhangi bir statik dosya sunucusu işini görür.

Uygulama WebGL 2 ve `CompressionStream` desteği ister. Şu ana kadar yalnızca Chromium tabanlı tarayıcılarda test edildi.

## `.tattoo` Dosyası

Bir taslak tek bir sıkıştırılmış dosyada saklanır. Yüklenen görseller dosyanın içine gömülür, böylece dosya başka bir bilgisayarda olduğu gibi açılabilir. Paylaşım bağlantıları da aynı baytları kullanır. Biçimin tanımı [FORMAT.tr.md](FORMAT.tr.md) dosyasındadır.

## Proje Yapısı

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

- `index.html`: Sayfanın kendisi.
- `css/style.css`: Koyu tema dahil tüm stiller.
- `js/app.js`: Sahne, araçlar, geri alma, dosya işlemleri ve ana arayüz.
- `js/bodies.js`: Vücutların yüklenmesi, deri malzemesi, boy ve yapı ayarı.
- `js/mannequin.js`: Kodla üretilen manken.
- `js/surface.js`: Vücut yüzeyinde ışın ve en yakın nokta sorguları.
- `js/paint.js`: Mürekkebin vücut dokusuna işlenmesi.
- `js/transfer.js`: Çizimin vücutlar arasında taşınması.
- `js/eraser.js`: Silgi izlerinin şablonlara bağlanması.
- `js/templates.js`: Kodla SVG olarak çizilen yerleşik şablonlar.
- `js/catalog.js`: Katalog.
- `js/upload.js`: Yüklenen görsellerin hazırlanması.
- `js/textures.js`: Şablonların ve görsellerin dokuya çevrilmesi.
- `js/drafts.js`: Taslaklarım penceresi.
- `js/fileformat.js`: `.tattoo` dosyalarının ve paylaşım bağlantılarının okunup yazılması.
- `js/storage.js`: Tarayıcı içi depo (IndexedDB).
- `js/i18n.js`: İngilizce ve Türkçe metinler.
- `js/theme.js`: Açık ve koyu tema.
- `js/constants.js`: Mürekkep renkleri, ten tonları ve fırça sınırları.
- `models/`: Gerçekçi vücut modelleri (GLB, Draco ile sıkıştırılmış).
- `tools/`: Modelleri yeniden üreten Blender betikleri.
- `vendor/three/`: three.js ve kullanılan eklentiler.
- `FORMAT.md`, `FORMAT.tr.md`: `.tattoo` dosya biçimi.

## Modelleri Yeniden Üretme

`models/female.glb` ve `models/male.glb`, Blender Studio'nun *Human Base Meshes* paketinden (sürüm 1.4.1) üretilir:

```bash
blender -b --python tools/export_bodies.py -- <human_base_meshes_bundle.blend> models
```

Betiğin yaptıkları:

- Modellerin ayrıntı seviyesini web için düşürür.
- UV haritasını tek bir dokuya paketler.
- Orijinal UV haritasını ikinci bir kanalda saklar. Bu kanal, çizimi iki model arasında taşımak için kullanılır.
- Mayo bölgesini maske olarak ekler.
- Sonucu Draco ile sıkıştırır.

## Kaynaklar

- **Vücut modelleri:** Blender Studio, *Human Base Meshes* paketi v1.4.1, CC0 (kamu malı).
- **three.js** 0.187.0: MIT lisansı, bkz. `vendor/three/LICENSE`.
- **Draco çözücüsü** (three.js ile dağıtılan): Apache License 2.0, bkz. `vendor/three/addons/libs/draco/README.md`.
- **Şablonlar ve manken:** bu proje için kodla üretildi.
