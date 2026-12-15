# DRAGONFALL — 3D Dark Fantasy RPG

Tarayıcıda çalışan, Three.js ile yazılmış, üçüncü şahıs kameralı bir karanlık fantezi aksiyon RPG'si.
Canavar avla, seviye atla, zindanları temizle, düşmanlarının gölgelerini orduna kat ve kadim kara ejderha **ASTRAGON**'u yen.

![Ana menü](docs/screenshots/01_ana_menu.png)

> Bu sürümdeki tüm karakterler, ejderhalar, dokular, sesler ve müzikler **kodla üretilir (prosedürel)**.
> Hiçbir hazır oyun dosyası veya telifli varlık kullanılmamıştır. Gerçek GLB modeller ve ses dosyaları
> eklendiğinde oyun bunları otomatik olarak tercih eder (bkz. *Gerçek model ve ses ekleme*).

---

## Hızlı başlangıç

Gereksinim: **Node.js 20.19+ (önerilen 22)** ve WebGL destekli güncel bir tarayıcı (Chrome, Edge, Firefox, Safari).

```bash
npm install
npm run dev        # http://localhost:3000 — oyun + API + çok oyunculu sunucu tek süreçte (anında yenileme açık)
```

Diğer komutlar:

```bash
npm run build      # dist/ klasörüne üretim sürümü
npm start          # üretim sunucusu (dist/ yoksa önce derler) — Render/VPS için
npm run dev:client # yalnızca Vite (sunucusuz, sadece tek oyunculu)
```

Tek oyunculu mod hiçbir ayar gerektirmez. **Çevrimiçi mod** (şehir lobisi, düello, serbest PvP, sıralama) için
bir Supabase projesi bağlanmalıdır → aşağıdaki *Çok Oyunculu (Supabase)* bölümü.

---

## Çok Oyunculu (Supabase)

![Şehir lobisi](docs/screenshots/mp_01_lobi.png)

Ana menüdeki **Çevrimiçi Oyna** ile hesap açılır/giriş yapılır ve oyuncular gerçek zamanlı ortak şehre girer.

| Katman | Teknoloji | Görev |
|---|---|---|
| Hesap & giriş | **Supabase Auth** (e-posta + şifre) | Kayıt, giriş, oturum yenileme |
| Kalıcı veri | **Supabase PostgreSQL** | Profil, karakter, ekipman, PvP istatistikleri, düello geçmişi, sıralama |
| Gerçek zamanlı | **Node.js + Express + Socket.IO** | Konum senkronu, sohbet, düello, PvP hasar hesabı |

### Kurulum (5 dakika)

