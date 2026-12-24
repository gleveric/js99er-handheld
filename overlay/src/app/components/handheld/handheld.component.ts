import {Component, computed, ElementRef, EventEmitter, Input, NgZone, OnDestroy, OnInit, Output, signal} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {firstValueFrom} from 'rxjs';
import {Console} from '../../emulator/interfaces/console';
import {TIKey} from '../../classes/key-mapper';
import {VDPType} from '../../classes/settings';
import {CommandDispatcherService} from '../../services/command-dispatcher.service';
import {ModuleService} from '../../services/module.service';
import {DiskService} from '../../services/disk.service';
import {SettingsService} from '../../services/settings.service';
import {AudioService} from '../../services/audio.service';
import {RomFile, SystemRoms} from './system-roms';
import {BINDINGS, BUTTONS, Cap, DEFAULTS, DIRECTIONS, KEYBOARD} from './bindings';

interface Item { label: string; note?: string; run?: () => void; change?: (step: number) => void; }
interface Page { title: string; items: () => Item[]; index: number; text?: string; }
type Mod = 'shift' | 'ctrl' | 'fctn';

/** Android functions, injected by MainActivity. Absent in an ordinary browser. */
interface Host { pickFolder(): void; saveFile(name: string, base64: string): void; exit(): void; }

/** Handheld user interface: controller mapping, pause menu and touch keyboard. */
@Component({
    selector: 'handheld',
    templateUrl: './handheld.component.html',
    styleUrls: ['./handheld.component.css'],
    standalone: false
})
export class HandheldComponent implements OnInit, OnDestroy {

    static readonly STORAGE_KEY = 'handheld.bindings';
    static readonly DIRECTION_NAMES = ['UP', 'DOWN', 'LEFT', 'RIGHT'];

    @Input() console: Console;
    @Input() advanced = false;
    @Output() advancedChange = new EventEmitter<boolean>();
    @Output() keyboardChange = new EventEmitter<boolean>();

    pages = signal<Page[]>([]);
    page = computed(() => this.pages()[this.pages().length - 1]);
    items = computed(() => { this.refresh(); return this.page() ? this.page().items() : []; });
    index = signal(0);
    keyboardVisible = signal(false);
    alphaLock = signal(true);
    latched = signal<Mod[]>([]);
    down = signal<Cap[]>([]);
    toast = signal('');
    rows = KEYBOARD;

    private refresh = signal(0);
    private bindings: {[button: string]: string};
    private held = new Map<string, {keys: TIKey[], time: number}>();
    private counts = new Map<TIKey, number>();
    private pointers = new Map<number, Cap>();
    private roms: RomFile[] = [];
    private toastTimer: number;
    private repeatTimer: number;
    private paused = false;
    private wasRunning = false;

    constructor(
        private element: ElementRef,
        private zone: NgZone,
        private http: HttpClient,
        private commands: CommandDispatcherService,
        private modules: ModuleService,
        private disks: DiskService,
        private settings: SettingsService,
        private audio: AudioService
    ) {}

    private get host(): Host | undefined { return (window as any).AndroidHost; }

    ngOnInit() {
        let saved = {};
        try { saved = JSON.parse(localStorage.getItem(HandheldComponent.STORAGE_KEY) || '{}'); } catch (e) { /* use defaults */ }
        this.bindings = {...DEFAULTS, ...saved};
        const w = window as any;
        w.handheldInput = (button: string, down: boolean) => this.onButton(button, down);
        w.handheldReleaseAll = () => this.releaseAll();
        w.handheldRomsChanged = () => this.zone.run(() => this.openLibrary(true));
        w.handheldToast = (text: string) => this.zone.run(() => this.showToast(text));
        w.handheldSuspend = (suspend: boolean) => this.suspend(suspend);
        this.routeDownloads();
        if (!SystemRoms.ready) { this.openSetup(); }
    }

