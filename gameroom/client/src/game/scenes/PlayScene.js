import goRenderer from '../renderers/go.js';
import morrisRenderer from '../renderers/morris.js';
import foxgeeseRenderer from '../renderers/foxgeese.js';
import piratesbulgarsRenderer from '../renderers/piratesbulgars.js';
import hexRenderer from '../renderers/hex.js';
import checkersRenderer from '../renderers/checkers.js';
import chessRenderer from '../renderers/chess.js';
import cchkRenderer, { CCHK_PALETTE } from '../renderers/cchk.js';
import NetScene from './NetScene.js';

// ─── Renderer registry ────────────────────────────────────────────────────────
const RENDERERS = {
  go:              goRenderer,
  morris:          morrisRenderer,
  foxgeese:        foxgeeseRenderer,
  piratesbulgars:  piratesbulgarsRenderer,
  hex:             hexRenderer,
  checkers:        checkersRenderer,
  chess:           chessRenderer,
  cchk:            cchkRenderer,
};

// ─── UI palette ───────────────────────────────────────────────────────────────
const BG_COLOR       = 0x2d1a0e;
const BTN_UNDO_BG    = '#d4a017';
const BTN_UNDO_HOV   = '#f0c030';
const BTN_PASS_BG    = '#555555';
const BTN_PASS_HOV   = '#777777';
const BTN_MENU_BG    = '#333333';
const BTN_MENU_HOV   = '#555555';
const BTN_RESTART_BG = '#2a5c2a';
const BTN_RESTART_HOV= '#3a8c3a';

const FONT = { fontFamily: 'monospace' };

const BOARD_SIZE = 9; // used only for layout geometry

// ─── Chess preset menu helpers ────────────────────────────────────────────────

const _BACK_RANK = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];

function _standardMiniPieces() {
  const pieces = [];
  for (let col = 0; col < 8; col++) {
    pieces.push({ type: _BACK_RANK[col], row: 0, col, color: 'black' });
    pieces.push({ type: 'P', row: 1, col, color: 'black' });
    pieces.push({ type: 'P', row: 6, col, color: 'white' });
    pieces.push({ type: _BACK_RANK[col], row: 7, col, color: 'white' });
  }
  return pieces;
}

function _redrawMiniBoard(gfx, bx, by, thumbSize, cellSz) {
  gfx.fillStyle(0x5a3a1a, 1);
  gfx.fillRect(bx - 2, by - 2, thumbSize + 4, thumbSize + 4);
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const isDark = (r + c) % 2 === 1;
      gfx.fillStyle(isDark ? 0xb58863 : 0xf0d9b5, 1);
      gfx.fillRect(bx + c * cellSz, by + r * cellSz, cellSz, cellSz);
    }
  }
}

export default class PlayScene extends NetScene {
  constructor() {
    super({ key: 'PlayScene' });
    this._prevTick            = -1;
    this._prevGameOver        = false;
    this._scoreOverlay        = null;
    this._gameOverlay         = null;
    this._activeRenderer      = null;
    this._activeGameType      = null;
    this._celebrationTimer    = null;
    this._celebrationParticles = [];
    this._pendingGoInfo       = null;
    this._chessPanelObjects   = [];
    this._chessFirstLoadInSession = false;  // Only show preset menu on very first load
    this._chessPresetChosenForSession = false;
    this._chessPresetOpenPending = false;
    this._chessPresetOpenTimer = null;
  }

  // ─── Lifecycle ──────────────────────────────────────────────────────────────

  create() {
    // Reset renderer state — Phaser destroys all game objects on scene restart
    // but module-level renderer refs would still point at the destroyed objects.
    if (this._activeRenderer) {
      this._activeRenderer.shutdown();
    }
    this._activeRenderer      = null;
    this._activeGameType      = null;
    this._prevTick            = -1;
    this._prevGameOver        = false;
    this._scoreOverlay        = null;
    this._gameOverlay         = null;
    this._celebrationTimer    = null;
    this._celebrationParticles = [];
    this._pendingGoInfo       = null;

    // Register shutdown so Phaser calls it when the scene stops.
    this.events.once('shutdown', this.shutdown, this);

    this._addBg();
    this._layout();
    this._buildUI();
    this._setupInput();
    this._setupNet();
    this._buildSidePanel();

    const st = this.game.net.latestState;
    if (st) this._renderState(st);
  }

  // ─── Background ─────────────────────────────────────────────────────────────

  _addBg() {
    const { width: W, height: H } = this.scale;
    this.add.rectangle(0, 0, W, H, BG_COLOR).setOrigin(0, 0);
  }

  // ─── Layout ─────────────────────────────────────────────────────────────────

  _layout() {
    const { width: W, height: H } = this.scale;

    const TOP_BAR    = Math.round(H * 0.12);
    const BOT_BAR    = Math.round(H * 0.14);
    const SIDE_PAD   = 20;

    const RIGHT_PANEL_W = Math.min(96, Math.max(76, Math.round(W * 0.2)));
    const availW = W - SIDE_PAD * 2 - RIGHT_PANEL_W - 8;
    const availH = H - TOP_BAR - BOT_BAR - SIDE_PAD * 2;

    const cellByW = Math.floor(availW / BOARD_SIZE);
    const cellByH = Math.floor(availH / BOARD_SIZE);
    this._cellSize = Math.min(cellByW, cellByH, 60);

    const boardPx = this._cellSize * (BOARD_SIZE - 1);

    this._boardX       = SIDE_PAD + Math.round((availW - boardPx) / 2);
    this._boardY       = TOP_BAR + SIDE_PAD + Math.round((availH - boardPx) / 2);
    this._boardCenterX = this._boardX + Math.round(boardPx / 2);

    this._sidePanelX    = W - SIDE_PAD - Math.round(RIGHT_PANEL_W / 2);
    this._sidePanelBtnW = RIGHT_PANEL_W - 8;

    this._topBarY  = Math.round(TOP_BAR / 2);
    this._botBarY  = H - Math.round(BOT_BAR / 2);

    this._W = W;
    this._H = H;
  }

  // ─── UI bar ─────────────────────────────────────────────────────────────────

  _buildUI() {
    const cx = this._boardCenterX;

    this._turnText = this.add.text(cx, this._topBarY, '', {
      ...FONT, fontSize: '24px', color: '#fff8e7', fontStyle: 'bold',
    }).setOrigin(0.5).setDepth(20);

    this._captureText = this.add.text(cx, this._topBarY + 28, '', {
      ...FONT, fontSize: '15px', color: '#aaaaaa',
    }).setOrigin(0.5).setDepth(20);

    this._roomText = this.add.text(8, 8, '', {
      ...FONT, fontSize: '13px', color: '#666677',
    }).setOrigin(0, 0).setDepth(20);

    this._playersText = this.add.text(8, 24, '', {
      ...FONT, fontSize: '12px', color: '#556666',
    }).setOrigin(0, 0).setDepth(20);

    const by = this._botBarY;
    const sp = Math.min(118, this._W * 0.22);

    this._chessNewGameBtn = this._btn(cx - sp * 3, by, 'New Game', BTN_RESTART_BG, BTN_RESTART_HOV, () => this._onChessNewGame());
    this._undoBtn = this._btn(cx - sp * 2, by, '↩ UNDO',  BTN_UNDO_BG,  BTN_UNDO_HOV,  () => this._onUndo());
    this._redoBtn = this._btn(cx - sp * 1, by, '↪ REDO',  BTN_PASS_BG,  BTN_PASS_HOV,  () => this._onRedo());
    this._passBtn = this._btn(cx,          by, 'PASS',     BTN_PASS_BG,  BTN_PASS_HOV,  () => this._onPass());
    this._hintBtn = this._btn(cx + sp * 1, by, '💡 HINT',  '#1a3a6a',    '#2a5a9a',     () => this._onHint());
    this._menuBtn = this._btn(cx + sp * 2, by, '⏸ PAUSE',  BTN_MENU_BG,  BTN_MENU_HOV,  () => this._onMenuAction());
    this._chessNewGameBtn.setDepth(20);
    this._chessNewGameBtn.setVisible(false);
    this._undoBtn.setDepth(20);
    this._redoBtn.setDepth(20);
    this._redoBtn.setAlpha(0.4);
    this._redoBtn.disableInteractive();
    this._passBtn.setDepth(20);
    this._hintBtn.setDepth(20);
    this._menuBtn.setDepth(20);

    this._hintStatusTxt = this.add.text(cx + sp * 0.5, by - 32, '', {
      ...FONT, fontSize: '12px', color: '#aaaacc',
    }).setOrigin(0.5).setDepth(20);

    this._scoreOverlay = null;
    this._gameOverlay  = null;
  }

