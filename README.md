# Brain Audio

Samohostowany odtwarzacz muzyki w przeglądarce (www + PWA), inspirowany interfejsem brain.fm.
Grupy i listy odtwarzania budowane z katalogów, **bezstratne odtwarzanie** (oryginalne pliki,
bez transkodowania), licznik sesji z timerem, oceny 1–5★ + ulubione wpływające na losowanie,
wspólne tagi, metadane z plików, wielu użytkowników i panel administratora.

## Funkcje

- **Grupy → listy** (np. *Relax → Chill*). Do listy podpinasz jeden lub wiele katalogów z muzyki
  (rekurencyjnie). Każda grupa i lista ma ikonę (≈2500 ikon Lucide), paletę kolorów
  z generowaną grafiką albo własny obraz tła.
- **Dźwięk bez strat**: serwer wysyła oryginalne bajty pliku (HTTP Range, bez kompresji
  i transkodowania). FLAC 24/96 zostaje FLAC 24/96. Badge „BEZSTRATNY 24/96 kHz” w UI.
- **Licznik czasu**: duży zegar sesji — tryb *Bez limitu* (liczy w górę) lub *Timer*
  15–120 min / własny (odliczanie, 10 s wyciszania i pauza). Pasek postępu utworu z przewijaniem.
- **Oceny 1–5★ + serce** (osobno dla każdego użytkownika). Kolejka losowana ważenie
  (bez powtórzeń): 5★ ×4, 4★ ×2, brak oceny/3★ ×1, 2★ ×0,4, 1★ ×0,05, serce ×1,5,
  utwór grany w ostatnich 2 h ×0,1. Kafelek „ulubione” w każdej grupie.
- **Tagi** wspólne dla wszystkich (np. *Acoustic*), z kolorami; wyszukiwanie po tagach.
- **Metadane** czytane z plików (ID3, Vorbis/FLAC, MP4, …): tytuł, wykonawca, album, gatunek,
  rok, okładka (wbudowana albo `cover.jpg`/`folder.jpg`), kodek, bit depth, sample rate.
  Pełne tagi pliku w „Szczegółach”.
- **Wyszukiwarka** pełnotekstowa (SQLite FTS5) — działa też bez polskich znaków („zazolc” → „Zażółć”).
- **PWA**: instalowalna na telefonie/desktopie, sterowanie z ekranu blokady (Media Session),
  okładki w cache offline, płynne przejścia (następny utwór ładowany z wyprzedzeniem).
- **Panel administratora**: użytkownicy (dodawanie, role, blokada, reset hasła), grupy i listy
  (przeciąganie kolejności, wybór katalogów z drzewa), skan biblioteki i statystyki, tagi,
  kopie zapasowe.

Obsługiwane pliki: FLAC, MP3, M4A/AAC/ALAC, OGG/Opus/Vorbis, WAV, AIFF, WebM.
Odtwarzanie zależy od przeglądarki — ALAC i AIFF działają tylko w Safari; w pozostałych
przeglądarkach takie utwory są automatycznie pomijane (z komunikatem). Najlepszy wybór: FLAC.

## Stack

Node.js 24 (TypeScript uruchamiany bezpośrednio, bez kompilacji) · Fastify 5 · wbudowany
`node:sqlite` (zero natywnych zależności) · music-metadata · Svelte 5 + Vite · vite-plugin-pwa.
Frontend ~46 KB gzip, zasoby prekompresowane brotli, start serwera < 1 s, skan w tle.

## Uruchomienie (Docker Compose)

```bash
cp .env.example .env   # ustaw ADMIN_PASSWORD
```

```bash
MUSIC_PATH=/sciezka/do/muzyki docker compose up -d --build
```

Aplikacja: <http://localhost:3000>. Pierwszy administrator powstaje z `ADMIN_USERNAME` /
`ADMIN_PASSWORD` tylko wtedy, gdy baza jest pusta — po zalogowaniu zmień hasło w *Profil*.

### Katalogi (wolumeny)

| W kontenerze | Zawartość | Backup? |
|---|---|---|
| `/music` (`:ro`) | katalog główny z muzyką i podkatalogami; kolejne katalogi hosta montuj jako `/music/Nazwa` | — |
| `/config` | `db/brain-audio.sqlite` (baza), `uploads/` (tła), `backups/` (codzienne kopie) | **tak** |
| `/cache` | cache okładek | nie (odtwarzalny) |

