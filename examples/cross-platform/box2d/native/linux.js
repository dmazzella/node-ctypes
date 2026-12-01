/**
 * linux.js - Native Linux X11 (libX11 double-buffered Pixmap) backend
 * for the Box2D v3 physics visualizer.
 *
 * Uses zero third-party libraries beyond stock libX11.so.6 through node-ctypes.
 */

import assert from "node:assert/strict";
import {
  CDLL,
  Structure,
  array,
  byref,
  c_char_p,
  c_int,
  c_int16,
  c_int32,
  c_long,
  c_uint,
  c_uint8,
  c_uint32,
  c_ulong,
  c_void_p,
  sizeof,
} from "node-ctypes";
import { createBox2DScene } from "../scene.js";

class XPoint extends Structure {
  static _fields_ = [
    ["x", c_int16],
    ["y", c_int16],
  ];
}

// Xlib LP64 event union layouts
const KeyPress = 2;
const ButtonPress = 4;
const MotionNotify = 6;
const ConfigureNotify = 22;
const ClientMessage = 33;

const ExposureMask = 1 << 15;
const KeyPressMask = 1 << 0;
const ButtonPressMask = 1 << 2;
const PointerMotionMask = 1 << 6;
const StructureNotifyMask = 1 << 17;
const ShiftMask = 1 << 0;
const Button1Mask = 1 << 8;
const Button2Mask = 1 << 9;

const XK_Escape = 0xff1b;
const XK_space = 0x0020;
const XK_F1 = 0xffbe;
const XK_F6 = 0xffc3;

function loadX11() {
  for (const name of ["libX11.so.6", "libX11.so"]) {
    try {
      return new CDLL(name);
    } catch {
      // try next candidate
    }
  }
  throw new Error("Could not load libX11.so.6 / libX11.so");
}

