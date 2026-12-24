import {TIKey} from "../../classes/key-mapper";

/** One thing a button can do: hold TI keys down, or trigger an app function. */
export interface Binding { id: string; label: string; keys?: TIKey[]; app?: 'menu' | 'keyboard' | 'fast'; }

const k = TIKey as any;
const fctn = (n: string, digit: string): Binding => ({id: 'F' + digit, label: `${n} (FCTN ${digit === 'Equal' ? '=' : digit})`,
    keys: [TIKey.Fctn, k[digit === 'Equal' ? 'Equal' : 'Digit' + digit]]});

export const BINDINGS: Binding[] = [
    {id: 'none', label: 'Nothing'},
    {id: 'fire', label: 'Fire', keys: [TIKey.J1Fire]},
    {id: 'fire2', label: 'Fire (joystick 2)', keys: [TIKey.J2Fire]},
    {id: 'enter', label: 'ENTER', keys: [TIKey.Enter]},
    {id: 'space', label: 'SPACE', keys: [TIKey.Space]},
    {id: 'menu', label: 'Open menu', app: 'menu'},
    {id: 'keyboard', label: 'Show keyboard', app: 'keyboard'},
    {id: 'fast', label: 'Fast forward (hold)', app: 'fast'},
    fctn('REDO', '8'), fctn('BACK', '9'), fctn("PROC'D", '6'), fctn('BEGIN', '5'), fctn('AID', '7'),
    fctn('CLEAR', '4'), fctn('ERASE', '3'), fctn('INS', '2'), fctn('DEL', '1'), fctn('QUIT', 'Equal'),
    {id: 'shift', label: 'SHIFT', keys: [TIKey.Shift]},
    {id: 'ctrl', label: 'CTRL', keys: [TIKey.Ctrl]},
    {id: 'fctn', label: 'FCTN', keys: [TIKey.Fctn]},
    ...'0123456789'.split('').map((c) => ({id: c, label: c, keys: [k['Digit' + c]]})),
    ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c) => ({id: c, label: c, keys: [k['Key' + c]]})),
    {id: 'equal', label: '=', keys: [TIKey.Equal]}, {id: 'period', label: '.', keys: [TIKey.Period]},
    {id: 'comma', label: ',', keys: [TIKey.Comma]}, {id: 'semicolon', label: ';', keys: [TIKey.Semicolon]},
    {id: 'slash', label: '/', keys: [TIKey.Slash]}
];

/** What a stick or the D-pad does; keys are in the order up, down, left, right. */
export const DIRECTIONS: {id: string; label: string; keys: TIKey[][]}[] = [
    {id: 'joy1', label: 'Joystick 1', keys: [[TIKey.J1Up], [TIKey.J1Down], [TIKey.J1Left], [TIKey.J1Right]]},
    {id: 'joy2', label: 'Joystick 2', keys: [[TIKey.J2Up], [TIKey.J2Down], [TIKey.J2Left], [TIKey.J2Right]]},
    {id: 'esdx', label: 'E S D X keys', keys: [[TIKey.KeyE], [TIKey.KeyX], [TIKey.KeyS], [TIKey.KeyD]]},
    {id: 'arrows', label: 'Arrows (FCTN E S D X)', keys: [[TIKey.Fctn, TIKey.KeyE], [TIKey.Fctn, TIKey.KeyX], [TIKey.Fctn, TIKey.KeyS], [TIKey.Fctn, TIKey.KeyD]]},
    {id: 'none', label: 'Nothing', keys: [[], [], [], []]}
];

export const BUTTONS: {id: string; label: string}[] = [
    {id: 'DPAD', label: 'D-pad'}, {id: 'LSTICK', label: 'Left stick'}, {id: 'RSTICK', label: 'Right stick'},
    {id: 'A', label: 'A'}, {id: 'B', label: 'B'}, {id: 'X', label: 'X'}, {id: 'Y', label: 'Y'},
    {id: 'L1', label: 'L1'}, {id: 'R1', label: 'R1'}, {id: 'L2', label: 'L2'}, {id: 'R2', label: 'R2'},
    {id: 'L3', label: 'L3 (stick click)'}, {id: 'R3', label: 'R3 (stick click)'},
    {id: 'SELECT', label: 'Select'}, {id: 'START', label: 'Start'}
];

export const DEFAULTS: {[button: string]: string} = {
    DPAD: 'joy1', LSTICK: 'joy1', RSTICK: 'esdx',
    A: 'fire', B: 'fire', X: 'enter', Y: 'space',
    L1: '1', R1: '2', L2: 'F9', R2: 'F8', L3: 'P', R3: 'fast',
    SELECT: 'keyboard', START: 'menu'
};

export interface Cap { main: string; shift?: string; fctn?: string; key?: TIKey; mod?: 'shift' | 'ctrl' | 'fctn' | 'alpha'; w: number; }
const cap = (main: string, name: string, shift = '', fn = '', w = 1): Cap => ({main, shift, fctn: fn, key: k[name], w});
const letters = (s: string, fn: {[c: string]: string}) => s.split('').map((c) => cap(c, 'Key' + c, '', fn[c] || ''));

export const KEYBOARD: Cap[][] = [
    [...'1234567890'.split('').map((d, i) => cap(d, 'Digit' + d, '!@#$%^&*()'[i],
        ['DEL', 'INS', 'ERASE', 'CLEAR', 'BEGIN', "PROC'D", 'AID', 'REDO', 'BACK', ''][i])), cap('=', 'Equal', '+', 'QUIT')],
    [...letters('QWERTYUIOP', {W: '~', E: '↑', R: '[', T: ']', U: '_', I: '?', O: "'", P: '"'}), cap('/', 'Slash', '-')],
    [...letters('ASDFGHJKL', {A: '|', S: '←', D: '→', F: '{', G: '}'}), cap(';', 'Semicolon', ':'), cap('ENTER', 'Enter')],
    [{main: 'SHIFT', mod: 'shift', w: 1.5}, ...letters('ZXCVBNM', {Z: '\\', X: '↓', C: '`'}), cap(',', 'Comma', '<'), cap('.', 'Period', '>'), {main: 'SHIFT', mod: 'shift', w: .5}],
    [{main: 'ALPHA LOCK', mod: 'alpha', w: 1.5}, {main: 'CTRL', mod: 'ctrl', w: 1.5}, cap('SPACE', 'Space', '', '', 5.5), {main: 'FCTN', mod: 'fctn', w: 2.5}]
];
KEYBOARD[3] = KEYBOARD[3].slice(0, -1);