Przykładowe pliki compose: [`docker-compose.yml`](docker-compose.yml) (budowanie lokalne),
[`docker-compose.synology.yml`](docker-compose.synology.yml) (Synology Container Manager),
[`deploy/dockhand/compose.yaml`](deploy/dockhand/compose.yaml) (Dockhand, wdrożenie z Gita).

### Zmienne środowiskowe

| Zmienna | Domyślnie | Opis |
|---|---|---|
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | `admin` / — | pierwszy administrator (tylko przy pustej bazie; przykładowe hasła z dokumentacji są odrzucane, po starcie zmienną można usunąć) |
| `SCAN_INTERVAL_MIN` | `60` | co ile minut przyrostowy skan biblioteki (0 = tylko przy starcie i ręcznie) |
| `BACKUP_KEEP` | `7` | ile dziennych kopii bazy trzymać |
| `TRUST_PROXY` | `false` | za reverse proxy (Synology, nginx, Traefik): `true` = ufaj proxy z adresów lokalnych/Dockera (loopback, 10/8, 172.16/12, 192.168/16) albo lista adresów/CIDR proxy, np. `172.18.0.1` |
| `COOKIE_SECURE` | `auto` | ciasteczko `Secure` przy HTTPS; `true`/`false` wymusza |
| `SESSION_DAYS` | `30` | ważność logowania |
| `MISSING_PURGE_DAYS` | `30` | po ilu dniach usunąć z bazy utwory, których pliki zniknęły (oceny zostają do tego czasu) |
| `TZ` | `Europe/Warsaw` | strefa czasowa (nazwy kopii zapasowych) |

## Synology

1. Obraz budowany jest automatycznie przez GitHub Actions i publikowany w GHCR
   (`ghcr.io/<owner>/brain-audio:latest` po każdym pushu na `master`, tagi wersji z `v*`). Dodatkowo co tydzień
   (poniedziałek 03:00 UTC) obraz jest budowany od zera na świeżym `node:24-alpine` z aktualizacjami
   bezpieczeństwa Alpine — wystarczy wtedy pobrać nowy `latest`. Dla prywatnego repozytorium
   zaloguj NAS do GHCR tokenem z uprawnieniem `read:packages`
   albo ustaw pakiet jako publiczny.
2. Utwórz katalogi `/volume1/docker/brain-audio/config` i `.../cache` (właściciel: użytkownik,
   którego UID:GID wpiszesz w `user:`).
3. *Container Manager → Projekt → Utwórz*, wklej `docker-compose.synology.yml`
   (popraw `OWNER`, ścieżki, `user:` i hasło administratora).
4. Opcjonalnie: *Panel sterowania → Portal logowania → Zaawansowane → Odwrotny serwer proxy*
   z HTTPS na port 3000 (`TRUST_PROXY=true`) — wymagane, by instalować PWA na telefonie. Wtedy najlepiej
   wystawić port tylko lokalnie (`127.0.0.1:3000:3000`), żeby nikt nie omijał proxy i HTTPS.

Obraz budowany jest domyślnie dla `linux/amd64` (Synology z procesorem Intel/AMD). Dla modeli ARM
ustaw w repozytorium zmienną `DOCKER_PLATFORMS=linux/amd64,linux/arm64`.

## Dockhand (wdrożenie z repozytorium Git)