    /** First run: the console can't start until the person supplies its ROMs. */
    private openSetup(problem = '') {
        this.pages.set([]);
        this.push('Set up JS99\'er', () => [
            {label: 'Choose your ROM folder', run: () => this.host ? this.host.pickFolder() : this.pickFiles()},
            ...(this.host ? [{label: 'Exit', run: () => this.host!.exit()}] : [])
        ]);
        this.page().text = problem || 'Pick the folder that holds your TI-99/4A files. It needs the console ROMs: ' +
            '994aROM.bin and 994aGROM.bin, or ti99_4a.zip from a MAME set. Add spchrom.bin for speech. ' +
            'Your cartridges (.rpk, .zip, .bin) and disks (.dsk) can be in the same folder or in folders inside it.';
    }

    private async installSystemRoms(files: RomFile[], fetcher: (file: RomFile) => Promise<Blob>) {
        let ready = false;
        try { ready = await SystemRoms.install(files, fetcher); } catch (e) { console.log(e); }
        if (ready) {
            window.location.reload();
        } else {
            this.zone.run(() => this.openSetup(`Found ${files.length} files, but not the console ROMs. ` +
                'The app needs 994aROM.bin (8 KB) and 994aGROM.bin (24 KB), or ti99_4a.zip from a MAME set.'));
        }
    }

    private async fetchRom(file: RomFile): Promise<Blob> {
        const response = await fetch('_host/rom?id=' + encodeURIComponent(file.id));
        if (!response.ok) { throw new Error('the file could not be read'); }
        return response.blob();
    }

    ngOnDestroy() { this.releaseAll(); }

    // --- Controller ---

    private onButton(button: string, down: boolean) {
        this.audio.resumeSound();
        if (this.page() || this.advanced) {
            this.zone.run(() => this.onMenuButton(button, down));
            if (down) { return; }
        }
        if (button === 'BACK') {
            if (down) { this.zone.run(() => this.openMenu()); }
            return;
        }
        // Directions arrive as e.g. DPAD_UP
        const [group, direction] = button.split('_');
        if (direction) {
            const map = DIRECTIONS.find((d) => d.id === this.bindings[group]);
            this.hold(button, down && map ? map.keys[HandheldComponent.DIRECTION_NAMES.indexOf(direction)] : null);
            return;
        }
        const binding = BINDINGS.find((b) => b.id === this.bindings[button]);
        if (binding?.app === 'menu') {
            if (down) { this.zone.run(() => this.openMenu()); }
        } else if (binding?.app === 'keyboard') {
            if (down) { this.zone.run(() => this.toggleKeyboard()); }
        } else if (binding?.app === 'fast') {
            if (!this.paused) { down ? this.commands.fast() : this.commands.start(); }
        } else {
            this.hold(button, down && binding?.keys ? binding.keys : null);
        }
    }

    /** Holds TI keys for a source, or releases them when keys is null. Several sources may share a key. */
    private hold(source: string, keys: TIKey[] | null) {
        const current = this.held.get(source);
        if (keys && !current) {
            this.held.set(source, {keys, time: performance.now()});
            keys.forEach((key) => {
                const count = (this.counts.get(key) || 0) + 1;
                this.counts.set(key, count);
                this.console?.getKeyboard().setKey(key, true);
            });
        } else if (!keys && current) {
            this.held.delete(source);
            // The TI scans and debounces its keyboard, so a very quick tap has to last a little longer
            const joystick = current.keys.every((key) => key.col >= 6);
            const remaining = (joystick ? 34 : 70) - (performance.now() - current.time);
            const release = () => current.keys.forEach((key) => {
                const count = Math.max(0, (this.counts.get(key) || 0) - 1);
                this.counts.set(key, count);
                if (!count) { this.console?.getKeyboard().setKey(key, false); }
            });
            remaining > 0 ? window.setTimeout(release, remaining) : release();
        }
    }

    private releaseAll() {
        Array.from(this.held.keys()).forEach((source) => this.hold(source, null));
        this.pointers.clear();
        this.down.set([]);
        this.latched.set([]);
        window.clearInterval(this.repeatTimer);
    }

    // --- Menu ---

