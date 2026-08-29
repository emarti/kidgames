import Phaser from 'phaser';
import BootScene from './game/scenes/BootScene.js';
import MenuScene from './game/scenes/MenuScene.js';
import PlayScene from './game/scenes/PlayScene.js';
import { Net } from './net.js';

function getViewportSize() {
  const vv = window.visualViewport;
  const w = Math.floor(vv?.width || window.innerWidth || 800);
  const h = Math.floor(vv?.height || window.innerHeight || 600);
  return { w, h };
}

function applyViewportSizing() {
  const { w, h } = getViewportSize();
  const safeBottomStr = getComputedStyle(document.documentElement).getPropertyValue('--safe-bottom');
  const safeBottom = Math.max(0, Math.floor(parseFloat(safeBottomStr) || 0));
  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/i.test(ua)
    || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
  const extraBottomReserve = (isIOS && window.visualViewport && safeBottom === 0) ? 32 : 0;
  const usableH = Math.max(120, h - safeBottom - extraBottomReserve);

  document.documentElement.style.setProperty('--vh', `${usableH * 0.01}px`);

  const app = document.getElementById('app');
  if (app) {
    app.style.width = `${w}px`;
    app.style.height = `${usableH}px`;
  }
  return { w, h: usableH };
}

applyViewportSizing();

export const gameConfig = {
  type: Phaser.AUTO,
  width: applyViewportSizing().w,
  height: applyViewportSizing().h,
  parent: 'app',
  backgroundColor: '#062033',
  pixelArt: false,
  input: {
    activePointers: 4,
  },
  scale: {
    mode: Phaser.Scale.RESIZE,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [BootScene, MenuScene, PlayScene],
};

const game = new Phaser.Game(gameConfig);
game.net = new Net();

let resizeFrame = null;
let resizeSettledTimer = null;
let boundsRefreshFrame = null;

function resizeGameToApp() {
  const { w, h } = applyViewportSizing();
  if (!w || !h) return false;
  try {
    game.scale.resize(w, h);
    return true;
  } catch {
    // ignore resize races during mobile browser chrome changes
    return false;
  }
}

function refreshCanvasBoundsAfterLayout() {
  if (boundsRefreshFrame != null) cancelAnimationFrame(boundsRefreshFrame);
  boundsRefreshFrame = requestAnimationFrame(() => {
    boundsRefreshFrame = null;
    try {
      game.scale.refresh();
    } catch {
      // ignore refresh races while Safari changes its visual viewport
    }
  });
}

function runResize() {
  if (resizeGameToApp()) refreshCanvasBoundsAfterLayout();
}

const handleResize = () => {
  if (resizeFrame == null) {
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = null;
      runResize();
    });
  }
  if (resizeSettledTimer != null) clearTimeout(resizeSettledTimer);
  resizeSettledTimer = setTimeout(() => {
    resizeSettledTimer = null;
    runResize();
  }, 250);
};

const handleVisibility = () => {
  if (!document.hidden) handleResize();
};

window.addEventListener('resize', handleResize);
window.addEventListener('orientationchange', handleResize);
window.addEventListener('pageshow', handleResize);
document.addEventListener('visibilitychange', handleVisibility);
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', handleResize);
  window.visualViewport.addEventListener('scroll', handleResize);
}
handleResize();