1. [supabase.com](https://supabase.com) → yeni proje oluştur.
2. **SQL Editor → New query** → `supabase/schema.sql` dosyasının tamamını yapıştır → **Run**.
   (Tekrar çalıştırmak güvenlidir. Tablolar `df_` ön ekiyle oluşur; mevcut tablolarınla çakışmaz.)
3. **Authentication → Sign In / Providers → Email** açık olsun.
   - *Confirm email* açıksa oyuncu kayıttan sonra e-postasındaki bağlantıya tıklayıp giriş yapar.
     Bu durumda **Authentication → URL Configuration → Site URL**'ye oyunun adresini yaz (ör. `https://dragonfall.onrender.com`, yerelde `http://localhost:3000`).
   - Hızlı test için *Confirm email* kapatılabilir.
4. **Project Settings → API Keys**: proje adresi (`https://xxxx.supabase.co`), **publishable** anahtar
   (eski projelerde `anon`) ve **secret** anahtar (eski projelerde `service_role`).
5. Proje kökünde `.env.example` dosyasını `.env` olarak kopyala ve doldur:

```ini
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_ANON_KEY=sb_publishable_...        # ya da eski anon anahtarı — tarayıcıya gider (güvenli)
SUPABASE_SERVICE_ROLE_KEY=sb_secret_...     # ya da eski service_role — YALNIZCA sunucuda kalır
```

6. `npm run dev` → `http://localhost:3000` → **Çevrimiçi Oyna**.
   İki farklı tarayıcıda (ya da bir normal + bir gizli pencerede) iki hesapla girip birbirinizi görebilir, düello yapabilirsiniz.

Sunucu açılışta durumu yazar: `[supabase] Bağlantı tamam.` görmelisin. `.env` yoksa oyun yine açılır; yalnızca çevrimiçi mod kapalı olur ve menü sebebini gösterir.

### Render'da yayınlama (çok oyunculu)

Çok oyunculu sunucu için **Web Service** gerekir (Static Site'ta Socket.IO çalışmaz):

| Ayar | Değer |
|---|---|
| Runtime | Node |
| Build Command | `npm ci && npm run build` (ya da `yarn install && yarn build`) |
| Start Command | `npm start` (ya da `yarn start`) |
| Health Check Path | `/api/health` |
| Environment | `NODE_VERSION=22`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |

`render.yaml` bu ayarları içerir (Dashboard → New → Blueprint). Ücretsiz planda servis boştayken uyur;
ilk açılış birkaç saniye sürer ve uyanırken açık bağlantılar yeniden kurulur. Tüm kalıcı veriler Supabase'de olduğundan yeniden başlatmada kaybolmaz.

### Şehir: Kızıl Kale

- **Güvenli şehir** (surların içi): PvP yok, can hızla dolar. Taş yollar, meydan ve çeşme, evler, meşaleler.
- **Silah Ustası Korvin**, **Zırh Ustası Elra**, **Simyacı Mira**: satın alma **sunucuda** işlenir (fiyat, altın, eşya üretimi sunucu tarafında).
- **Antrenman alanı**: ölümsüz kuklalarla kombo ve hasar denemesi (saniyelik hasar gösterilir).
- **Şampiyonlar Anıtı**: PvP sıralaması (F).
- **Kuzey geçidi**: PvE maceraya (köy, orman, zindan, ejderhalar…) çıkış. Macerada kazanılan ilerleme sunucuya kaydedilir; köydeki mor geçitle şehre dönülür.
- **Serbest PvP arenası** (güney kapısının dışı, kırmızı halka): takım yok, herkes herkese saldırabilir. Ölen oyuncu 8 sn sonra arena kapısının önünde (güvenli bölgede) yeniden doğar.

### Kontroller (çevrimiçi)

| Tuş | İşlev |
|---|---|
| Enter | Sohbet (`/w isim mesaj` → fısıltı) |
| F (oyuncunun yanında) | Profil kartı → **Düello Daveti Gönder**, Fısılda |
| Y / N | Gelen düello davetini kabul et / reddet |
| P | Çevrimiçi oyuncular listesi (tıkla → profil) |
| L | Sıralama (galibiyet, PvP puanı, seviye, kazanma oranı) + PvP Karnem |
| T / Tab | PvP'de rakibe kilitlen |

Mobilde sohbet, oyuncu listesi ve sıralama için ekranda düğmeler vardır.

### Düello akışı

![Düello](docs/screenshots/mp_04_duello.png)

Oyuncuya tıkla/F → profil → **Düello Daveti** → hedef 20 sn içinde kabul/ret → ikisi de **Düello Arenası**'na ışınlanır →
**3 sn geri sayım** (hareket kilitli) → dövüş (en fazla 120 sn) → kazanan ekranı → 4 sn sonra şehre dönüş.
Bitiş: nakavt, süre sonunda kalan can yüzdesi ya da rakibin bağlantısının 10 sn'den uzun kopması. Sonuç ve iki oyuncunun yeni değerleri **tek veritabanı işleminde** kaydedilir.

**Seviye bazlı eşleştirme YOKTUR.** Sv 1 oyuncu Sv 100 oyuncuya davet gönderebilir, serbest PvP'de herkes herkesle savaşabilir.
Otomatik seviye eşitlemesi yapılmaz: her oyuncu kendi gerçek seviyesi, ekipmanı, saldırı ve savunma değerleriyle dövüşür
(PvP'de tüm hasarlara aynı sabit `PVP_DAMAGE_SCALE = 0.55` çarpanı uygulanır; bu yalnızca dövüşlerin tek kombo ile bitmemesi içindir ve seviyeye göre değişmez).

### Ödüller, unvanlar, kasma koruması

- Düello galibiyeti: XP (rakibin seviyesine göre artar) + altın + **Elo tabanlı PvP puanı**; kaybeden de az XP alır.
- Serbest PvP öldürmesi: XP + altın + PvP puanı.
- Unvanlar (PvP puanı): Acemi Gladyatör → Kan Dökücü (1080) → Arena Kurdu (1180) → Gölge Düellocu (1300) → Kızıl Fırtına (1450) → Ejderha Gladyatörü (1650).
- Kozmetik auralar (galibiyet): Mor (5), Kızıl (25), Altın (75) — diğer oyuncular ayağının altında görür.
- **Kasma koruması:** aynı iki oyuncu 24 saatte 4. düellodan itibaren ödül almaz ve sonuç sıralamaya işlenmez (2. ve 3. düello azaltılmış ödül);
  aynı kurbanı 1 saat içinde tekrar tekrar öldürmek ödülü %50 → %25 → 0'a düşürür.

### Güvenlik modeli

- **Tarayıcıya yalnızca** `SUPABASE_URL` ve anon/publishable anahtar gider (`/api/config`). Gizli anahtar sunucudan asla çıkmaz;
  yanlışlıkla `SUPABASE_ANON_KEY`'e gizli anahtar yazılırsa sunucu bunu algılar ve çevrimiçi modu kapatır.
- **RLS**: tüm `df_` tablolarında açık. İstemcilere hiçbir INSERT/UPDATE/DELETE izni ve politikası yoktur; giriş yapmış oyuncu
  yalnızca **kendi** profilini ve **kendi** düellolarını okuyabilir. Sıralama yalnızca herkese açık sütunları döndüren `df_leaderboard()` fonksiyonuyla okunur.
  Sunucu fonksiyonlarının (`df_save`, `df_record_duel`…) çalıştırma yetkisi `anon`/`authenticated` rollerinden geri alınmıştır.
- **PvP tamamen sunucu yetkili**: istemci yalnızca "şu yöne şu saldırıyı yaptım" der. Menzil/açı, bekleme süresi, mana, hasar, kritik,
  savunma, can çalma, kaçınma dokunulmazlığı, doğuş koruması, ölüm ve ödüller sunucuda hesaplanır. Ölü oyuncu saldıramaz, düellodaki
  oyuncuya davet gönderilemez (üçüncü kişi düelloya giremez), güvenli şehirde hasar verilemez.
- **Hareket doğrulaması**: hız/ışınlanma kontrolü (yetenek ve takla payıyla), harita sınırları, düello arenası sınırı.
- **Karakter kaydı**: istemcinin gönderdiği kayıt doğrudan yazılmaz. Özellik/yetenek puanı toplamları seviyeyle tutarlı olmalı, eşya değerleri o seviye ve nadirlikte
  üretilebilecek en yüksek değeri aşamaz, XP/altın/efsanevi eşya artışları sunucu saatine bağlı zaman bütçeleriyle sınırlıdır.
  Reddedilen kayıtta istemci son geçerli sunucu kaydına geri döner.
- Sohbet hız sınırı, giriş/kayıt ve REST uçlarında IP başına hız sınırı, aynı hesaba ikinci girişte eski oturumun kapatılması.

### Veritabanı

| Tablo | İçerik |
|---|---|
| `df_profiles` | auth.users ile 1-1: karakter adı (benzersiz, büyük/küçük harf duyarsız), seviye, XP, altın, can, güç, saldırı, savunma, ekipman, yetenekler, tam karakter kaydı, PvP galibiyet/mağlubiyet/beraberlik/öldürme/ölüm/puan/unvan |
| `df_duel_results` | her düello: oyuncular, seviyeleri, kazanan, sebep, süre, kalan can, puan değişimleri, ödüller |
| `df_pvp_kills` | serbest PvP öldürmeleri (kasma koruması, 7 gün saklanır) |

### Yapılan testler

- **Şema + RLS** gerçek PostgreSQL üzerinde, Supabase rolleri (`anon`, `authenticated`, `service_role`) ve varsayılan yetkileri taklit edilerek, gerçek `supabase-js` istemcisiyle: 42/42
  (oyuncu kendi altınını/seviyesini/PvP skorunu değiştiremez, başkasının profilini göremez, sahte düello ekleyemez, sunucu fonksiyonlarını çağıramaz…).
- **Sunucu uçtan uca** (Supabase Auth + REST + Socket.IO): kayıt, karakter, lobi, sohbet, fısıltı, hız hilesi, sahte kayıt, Sv 1 – Sv 40 düello,
  serbest PvP öldürme/yeniden doğma, sıralama, çift oturum: 52/52.
- **İki ayrı tarayıcıyla** arayüzden: kayıt → şehir → birbirini görme → sohbet → F ile profil → davet → geri sayım → dövüş → sonuç → şehre dönüş →
  serbest PvP → satıcıdan alışveriş → sıralama → konsoldan hile denemesi → başka cihazdan giriş (karakter aynı): 34/34, konsol hatası 0.

Not: Testlerde Supabase'in Auth/REST katmanı yerel bir taklit sunucuyla çalıştırıldı; veritabanı tarafı gerçek PostgreSQL'di.
Kendi Supabase projende ilk açılışta yukarıdaki kurulum adımlarını izlemen yeterli.

### Sınırlamalar

- Gerçek zamanlı oturum durumu tek sunucu sürecinin belleğindedir (tek Render örneği için uygundur). Birden fazla sunucuya ölçeklemek için
  Socket.IO Redis adaptörü ve paylaşılan oturum deposu gerekir.
- PvE maceralar istemcide simüle edilir; sunucu bunları kural ve zaman bütçeleriyle doğrular (PvP ise tamamen sunucudadır).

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
├── .env.example             # Supabase ayarları (kopyala → .env)
├── supabase/schema.sql      # tablolar, RLS politikaları, df_* fonksiyonları
├── server/                  # Node.js: index.js (Express + Socket.IO), config, security, validate,
│   ├── store/supabaseStore.js   # Supabase Auth doğrulama + veritabanı işlemleri
│   └── game/                # gameServer (oda, senkron, düello, sohbet, ödül), combat (sunucu PvP hasarı), session
├── dev/                     # geliştirici önizleme sayfaları (poz, düşman ve ejderha galerisi)
└── src/
    ├── main.js              # giriş noktası
    ├── shared/rules.js      # istemci + sunucu ortak kurallar (değer formülleri, PvP, lobi düzeni, ödüller)
    ├── net/                 # net.js (Supabase Auth + REST + Socket.IO), online.js, remotePlayers.js
    ├── game.js              # render hattı, döngü, bölge geçişi, boss savaşları, kayıt
    ├── config.js            # TÜM denge değerleri: düşmanlar, bosslar, yetenekler, eşyalar, görevler, bölgeler
    ├── core/                # input, physics, assets (GLB + yedek), events, textures, utils
    ├── player/              # rig.js (iskelet + animasyon), playerModel.js, player.js, camera.js
    ├── enemies/             # enemy.js (AI), enemyModels.js, enemyManager.js
    ├── bosses/              # dragonModel.js, dragonBoss.js (Vyrax/Astragon), morvath.js
    ├── combat/              # combat.js, skills.js, projectiles.js, effects.js
    ├── systems/             # progression, quests, shadowArmy, save
    ├── inventory/           # items, inventory, loot
    ├── world/               # world, zones (7 bölge), lobby (şehir + düello arenası), dungeon, props, terrain, sky
    ├── ui/                  # ui, hud, panels, floating, mobile, icons, onlineUI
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

Tek oyunculu modda tarayıcı konsolunda `DF` nesnesi bulunur (çevrimiçi modda kapalıdır; zaten sunucu her değeri doğrular):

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
- **Sonraki adımlar:** Daha fazla zindan türü, ekipman yükseltme/eritme, gölge askerleri için özel yetenekler, takım/klan savaşları, sezonluk sıralama.

![Astragon](docs/screenshots/05_astragon.png)