    private onMenuButton(button: string, down: boolean) {
        const direction = button.split('_')[1];
        window.clearInterval(this.repeatTimer);
        if (!down) { return; }
        if (this.advanced) {
            if (button === 'B' || button === 'BACK' || button === 'START') { this.closeAdvanced(); }
            return;
        }
        if (direction) {
            const step = () => this.zone.run(() => this.navigate(direction));
            step();
            this.repeatTimer = window.setTimeout(() => {
                this.repeatTimer = window.setInterval(step, 90);
            }, 400);
        } else if (button === 'A') {
            this.activate(this.index());
        } else if (button === 'B' || button === 'BACK') {
            this.back();
        } else if (button === 'START') {
            this.closeMenu();
        } else if (button === 'L1' || button === 'R1') {
            this.move(button === 'L1' ? -8 : 8, false);
        }
    }

    private navigate(direction: string) {
        if (direction === 'UP' || direction === 'DOWN') {
            this.move(direction === 'UP' ? -1 : 1, true);
        } else {
            this.change(this.items()[this.index()], direction === 'LEFT' ? -1 : 1);
        }
    }

    private move(step: number, wrap: boolean) {
        const count = this.items().length;
        if (!count) { return; }
        const target = this.index() + step;
        this.index.set(wrap ? (target + count) % count : Math.min(count - 1, Math.max(0, target)));
        this.scrollToIndex();
    }

    private scrollToIndex() {
        window.setTimeout(() => this.element.nativeElement.querySelector('.item.current')?.scrollIntoView({block: 'nearest'}));
    }

    activate(i: number) {
        this.index.set(i);
        const item = this.items()[i];
        if (item?.run) { item.run(); } else { this.change(item, 1); }
    }

    private change(item: Item | undefined, step: number) {
        if (item?.change) {
            item.change(step);
            this.refresh.update((n) => n + 1);
        }
    }

    private push(title: string, items: () => Item[], index = 0) {
        if (this.page()) { this.page().index = this.index(); }
        this.pages.update((pages) => [...pages, {title, items, index}]);
        this.index.set(index);
        this.scrollToIndex();
    }

    back() {
        if (this.pages().length <= 1) {
            if (!SystemRoms.ready) { return; }
            this.closeMenu();
        } else {
            this.pages.update((pages) => pages.slice(0, -1));
            this.index.set(this.page().index);
            this.scrollToIndex();
        }
    }

    openMenu() {
        if (this.page()) { return; }
        this.releaseAll();
        this.pause();
        this.push('Paused', () => [
            {label: 'Resume', run: () => this.closeMenu()},
            {label: 'My cartridges and disks', run: () => this.openLibrary(false)},
            {label: 'Built-in software', run: () => this.openBuiltIn()},
            {label: this.keyboardVisible() ? 'Hide TI keyboard' : 'Show TI keyboard', run: () => { this.closeMenu(); this.toggleKeyboard(); }},
            {label: 'Save state', run: () => { this.closeMenu(); this.commands.saveState(); this.showToast('State saved'); }},
            {label: 'Load state', run: () => { this.closeMenu(); this.commands.restoreState(); this.showToast('State loaded'); }},
            {label: 'Reset the TI', run: () => { this.closeMenu(); this.commands.reset(); }},
            {label: 'Controller buttons', run: () => this.openButtons()},
            {label: 'Settings', run: () => this.openSettings()},
            {label: 'Disk, tape and advanced options', run: () => this.openAdvanced()},
            ...(this.host ? [{label: 'Exit', run: () => this.host!.exit()}] : [])
        ]);
    }

    closeMenu() {
        if (!SystemRoms.ready) { return; }
        this.pages.set([]);
        this.resume();
    }

    private pause() {
        if (!this.paused) { this.paused = true; this.commands.stop(); }
    }

    private resume() {
        if (this.paused) { this.paused = false; this.commands.start(); }
    }

