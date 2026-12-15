# DRAGONFALL — 3D Dark Fantasy RPG

Tarayıcıda çalışan, Three.js ile yazılmış, üçüncü şahıs kameralı bir karanlık fantezi aksiyon RPG'si.
Canavar avla, seviye atla, zindanları temizle, düşmanlarının gölgelerini orduna kat ve kadim kara ejderha **ASTRAGON**'u yen.

![Ana menü](docs/screenshots/01_ana_menu.png)

> Bu sürümdeki tüm karakterler, ejderhalar, dokular, sesler ve müzikler **kodla üretilir (prosedürel)**.
> Hiçbir hazır oyun dosyası veya telifli varlık kullanılmamıştır. Gerçek GLB modeller ve ses dosyaları
> eklendiğinde oyun bunları otomatik olarak tercih eder (bkz. *Gerçek model ve ses ekleme*).

---

## Hızlı başlangıç

Gereksinim: **Node.js 18+** ve WebGL destekli güncel bir tarayıcı (Chrome, Edge, Firefox, Safari).

```bash
npm install
npm run dev        # http://localhost:5173 adresinde açılır
```

Diğer komutlar:

```bash
npm run build      # dist/ klasörüne üretim sürümü
npm run preview    # üretim sürümünü yerelde test et
```

`dist/` klasörü statik bir sitedir; herhangi bir statik barındırmaya (Netlify, GitHub Pages, Vercel, nginx) yüklenebilir.

---

## Oyunda neler var?

| Sistem | Durum |
|---|---|
| Three.js render hattı: ACES tonemapping, dinamik gölgeler, bloom (parlama), sis, prosedürel gökyüzü (bulut, yıldız, ay, şimşek) | ✅ |
| Üçüncü şahıs kamera: 360° fare/dokunmatik, yukarı-aşağı, duvar çarpışması, yumuşak takip, **hedef kilidi** (T/Tab/orta tık), sarsıntı | ✅ |
| İskelet tabanlı karakter + animasyon karıştırma: yürüme, koşma, zıplama, 3'lü kombo, ağır saldırı, takla, geri adım, isabet, ölüm, büyü | ✅ |
| Savaş: gerçek hasar formülleri, kritik, savunma, isabet yayı kontrolü, vuruş duraklaması (hit-stop), geri itme, zehir, yanma, sersemleme, **mükemmel kaçınma** | ✅ |
| Kılıç ışık izi, darbe kıvılcımları, kan, şok dalgaları, yıldırım, ateş, alan uyarıları (telegraph) | ✅ |
| 7 düşman türü (Goblin, İskelet, Orc, Dev Örümcek, Gölge Şövalyesi, Wyvern, Ejderha Muhafızı) + elit varyantlar | ✅ |
| Düşman yapay zekâsı: devriye, fark etme, grup uyarısı, takip, menzil/yakın saldırı, atılma, uçuş/dalış, geri çekilme | ✅ |
| 3 boss: **Morvath** (zindan), **Vyrax** (kızıl ejderha), **ASTRAGON** (final, 3 faz, adaptif yapay zekâ, çevresel yıkım, bitiş sahnesi) | ✅ |
| 7 birbirine bağlı bölge + portallar + dünya haritasından hızlı seyahat | ✅ |
| Zindan: 3 dalga, elitler, açılan kapı, boss odası, ödül ekranı, kademeli zorluk | ✅ |
| Level sistemi: XP, her seviyede +3 özellik puanı, +1 yetenek puanı, etkileyici LEVEL UP ekranı | ✅ |
| STR / VIT / AGI / INT özellikleri ve türetilmiş değerler | ✅ |
| Envanter (40 slot) + 7 ekipman slotu + 6 nadirlik (Common → Mythic) + rastgele özellikler | ✅ |
| Yetenek ağacı: 6 yetenek, her biri 5 seviye, Q/E/R slot ataması | ✅ |
| Gölge Ordusu: elit/boss cesetlerinden gölge çıkarma (**YÜKSEL**), çağırma, seviye atlatma | ✅ |
| Görevler: 6 ana görev zinciri + 7 yan görev (köy ilan panosu) | ✅ |
| Gizli sandıklar, toplama noktaları, tüccar, NPC diyaloğu | ✅ |
| Ses: tamamen sentezlenmiş efektler, bölge müzikleri, boss müziği, ortam sesleri | ✅ |
| Kayıt: localStorage (otomatik + elle) | ✅ |
| Ayarlar: grafik kalitesi, gölge kalitesi, bloom, FPS sınırı, FPS göstergesi, ses, hassasiyet | ✅ |
| Mobil: sanal joystick, dokunmatik kamera, saldırı/yetenek düğmeleri, uyarlanabilir arayüz | ✅ |

---

## Kontroller

**Bilgisayar**

