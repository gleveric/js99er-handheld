import {BlobReader, Uint8ArrayWriter, ZipReader} from '@zip.js/zip.js';
import {System} from '../../emulator/devices/system';

export interface RomFile { id: string; name: string; }
type Fetcher = (file: RomFile) => Promise<Blob>;

const SYSTEM_FILE = /^(994a_?g?rom.*\.bin|spchrom\.bin|ti99_4a\.zip|u61[01]\.bin|u50[012]\.bin|cd232[56]a.*)$/i;
const SIZES = {rom: 0x2000, grom: 0x6000, speech: 0x8000};
type Part = keyof typeof SIZES;

/**
 * The TI-99/4A's own ROMs belong to Texas Instruments, so this app ships without them.
 * They are read from the person's ROM folder once and then kept in local storage.
 * Accepted: 994aROM.bin + 994aGROM.bin (+ spchrom.bin for speech), or MAME's ti99_4a.zip.
 */
export class SystemRoms {

    private static key(part: Part) { return 'handheld.system.' + part; }

    static get ready() { return System.ROM.length > 0 && System.GROM.length > 0; }

    static isSystemFile(name: string) { return SYSTEM_FILE.test(name); }

    /** Fills the emulator's ROM tables from local storage. Runs before the console is created. */
    static load() {
        const tables: {[part in Part]: number[]} = {rom: System.ROM, grom: System.GROM, speech: System.SPEECH_ROM};
        (Object.keys(tables) as Part[]).forEach((part) => {
            const stored = localStorage.getItem(this.key(part));
            if (tables[part].length || !stored) { return; }
            const text = atob(stored);
            // Fill in place, because other classes hold a reference to these arrays
            for (let i = 0; i < text.length; i++) { tables[part].push(text.charCodeAt(i)); }
        });
        if (this.ready && !System.SPEECH_ROM.length) {
            for (let i = 0; i < SIZES.speech; i++) { System.SPEECH_ROM.push(0); }
        }
    }

    /** Looks for system ROMs among the files. Returns true if the console can now start. */
    static async install(files: RomFile[], fetcher: Fetcher): Promise<boolean> {
        const data = new Map<string, Uint8Array>();
        for (const file of files.filter((f) => this.isSystemFile(f.name))) {
            const blob = await fetcher(file);
            if (/\.zip$/i.test(file.name)) {
                for (const entry of await new ZipReader(new BlobReader(blob)).getEntries()) {
                    if (!entry.directory && entry.getData) {
                        data.set(entry.filename.split('/').pop()!.toLowerCase(), await entry.getData(new Uint8ArrayWriter()));
                    }
                }
            } else {
                data.set(file.name.toLowerCase(), new Uint8Array(await blob.arrayBuffer()));
            }
        }
        const find = (pattern: RegExp) => data.get(Array.from(data.keys()).find((name) => pattern.test(name)) || '');
        const rom = find(/^994a_?rom.*\.bin$/) || this.interleave(data.get('u610.bin'), data.get('u611.bin'));
        const grom = find(/^994a_?grom.*\.bin$/) || this.gromChips(['u500.bin', 'u501.bin', 'u502.bin'].map((n) => data.get(n)));
        const speechChips = [find(/^cd2325a/), find(/^cd2326a/)];
        const speech = data.get('spchrom.bin') || (speechChips[0] && speechChips[1] && this.join(speechChips as Uint8Array[], 0x4000));
        // The console ROM starts with its reset vector and every GROM header with AA
        if (!rom || rom.length < SIZES.rom || rom[0] !== 0x83 || rom[1] !== 0xE0 || !grom || grom.length < 0x5800 || grom[0] !== 0xAA) {
            return false;
        }
        this.store('rom', rom);
        this.store('grom', grom);
        if (speech && speech.length >= SIZES.speech) { this.store('speech', speech); }
        return true;
    }

    private static store(part: Part, bytes: Uint8Array) {
        let text = '';
        bytes.subarray(0, SIZES[part]).forEach((b) => text += String.fromCharCode(b));
        localStorage.setItem(this.key(part), btoa(text));
    }

    private static interleave(high?: Uint8Array, low?: Uint8Array) {
        if (!high || !low) { return undefined; }
        return Uint8Array.from({length: SIZES.rom}, (_, i) => (i & 1 ? low : high)[i >> 1]);
    }

    private static gromChips(chips: (Uint8Array | undefined)[]) {
        return chips.every((c) => c) ? this.join(chips as Uint8Array[], 0x2000) : undefined;
    }

    private static join(chips: Uint8Array[], spacing: number) {
        const result = new Uint8Array(chips.length * spacing);
        chips.forEach((chip, i) => result.set(chip.subarray(0, spacing), i * spacing));
        return result;
    }
}