    /** Stops the TI while the app is in the background. */
    private suspend(suspend: boolean) {
        if (suspend) {
            this.wasRunning = !this.paused && !!(this.console as any)?.isRunning();
            this.releaseAll();
            if (this.wasRunning) { this.commands.stop(); }
        } else if (this.wasRunning) {
            this.wasRunning = false;
            this.commands.start();
        }
    }

    private openAdvanced() {
        this.closeMenu();
        this.commands.stopKeyboard();
        this.advanced = true;
        this.advancedChange.emit(true);
    }

    closeAdvanced() {
        this.commands.startKeyboard();
        this.advanced = false;
        this.advancedChange.emit(false);
    }

    private cycle(values: string[], current: string, step: number) {
        return values[(values.indexOf(current) + step + values.length) % values.length];
    }

    private openButtons() {
        this.push('Controller buttons', () => [
            ...BUTTONS.map((button) => {
                const directional = button.id in {DPAD: 1, LSTICK: 1, RSTICK: 1};
                const options: {id: string, label: string}[] = directional ? DIRECTIONS : BINDINGS;
                const set = (id: string) => {
                    this.bindings[button.id] = id;
                    localStorage.setItem(HandheldComponent.STORAGE_KEY, JSON.stringify(this.bindings));
                    this.refresh.update((n) => n + 1);
                };
                const current = this.bindings[button.id];
                return {
                    label: button.label,
                    note: options.find((o) => o.id === current)?.label,
                    change: (step: number) => set(this.cycle(options.map((o) => o.id), current, step)),
                    run: () => this.push(button.label, () => options.map((o) => ({
                        label: o.label, note: o.id === this.bindings[button.id] ? 'Current' : '', run: () => { set(o.id); this.back(); }
                    })), Math.max(0, options.findIndex((o) => o.id === current)))
                };
            }),
            {label: 'Restore defaults', run: () => {
                this.bindings = {...DEFAULTS};
                localStorage.removeItem(HandheldComponent.STORAGE_KEY);
                this.refresh.update((n) => n + 1);
                this.showToast('Default buttons restored');
            }}
        ]);
    }

    private openSettings() {
        const s = this.settings;
        const onOff = (value: boolean) => value ? 'On' : 'Off';
        // These settings reset the console, which also starts it, so stop it again while the menu is open
        const quietly = (action: () => void) => { action(); this.commands.stop(); };
        const vdps: VDPType[] = ['TMS9918A', 'F18A', 'V9938'];
        const rams = ['32K', 'SAMS1M', 'SAMS4M'];
        this.push('Settings', () => [
            {label: 'Sharp pixels', note: onOff(s.isPixelatedEnabled()), change: () => s.setPixelatedEnabled(!s.isPixelatedEnabled())},
            {label: 'Sound', note: onOff(s.isSoundEnabled()), change: () => s.setSoundEnabled(!s.isSoundEnabled())},
            {label: 'Speech synthesizer', note: onOff(s.isSpeechEnabled()), change: () => s.setSpeechEnabled(!s.isSpeechEnabled())},
            {label: 'Graphics chip (resets the TI)', note: s.getVDP(),
                change: (step) => quietly(() => s.setVDP(this.cycle(vdps, s.getVDP(), step) as VDPType))},
            {label: 'Memory (resets the TI)', note: s.getRAM(),
                change: (step) => quietly(() => s.setRAM(this.cycle(rams, s.getRAM(), step) as any))}
        ]);
    }

    // --- Software ---

    private async openBuiltIn() {
        const index: any = await firstValueFrom(this.http.get('assets/software/index.json'));
        const show = (title: string, entries: any[]) => this.push(title, () => entries
            .filter((e) => e.type === 'ITEM' || e.type === 'SUBMENU')
            .map((e) => ({
                label: e.name, note: e.items ? '›' : '',
                run: () => e.items ? show(e.name, e.items) : this.startBuiltIn(e)
            })));
        show('Built-in software', index.items);
    }