| Tuş | Eylem |
|---|---|
| WASD | Hareket (Ctrl/V basılıyken yürü) |
| Fare | Kamera (ilk tık fareyi kilitler) · Tekerlek: yakınlaştır |
| Sol tık | Normal saldırı (3'lü kombo) |
| Sağ tık | Ağır saldırı (yer darbesi) |
| Space | Zıpla |
| Shift | Kaçınma (hasar almaz) — saldırı anında kaçınırsan **mükemmel kaçınma** |
| Q / E / R | Yetenek slotları |
| F | Etkileşim (NPC, sandık, portal, toplama) / gölge çıkarma |
| T, Tab, orta tık | Hedefe kilitlen |
| 1 / 2 | Can / mana iksiri |
| I · C · K · G · J · M | Envanter · Karakter · Yetenekler · Gölge Ordusu · Görevler · Harita |
| ESC | Menü |

**Mobil:** Sol alt joystick ile hareket, ekranın sağ yarısında parmak kaydırarak kamera, sağdaki düğmelerle saldırı, ağır saldırı, kaçınma, zıplama, Q/E/R, etkileşim, kilit ve iksir. Panel kısayolları sol üsttedir.

---

## Oynanış akışı

1. **Başlangıç Köyü:** Yaşlı Thalion ile konuş (F). Tüccardan iksir al, ilan panosundan yan görev seç.
2. **Goblin Ormanı:** 10 goblin avla → Lanetli Zindan açılır. Goblin Şefi Grukk ormanın kuzeyinde.
3. **Lanetli Zindan:** 3 dalgayı temizle, kapı açılınca Çürümüş Kral **Morvath** ile savaş. Her tamamlamada zindan kademesi artar.
4. **İskelet Kalesi:** Gölge Komutanı'nı yen → Volkanik Bölge açılır.
5. **Volkanik Bölge:** 5 Lav Taşı topla (parlayan kayalar, F) → Ejderha Dağları açılır. Lav havuzları hasar verir.
6. **Ejderha Dağları:** Zirvedeki Kızıl Ejderha **Vyrax**'ı avla → Astragon'un Yuvası açılır.
7. **Astragon'un Yuvası:** Final savaşı. Astragon havalanır, meteor yağdırır, sütunları yıkar, öfkelendiğinde karanlık nova patlatır ve senin dövüş tarzına göre saldırı seçimini değiştirir (uzak, yakın ya da kaçınma ağırlıklı).

![Vyrax](docs/screenshots/04_vyrax.png)

---

## Dosya yapısı

```
DRAGONFALL/
├── index.html               # HUD, paneller, menü iskeleti
├── package.json · vite.config.js
├── styles/main.css          # fantezi arayüz teması + mobil düzen
├── public/assets/
│   ├── models/manifest.json # GLB modelleri burada tanımlanır
│   ├── sounds/manifest.json # ses dosyaları burada tanımlanır
│   ├── music/ · textures/   # (isteğe bağlı) gerçek varlıklar
├── docs/screenshots/        # ekran görüntüleri
├── dev/                     # geliştirici önizleme sayfaları (poz, düşman ve ejderha galerisi)
└── src/
    ├── main.js              # giriş noktası
    ├── game.js              # render hattı, döngü, bölge geçişi, boss savaşları, kayıt
    ├── config.js            # TÜM denge değerleri: düşmanlar, bosslar, yetenekler, eşyalar, görevler, bölgeler
    ├── core/                # input, physics, assets (GLB + yedek), events, textures, utils
    ├── player/              # rig.js (iskelet + animasyon), playerModel.js, player.js, camera.js
    ├── enemies/             # enemy.js (AI), enemyModels.js, enemyManager.js
    ├── bosses/              # dragonModel.js, dragonBoss.js (Vyrax/Astragon), morvath.js
    ├── combat/              # combat.js, skills.js, projectiles.js, effects.js
    ├── systems/             # progression, quests, shadowArmy, save
    ├── inventory/           # items, inventory, loot
    ├── world/               # world, zones (7 bölge), dungeon, props, terrain, sky
    ├── ui/                  # ui, hud, panels, floating, mobile, icons
    └── audio/audio.js       # WebAudio sentezi + müzik sıralayıcı
```

Sistemler birbirine bir **olay yolu** (`events`) ile bağlıdır: `enemyKilled`, `bossDefeated`, `levelUp`, `itemAdded`, `chestOpened`, `dungeonCleared`, `questsChanged`… Yeni bir sistem bu olayları dinleyerek diğerlerine dokunmadan eklenebilir.

---

## Gerçek model ve ses ekleme

Oyun eksik varlıklarda **çökmez**: manifestte tanımlı olmayan ya da yüklenemeyen her şey için prosedürel sürüm kullanılır.

### 3D modeller (GLB/GLTF)

1. `.glb` dosyasını `public/assets/models/` içine koy.
2. `public/assets/models/manifest.json` içine ekle:

```json
{
  "models": {
    "player":   { "file": "knight.glb",   "height": 1.85, "rotationY": 0 },
    "goblin":   { "file": "goblin.glb",   "height": 1.2 },
    "skeleton": { "file": "skeleton.glb", "height": 1.85, "clips": { "attack1": ["Sword_Attack"] } },
    "astragon": { "file": "black_dragon.glb", "height": 12 }
  }
}
```

**Model anahtarları:** `player`, `goblin`, `skeleton`, `orc`, `spider`, `shadowKnight`, `wyvern`, `dragonGuard`, `morvath`, `commander`, `vyrax`, `astragon`.

**Animasyon klipleri** isimlerine göre otomatik eşlenir (büyük/küçük harf duyarsız, isim içinde geçmesi yeterli):
`idle, walk, run, jump, attack1, attack2, attack3, heavy, hit, death, dodge, cast` (ejderhalar için ayrıca `fly, roar`). Farklı isimler için `clips` alanıyla eşleme yapabilirsin. Kılıç, `hand_r / RightHand / mixamorigRightHand` benzeri bir kemiğe bağlanır (`weaponBone` ile değiştirilebilir). Animasyonlar `AnimationMixer` ile oynatılır ve oyunun saldırı zamanlamasına göre ölçeklenir.

**İndirmen gereken modeller (önerilen ücretsiz kaynaklar):**

| Anahtar | Ne aramalı | Önerilen kaynak |
|---|---|---|
| `player` | Animasyonlu şövalye / savaşçı (kılıç animasyonlu) | Quaternius (CC0), Mixamo karakter + animasyonları* |
| `goblin`, `orc`, `skeleton` | Animasyonlu fantezi canavar paketi | Quaternius "Monster" paketleri (CC0), Poly Pizza |
| `spider` | Animasyonlu örümcek | Quaternius / Poly Pizza |
| `shadowKnight`, `dragonGuard`, `commander` | Zırhlı şövalye / ejderha-insan | Mixamo* veya Sketchfab (lisansı kontrol et) |
| `wyvern`, `vyrax`, `astragon` | Uçan ejderha (fly, bite, roar animasyonlu) | Quaternius ejderha modelleri (CC0), Sketchfab (lisansı kontrol et) |

\* Mixamo karakter ve animasyonları oyun içinde kullanılabilir ancak ham dosyalar yeniden dağıtılamaz. Her kaynakta dosyanın lisansını indirmeden önce kontrol et.

### Sesler

1. `.ogg` / `.mp3` / `.wav` dosyasını `public/assets/sounds/` içine koy.
2. `public/assets/sounds/manifest.json` içine ekle:

```json
{ "sounds": { "roar": "dragon_roar.ogg", "swing": "sword_swing.wav", "levelUp": "level_up.ogg" } }
```

**Ses isimleri:** `swing, swingHeavy, hit, hitBone, slam, explosion, crumble, playerHurt, playerDeath, enemyHurt, growl, enemyDeath, roar, wing, bite, breath, fire, fireball, thunder, shadow, summon, arise, dash, dodge, castStart, jump, land, step, levelUp, quest, questComplete, coin, pickup, rareDrop, equip, potion, chest, error, ui, spit, gate`.

Önerilen ücretsiz kaynaklar: Kenney ses paketleri (CC0), OpenGameArt, Freesound (her dosyanın lisansı farklıdır, kontrol et). Müzik şu an tamamen sentezlenir (`src/audio/audio.js` → `TRACKS`).

---

## Grafik kalitesi ve performans

Oyun ilk açılışta ekran kartını, RAM'i ve işlemci çekirdek sayısını algılayıp bir **grafik profili önerir (★)**. Profil hem ana menüden (alttaki *GRAFİK* satırı) hem de **Ayarlar → Grafik Kalitesi** bölümünden değiştirilebilir.

| Profil | Çözünürlük | Gölge | Bloom | Görüş | Bitki örtüsü | Işık | Kimin için |
|---|---|---|---|---|---|---|---|
| **Çok Düşük** | %65 | Kapalı | Kapalı | 80 m | çok az | yalnızca güneş | Eski / çok zayıf bilgisayarlar |
| **Düşük** | %80 | Düşük | Kapalı | 95 m | az | 1+1 | 8 GB RAM, tümleşik ekran kartı (Intel UHD/Iris, AMD Vega) |
| **Orta** | %100 | Orta | Kapalı | 150 m | orta | 3+2 | Giriş seviyesi harici ekran kartı |
| **Yüksek** | %150'ye kadar | Orta | Açık | 230 m | tam | 6+4 | GTX 1060 / RX 580 ve üstü |
| **Ultra** | %200'e kadar | Yüksek (4096) | Açık | 300 m | yoğun | 9+4 | Güçlü masaüstü ekran kartları |

**İnce ayarlar** (profilin üstüne uygulanır): çözünürlük ölçeği, görüş mesafesi, bitki örtüsü yoğunluğu, efekt/parçacık yoğunluğu, gölge kalitesi, Bloom, FPS sınırı (30/60/120/sınırsız), FPS göstergesi. Bitki örtüsü ve sabit ışıklar bölge yeniden kurulunca uygulanır; ayarlardaki **"Bölgeyi yeniden yükle"** düğmesi bunu konumunu kaybetmeden anında yapar.

**Dinamik çözünürlük** (varsayılan açık): FPS hedefin altına düşerse iç çözünürlük kademeli olarak %55'e kadar iner, toparlanınca geri çıkar. En düşük çözünürlükte hâlâ yavaşsa sırayla Bloom kapatılır, gölge düşürülür ve profil bir kademe indirilir (bir kez bildirim gösterilir).

Motor tarafındaki optimizasyonlar:
- **Karakter birleştirme (rigid skinning):** Her prosedürel karakterin onlarca parçası tek bir `SkinnedMesh`'e birleştirilir; animasyon kodu değişmeden kemikler eski eklem düğümleridir. Aynı türdeki düşmanlar geometriyi paylaşır (`src/core/bake.js`). Ormanda kare başına çizim çağrısı **1.656 → ~300**.
- **Parçalı instancing:** Ağaçlar, kayalar ve otlar 48 m'lik hücrelere bölünmüş `InstancedMesh`'lerdir; görüş alanı dışındaki hücreler (gölge geçişi dahil) çizilmez. Rüzgâr animasyonu shader'dadır.
- **Işık bütçesi:** Bölge başına statik ışık sayısı ve efekt ışık havuzu profile göre sınırlıdır; kullanılmayan ışıklar shader'dan tamamen çıkarılır.
- **Gölge kadansı:** Gölge haritası Düşük profilde 3, Orta profilde 2 karede bir güncellenir.
- Bloom yarım çözünürlükte hesaplanır; parçacıklar GPU'ya yalnızca kullanılan kısımları kadar yüklenir.
- Görüş dışındaki düşmanların animasyonu ve algılama kontrolleri seyrek güncellenir. Evler LOD kullanır.
- **Bellek:** Bölge değişiminde düşman geometrileri, materyaller, kemik dokuları ve klonlanan dokular serbest bırakılır (uzun oturumlarda RAM şişmez).

Hâlâ kasıyorsa: tarayıcıda **donanım hızlandırma** açık olmalı (Chrome: Ayarlar → Sistem), dizüstü bilgisayar prize takılı ve güç modu "Yüksek performans" olmalı; aynı anda çok sayıda sekme açık olmamalı.

---

## Geliştirici araçları

Tarayıcı konsolunda `DF` nesnesi bulunur:

```js
DF.goto('lair')        // bölgeye ışınlan (mührü de açar)
DF.level(15)           // seviye atla
DF.give('mythic')      // rastgele mitik eşya (slot da verilebilir: DF.give('legendary','weapon'))
DF.god()               // ölümsüzlük aç/kapat
DF.gold(5000)          // altın
DF.unlockAll()         // tüm bölgeleri aç
```

`dev/poses.html`, `dev/enemies.html`, `dev/dragons.html` sayfaları (`npm run dev` açıkken) poz kütüphanesini ve modelleri izole önizlemek içindir.

Denge değerlerinin tamamı `src/config.js` içindedir: düşman can/hasar/hız, boss değerleri, yetenek mana/bekleme/çarpan, XP eğrisi, nadirlik ağırlıkları, görev ödülleri.

---

## Teknik notlar ve yol haritası

- **Fizik:** Hafif, özel bir çarpışma sistemi kullanılır (analitik zemin yüksekliği + daire/döndürülmüş kutu engeller + uzamsal ızgara + kamera taraması). RPG hareketi için yeterli ve hızlıdır. Rigidbody gerektiren özellikler (fırlayan enkaz, ragdoll) için `cannon-es` veya `@dimforge/rapier3d-compat` eklenebilir; `src/core/physics.js` tek giriş noktasıdır.
- **Görseller:** Prosedürel modeller özgün ve stilize bir tasarımdır. Fotogerçekçi karakterler için yukarıdaki GLB yolunu kullan; oyun kodu değişmeden çalışır.
- **Sonraki adımlar:** Daha fazla zindan türü, ekipman yükseltme/eritme, gölge askerleri için özel yetenekler, sunucu tabanlı kayıt (tek nokta: `src/systems/save.js`).

![Astragon](docs/screenshots/05_astragon.png)
