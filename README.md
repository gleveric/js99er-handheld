# JS99'er Handheld

A TI-99/4A emulator for Android handhelds with built-in controls. It wraps [JS99'er](https://github.com/Rasmus-M/js99er-angular) by Rasmus Moustgaard in an Android app and adds controller support, a menu you can use without touching the screen, a multi-touch TI keyboard and a ROM folder browser.

It was made for the Retroid Pocket 5 (Android 13) and should run on other Android 10+ devices.

![A game running](docs/game.png)

## Install

1. Download `js99er-handheld.apk` from [Releases](../../releases/latest) on the device and open it. Android will ask you to allow installs from your browser.
2. Put your TI-99/4A files in a folder on the device.
3. Start the app and choose that folder.

The app doesn't include the console's ROMs, which belong to Texas Instruments. Your folder needs either:

- `994aROM.bin` (8 KB) and `994aGROM.bin` (24 KB), plus `spchrom.bin` (32 KB) if you want speech
- `ti99_4a.zip` from a MAME set

Cartridges (`.rpk`, `.zip`, `.bin`) and disk images (`.dsk`) can be in the same folder or in folders inside it. Cartridges split into `C`, `D` and `G` files show up as one entry. TI Extended BASIC is a cartridge, so add it if you want it.

## Controls

| Control | Default |
| --- | --- |
| D-pad, left stick | Joystick 1 |
| Right stick | E S D X keys |
| A, B | Fire |
| X / Y | ENTER / SPACE |
| L1 / R1 | 1 / 2 (to pick from the TI's menu) |
| L2 / R2 | BACK / REDO |
| L3 / R3 | P / fast forward while held |
| Select | Show or hide the TI keyboard |
| Start | Menu |

Every control can be changed under **Menu > Controller buttons**. You can also tap a character on the TI's screen to type it.

![The TI keyboard](docs/keyboard.png)

## Good to know

- Files written to a disk image stay in memory until you use **Save state**. There is one save slot.
- To export a disk image or tape, open **Disk, tape and advanced options**. Files go to `Download/JS99er`.
- Some games need **Settings > Graphics chip** set to F18A or V9938.
- The app has no internet permission, so JS99'er's Google Drive and TIPI features don't work. The p-code card and the TI and Myarc disk controllers don't work either, because their ROMs were removed.

## Build

On Debian or Ubuntu with Node 20 or later:

```
sudo apt install git aapt apksigner zipalign dalvik-exchange libandroid-23-java openjdk-8-jdk-headless
./build.sh
```

The script downloads a fixed version of JS99'er, removes the ROMs with `scripts/prepare.mjs`, applies `patches/handheld.patch`, adds the files in `overlay/` and packages the app in `android/`. It creates a signing key the first time. Keep that key, because Android only installs an update that has the same signature.

## License

MIT. See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md).