export async function runNativeBox2D(options = {}) {
  const selfTest = Boolean(options.selfTest);
  const hidden = Boolean(options.hidden) || selfTest;
  const maxFrames = options.frames ?? (selfTest ? 5 : Infinity);
  let winW = selfTest ? 640 : 1280;
  let winH = selfTest ? 480 : 800;

  const x11 = loadX11();
  const XOpenDisplay = x11.func("XOpenDisplay", c_void_p, [c_char_p]);
  const XCloseDisplay = x11.func("XCloseDisplay", c_int, [c_void_p]);
  const XDefaultScreen = x11.func("XDefaultScreen", c_int, [c_void_p]);
  const XRootWindow = x11.func("XRootWindow", c_ulong, [c_void_p, c_int]);
  const XBlackPixel = x11.func("XBlackPixel", c_ulong, [c_void_p, c_int]);
  const XCreateSimpleWindow = x11.func("XCreateSimpleWindow", c_ulong, [c_void_p, c_ulong, c_int, c_int, c_uint, c_uint, c_uint, c_ulong, c_ulong]);
  const XDestroyWindow = x11.func("XDestroyWindow", c_int, [c_void_p, c_ulong]);
  const XStoreName = x11.func("XStoreName", c_int, [c_void_p, c_ulong, c_char_p]);
  const XInternAtom = x11.func("XInternAtom", c_ulong, [c_void_p, c_char_p, c_int]);
  const XSetWMProtocols = x11.func("XSetWMProtocols", c_int, [c_void_p, c_ulong, c_void_p, c_int]);
  const XSelectInput = x11.func("XSelectInput", c_int, [c_void_p, c_ulong, c_long]);
  const XMapWindow = x11.func("XMapWindow", c_int, [c_void_p, c_ulong]);
  const XCreatePixmap = x11.func("XCreatePixmap", c_ulong, [c_void_p, c_ulong, c_uint, c_uint, c_uint]);
  const XFreePixmap = x11.func("XFreePixmap", c_int, [c_void_p, c_ulong]);
  const XDefaultDepth = x11.func("XDefaultDepth", c_int, [c_void_p, c_int]);
  const XCreateGC = x11.func("XCreateGC", c_void_p, [c_void_p, c_ulong, c_ulong, c_void_p]);
  const XFreeGC = x11.func("XFreeGC", c_int, [c_void_p, c_void_p]);
  const XSetForeground = x11.func("XSetForeground", c_int, [c_void_p, c_void_p, c_ulong]);
  const XSetLineAttributes = x11.func("XSetLineAttributes", c_int, [c_void_p, c_void_p, c_uint, c_int, c_int, c_int]);
  const XFillRectangle = x11.func("XFillRectangle", c_int, [c_void_p, c_ulong, c_void_p, c_int, c_int, c_uint, c_uint]);
  const XDrawRectangle = x11.func("XDrawRectangle", c_int, [c_void_p, c_ulong, c_void_p, c_int, c_int, c_uint, c_uint]);
  const XFillPolygon = x11.func("XFillPolygon", c_int, [c_void_p, c_ulong, c_void_p, c_void_p, c_int, c_int, c_int]);
  const XDrawLines = x11.func("XDrawLines", c_int, [c_void_p, c_ulong, c_void_p, c_void_p, c_int, c_int]);
  const XFillArc = x11.func("XFillArc", c_int, [c_void_p, c_ulong, c_void_p, c_int, c_int, c_uint, c_uint, c_int, c_int]);
  const XDrawArc = x11.func("XDrawArc", c_int, [c_void_p, c_ulong, c_void_p, c_int, c_int, c_uint, c_uint, c_int, c_int]);
  const XDrawLine = x11.func("XDrawLine", c_int, [c_void_p, c_ulong, c_void_p, c_int, c_int, c_int, c_int]);
  const XDrawString = x11.func("XDrawString", c_int, [c_void_p, c_ulong, c_void_p, c_int, c_int, c_char_p, c_int]);
  const XCopyArea = x11.func("XCopyArea", c_int, [c_void_p, c_ulong, c_ulong, c_void_p, c_int, c_int, c_uint, c_uint, c_int, c_int]);
  const XPending = x11.func("XPending", c_int, [c_void_p]);
  const XNextEvent = x11.func("XNextEvent", c_int, [c_void_p, c_void_p]);
  const XLookupKeysym = x11.func("XLookupKeysym", c_ulong, [c_void_p, c_int]);
  const XFlush = x11.func("XFlush", c_int, [c_void_p]);

  const dpy = XOpenDisplay(null);
  assert.ok(dpy, "Failed to open X11 DISPLAY (set DISPLAY for X11 window)");

  const scene = createBox2DScene({ yUp: false });
  if (selfTest) scene.configureSelfTest();

  const screen = XDefaultScreen(dpy);
  const depth = XDefaultDepth(dpy, screen);
  const root = XRootWindow(dpy, screen);
  const black = XBlackPixel(dpy, screen);
  const win = XCreateSimpleWindow(dpy, root, 0, 0, winW, winH, 0, black, black);
  XStoreName(dpy, win, "Box2D v3 + X11 (node-ctypes)");

  const wmDelete = new c_ulong(XInternAtom(dpy, "WM_DELETE_WINDOW", 0));
  XSetWMProtocols(dpy, win, byref(wmDelete), 1);
  XSelectInput(dpy, win, ExposureMask | KeyPressMask | ButtonPressMask | PointerMotionMask | StructureNotifyMask);
  if (!hidden) XMapWindow(dpy, win);

  const gc = XCreateGC(dpy, win, 0n, null);
  let pixW = winW;
  let pixH = winH;
  let pixmap = XCreatePixmap(dpy, win, pixW, pixH, depth);
  const xPts = array(XPoint, 17)();
  let lastPan = null;

  const ensurePixmap = (w, h) => {
    if (w !== pixW || h !== pixH) {
      XFreePixmap(dpy, pixmap);
      pixW = Math.max(1, w);
      pixH = Math.max(1, h);
      pixmap = XCreatePixmap(dpy, win, pixW, pixH, depth);
    }
  };

  const renderer = {
    clear(w, h) {
      ensurePixmap(Math.round(w), Math.round(h));
      XSetForeground(dpy, gc, 0x0d1117n);
      XFillRectangle(dpy, pixmap, gc, 0, 0, pixW, pixH);
    },
    drawLine(x1, y1, x2, y2, hex, _alpha, lineWidth) {
      XSetForeground(dpy, gc, BigInt(hex >>> 0));
      XSetLineAttributes(dpy, gc, Math.max(1, Math.round(lineWidth)), 0, 1, 0);
      XDrawLine(dpy, pixmap, gc, Math.round(x1), Math.round(y1), Math.round(x2), Math.round(y2));
    },
    drawPolygon(coords, fillHex, fillAlpha, strokeHex) {
      const count = Math.min(16, Math.floor(coords.length / 2));
      if (count < 3) return;
      for (let i = 0; i < count; i++) {
        xPts[i].x = Math.round(coords[i * 2]);
        xPts[i].y = Math.round(coords[i * 2 + 1]);
      }
      xPts[count].x = xPts[0].x;
      xPts[count].y = xPts[0].y;
      if (fillAlpha > 0) {
        XSetForeground(dpy, gc, BigInt(fillHex >>> 0));
        XFillPolygon(dpy, pixmap, gc, xPts, count, 1, 0);
      }
      XSetForeground(dpy, gc, BigInt(strokeHex >>> 0));
      XSetLineAttributes(dpy, gc, 1, 0, 1, 0);
      XDrawLines(dpy, pixmap, gc, xPts, count + 1, 0);
    },
    drawCircle(cx, cy, r, fillHex, fillAlpha, strokeHex, _sa, spokeX, spokeY) {
      const ir = Math.max(1, Math.round(r));
      const d = ir * 2;
      const x = Math.round(cx) - ir;
      const y = Math.round(cy) - ir;
      if (fillAlpha > 0) {
        XSetForeground(dpy, gc, BigInt(fillHex >>> 0));
        XFillArc(dpy, pixmap, gc, x, y, d, d, 0, 23040);
      }
      XSetForeground(dpy, gc, BigInt(strokeHex >>> 0));
      XSetLineAttributes(dpy, gc, 1, 0, 1, 0);
      XDrawArc(dpy, pixmap, gc, x, y, d, d, 0, 23040);
      if (spokeX !== undefined && spokeY !== undefined) {
        XDrawLine(dpy, pixmap, gc, Math.round(cx), Math.round(cy), Math.round(spokeX), Math.round(spokeY));
      }
    },
    drawCapsule(x1, y1, x2, y2, r, fillHex, _fa, strokeHex) {
      const ir = Math.max(1, Math.round(r));
      const d = ir * 2;
      XSetForeground(dpy, gc, BigInt(fillHex >>> 0));
      XFillArc(dpy, pixmap, gc, Math.round(x1) - ir, Math.round(y1) - ir, d, d, 0, 23040);
      XFillArc(dpy, pixmap, gc, Math.round(x2) - ir, Math.round(y2) - ir, d, d, 0, 23040);
      XSetLineAttributes(dpy, gc, d, 0, 2, 0);
      XDrawLine(dpy, pixmap, gc, Math.round(x1), Math.round(y1), Math.round(x2), Math.round(y2));
      XSetForeground(dpy, gc, BigInt(strokeHex >>> 0));
      XSetLineAttributes(dpy, gc, 1, 0, 1, 0);
      XDrawArc(dpy, pixmap, gc, Math.round(x1) - ir, Math.round(y1) - ir, d, d, 0, 23040);
      XDrawArc(dpy, pixmap, gc, Math.round(x2) - ir, Math.round(y2) - ir, d, d, 0, 23040);
    },
    drawRectOutline(x, y, w, h, hex) {
      XSetForeground(dpy, gc, BigInt(hex >>> 0));
      XSetLineAttributes(dpy, gc, 1, 0, 0, 0);
      XDrawRectangle(dpy, pixmap, gc, Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
    },
    drawText(x, y, text, hex) {
      XSetForeground(dpy, gc, BigInt(hex >>> 0));
      XDrawString(dpy, pixmap, gc, Math.round(x), Math.round(y + 12), text, text.length);
    },
    drawHud(topText, bottomText, width, height) {
      XSetForeground(dpy, gc, 0x10141an);
      XFillRectangle(dpy, pixmap, gc, 0, 0, Math.round(width), 30);
      XFillRectangle(dpy, pixmap, gc, 0, Math.round(height) - 28, Math.round(width), 28);
      XSetForeground(dpy, gc, 0xe6edf3n);
      XDrawString(dpy, pixmap, gc, 10, 19, topText, topText.length);
      XSetForeground(dpy, gc, 0x8b949en);
      XDrawString(dpy, pixmap, gc, 10, Math.round(height) - 9, bottomText, bottomText.length);
    },
  };

  const evBuf = Buffer.alloc(192);
  let frameCount = 0;

  try {
    await new Promise((resolve) => {
      const timer = setInterval(() => {
        while (XPending(dpy) > 0) {
          XNextEvent(dpy, evBuf);
          const type = evBuf.readInt32LE(0);
          if (type === ClientMessage) {
            clearInterval(timer);
            resolve();
            return;
          }
          if (type === ConfigureNotify) {
            winW = evBuf.readInt32LE(56);
            winH = evBuf.readInt32LE(60);
          } else if (type === ButtonPress) {
            const x = evBuf.readInt32LE(64);
            const y = evBuf.readInt32LE(68);
            const state = evBuf.readUInt32LE(80);
            const button = evBuf.readUInt32LE(84);
            if (button === 1 && (state & ShiftMask) !== 0) lastPan = { x, y };
            else if (button === 1) scene.onLeftClick(x, y);
            else if (button === 2) lastPan = { x, y };
            else if (button === 3) scene.onRightClick(x, y);
            else if (button === 4) scene.onZoom(x, y, 1);
            else if (button === 5) scene.onZoom(x, y, -1);
          } else if (type === MotionNotify) {
            const x = evBuf.readInt32LE(64);
            const y = evBuf.readInt32LE(68);
            const state = evBuf.readUInt32LE(80);
            if (lastPan && ((state & Button2Mask) !== 0 || ((state & Button1Mask) !== 0 && (state & ShiftMask) !== 0))) {
              scene.onPanDelta(x - lastPan.x, y - lastPan.y);
              lastPan = { x, y };
            } else {
              lastPan = null;
              scene.onMouseMove(x, y);
            }
          } else if (type === KeyPress) {
            const sym = Number(XLookupKeysym(evBuf, 0));
            if (sym === XK_Escape) {
              clearInterval(timer);
              resolve();
              return;
            }
            if (sym >= 0x31 && sym <= 0x35) scene.setTool(sym - 0x31);
            else if (sym === 0x71) scene.setPreset("pyramid");
            else if (sym === 0x77) scene.setPreset("domino");
            else if (sym === 0x65) scene.setPreset("tower");
            else if (sym === 0x72) scene.reset();
            else if (sym === XK_space) scene.togglePause();
            else if (sym === 0x73) scene.singleStep();
            else if (sym === 0x67) scene.cycleGravity();
            else if (sym >= XK_F1 && sym <= XK_F6) {
              const flags = ["drawShapes", "drawBounds", "drawContacts", "drawMass", "drawIslands", "drawGraphColors"];
              scene.toggleDebug(flags[sym - XK_F1]);
            }
          }
        }

        scene.step();
        scene.render(renderer, winW, winH);
        if (!hidden) {
          XCopyArea(dpy, pixmap, win, gc, 0, 0, pixW, pixH, 0, 0);
        }
        XFlush(dpy);
        frameCount++;
        if (frameCount >= maxFrames) {
          clearInterval(timer);
          resolve();
        }
      }, 16);
    });

    if (selfTest) {
      const m = scene.getMetrics();
      assert.ok(m.drawCalls > 0);
      assert.ok(m.rayHits > 0);
      console.log(
        `Self-test OK: Box2D v${m.version} + X11 Pixmap, ${m.drawCalls} drawCalls (${[...m.callbackKinds].join(",")}), ${m.rayHits} ray hits`,
      );
    }
  } finally {
    XFreePixmap(dpy, pixmap);
    XFreeGC(dpy, gc);
    XDestroyWindow(dpy, win);
    XCloseDisplay(dpy);
    scene.dispose();
    x11.close();
  }
  void sizeof;
}