[Dockhand](https://github.com/Finsys/dockhand) potrafi wdrożyć stack prosto z tego repozytorium
Gotowy plik: [`deploy/dockhand/compose.yaml`](deploy/dockhand/compose.yaml)
(używa obrazu z GHCR, nic nie buduje na serwerze), zmienne: [`deploy/dockhand/.env.example`](deploy/dockhand/.env.example).

1. Na hoście Dockera utwórz katalogi na dane i nadaj je użytkownikowi z `PUID:PGID`, np.:

   ```bash
   mkdir -p /volume1/docker/brain-audio/config /volume1/docker/brain-audio/cache
   ```

2. W Dockhand: **Stacks → From Git** (PL: *Stacki → Z Gita*) i wypełnij formularz *Deploy from Git*:

   | Pole (EN / PL) | Wartość |
   |---|---|
   | Repository URL / Adres repozytorium | `https://github.com/bartlomiejborzucki/brain-audio.git` |
   | Branch / Gałąź | `master` |
   | Credential / Dane dostępowe | brak (repozytorium publiczne) |
   | Stack name / Nazwa stacka | `brain-audio` |
   | Compose file path / Ścieżka pliku compose | `deploy/dockhand/compose.yaml` |
   | Re-pull images / Pobierz obrazy ponownie | ✔ — zawsze pobiera najnowszy obraz `latest` |
   | Enable scheduled sync / Włącz synchronizację zaplanowaną | opcjonalnie ✔ — Dockhand sam sprawdza repozytorium |

3. W edytorze zmiennych środowiskowych (po prawej) wklej zawartość `.env.example` i popraw wartości.
   `MUSIC_PATH`, `CONFIG_PATH`, `CACHE_PATH` muszą być **bezwzględnymi ścieżkami na hoście** — Dockhand
   klonuje repozytorium do własnego katalogu, więc ścieżki względne wskazywałyby nie tam, gdzie trzeba.
   `ADMIN_PASSWORD` oznacz jako sekret (trafi do bazy Dockhand, nie do pliku). Zmienne z edytora mają
   najwyższy priorytet.
4. Zaznacz **Deploy now / Wdróż teraz** i kliknij **Create / Utwórz**. Aplikacja wstanie na porcie `PORT`
   (domyślnie 3000). Stack zakłada reverse proxy (DSM, nginx, Traefik) przed aplikacją, dlatego domyślnie
   `TRUST_PROXY=true`. Gdy proxy łączy się z `localhost`, ustaw `PORT=127.0.0.1:<port>` — wtedy port
   nie jest dostępny z sieci z pominięciem proxy i HTTPS.

**Aktualizacja:** ręcznie z GUI Dockhand — ponowne wdrożenie stacka z zaznaczonym *Re-pull images*
pobiera najnowszy obraz `latest` i restartuje kontener. Baza i ustawienia zostają w `CONFIG_PATH`.

## Kopie zapasowe

- Automatycznie raz na dobę (`VACUUM INTO` — spójny snapshot bez zatrzymywania aplikacji)
  do `/config/backups`, z rotacją `BACKUP_KEEP`. Ręcznie: *Panel → Kopie zapasowe → Utwórz / Pobierz*.
- Wystarczy backupować cały katalog `config` (np. Hyper Backup).
- Przywracanie: zatrzymaj kontener, podmień `config/db/brain-audio.sqlite` na kopię
  (usuń `brain-audio.sqlite-wal` i `-shm`), uruchom ponownie.

## Rozwój

```bash
npm install
```

```bash
MUSIC_DIR=/sciezka/do/muzyki ADMIN_PASSWORD=dev-password-1 npm run dev
```

Vite: <http://localhost:5173> (proxy do API na :3000). Dane deweloperskie trafiają do `./data`.

```bash
npm run typecheck && npm test && npm run build
```

Ikony PWA generuje `npm run icons` (wymaga `ffmpeg` z librsvg).

### Struktura

```
server/            API (Fastify), uruchamiane bezpośrednio przez Node 24
  db/migrations/   schemat SQLite (migracje numerowane)
  scanner/         skan przyrostowy biblioteki, metadane, okładki
  queue/           ważone losowanie kolejki
  routes/          auth, użytkownicy, biblioteka, stream (Range), admin
  backup/          kopie VACUUM INTO
web/               frontend Svelte 5 + PWA
  src/lib/player.svelte.ts   silnik odtwarzania (2× <audio>, timer, Media Session)
  src/admin/                 panel administratora (osobny chunk)
test/              testy Vitest + małe pliki audio (fixtures)
```

## Bezpieczeństwo

- Hasła: scrypt (parametry na poziomie zaleceń OWASP; starsze hashe są przeliczane przy logowaniu);
  sesje: losowy token w ciasteczku `HttpOnly`/`SameSite=Lax`, `Secure` przy HTTPS (w bazie tylko hash).
  Wylogowanie, zmiana hasła i blokada konta unieważniają sesje natychmiast.
- Ochrona CSRF: każde żądanie zmieniające dane wymaga nagłówka aplikacji.
- Limity prób logowania (klient + konto, klient, konto) i zmiany hasła. Adres klienta z `X-Forwarded-For`
  jest brany tylko od zaufanego proxy (`TRUST_PROXY`), więc nagłówka nie da się podrobić.
- Nagłówki: CSP, HSTS (przy HTTPS), `nosniff`, `X-Frame-Options`, `Permissions-Policy`, COOP/CORP.
- Muzyka montowana tylko do odczytu; wszystkie ścieżki walidowane względem `/music`, a dowiązania
  symboliczne prowadzące poza `/music` są ignorowane (skan, przeglądarka katalogów, stream, okładki).
  Kolejne katalogi montuj jako `/music/Nazwa`, nie przez symlink.

## Licencja

[Apache-2.0](LICENSE)