    private startBuiltIn(entry: {name: string, url?: string, diskUrl?: string}) {
        if (!entry.url) {
            this.closeMenu();
            this.commands.unloadSoftware();
            return;
        }
        this.modules.loadModuleFromURL(entry.url).subscribe({
            next: (software) => {
                this.closeMenu();
                this.commands.loadSoftware(software);
                if (entry.diskUrl) {
                    this.disks.fetchDiskFileFromURL(entry.diskUrl).subscribe((file) => this.commands.loadDisk(0, [file]));
                }
            },
            error: (error) => this.showToast(`Couldn't load ${entry.name}: ${error}`)
        });
    }

    async openLibrary(rescan: boolean) {
        if (!this.host) { this.pickFiles(); return; }
        if (rescan || !this.roms.length) {
            this.showToast('Reading your folder…');
            try {
                this.roms = await (await fetch('_host/roms.json')).json();
            } catch (e) {
                this.roms = [];
            }
            this.zone.run(() => this.toast.set(''));
            if (!SystemRoms.ready) { return this.installSystemRoms(this.roms, (file) => this.fetchRom(file)); }
            this.roms = this.roms.filter((file) => !SystemRoms.isSystemFile(file.name));
        }
        this.zone.run(() => {
            if (rescan && this.page()?.title === 'My cartridges and disks') { this.back(); }
            this.pause();
            const groups = this.groupRoms(this.roms); // Once, because a folder can hold thousands of files
            this.push('My cartridges and disks', () => [
                ...groups.map((group) => ({label: group.label, note: group.note, run: () => this.startRom(group)})),
                {label: this.roms.length ? 'Choose a different folder' : 'Choose your ROM folder', run: () => this.host!.pickFolder()},
                ...(this.roms.length ? [{label: 'Scan the folder again', run: () => this.openLibrary(true)}] : []),
                {label: 'Pick a single file', run: () => this.pickFiles()}
            ]);
        });
    }

    /** One entry per cartridge: older dumps are split into NAMEC.BIN, NAMED.BIN and NAMEG.BIN. */
    groupRoms(files: RomFile[]) {
        const groups = new Map<string, RomFile[]>();
        const base = (name: string) => name.replace(/[cdg]\.bin$/i, '').toLowerCase();
        const split = files.filter((f) => /[cdg]\.bin$/i.test(f.name));
        files.forEach((file) => {
            const directory = file.id.substring(0, file.id.lastIndexOf('/'));
            const isPart = split.includes(file) && split.some((other) => other !== file && base(other.name) === base(file.name) &&
                other.id.substring(0, other.id.lastIndexOf('/')) === directory);
            const key = directory + '/' + (isPart ? base(file.name) + '*' : file.name);
            groups.set(key, [...(groups.get(key) || []), file]);
        });
        return Array.from(groups.values()).map((parts) => {
            const name = parts[0].name;
            return {
                files: parts,
                label: parts.length > 1 ? name.replace(/[cdg]\.bin$/i, '') : name.replace(/\.[^.]+$/, ''),
                note: /\.dsk$/i.test(name) ? 'Disk' : 'Cartridge'
            };
        }).sort((a, b) => a.label.localeCompare(b.label, undefined, {sensitivity: 'base', numeric: true}));
    }

    private async startRom(group: {files: RomFile[], label: string, note: string}) {
        try {
            const files = await Promise.all(group.files.map(async (f) => {
                return new File([await this.fetchRom(f)], f.name);
            }));
            this.zone.run(() => this.loadFiles(files, group.label));
        } catch (e) {
            this.zone.run(() => this.showToast(`Couldn't load ${group.label}: ${(e as Error).message}`));
        }
    }

    private pickFiles() {
        this.element.nativeElement.querySelector('input[type=file]').click();
    }

    onFilesPicked(input: HTMLInputElement) {
        const files = Array.from(input.files || []);
        input.value = '';
        if (!files.length) { return; }
        if (!SystemRoms.ready) {
            this.installSystemRoms(files.map((f, i) => ({id: String(i), name: f.name})), (f) => Promise.resolve(files[+f.id]));
            return;
        }
        this.loadFiles(files, files[0].name);
    }

