// Constants shared by the server and the browser.

export const CODE_LENGTH = 6;

// Each player's half is drawn at a fixed internal resolution so strokes and
// fills replay identically on both screens. The finished card is 2*HALF_W × HALF_H.
export const HALF_W = 600;
export const HALF_H = 1200;

export const DURATIONS = [25, 45, 60, 90, 120]; // seconds per round; longer ones suit practice packs
export const MODES = ['blind', 'live']; // blind: can't see partner; live: see partner in real time
export const COUNTDOWN_MS = 3000;

export const REACTIONS = ['😂', '😍', '😮', '👏', '🔥', '🙈'];

export const PALETTE = [
  '#1b1c24', '#e0452b', '#f08a24', '#f5c518', '#2e9e5b',
  '#4db6e8', '#2b4bb8', '#8a4fd8', '#f27bb0', '#8b5a2b',
];
export const BRUSH_SIZES = [6, 14, 32];
export const ERASER = '#ffffff';