  // ─── Side panel ─────────────────────────────────────────────────────────────

  _buildSidePanel() {
    // cchk gets a completely custom panel (6 colors, per-color computer toggles).
    // We always build both panels; show/hide in _renderState via _updatePanelVisibility.
    this._buildStandardSidePanel();
    this._buildChessPanel();
    this._buildCchkPanel();
  }

  _buildChessPanel() {
    this._chessPanelObjects = [];
    this._chessPresetOverlay = [];  // separate array for the preset menu
    const track = (obj) => { this._chessPanelObjects.push(obj); obj.setVisible(false); return obj; };
    const x = this._sidePanelX;
    // Keep the chess board-flip control clear of the shared YOUR SIDE buttons.
    // iPad font metrics make the text button slightly taller than desktop.
    const top = this._boardY - 18;

    this._chessFlipBtn = track(this.add.text(x, top, 'FLIP SIDE', {
      ...FONT, fontSize: '14px', color: '#ffffff', align: 'center',
      backgroundColor: '#1f3558', padding: { x: 12, y: 8 },
    }).setOrigin(0.5).setDepth(20).setInteractive({ useHandCursor: true }));
    this._chessFlipBtn.on('pointerover', () => this._chessFlipBtn.setBackgroundColor('#2d4f88'));
    this._chessFlipBtn.on('pointerout', () => this._chessFlipBtn.setBackgroundColor('#1f3558'));
    this._chessFlipBtn.on('pointerdown', () => {
      if (this._activeGameType !== 'chess' || !this._activeRenderer?.toggleFlipped) return;
      this._activeRenderer.toggleFlipped();
    });
  }

  // ─── Chess preset selection menu ────────────────────────────────────────────

