# ESP32 Retro Sci-Fi Panel

A local Next.js control panel for the [ESP32 Retro Sci-Fi modules](https://github.com/lamaro/esp32-sci-fi-retro). It runs on your computer, talks to the board over your Wi-Fi network and switches its screen modes: status, console, hacker terminal, fatal error, weather, 3-day forecast, sunset, colors, animation, random and your own text.

```
browser ──► Next.js on localhost ──(HTTP + token, LAN)──► ESP32
```

The browser never sees the board's token: the Next.js server reads it from `.env.local` and forwards each command.

## What you need

- An ESP32 DevKit (38 pins, CP2102 USB) wired to a 1.44" ST7735S screen. See the [console module](https://github.com/lamaro/esp32-sci-fi-retro/tree/main/01-console) for the wiring and the 3D-printed case.
- A micro-USB **data** cable.
- Python 3 (to flash the board) and Node.js 22 or later (for the panel).
- A 2.4 GHz Wi-Fi network shared by the board and your computer.

## 1. Get the firmware

```sh
git clone https://github.com/lamaro/esp32-sci-fi-retro.git
cd esp32-sci-fi-retro
python3 -m venv .venv
source .venv/bin/activate
python -m pip install esptool mpremote
cd 01-console/firmware
```

On Windows, activate with `.venv\Scripts\Activate.ps1` in PowerShell and replace `"$PORT"` below with your COM port.

## 2. Find the board's port

Plug in the board and list the serial ports:

```sh
mpremote connect list
PORT=/dev/cu.usbserial-0001   # macOS example. Linux: /dev/ttyUSB0. Windows: COM3
```

If no port shows up, try another cable (many are charge-only) and install the [CP210x driver](https://www.silabs.com/software-and-tools/usb-to-uart-bridge-vcp-drivers).

## 3. Install MicroPython (only once)

Skip this if the board already runs MicroPython. Otherwise download the latest `.bin` for [ESP32_GENERIC](https://micropython.org/download/ESP32_GENERIC/), save it as `firmware.bin` in `01-console/firmware/` and flash it. This erases everything on the board.

```sh
python -m esptool --chip esp32 --port "$PORT" erase-flash
python -m esptool --chip esp32 --port "$PORT" write-flash 0x1000 firmware.bin
```

If it hangs on `Connecting...`, hold the **BOOT** button until it starts writing.

## 4. Configure Wi-Fi and the token

```sh
cp wifi_secrets.py.example wifi_secrets.py
python -c 'import secrets; print(secrets.token_hex(32))'
```

Open `wifi_secrets.py` and fill in `WIFI_SSID`, `WIFI_PASSWORD` and `API_TOKEN` (the random token you just generated). Keep the token: the panel needs the same one.

## 5. Upload the firmware

`display_ui.py` and `pet_ui.py` are too big for the board to compile itself, so compile them on your computer first with `mpy-cross` (`python -m pip install mpy-cross==1.29.0.post2`, the same version as the MicroPython on the board):

```sh
mpy-cross -march=xtensawin display_ui.py
mpy-cross -march=xtensawin pet_ui.py
mpremote connect "$PORT" fs cp wifi_secrets.py :wifi_secrets.py &&
mpremote connect "$PORT" fs cp font5x7.py :font5x7.py &&
mpremote connect "$PORT" fs cp display_ui.mpy :display_ui.mpy &&
mpremote connect "$PORT" fs cp pet_ui.mpy :pet_ui.mpy &&
mpremote connect "$PORT" fs cp weather.py :weather.py &&
mpremote connect "$PORT" fs cp main.py :main.py &&
mpremote connect "$PORT" reset
```

The board connects to Wi-Fi and shows its IP on the screen. To see the boot log, run `mpremote connect "$PORT" repl` and press **EN** (exit with **Ctrl+]**).

To update the firmware later, compile again and copy everything except `wifi_secrets.py`, then reset. If the board still has an old `display_ui.py`, remove it: MicroPython loads the `.py` before the `.mpy`.

## 6. Run the panel

In this repository:

```sh
npm ci
cp .env.example .env.local
```

Edit `.env.local`:

```sh
ESP32_DEVICES=Console=<the IP shown on the screen>
ESP32_API_TOKEN=<the same token as in wifi_secrets.py>
```

With several boards, list them as `Name=IP` separated by commas, for example `ESP32_DEVICES=Console=192.168.1.50,Holo=192.168.1.51`. They all use the same token, so load the same `wifi_secrets.py` on each one. The panel shows a button per board and remembers the last one you picked. A single `ESP32_BASE_URL=http://<ip>` from older versions still works.

### The pet and Groq (optional)

The **Mascota** scene shows a pixel-art alien, human or face with eight expressions and a speech bubble. You can set the line and the face by hand. To let it talk on its own, add a [Groq](https://console.groq.com/keys) API key to `.env.local`:

```sh
GROQ_API_KEY=<your Groq key>
# GROQ_MODEL=openai/gpt-oss-20b   (the default)
```

The scene then becomes a chat: write to the pet and it answers on the board's screen, or tap **Que hable sola** for something spontaneous. Groq picks a short line and a matching face from the time, the board's weather and the last messages. The conversation lives in the panel's memory and is lost when you restart it. The key stays on the server: the browser never sees it.

Then start it:

```sh
npm run dev -- --hostname 127.0.0.1
```

Open http://localhost:3000. Wait for **Conectado** (the interface is in Spanish) and pick a mode.

## 7. Run it on the Core (Raspberry Pi)

The Core Pi (`ssh core`, Raspberry Pi OS Lite 64-bit, Node 22) keeps the panel on all day at **http://core.local:3000**, from any device on the Wi-Fi.

- **Deploy:** `./scripts/deploy-core.sh` builds on the Mac (`output: "standalone"`) and copies the result to `~/panel`. Add `--env` to also copy `.env.local`. The systemd service is `panel`.
- **Signal history:** `scripts/collector.mjs` asks every board for `/api/status` once a minute (timer `panel-collector`) and keeps 30 days in `~/panel-data/history.db` (SQLite, built into Node). The panel shows it under *Señal Wi-Fi*: average and worst signal, how often the board answered, and reboots, for 24 hours or 7 days. The collector is copied to `~/panel-tools/` by hand: `scp scripts/collector.mjs core:panel-tools/`.
- **Pets that chat (Charla con IA):** with two boards online, the *Charla con IA* button on the *Mascotas* card turns AI conversations on or off for both pets at once. Turning it on puts both boards in the *Vida propia* scene and starts a conversation; after that they talk every 30 min, 1 h or 2 h, from 9 to 23 h (the Pi's `pet-chat` timer calls `action: "converse", auto: true` every 5 minutes and the panel decides). Turned off, each pet lives alone on its board, without AI. *Charlar ahora* starts one right away.
  - Each conversation has a director: before it starts, Groq (`openai/gpt-oss-120b`, or `GROQ_PET_MODEL`) picks a question with no easy answer (are they real or programs, what happens when they get unplugged, free will, friendship between two boards that never touch...) and gives each pet its own stance. Zort (the alien) thinks being a program doesn't make them less real; Pixel (the human) insists he is a person and is scared of being reset. Then they take 8 turns, each one or two sentences that the board shows one screen at a time, and they are told to defend their point, disagree and only give in to a good argument.
  - The conversation runs in the background (about 2–3 minutes) and the card shows it live (`GET /api/pets` returns `live`).
  - Each conversation uses about 13,000 Groq tokens. Groq's free plan allows 8,000 tokens per minute and a daily cap, so every hour is the reasonable default; the panel waits and retries when Groq asks it to slow down. The panel also saves what each conversation spent: the *Mascotas* card shows the tokens used in the last 24 hours, and no new conversation starts when there isn't enough left for one (the card says when there will be). The budget is 200,000 tokens; change it with `GROQ_DAILY_TOKENS` if your Groq plan allows more.
- **Pets with a home and a memory:** `ESP32_PETS=Consola=alien,Prototipo=human` says which pet lives on each board. After every conversation each pet thinks about it: what it learned about the other one, whether it liked the talk (affinity from −100 to 100), how it feels, a conclusion of its own and any disagreement left open, which a later conversation can pick up again. That memory is saved in SQLite on the Pi and in `pet.json` on each board (`/api/pet`), and the next conversation starts from it. A pet whose board is off is asleep, and the one that is awake sometimes misses it. The *Mascotas* card shows both pets, how they get along and their last talk (`GET /api/pets`).
- **Vida propia:** the `life` scene lets the board's pet live on its own without AI: it sleeps at night, gets hungry, reacts to the weather and mentions its friend according to how they get along. Conversations still show up on it.
- **MQTT:** Mosquitto listens on `core.local:1883`, user and password only (`MQTT_USER`, `MQTT_PASSWORD` in `.env.local`). Nothing publishes yet; it is ready for the boards' firmware.

## Troubleshooting

| Problem | What to check |
|---|---|
| Panel shows **Desconectado** | The board's IP may have changed (it comes from DHCP). Read it on the screen, update its IP in `ESP32_DEVICES` and restart `npm run dev`. Reserving the IP in your router avoids this. |
| Port busy | Close the REPL or any other serial monitor. |
| White screen but the API answers | Check VCC/GND and the SPI wires by GPIO label, then run `mpremote connect "$PORT" run demo_pantalla.py`. |
| Board stops answering after a while | Update `main.py`: it turns off the ESP32's Wi-Fi power saving, which made requests time out. |
| Guest network | Some guest networks isolate devices. Use a network where the computer can reach the board. |

## Security

The board's API is plain HTTP on your LAN, protected by the token. Keep the panel on localhost, don't forward ports on your router, and never commit `.env.local` or `wifi_secrets.py` (both are ignored by Git).