    private loadFiles(files: File[], label: string) {
        if (/\.dsk$/i.test(files[0].name)) {
            this.closeMenu();
            this.commands.loadDisk(0, files);
            this.showToast(`${label} is in DSK1`);
            return;
        }
        this.modules.loadModuleFromFiles(files as any).subscribe({
            next: (software) => {
                this.closeMenu();
                this.commands.loadSoftware(software);
                this.showToast(label);
            },
            error: (error) => this.showToast(`Couldn't load ${label}: ${error}`)
        });
    }

    // --- Touch keyboard ---

    toggleKeyboard() {
        this.releaseAll();
        this.keyboardVisible.update((visible) => !visible);
        this.keyboardChange.emit(this.keyboardVisible());
    }

    isActive(cap: Cap) {
        if (cap.mod === 'alpha') { return this.alphaLock(); }
        return this.down().includes(cap) || !!cap.mod && this.latched().includes(cap.mod);
    }

    private modKey(mod: Mod) {
        return {shift: TIKey.Shift, ctrl: TIKey.Ctrl, fctn: TIKey.Fctn}[mod];
    }

    onCapDown(event: PointerEvent, cap: Cap) {
        event.preventDefault();
        this.audio.resumeSound();
        const target = event.target as HTMLElement;
        if (target.hasPointerCapture?.(event.pointerId)) { target.releasePointerCapture(event.pointerId); }
        if (cap.mod === 'alpha') {
            this.alphaLock.set(this.console.getKeyboard().toggleAlphaLock());
            return;
        }
        this.pointers.set(event.pointerId, cap);
        this.down.update((caps) => [...caps, cap]);
        if (cap.mod) {
            const mod = cap.mod;
            if (this.latched().includes(mod)) {
                this.unlatch([mod]);
            } else {
                // Latches until the next key, and works as an ordinary held key too
                this.latched.update((mods) => [...mods, mod]);
                this.hold('mod-' + mod, [this.modKey(mod)]);
            }
        } else {
            this.hold('touch-' + event.pointerId, [cap.key!]);
        }
    }

    onPointerUp(event: PointerEvent) {
        const cap = this.pointers.get(event.pointerId);
        if (!cap) { return; }
        this.pointers.delete(event.pointerId);
        this.down.set(Array.from(this.pointers.values()));
        if (!cap.mod) {
            this.hold('touch-' + event.pointerId, null);
            const heldMods = Array.from(this.pointers.values()).map((c) => c.mod);
            this.unlatch(this.latched().filter((mod) => !heldMods.includes(mod)));
        }
    }

    private unlatch(mods: Mod[]) {
        if (!mods.length) { return; }
        this.latched.update((current) => current.filter((mod) => !mods.includes(mod)));
        // Outlast the minimum press of the key that it modified
        window.setTimeout(() => mods.filter((mod) => !this.latched().includes(mod)).forEach((mod) => this.hold('mod-' + mod, null)), 80);
    }

    // --- Misc ---

    private showToast(text: string) {
        this.toast.set(text);
        window.clearTimeout(this.toastTimer);
        this.toastTimer = window.setTimeout(() => this.toast.set(''), 3000);
    }

    /** A WebView can't download blob links, so hand disk images, tapes and screenshots to Android. */
    private routeDownloads() {
        if (!this.host) { return; }
        const save = (a: HTMLAnchorElement) => fetch(a.href).then((r) => r.blob()).then((blob) => {
            const reader = new FileReader();
            reader.onload = () => this.host!.saveFile(a.download, (reader.result as string).split(',')[1] || '');
            reader.readAsDataURL(blob);
        });
        const isDownload = (a: HTMLAnchorElement) => !!a.download && /^(blob|data):/.test(a.href);
        const prototype = HTMLAnchorElement.prototype as any;
        const click = prototype.click;
        prototype.click = function() { isDownload(this) ? save(this) : click.call(this); };
        prototype.dispatchEvent = function(event: Event) {
            if (event.type === 'click' && isDownload(this)) { save(this); return true; }
            return EventTarget.prototype.dispatchEvent.call(this, event);
        };
    }
}