  _showChessPresetMenu() {
    this._hideChessPresetMenu();
    this._chessPresetOpenPending = true;

    const { width: W, height: H } = this.scale;
    const cx = W / 2;
    const cy = H / 2;

    const PRESETS = [
      { id: 'standard', label: 'Standard',
        pieces: _standardMiniPieces() },
      { id: 'kqq_vs_k', label: 'K+2Q vs K',
        pieces: [
          { type: 'K', row: 6, col: 4, color: 'white' },
          { type: 'Q', row: 5, col: 3, color: 'white' },
          { type: 'Q', row: 5, col: 5, color: 'white' },
          { type: 'K', row: 1, col: 4, color: 'black' },
        ]},
      { id: 'krr_vs_k', label: 'K+2R vs K',
        pieces: [
          { type: 'K', row: 6, col: 4, color: 'white' },
          { type: 'R', row: 7, col: 0, color: 'white' },
          { type: 'R', row: 7, col: 7, color: 'white' },
          { type: 'K', row: 1, col: 4, color: 'black' },
        ]},
      { id: 'krq_vs_k', label: 'K+R+Q vs K',
        pieces: [
          { type: 'K', row: 6, col: 4, color: 'white' },
          { type: 'R', row: 7, col: 0, color: 'white' },
          { type: 'Q', row: 5, col: 3, color: 'white' },
          { type: 'K', row: 1, col: 4, color: 'black' },
        ]},
      { id: 'kq_vs_k', label: 'K+Q vs K',
        pieces: [
          { type: 'K', row: 6, col: 4, color: 'white' },
          { type: 'Q', row: 5, col: 3, color: 'white' },
          { type: 'K', row: 1, col: 4, color: 'black' },
        ]},
    ];

    const SYMBOLS = { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' };

    // Overlay background
    const overlayBg = this.add.rectangle(cx, cy, W, H, 0x000000, 0.7)
      .setDepth(30).setInteractive();
    this._chessPresetOverlay.push(overlayBg);

    // Board thumbnails — row 1: standard (larger), row 2: 4 endgame boards
    const smThumb = 80;   // endgame board size
    const lgThumb = 110;  // standard board size
    const smCell  = smThumb / 8;
    const lgCell  = lgThumb / 8;
    const gap = 16;

    const LIGHT_SQ = 0xf0d9b5;
    const DARK_SQ  = 0xb58863;

    // Row 1 — Standard (centered)
    const lgX = cx - lgThumb / 2;
    const lgY = cy - lgThumb - gap - 20;

    // Row 2 — 4 endgame boards
    const row2W = smThumb * 4 + gap * 3;
    const row2X = cx - row2W / 2;
    const row2Y = cy + 14;

    // Title — above the standard board
    const title = this.add.text(cx, lgY - 24, 'Choose Starting Position', {
      ...FONT, fontSize: '18px', color: '#ffd700', fontStyle: 'bold',
    }).setOrigin(0.5).setDepth(31);
    this._chessPresetOverlay.push(title);

    // Sub-label above the endgame row
    const subLabel = this.add.text(cx, row2Y - 16, 'Endgame Practice', {
      ...FONT, fontSize: '13px', color: '#999999',
    }).setOrigin(0.5).setDepth(31);
    this._chessPresetOverlay.push(subLabel);

    for (let i = 0; i < PRESETS.length; i++) {
      const preset = PRESETS[i];
      const isStandard = i === 0;
      const thumbSize = isStandard ? lgThumb : smThumb;
      const cellSz    = isStandard ? lgCell  : smCell;

      let bx, by;
      if (isStandard) {
        bx = lgX;
        by = lgY;
      } else {
        const ei = i - 1; // endgame index 0-3
        bx = row2X + ei * (smThumb + gap);
        by = row2Y;
      }

      // Board squares
      const gfx = this.add.graphics().setDepth(31);
      gfx.fillStyle(0x5a3a1a, 1);
      gfx.fillRect(bx - 2, by - 2, thumbSize + 4, thumbSize + 4);
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const isDark = (r + c) % 2 === 1;
          gfx.fillStyle(isDark ? DARK_SQ : LIGHT_SQ, 1);
          gfx.fillRect(bx + c * cellSz, by + r * cellSz, cellSz, cellSz);
        }
      }
      this._chessPresetOverlay.push(gfx);

      // Pieces
      const pieceFontSz = Math.max(8, Math.round(cellSz * 0.9));
      for (const p of preset.pieces) {
        const px = bx + p.col * cellSz + cellSz / 2;
        const py = by + p.row * cellSz + cellSz / 2;
        const glyph = SYMBOLS[p.type] ?? '?';
        const isWhite = p.color === 'white';
        const txt = this.add.text(px, py, glyph, {
          fontFamily: 'Arial, "Segoe UI Symbol", sans-serif',
          fontSize: `${pieceFontSz}px`,
          color: isWhite ? '#f8f8f8' : '#111111',
          stroke: isWhite ? '#2c2c2c' : '#cccccc',
          strokeThickness: 1,
        }).setOrigin(0.5, 0.5).setDepth(32);
        this._chessPresetOverlay.push(txt);
      }

      // Label
      const label = this.add.text(bx + thumbSize / 2, by + thumbSize + 8, preset.label, {
        ...FONT, fontSize: '11px', color: '#cccccc',
      }).setOrigin(0.5, 0).setDepth(31);
      this._chessPresetOverlay.push(label);

      // Invisible hit zone over the whole thumbnail + label area
      const hitZone = this.add.rectangle(
        bx + thumbSize / 2, by + thumbSize / 2,
        thumbSize + 4, thumbSize + 20, 0x000000, 0
      ).setDepth(33).setInteractive({ useHandCursor: true });
      hitZone.on('pointerover', () => gfx.lineStyle(2, 0xffd700, 1).strokeRect(bx - 3, by - 3, thumbSize + 6, thumbSize + 6));
      hitZone.on('pointerout',  () => { gfx.clear(); _redrawMiniBoard(gfx, bx, by, thumbSize, cellSz); });
      hitZone.on('pointerdown', () => {
        this._selectChessPreset(preset.id);
      });
      this._chessPresetOverlay.push(hitZone);

      // Store gfx reference for redraw on pointerout
      hitZone._miniGfx = gfx;
      hitZone._bx = bx;
      hitZone._by = by;
    }
  }

  _hideChessPresetMenu() {
    for (const obj of this._chessPresetOverlay ?? []) {
      if (obj && obj.destroy) obj.destroy();
    }
    this._chessPresetOverlay = [];
  }

  _selectChessPreset(presetId) {
    this._chessPresetChosenForSession = true;
    this._chessPresetOpenPending = false;
    if (this._chessPresetOpenTimer) {
      this._chessPresetOpenTimer.remove(false);
      this._chessPresetOpenTimer = null;
    }
    this._hideChessPresetMenu();
    this.game.net.send('restart', { preset: presetId });
  }

  _buildStandardSidePanel() {
    this._standardPanelObjects = [];
    const _track = (obj) => { this._standardPanelObjects.push(obj); return obj; };
    const x   = this._sidePanelX;
    const bw  = this._sidePanelBtnW;
    const bh  = 32;
    const gap = 6;

    const boardTop = this._boardY;
    const boardBot = this._boardY + (BOARD_SIZE - 1) * this._cellSize;
    // YOUR SIDE (label + 3 btns) + COMPUTER (label + 3 btns) + LEVEL (label + 3 btns)
    const totalH   = 16 + 3 * (bh + gap)    // YOUR SIDE section
                   + 14                       // gap before COMPUTER
                   + 16 + 3 * (bh + gap)     // COMPUTER section
                   + 14                       // gap before LEVEL
                   + 16 + 3 * (bh + gap);    // LEVEL section
    let   y        = Math.round((boardTop + boardBot) / 2 - totalH / 2);

    // ── YOUR SIDE ──
    _track(this.add.text(x, y, 'YOUR SIDE', { ...FONT, fontSize: '10px', color: '#666677' }).setOrigin(0.5).setDepth(20));
    y += 16;

    const sideOptions = [
      { id: 'black', label: '⚫ Black', fill: 0x1a1a1a, stroke: 0x555566, fg: '#dddddd' },
      { id: 'white', label: '⚪ White', fill: 0xcacaca, stroke: 0x888888, fg: '#111111' },
      { id: 'both',  label: '⚫⚪Both',  fill: 0x1e1e3a, stroke: 0x6633aa, fg: '#ccaaff' },
    ];

    this._sidePanelBgs    = {};
    this._sidePanelTxts   = {};
    this._sidePanelFg     = {};
    this._sidePanelStroke = {};
    this._sidePanelDefLabels = {};

    for (const opt of sideOptions) {
      const bg  = _track(this.add.rectangle(x, y, bw, bh, opt.fill)
        .setStrokeStyle(1, opt.stroke)
        .setInteractive({ useHandCursor: true })
        .setDepth(20));
      const lbl = _track(this.add.text(x, y, opt.label, {
        ...FONT, fontSize: '12px', color: opt.fg, fontStyle: 'bold',
      }).setOrigin(0.5).setDepth(20));
      bg.on('pointerover',  () => { if (!this._sidePanelSelected(opt.id)) bg.setStrokeStyle(2, 0xffd700); });
      bg.on('pointerout',   () => { if (!this._sidePanelSelected(opt.id)) bg.setStrokeStyle(1, opt.stroke); });
      bg.on('pointerdown',  () => this.game.net.send('select_side', { side: opt.id }));
      lbl.on('pointerdown', () => this.game.net.send('select_side', { side: opt.id }));
      this._sidePanelBgs[opt.id]    = bg;
      this._sidePanelTxts[opt.id]   = lbl;
      this._sidePanelFg[opt.id]     = opt.fg;
      this._sidePanelStroke[opt.id] = opt.stroke;
      this._sidePanelDefLabels[opt.id] = opt.label;
      y += bh + gap;
    }

    // ── COMPUTER ──
    y += 14;
    // Section header: small monitor icon + label drawn inline
    const hdrGfx = _track(this.add.graphics().setDepth(20));
    const hdrY = y + 5;
    // monitor body
    hdrGfx.fillStyle(0x666677);
    hdrGfx.fillRoundedRect(x - 26, hdrY - 5, 14, 10, 1);
    hdrGfx.fillTriangle(x - 20, hdrY + 5, x - 23, hdrY + 9, x - 17, hdrY + 9);
    hdrGfx.fillRect(x - 24, hdrY + 8, 8, 2);
    _track(this.add.text(x - 9, hdrY, 'COMPUTER', { ...FONT, fontSize: '10px', color: '#666677' }).setOrigin(0, 0.5).setDepth(20));
    y += 16;

    const computerOptions = [
      { id: 'off',   color: null,    label: 'Off',   fill: 0x2a2a3a, stroke: 0x555566, fg: '#999999' },
      { id: 'black', color: 'black', label: 'Black', fill: 0x1a1a1a, stroke: 0x555566, fg: '#dddddd' },
      { id: 'white', color: 'white', label: 'White', fill: 0xcacaca, stroke: 0x888888, fg: '#111111' },
    ];

    this._computerBgs       = {};
    this._computerTxts      = {};
    this._computerFg        = {};
    this._computerStroke    = {};
    this._computerDefLabels = {};

    for (const opt of computerOptions) {
      const bg  = _track(this.add.rectangle(x, y, bw, bh, opt.fill)
        .setStrokeStyle(1, opt.stroke)
        .setInteractive({ useHandCursor: true })
        .setDepth(20));

      // Draw a tiny monitor icon to the left of the label text.
      const iconGfx = _track(this.add.graphics().setDepth(21));
      const ix = x - bw / 2 + 8;  // left-aligned within button
      const iy = y;
      const iconColor = parseInt(opt.fg.replace('#', ''), 16);
      if (opt.id === 'off') {
        // Monitor with an X / power symbol
        iconGfx.fillStyle(iconColor, 0.7);
        iconGfx.fillRoundedRect(ix - 6, iy - 5, 12, 9, 1);
        iconGfx.fillStyle(opt.fill === 0x2a2a3a ? 0x2a2a3a : 0xcacaca);
        iconGfx.fillRect(ix - 2, iy - 3, 4, 5);   // "screen off"
        iconGfx.fillStyle(iconColor, 0.7);
        iconGfx.fillTriangle(ix, iy + 4, ix - 3, iy + 8, ix + 3, iy + 8);
        iconGfx.fillRect(ix - 4, iy + 7, 8, 2);
      } else {
        // Monitor with a filled circle (black or white stone) on screen
        iconGfx.fillStyle(iconColor, 1);
        iconGfx.fillRoundedRect(ix - 6, iy - 5, 12, 9, 1);
        const stoneColor = opt.id === 'black' ? 0x111111 : 0xffffff;
        iconGfx.fillStyle(opt.fill);
        iconGfx.fillRect(ix - 4, iy - 3, 8, 5);   // screen bg
        iconGfx.fillStyle(stoneColor);
        iconGfx.fillCircle(ix, iy - 1, 2);          // stone on screen
        iconGfx.fillStyle(iconColor, 1);
        iconGfx.fillTriangle(ix, iy + 4, ix - 3, iy + 8, ix + 3, iy + 8);
        iconGfx.fillRect(ix - 4, iy + 7, 8, 2);
      }

      const lbl = _track(this.add.text(x + 4, y, opt.label, {
        ...FONT, fontSize: '12px', color: opt.fg, fontStyle: 'bold',
      }).setOrigin(0.5).setDepth(21));
      bg.on('pointerover',  () => { if (!this._computerSelected(opt.id)) bg.setStrokeStyle(2, 0xffd700); });
      bg.on('pointerout',   () => { if (!this._computerSelected(opt.id)) bg.setStrokeStyle(1, opt.stroke); });
      bg.on('pointerdown',  () => this.game.net.send('set_computer', { color: opt.color }));
      lbl.on('pointerdown', () => this.game.net.send('set_computer', { color: opt.color }));
      this._computerBgs[opt.id]       = bg;
      this._computerTxts[opt.id]      = lbl;
      this._computerFg[opt.id]        = opt.fg;
      this._computerStroke[opt.id]    = opt.stroke;
      this._computerDefLabels[opt.id] = opt.label;
      y += bh + gap;
    }

    // ── LEVEL ──
    y += 14;
    _track(this.add.text(x, y, 'LEVEL', { ...FONT, fontSize: '10px', color: '#666677' }).setOrigin(0.5).setDepth(20));
    y += 16;

    const levelOptions = [
      { id: 'easy',   label: '🟢 Easy',   fill: 0x1a3a1a, stroke: 0x33aa33, fg: '#66dd66' },
      { id: 'medium', label: '🟡 Medium', fill: 0x3a3a1a, stroke: 0xaaaa33, fg: '#dddd66' },
      { id: 'hard',   label: '🔴 Hard',   fill: 0x3a1a1a, stroke: 0xaa3333, fg: '#dd6666' },
    ];

    this._levelBgs    = {};
    this._levelTxts   = {};
    this._levelFg     = {};
    this._levelStroke = {};

    for (const opt of levelOptions) {
      const bg  = _track(this.add.rectangle(x, y, bw, bh, opt.fill)
        .setStrokeStyle(1, opt.stroke)
        .setInteractive({ useHandCursor: true })
        .setDepth(20));
      const lbl = _track(this.add.text(x, y, opt.label, {
        ...FONT, fontSize: '12px', color: opt.fg, fontStyle: 'bold',
      }).setOrigin(0.5).setDepth(20));
      bg.on('pointerover',  () => { if (!this._levelSelected(opt.id)) bg.setStrokeStyle(2, 0xffd700); });
      bg.on('pointerout',   () => { if (!this._levelSelected(opt.id)) bg.setStrokeStyle(1, opt.stroke); });
      bg.on('pointerdown',  () => this.game.net.send('set_computer_level', { level: opt.id }));
      lbl.on('pointerdown', () => this.game.net.send('set_computer_level', { level: opt.id }));
      this._levelBgs[opt.id]    = bg;
      this._levelTxts[opt.id]   = lbl;
      this._levelFg[opt.id]     = opt.fg;
      this._levelStroke[opt.id] = opt.stroke;
      y += bh + gap;
    }
    // _standardPanelObjects already populated via _track() above.
  }

  // ─── cchk custom panel ───────────────────────────────────────────────────────

  _buildCchkPanel() {
    const x   = this._sidePanelX;
    const bw  = this._sidePanelBtnW;
    const cbW = 20;  // checkbox width
    const bh  = 26;
    const gap = 3;
    const colors = ['red', 'orange', 'blue', 'green', 'yellow', 'purple'];

    this._cchkPanelObjects = [];
    const _track = (obj) => { this._cchkPanelObjects.push(obj); obj.setVisible(false); return obj; };

    const boardTop = this._boardY;
    const boardBot = this._boardY + (BOARD_SIZE - 1) * this._cellSize;
    // Estimate total height: header + 6 rows + gap + 6 rows + gap + LEVEL header + 3 rows
    const totalH = 14 + 7 * (bh + gap)   // YOUR COLORS (6 + All button)
                 + 14                      // gap + COMPUTER header
                 + 6 * (bh + gap)          // COMPUTER rows
                 + 14                      // gap + LEVEL header
                 + 3 * (bh + gap);         // LEVEL rows
    let y = Math.round((boardTop + boardBot) / 2 - totalH / 2);

    // ── YOUR COLORS ──
    _track(this.add.text(x, y, 'YOUR COLORS', { ...FONT, fontSize: '10px', color: '#666677' }).setOrigin(0.5).setDepth(20));
    y += 14;

    // Color rows: [checkbox (active)] [colored button (I play this)]
    this._cchkColorActive = {};  // color → checkbox bg
    this._cchkColorBtn    = {};  // color → side-select button
    const cbX = x - bw / 2 + cbW / 2 + 1;
    const btnX = x + cbW / 2 + 2;
    const btnW = bw - cbW - 4;

    for (const color of colors) {
      const pal = CCHK_PALETTE[color];

      // Checkbox background (active toggle).
      const cb = _track(this.add.rectangle(cbX, y, cbW, bh, 0x222233)
        .setStrokeStyle(1, 0x555566)
        .setInteractive({ useHandCursor: true })
        .setDepth(20));
      const cbMark = _track(this.add.text(cbX, y, '✓', { ...FONT, fontSize: '12px', color: pal.fg })
        .setOrigin(0.5).setDepth(21).setVisible(false));
      cb.on('pointerdown', () => this.game.net.send('cchk_toggle_color', { color }));
      cbMark.on('pointerdown', () => this.game.net.send('cchk_toggle_color', { color }));

      // Side-select button (colored).
      const btn = _track(this.add.rectangle(btnX, y, btnW, bh, pal.fill)
        .setStrokeStyle(1, pal.stroke)
        .setInteractive({ useHandCursor: true })
        .setDepth(20));
      const btnLbl = _track(this.add.text(btnX, y, pal.label, { ...FONT, fontSize: '11px', color: '#ffffff', fontStyle: 'bold' })
        .setOrigin(0.5).setDepth(21));
      btn.on('pointerdown', () => this.game.net.send('select_side', { side: color }));
      btnLbl.on('pointerdown', () => this.game.net.send('select_side', { side: color }));
      btn.on('pointerover', () => btn.setStrokeStyle(2, 0xffd700));
      btn.on('pointerout',  () => this._updateCchkPanelItem(color));

      this._cchkColorActive[color] = { cb, cbMark };
      this._cchkColorBtn[color]    = { btn, btnLbl };
      y += bh + gap;
    }

    // "All" button (play all active non-computer colors).
    const allBtn = _track(this.add.rectangle(x, y, bw, bh, 0x1e1e3a)
      .setStrokeStyle(1, 0x6633aa)
      .setInteractive({ useHandCursor: true })
      .setDepth(20));
    const allLbl = _track(this.add.text(x, y, '▶ All', { ...FONT, fontSize: '12px', color: '#ccaaff', fontStyle: 'bold' })
      .setOrigin(0.5).setDepth(21));
    allBtn.on('pointerdown', () => this.game.net.send('select_side', { side: 'all' }));
    allLbl.on('pointerdown', () => this.game.net.send('select_side', { side: 'all' }));
    allBtn.on('pointerover', () => allBtn.setStrokeStyle(2, 0xffd700));
    allBtn.on('pointerout',  () => {
      const sel = (this.game.net.latestState?.players[this.game.net.playerId]?.side === 'all');
      allBtn.setStrokeStyle(sel ? 3 : 1, sel ? 0xffd700 : 0x6633aa);
    });
    this._cchkAllBtn = allBtn;
    this._cchkAllLbl = allLbl;
    y += bh + gap;

    // ── COMPUTER ──
    y += 6;
    _track(this.add.text(x, y, 'COMPUTER', { ...FONT, fontSize: '10px', color: '#666677' }).setOrigin(0.5).setDepth(20));
    y += 14;

    this._cchkComputer = {};  // color → { cb, cbMark }
    for (const color of colors) {
      const pal = CCHK_PALETTE[color];

      // Checkbox.
      const cb = _track(this.add.rectangle(cbX, y, cbW, bh, 0x222233)
        .setStrokeStyle(1, 0x555566)
        .setInteractive({ useHandCursor: true })
        .setDepth(20));
      const cbMark = _track(this.add.text(cbX, y, '✓', { ...FONT, fontSize: '12px', color: '#aaaaaa' })
        .setOrigin(0.5).setDepth(21).setVisible(false));
      cb.on('pointerdown', () => this.game.net.send('cchk_toggle_computer', { color }));
      cbMark.on('pointerdown', () => this.game.net.send('cchk_toggle_computer', { color }));

      // Label.
      const lbl = _track(this.add.text(btnX, y, pal.label, { ...FONT, fontSize: '11px', color: '#666677' })
        .setOrigin(0.5).setDepth(20));

      this._cchkComputer[color] = { cb, cbMark, lbl };
      y += bh + gap;
    }

    // ── LEVEL ──
    y += 6;
    _track(this.add.text(x, y, 'LEVEL', { ...FONT, fontSize: '10px', color: '#666677' }).setOrigin(0.5).setDepth(20));
    y += 14;

    const levelOptions = [
      { id: 'easy',   label: '🟢 Easy',   fill: 0x1a3a1a, stroke: 0x33aa33, fg: '#66dd66' },
      { id: 'medium', label: '🟡 Medium', fill: 0x3a3a1a, stroke: 0xaaaa33, fg: '#dddd66' },
      { id: 'hard',   label: '🔴 Hard',   fill: 0x3a1a1a, stroke: 0xaa3333, fg: '#dd6666' },
    ];

    this._cchkLevelBgs    = {};
    this._cchkLevelTxts   = {};
    this._cchkLevelFg     = {};
    this._cchkLevelStroke = {};

    for (const opt of levelOptions) {
      const bg = _track(this.add.rectangle(x, y, bw, bh, opt.fill)
        .setStrokeStyle(1, opt.stroke)
        .setInteractive({ useHandCursor: true })
        .setDepth(20));
      const lbl = _track(this.add.text(x, y, opt.label, { ...FONT, fontSize: '12px', color: opt.fg, fontStyle: 'bold' })
        .setOrigin(0.5).setDepth(20));
      bg.on('pointerover',  () => { if (!this._levelSelected(opt.id)) bg.setStrokeStyle(2, 0xffd700); });
      bg.on('pointerout',   () => { if (!this._levelSelected(opt.id)) bg.setStrokeStyle(1, opt.stroke); });
      bg.on('pointerdown',  () => this.game.net.send('set_computer_level', { level: opt.id }));
      lbl.on('pointerdown', () => this.game.net.send('set_computer_level', { level: opt.id }));
      this._cchkLevelBgs[opt.id]    = bg;
      this._cchkLevelTxts[opt.id]   = lbl;
      this._cchkLevelFg[opt.id]     = opt.fg;
      this._cchkLevelStroke[opt.id] = opt.stroke;
      y += bh + gap;
    }
  }

  _updateCchkPanelItem(color) {
    const state  = this.game.net.latestState;
    const cfg    = state?.cchkConfig;
    const mySide = state?.players[this.game.net.playerId]?.side;
    const isActive   = cfg?.activeColors?.includes(color);
    const isComputer = cfg?.computerColors?.includes(color);
    const pal = CCHK_PALETTE[color];

    // Active checkbox.
    const ac = this._cchkColorActive?.[color];
    if (ac) {
      ac.cb.setStrokeStyle(1, isActive ? pal.stroke : 0x555566);
      ac.cb.setFillStyle(isActive ? 0x334433 : 0x222233);
      ac.cbMark.setVisible(!!isActive);
    }

    // Side-select button.
    const btn = this._cchkColorBtn?.[color];
    if (btn) {
      const sel = mySide === color;
      btn.btn.setStrokeStyle(sel ? 3 : 1, sel ? 0xffd700 : pal.stroke);
      btn.btn.setAlpha(isActive ? 1 : 0.3);
      btn.btnLbl.setAlpha(isActive ? 1 : 0.3);
      btn.btnLbl.setColor(sel ? '#ffd700' : '#ffffff');
    }

    // Computer checkbox.
    const comp = this._cchkComputer?.[color];
    if (comp) {
      comp.cb.setStrokeStyle(1, isComputer ? 0xaaaaaa : 0x555566);
      comp.cb.setFillStyle(isComputer ? 0x3a3a2a : 0x222233);
      comp.cbMark.setVisible(!!isComputer);
      comp.lbl.setAlpha(isActive ? 1 : 0.3);
      comp.lbl.setColor(isActive ? pal.fg : '#444455');
    }
  }

  _updateCchkPanel(state) {
    if (!this._cchkColorActive) return;
    const mySide = state?.players[this.game.net.playerId]?.side;

    // Update All button.
    if (this._cchkAllBtn) {
      const sel = mySide === 'all';
      this._cchkAllBtn.setStrokeStyle(sel ? 3 : 1, sel ? 0xffd700 : 0x6633aa);
      this._cchkAllLbl?.setColor(sel ? '#ffd700' : '#ccaaff');
    }

    for (const color of Object.keys(CCHK_PALETTE)) {
      this._updateCchkPanelItem(color);
    }

    // Level.
    const level = state?.computer?.level ?? 'medium';
    for (const id of ['easy', 'medium', 'hard']) {
      const bg  = this._cchkLevelBgs?.[id];
      const lbl = this._cchkLevelTxts?.[id];
      if (!bg) continue;
      const sel = level === id;
      bg.setStrokeStyle(sel ? 3 : 1, sel ? 0xffd700 : this._cchkLevelStroke[id]);
      lbl?.setColor(sel ? '#ffd700' : this._cchkLevelFg[id]);
    }
  }

  _sidePanelSelected(id) {
    const mySide = this.game.net.latestState?.players[this.game.net.playerId]?.side ?? null;
    return mySide === id;
  }

  _computerSelected(id) {
    const comp = this.game.net.latestState?.computer;
    if (!comp || !comp.color) return id === 'off';
    return comp.color === id;
  }

  _levelSelected(id) {
    const comp = this.game.net.latestState?.computer;
    return (comp?.level ?? 'medium') === id;
  }

  _updatePanelVisibility(isCchk) {
    const showStd  = !isCchk;
    const showCchk = isCchk;
    for (const obj of this._standardPanelObjects ?? []) {
      if (obj?.setVisible) obj.setVisible(showStd);
    }
    for (const obj of this._cchkPanelObjects ?? []) {
      if (obj?.setVisible) obj.setVisible(showCchk);
    }
  }

  _updateChessPanel(state) {
    const isChess = state?.gameType === 'chess';
    for (const obj of this._chessPanelObjects ?? []) {
      if (obj?.setVisible) obj.setVisible(isChess);
    }
    // Update the bottom-bar New Game button visibility for chess
    if (this._chessNewGameBtn) {
      this._chessNewGameBtn.setVisible(isChess);
      if (isChess) {
        this._chessNewGameBtn.setInteractive({ useHandCursor: true });
      } else {
        this._chessNewGameBtn.disableInteractive();
      }
    }
  }

  _updateSidePanel(mySide) {
    if (!this._sidePanelBgs) return;
    const custom = this._activeRenderer?.sideLabels;
    for (const id of ['black', 'white', 'both']) {
      const bg  = this._sidePanelBgs[id];
      const lbl = this._sidePanelTxts[id];
      if (!bg) continue;
      const sel = mySide === id;
      bg.setStrokeStyle(sel ? 3 : 1, sel ? 0xffd700 : this._sidePanelStroke[id]);
      lbl.setColor(sel ? '#ffd700' : this._sidePanelFg[id]);
      if (custom && custom[id]) lbl.setText(custom[id]);
      else lbl.setText(this._sidePanelDefLabels[id]);
    }
  }

  _updateComputerPanel(state) {
    if (!this._computerBgs) return;
    const compColor = state?.computer?.color ?? null;
    const custom = this._activeRenderer?.sideLabels;
    for (const id of ['off', 'black', 'white']) {
      const bg  = this._computerBgs[id];
      const lbl = this._computerTxts[id];
      if (!bg) continue;
      const sel = (id === 'off' && !compColor) || (compColor === id);
      bg.setStrokeStyle(sel ? 3 : 1, sel ? 0xffd700 : this._computerStroke[id]);
      lbl.setColor(sel ? '#ffd700' : this._computerFg[id]);
      if (custom && custom[id]) lbl.setText(custom[id]);
      else lbl.setText(this._computerDefLabels[id]);
    }
  }

  _updateLevelPanel(state) {
    if (!this._levelBgs) return;
    const level = state?.computer?.level ?? 'medium';
    for (const id of ['easy', 'medium', 'hard']) {
      const bg  = this._levelBgs[id];
      const lbl = this._levelTxts[id];
      if (!bg) continue;
      const sel = level === id;
      bg.setStrokeStyle(sel ? 3 : 1, sel ? 0xffd700 : this._levelStroke[id]);
      lbl.setColor(sel ? '#ffd700' : this._levelFg[id]);
    }
  }

  _btn(x, y, label, bg, hover, cb) {
    const txt = this.add.text(x, y, label, {
      ...FONT, fontSize: '20px', color: '#ffffff',
      backgroundColor: bg, padding: { x: 14, y: 8 },
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });

    txt.on('pointerover',  () => txt.setBackgroundColor(hover));
    txt.on('pointerout',   () => txt.setBackgroundColor(bg));
    txt.on('pointerdown',  cb);
    return txt;
  }

  // ─── Input ───────────────────────────────────────────────────────────────────

  _setupInput() {
    this.input.keyboard.on('keydown-U', () => this._onUndo());
    this.input.keyboard.on('keydown-R', () => this._onRedo());
    this.input.keyboard.on('keydown-P', () => this._onPass());
    this.input.keyboard.on('keydown-ESC', () => {
      if (this._activeGameType === 'chess') {
        this._activeRenderer?.clearExplain?.();
        return;
      }
      this._openOverlay('pause');
    });
  }

  _onMenuAction() {
    if (this._activeGameType === 'chess' && this._activeRenderer?.toggleExplain) {
      this._activeRenderer.toggleExplain();
      const enabled = !!this._activeRenderer.isExplainActive?.();
      this._menuBtn?.setText(enabled ? 'HIDE\nEXPLAIN' : 'EXPLAIN');
      return;
    }
    this._openOverlay('pause');
  }

  _onUndo() {
    this.game.net.send('undo_move');
  }

  _onRedo() {
    this.game.net.send('redo_move');
  }

  _onPass() {
    if (this._activeRenderer?.showPassButton) {
      if (this._activeGameType === 'piratesbulgars') {
        this.game.net.send('end_jump');
      } else {
        this.game.net.send('pass_turn');
      }
    }
  }

  _onChessNewGame() {
    this._showConfirmDialog('New Game: Are you sure?', 'Yes', 'No', () => {
      this._showChessPresetMenu();
    });
  }

  // ─── Networking ──────────────────────────────────────────────────────────────

  _setupNet() {
    const net = this.game.net;
    this._on(net, 'state', (e) => this._renderState(e.detail));
    this._on(net, 'hint',  (e) => {
      this._hintBtn?.setAlpha(1).setInteractive({ useHandCursor: true });
      if (this._hintStatusTxt) this._hintStatusTxt.setText('');
      if (this._activeRenderer) this._activeRenderer.showHint(e.detail);
    });
    this._on(net, 'disconnected', () => {
      if (this._turnText) this._turnText.setText('Disconnected…');
    });
    this._on(net, 'server_error', (e) => {
      if (this._hintStatusTxt) this._hintStatusTxt.setText(e.detail ?? 'Error');
      this.time.delayedCall(2000, () => { if (this._hintStatusTxt) this._hintStatusTxt.setText(''); });
    });
  }

  // ─── Renderer lifecycle ──────────────────────────────────────────────────────

  _ensureRenderer(gameType) {
    if (this._activeGameType === gameType) return;

    const renderer = RENDERERS[gameType];
    if (!renderer) return; // unknown game type — keep current renderer

    // Shut down old renderer.
    if (this._activeRenderer) {
      this._activeRenderer.shutdown();
      this._activeRenderer = null;
      this._activeGameType = null;
    }
    this._hideScoreOverlay();

    const cs = this._cellSize;
    const boardPx = cs * (BOARD_SIZE - 1);
    // cchk uses its own internal sizing; give it 20% more room so the star is larger.
    const effectiveBoardPx = gameType === 'cchk' ? boardPx * 1.08 : boardPx;

    renderer.init(this, {
      boardX:    this._boardX,
      boardY:    this._boardY,
      boardSize: effectiveBoardPx,
      onAction:  (type, payload) => this.game.net.send(type, payload),
    });

    this._activeRenderer  = renderer;
    this._activeGameType  = gameType;
    this._prevTick        = -1;
    this._prevGameOver    = false;

    // Auto-show chess preset menu only on the very first load of chess in this session.
    if (gameType === 'chess' && !this._chessFirstLoadInSession) {
      this._chessFirstLoadInSession = true;
    }

    // Pass button visibility.
    this._passBtn.setVisible(renderer.showPassButton);
    if (!renderer.showPassButton) this._passBtn.disableInteractive();
  }

  // ─── Rendering ───────────────────────────────────────────────────────────────

  _renderState(state) {
    if (!state) return;

    const gameState = state.game;
    if (!gameState) return;

    const myPid  = this.game.net.playerId;
    const mySide = state.players[myPid]?.side ?? null;
    const gameType = state.gameType;

    // Swap renderers if the game type changed.
    this._ensureRenderer(gameType);

    const renderer = this._activeRenderer;
    if (!renderer) return;

    // Auto-show chess start screen on the very first load of chess (fresh game, no moves yet).
    // Hide preset menu if game starts (tick > 0) or if switching away from chess.
    if (this._chessFirstLoadInSession && gameType === 'chess' && gameState.tick === 0) {
      this._chessFirstLoadInSession = false;  // Reset so we don't show it again
      if (!this._chessPresetChosenForSession) {
        this._chessPresetOpenPending = true;
        // Defer so the board draws first, then overlay appears on top.
        this._chessPresetOpenTimer = this.time.delayedCall(50, () => {
          this._chessPresetOpenTimer = null;
          if (
            this._activeGameType === 'chess' &&
            this._chessPresetOpenPending &&
            !this._chessPresetChosenForSession
          ) {
            this._showChessPresetMenu();
          }
        });
      }
    } else if (gameType === 'chess' && gameState.tick > 0) {
      // Game has started, hide the preset menu if it's still showing
      this._hideChessPresetMenu();
    } else if (gameType !== 'chess' && this._chessPresetOverlay?.length > 0) {
      // Switched away from chess, hide any menu
      this._hideChessPresetMenu();
    }

    // Compute shared context.
    const actingColor = (gameType === 'morris' && gameState.phase === 'removing')
      ? gameState.pendingRemove
      : gameState.turn;
    const canMove = (mySide === 'both' || mySide === 'all' || mySide === actingColor) && !gameState.gameOver;
    const ctx = { myPid, mySide, canMove };

    // Clear hint on new tick.
    if (gameState.tick !== this._prevTick) {
      this._prevTick = gameState.tick;
      renderer.clearHint();
      if (!renderer.isExplainActive?.()) renderer.clearExplain?.();
      if (renderer.resetSelection) renderer.resetSelection();
      if (this._hintStatusTxt) this._hintStatusTxt.setText('');
      this._hintBtn?.setAlpha(1).setInteractive({ useHandCursor: true });
    }

    // Update turn/capture text via renderer.
    this._turnText.setText(renderer.formatTurnText(gameState));
    this._turnText.setColor(renderer.formatTurnColor(gameState));
    this._captureText.setText(renderer.formatCaptureText(gameState));
    if (this._roomText) this._roomText.setText(`Room ${this.game.net.roomId ?? ''}`);

    // Player count.
    if (this._playersText && state.players) {
      const n = Object.values(state.players).filter(p => p.connected).length;
      this._playersText.setText(`${n} player${n !== 1 ? 's' : ''} connected`);
    }

    // Side panel — show the right panel for this game type.
    const isCchk = (gameType === 'cchk');
    this._updatePanelVisibility(isCchk);
    if (isCchk) {
      this._updateCchkPanel(state);
    } else {
      this._updateSidePanel(mySide);
      this._updateComputerPanel(state);
      this._updateLevelPanel(state);
    }
    this._updateChessPanel(state);

    if (this._menuBtn) {
      this._menuBtn.setText(gameType === 'chess'
        ? (this._activeRenderer?.isExplainActive?.() ? 'HIDE\nEXPLAIN' : 'EXPLAIN')
        : '⏸ PAUSE');
    }

    // Button states.
    const hasHistory = gameState.history?.length > 0;
    this._undoBtn.setAlpha(hasHistory ? 1 : 0.4);
    if (hasHistory) this._undoBtn.setInteractive({ useHandCursor: true });
    else this._undoBtn.disableInteractive();

    const hasRedo = !!gameState.redoSnapshot;
    this._redoBtn.setAlpha(hasRedo ? 1 : 0.4);
    if (hasRedo) this._redoBtn.setInteractive({ useHandCursor: true });
    else this._redoBtn.disableInteractive();

    if (renderer.showPassButton) {
      // For piratesbulgars, only show pass when there's a pending multi-jump.
      const showPass = gameType === 'piratesbulgars'
        ? gameState.pendingJump !== null && canMove
        : true;
      this._passBtn.setVisible(showPass);
      if (showPass) {
        this._passBtn.setAlpha(canMove ? 1 : 0.4);
        if (canMove) this._passBtn.setInteractive({ useHandCursor: true });
        else this._passBtn.disableInteractive();
      }
    }

    // Draw the game board.
    renderer.draw(gameState, ctx);

    // Game-over overlay — with 2s celebration delay on first trigger.
    const goInfo = renderer.getGameOverInfo(gameState);
    const chessCheckmate = gameType === 'chess' && !!gameState.checkmate;
    const terminalEvent = !!goInfo || chessCheckmate;
    const justEnded = terminalEvent && !this._prevGameOver;
    this._prevGameOver = terminalEvent;

    if (chessCheckmate) {
      this._pendingGoInfo = null;
      this._hideScoreOverlay();
      if (justEnded) this._startCelebration();
    } else if (goInfo) {
      if (gameType === 'chess') {
        this._pendingGoInfo = null;
        this._hideScoreOverlay();
      } else if (justEnded) {
        // First frame of game over — launch celebration, delay overlay by 2s.
        this._pendingGoInfo = goInfo;
        this._startCelebration();
      } else if (!this._celebrationTimer && !this._scoreOverlay) {
        // Celebration already finished (or was skipped) — show overlay.
        this._showGameOverOverlay(goInfo);
      }
    } else {
      this._prevGameOver = false;
      this._stopCelebration();
      this._hideScoreOverlay();
    }
  }

  // ─── Victory celebration ────────────────────────────────────────────────────

  _startCelebration() {
    this._stopCelebration();
    const { width: W, height: H } = this.scale;
    const cx = W / 2;
    const cy = H / 2;

    const COLORS = [0xffd700, 0xff4466, 0x44ddff, 0x88ff44, 0xff8800, 0xcc44ff, 0xffffff];
    const COUNT = 60;

    for (let i = 0; i < COUNT; i++) {
      const angle  = Math.random() * Math.PI * 2;
      const speed  = 120 + Math.random() * 260;
      const size   = 5 + Math.random() * 10;
      const color  = COLORS[Math.floor(Math.random() * COLORS.length)];
      const isRect = Math.random() < 0.4;

      const obj = isRect
        ? this.add.rectangle(cx, cy, size, size * 1.6, color).setDepth(48)
        : this.add.circle(cx, cy, size / 2, color).setDepth(48);

      const destX = cx + Math.cos(angle) * speed * (1.2 + Math.random());
      const destY = cy + Math.sin(angle) * speed * (1.2 + Math.random());

      this.tweens.add({
        targets: obj,
        x: destX,
        y: destY,
        alpha: 0,
        scaleX: 0.3 + Math.random() * 0.7,
        scaleY: 0.3 + Math.random() * 0.7,
        duration: 1600 + Math.random() * 400,
        delay: Math.random() * 200,
        ease: 'Quad.easeOut',
      });

      this._celebrationParticles.push(obj);
    }

    // Central flash star.
    const flash = this.add.text(cx, cy - 30, '✦', {
      fontSize: '80px', color: '#ffd700', fontStyle: 'bold',
    }).setOrigin(0.5).setDepth(48).setAlpha(0);
    this.tweens.add({
      targets: flash,
      alpha: { from: 0, to: 1 },
      scaleX: { from: 0.1, to: 1.5 },
      scaleY: { from: 0.1, to: 1.5 },
      yoyo: true,
      duration: 500,
      ease: 'Back.easeOut',
    });
    this._celebrationParticles.push(flash);

    this._celebrationTimer = this.time.delayedCall(2000, () => {
      this._celebrationTimer = null;
      this._stopCelebration();
      if (this._pendingGoInfo) {
        this._showGameOverOverlay(this._pendingGoInfo);
        this._pendingGoInfo = null;
      }
    });
  }

  _stopCelebration() {
    if (this._celebrationTimer) {
      this._celebrationTimer.remove();
      this._celebrationTimer = null;
    }
    for (const p of this._celebrationParticles) p.destroy();
    this._celebrationParticles = [];
  }

  // ─── Generic game-over overlay ──────────────────────────────────────────────

  _showGameOverOverlay(info) {
    if (this._scoreOverlay) return;

    const { width: W, height: H } = this.scale;
    const cx = W / 2;
    const cy = H / 2;

    this._scoreOverlay = this.add.container(0, 0).setDepth(50);

    const dim = this.add.rectangle(0, 0, W, H, 0x000000, 0.65).setOrigin(0, 0);
    this._scoreOverlay.add(dim);

    // Panel height scales with content.
    const lineCount = (info.lines?.length ?? 0);
    const btnCount  = (info.buttons?.length ?? 0);
    const panelH = 120 + lineCount * 26 + btnCount * 50;
    const panel = this.add.rectangle(cx, cy, Math.min(W * 0.82, 440), panelH, 0x1a0f05)
      .setStrokeStyle(3, 0xffd700);
    this._scoreOverlay.add(panel);

    let y = cy - panelH / 2 + 30;

    // Title.
    this._scoreOverlay.add(this.add.text(cx, y, info.title, {
      ...FONT, fontSize: '30px', color: '#ffd700', fontStyle: 'bold',
    }).setOrigin(0.5));
    y += 40;

    // Winner.
    this._scoreOverlay.add(this.add.text(cx, y, info.winner, {
      ...FONT, fontSize: '22px', color: '#fff8e7', fontStyle: 'bold',
    }).setOrigin(0.5));
    y += 34;

    // Detail lines.
    for (const line of (info.lines ?? [])) {
      this._scoreOverlay.add(this.add.text(cx, y, line, {
        ...FONT, fontSize: '14px', color: '#aaaaaa',
      }).setOrigin(0.5));
      y += 26;
    }
    y += 10;

    // Buttons.
    const btns = info.buttons ?? [];
    const totalBtnW = btns.length * 140 + (btns.length - 1) * 20;
    let bx = cx - totalBtnW / 2 + 70;
    for (const btn of btns) {
      const bg  = btn.actions[0] === 'restart' ? BTN_RESTART_BG : BTN_PASS_BG;
      const hov = btn.actions[0] === 'restart' ? BTN_RESTART_HOV : BTN_PASS_HOV;
      const actions = btn.actions;
      const btnObj = this._overlayBtn(bx, y, btn.label, bg, hov, () => {
        this._hideScoreOverlay();
        // Send actions with delay between multiples (e.g. Go "Continue" = 2 undos).
        actions.forEach((action, i) => {
          if (i === 0) {
            this.game.net.send(action);
          } else {
            this.time.delayedCall(i * 80, () => this.game.net.send(action));
          }
        });
      });
      this._scoreOverlay.add(btnObj);
      bx += 160;
    }
  }

  _overlayBtn(x, y, label, bg, hover, cb) {
    const txt = this.add.text(x, y, label, {
      ...FONT, fontSize: '20px', color: '#ffffff',
      backgroundColor: bg, padding: { x: 14, y: 8 },
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });

    txt.on('pointerover',  () => txt.setBackgroundColor(hover));
    txt.on('pointerout',   () => txt.setBackgroundColor(bg));
    txt.on('pointerdown',  cb);
    return txt;
  }

  _hideScoreOverlay() {
    this._stopCelebration();
    this._prevGameOver  = false;
    this._pendingGoInfo = null;
    if (this._scoreOverlay) {
      this._scoreOverlay.destroy(true);
      this._scoreOverlay = null;
    }
  }

  // ─── Pause overlay ──────────────────────────────────────────────────────────

  _openOverlay(mode) {
    if (this._gameOverlay) return;
    const { width: W, height: H } = this.scale;
    const cx  = W / 2;
    const net = this.game.net;
    const st  = net.latestState;

    this._gameOverlay = this.add.container(0, 0);

    const dim = this.add.rectangle(0, 0, W, H, 0x000000, 0.72).setOrigin(0, 0).setInteractive();
    this._gameOverlay.add(dim);

    const panelW = Math.min(W * 0.82, 320);
    const isMorris = (st?.gameType === 'morris');
    const flyingOn = isMorris && (st?.game?.flyingAlways ?? false);
    const isHex = (st?.gameType === 'hex');
    const hexSize = isHex ? (st?.game?.boardSize ?? 11) : 11;
    const panelH = 230 + (isMorris ? 46 : 0) + (isHex ? 46 : 0);
    const cy     = H / 2;
    const top    = cy - panelH / 2;
    const panel  = this.add.rectangle(cx, cy, panelW, panelH, 0x16213e)
      .setStrokeStyle(3, 0x9944aa);
    this._gameOverlay.add(panel);

    this._gameOverlay.add(this.add.text(cx, top + 32, 'PAUSED', {
      ...FONT, fontSize: '24px', color: '#cc88ff', fontStyle: 'bold',
    }).setOrigin(0.5));

    const gameType = st?.gameType ?? 'go';
    const LABELS = { go: 'Go', checkers: 'Checkers', chess: 'Chess',
      morris: "Nine Men's Morris", cchk: 'Chinese Checkers',
      foxgeese: 'Fox & Geese', hex: 'Hex', reversi: 'Reversi' };
    this._gameOverlay.add(this.add.text(cx, top + 68, LABELS[gameType] ?? gameType, {
      ...FONT, fontSize: '14px', color: '#777788',
    }).setOrigin(0.5));

    const btns = [
      { label: '▶  Resume',    bg: '#1a4a1a', hov: '#2a6a2a', cb: () => this._hideOverlay() },
      ...(isMorris ? [{
        label: flyingOn ? '🕊 Flying: ON' : '🕊 Flying: OFF',
        bg:  flyingOn ? '#1a3a4a' : '#3a2a10',
        hov: flyingOn ? '#2a5a6a' : '#5a4a30',
        cb: () => { this.game.net.send('toggle_flying'); this._hideOverlay(); },
      }] : []),
      ...(isHex ? [{
        label: hexSize === 11 ? '⬡ Board: 11×11' : '⬡ Board: 9×9',
        bg:  '#1a3a4a',
        hov: '#2a5a6a',
        cb: () => { this.game.net.send('toggle_hex_size'); this._hideOverlay(); },
      }] : []),
      { label: '←  Game Select', bg: '#333355', hov: '#555577', cb: () => { this._hideOverlay(); this.scene.start('GameSelectScene'); } },
      { label: '⌂  Main Menu', bg: '#333333', hov: '#555555', cb: () => { this._hideOverlay(); this.scene.start('MenuScene'); } },
    ];
    const btnStartY = cy + 20;
    const btnGap    = 46;
    btns.forEach((b, i) => {
      const btn = this.add.text(cx, btnStartY + i * btnGap, b.label, {
        ...FONT, fontSize: '18px', color: '#ffffff',
        backgroundColor: b.bg, padding: { x: 24, y: 8 },
      }).setOrigin(0.5).setInteractive({ useHandCursor: true });
      btn.on('pointerover',  () => btn.setBackgroundColor(b.hov));
      btn.on('pointerout',   () => btn.setBackgroundColor(b.bg));
      btn.on('pointerdown',  b.cb);
      this._gameOverlay.add(btn);
    });
  }

  _hideOverlay() {
    if (this._gameOverlay) {
      this._gameOverlay.destroy(true);
      this._gameOverlay = null;
    }
  }

  _showConfirmDialog(message, yesLabel, noLabel, onYes) {
    if (this._gameOverlay) return;  // Already showing a dialog
    const { width: W, height: H } = this.scale;
    const cx = W / 2;
    const cy = H / 2;

    this._gameOverlay = this.add.container(0, 0);

    const dim = this.add.rectangle(0, 0, W, H, 0x000000, 0.72).setOrigin(0, 0).setInteractive();
    this._gameOverlay.add(dim);

    const panelW = Math.min(W * 0.82, 360);
    const panelH = 140;
    const panel = this.add.rectangle(cx, cy, panelW, panelH, 0x16213e)
      .setStrokeStyle(3, 0xffd700);
    this._gameOverlay.add(panel);

    this._gameOverlay.add(this.add.text(cx, cy - 28, message, {
      ...FONT, fontSize: '20px', color: '#ffd700', fontStyle: 'bold',
    }).setOrigin(0.5));

    const btnW = 80;
    const btnGap = 20;
    const yesBtn = this.add.text(cx - btnW - btnGap / 2, cy + 32, yesLabel, {
      ...FONT, fontSize: '16px', color: '#ffffff',
      backgroundColor: '#2a5c2a', padding: { x: 16, y: 8 },
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    yesBtn.on('pointerover', () => yesBtn.setBackgroundColor('#3a8c3a'));
    yesBtn.on('pointerout', () => yesBtn.setBackgroundColor('#2a5c2a'));
    yesBtn.on('pointerdown', () => {
      this._hideOverlay();
      if (onYes) onYes();
    });
    this._gameOverlay.add(yesBtn);

    const noBtn = this.add.text(cx + btnW + btnGap / 2, cy + 32, noLabel, {
      ...FONT, fontSize: '16px', color: '#ffffff',
      backgroundColor: '#333333', padding: { x: 16, y: 8 },
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    noBtn.on('pointerover', () => noBtn.setBackgroundColor('#555555'));
    noBtn.on('pointerout', () => noBtn.setBackgroundColor('#333333'));
    noBtn.on('pointerdown', () => this._hideOverlay());
    this._gameOverlay.add(noBtn);
  }

  // ─── Hint ───────────────────────────────────────────────────────────────────

  _onHint() {
    const st = this.game.net.latestState;
    if (!st?.game || st.game.gameOver) return;
    if (this._hintBtn) { this._hintBtn.setAlpha(0.4); this._hintBtn.disableInteractive(); }
    if (this._hintStatusTxt) this._hintStatusTxt.setText('thinking…');
    this.game.net.send('request_hint');
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────────

  shutdown() {
    super.shutdown();
    this._stopCelebration();
    if (this._chessPresetOpenTimer) {
      this._chessPresetOpenTimer.remove(false);
      this._chessPresetOpenTimer = null;
    }
    this._hideChessPresetMenu();
    if (this._activeRenderer) {
      this._activeRenderer.shutdown();
      this._activeRenderer = null;
      this._activeGameType = null;
    }
  }
}
