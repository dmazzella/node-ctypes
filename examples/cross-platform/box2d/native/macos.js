/**
 * macos.js - Native macOS AppKit (NSApplication + NSWindow + custom NSView) +
 * CoreGraphics (CGContext) backend for the Box2D v3 physics visualizer.
 *
 * Uses zero third-party libraries: drives /usr/lib/libobjc.A.dylib, Foundation,
 * AppKit, and CoreGraphics directly through node-ctypes.
 */

import assert from "node:assert/strict";
import {
  CDLL,
  CFUNCTYPE,
  Structure,
  c_char_p,
  c_double,
  c_int,
  c_int8,
  c_int16,
  c_int64,
  c_uint16,
  c_uint64,
  c_void,
  c_void_p,
  sizeof,
} from "node-ctypes";
import { createBox2DScene } from "../scene.js";

const id = c_void_p;
const SEL = c_void_p;
const Class = c_void_p;
const BOOL = c_int8;
const NSInteger = c_int64;
const NSUInteger = c_uint64;
const CGFloat = c_double;

const YES = 1;
const NO = 0;
const nil = null;

class CGPoint extends Structure {
  static _fields_ = [
    ["x", CGFloat],
    ["y", CGFloat],
  ];
}

class CGSize extends Structure {
  static _fields_ = [
    ["width", CGFloat],
    ["height", CGFloat],
  ];
}

class CGRect extends Structure {
  static _fields_ = [
    ["origin", CGPoint],
    ["size", CGSize],
  ];
}

const NSMakePoint = (x, y) => new CGPoint(x, y);
const NSMakeRect = (x, y, w, h) => new CGRect(new CGPoint(x, y), new CGSize(w, h));

const kCGPathFillStroke = 3;
const kCGLineCapRound = 1;
const NSEventModifierFlagShift = 1n << 17n;
const NSEventTypeApplicationDefined = 15;
const NSBackingStoreBuffered = 2;
const NSWindowStyleMaskDefault = 1 | 2 | 4 | 8; // Titled | Closable | Miniaturizable | Resizable

const MAC_KEYCODES = new Map([
  [53, "escape"],
  [122, "f1"],
  [120, "f2"],
  [99, "f3"],
  [118, "f4"],
  [96, "f5"],
  [97, "f6"],
]);

function rgb(hex24) {
  return [((hex24 >> 16) & 255) / 255, ((hex24 >> 8) & 255) / 255, (hex24 & 255) / 255];
}

export function runNativeBox2D(options = {}) {
  const selfTest = Boolean(options.selfTest);
  const hidden = Boolean(options.hidden) || selfTest;
  const maxFrames = options.frames ?? (selfTest ? 5 : Infinity);
  const winW = selfTest ? 640 : 1280;
  const winH = selfTest ? 480 : 800;

  const libobjc = new CDLL("/usr/lib/libobjc.A.dylib");
  const foundation = new CDLL("/System/Library/Frameworks/Foundation.framework/Foundation");
  const appkit = new CDLL("/System/Library/Frameworks/AppKit.framework/AppKit");
  const coregraphics = new CDLL("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics");

  const objcGetClass = libobjc.func("objc_getClass", Class, [c_char_p]);
  const selRegister = libobjc.func("sel_registerName", SEL, [c_char_p]);
  const selGetName = libobjc.func("sel_getName", c_char_p, [SEL]);
  const objcAllocClassPair = libobjc.func("objc_allocateClassPair", Class, [Class, c_char_p, NSUInteger]);
  const objcRegClassPair = libobjc.func("objc_registerClassPair", c_void, [Class]);
  const classAddMethod = libobjc.func("class_addMethod", BOOL, [Class, SEL, c_void_p, c_char_p]);
  const poolPush = libobjc.func("objc_autoreleasePoolPush", c_void_p, []);
  const poolPop = libobjc.func("objc_autoreleasePoolPop", c_void, [c_void_p]);

  const cg = {
    save: coregraphics.func("CGContextSaveGState", c_void, [c_void_p]),
    restore: coregraphics.func("CGContextRestoreGState", c_void, [c_void_p]),
    fillColor: coregraphics.func("CGContextSetRGBFillColor", c_void, [c_void_p, CGFloat, CGFloat, CGFloat, CGFloat]),
    strokeColor: coregraphics.func("CGContextSetRGBStrokeColor", c_void, [c_void_p, CGFloat, CGFloat, CGFloat, CGFloat]),
    lineWidth: coregraphics.func("CGContextSetLineWidth", c_void, [c_void_p, CGFloat]),
    lineCap: coregraphics.func("CGContextSetLineCap", c_void, [c_void_p, c_int]),
    beginPath: coregraphics.func("CGContextBeginPath", c_void, [c_void_p]),
    moveTo: coregraphics.func("CGContextMoveToPoint", c_void, [c_void_p, CGFloat, CGFloat]),
    lineTo: coregraphics.func("CGContextAddLineToPoint", c_void, [c_void_p, CGFloat, CGFloat]),
    closePath: coregraphics.func("CGContextClosePath", c_void, [c_void_p]),
    drawPath: coregraphics.func("CGContextDrawPath", c_void, [c_void_p, c_int]),
    strokePath: coregraphics.func("CGContextStrokePath", c_void, [c_void_p]),
    fillRect: coregraphics.func("CGContextFillRect", c_void, [c_void_p, CGRect]),
    strokeRect: coregraphics.func("CGContextStrokeRectWithWidth", c_void, [c_void_p, CGRect, CGFloat]),
    fillEllipse: coregraphics.func("CGContextFillEllipseInRect", c_void, [c_void_p, CGRect]),
    strokeEllipse: coregraphics.func("CGContextStrokeEllipseInRect", c_void, [c_void_p, CGRect]),
  };

  const selectors = new Map();
  const sel = (name) => {
    let s = selectors.get(name);
    if (s === undefined) selectors.set(name, (s = selRegister(name)));
    return s;
  };
  const cls = (name) => objcGetClass(name);

  const msgSend = (restype, ...argtypes) => {
    const stret = process.arch === "x64" && restype?.prototype instanceof Structure && sizeof(restype) > 16;
    const fn = CFUNCTYPE(restype, id, SEL, ...argtypes)([stret ? "objc_msgSend_stret" : "objc_msgSend", libobjc]);
    return (receiver, selector, ...args) => fn(receiver, sel(selector), ...args);
  };

  const send = msgSend(id);
  const sendVoid = msgSend(c_void);
  const sendIdId = msgSend(id, id, id);
  const sendUInt = msgSend(id, NSUInteger);
  const sendStr = msgSend(id, c_char_p);
  const sendRect = msgSend(id, CGRect);
  const sendDouble2 = msgSend(id, CGFloat, CGFloat);
  const sendDouble4 = msgSend(id, CGFloat, CGFloat, CGFloat, CGFloat);
  const setId = msgSend(c_void, id);
  const setIdId = msgSend(c_void, id, id);
  const setBool = msgSend(c_void, BOOL);
  const setInt = msgSend(c_void, NSInteger);
  const setDouble = msgSend(c_void, CGFloat);
  const getStr = msgSend(c_char_p);
  const getDouble = msgSend(CGFloat);
  const getRect = msgSend(CGRect);
  const getPoint = msgSend(CGPoint);
  const getUShort = msgSend(c_uint16);
  const getUInt = msgSend(NSUInteger);
  const convertPoint = msgSend(CGPoint, CGPoint, id);
  const initWindow = msgSend(id, CGRect, NSUInteger, NSUInteger, BOOL);
  const timerWithInterval = msgSend(id, CGFloat, id, SEL, id, BOOL);
  const drawAtPoint = msgSend(c_void, CGPoint, id);
  const otherEvent = msgSend(id, NSUInteger, CGPoint, NSUInteger, CGFloat, NSInteger, id, c_int16, NSInteger, NSInteger);
  const postEvent = msgSend(c_void, id, BOOL);

  const nsConstant = (library, name) => c_void_p.in_dll(library, name).value;
  const NSRunLoopCommonModes = nsConstant(foundation, "NSRunLoopCommonModes");
  const NSFontAttributeName = nsConstant(appkit, "NSFontAttributeName");
  const NSForegroundColorAttributeName = nsConstant(appkit, "NSForegroundColorAttributeName");

  const ns = (text) => sendStr(cls("NSString"), "stringWithUTF8String:", text);
  const retain = (obj) => (obj ? send(obj, "retain") : nil);
  const release = (obj) => {
    if (obj) sendVoid(obj, "release");
  };

  const impCallbacks = [];
  const imp = (proto, fn) => {
    const cb = proto(fn);
    impCallbacks.push(cb);
    return cb;
  };
  const IMP_v = CFUNCTYPE(c_void, id, SEL);
  const IMP_v_id = CFUNCTYPE(c_void, id, SEL, id);
  const IMP_B = CFUNCTYPE(BOOL, id, SEL);

  const scene = createBox2DScene({ yUp: true });
  if (selfTest) scene.configureSelfTest();

  const pool = poolPush();

  // Cached fonts & colors for crisp CoreText HUD overlays
  const hudFont = retain(sendDouble2(cls("NSFont"), "monospacedDigitSystemFontOfSize:weight:", 12, 0));
  const labelFont = retain(sendDouble2(cls("NSFont"), "monospacedSystemFontOfSize:weight:", 11, 0));
  const hudTopColor = retain(sendDouble4(cls("NSColor"), "colorWithRed:green:blue:alpha:", 0.9, 0.93, 0.96, 1));
  const hudBotColor = retain(sendDouble4(cls("NSColor"), "colorWithRed:green:blue:alpha:", 0.55, 0.58, 0.62, 1));

  const sendIdPairArray = (a, b) => {
    const m = sendUInt(cls("NSMutableArray"), "arrayWithCapacity:", 2n);
    setId(m, "addObject:", a);
    setId(m, "addObject:", b);
    return m;
  };
  const dictWithFontColor = (font, color) => {
    const arrObjs = sendIdPairArray(font, color);
    const arrKeys = sendIdPairArray(NSFontAttributeName, NSForegroundColorAttributeName);
    return sendIdId(cls("NSDictionary"), "dictionaryWithObjects:forKeys:", arrObjs, arrKeys);
  };

  const hudTopAttrs = retain(dictWithFontColor(hudFont, hudTopColor));
  const hudBotAttrs = retain(dictWithFontColor(labelFont, hudBotColor));

  let activeCtx = nil;
  let lastPanViewPt = null;

  const renderer = {
    clear(width, height) {
      if (!activeCtx) return;
      cg.fillColor(activeCtx, 13 / 255, 17 / 255, 23 / 255, 1.0);
      cg.fillRect(activeCtx, NSMakeRect(0, 0, width, height));
    },
    drawLine(x1, y1, x2, y2, hex, alpha, lineWidth) {
      if (!activeCtx) return;
      const [r, g, b] = rgb(hex);
      cg.strokeColor(activeCtx, r, g, b, alpha);
      cg.lineWidth(activeCtx, lineWidth);
      cg.beginPath(activeCtx);
      cg.moveTo(activeCtx, x1, y1);
      cg.lineTo(activeCtx, x2, y2);
      cg.strokePath(activeCtx);
    },
    drawPolygon(coords, fillHex, fillAlpha, strokeHex, strokeAlpha) {
      if (!activeCtx || coords.length < 4) return;
      const [sr, sg, sb] = rgb(strokeHex);
      cg.strokeColor(activeCtx, sr, sg, sb, strokeAlpha);
      cg.lineWidth(activeCtx, 1.5);
      cg.beginPath(activeCtx);
      cg.moveTo(activeCtx, coords[0], coords[1]);
      for (let i = 2; i < coords.length; i += 2) {
        cg.lineTo(activeCtx, coords[i], coords[i + 1]);
      }
      cg.closePath(activeCtx);
      if (fillAlpha > 0) {
        const [fr, fg, fb] = rgb(fillHex);
        cg.fillColor(activeCtx, fr, fg, fb, fillAlpha);
        cg.drawPath(activeCtx, kCGPathFillStroke);
      } else {
        cg.strokePath(activeCtx);
      }
    },
    drawCircle(cx, cy, r, fillHex, fillAlpha, strokeHex, strokeAlpha, spokeX, spokeY) {
      if (!activeCtx) return;
      const rect = NSMakeRect(cx - r, cy - r, r * 2, r * 2);
      if (fillAlpha > 0) {
        const [fr, fg, fb] = rgb(fillHex);
        cg.fillColor(activeCtx, fr, fg, fb, fillAlpha);
        cg.fillEllipse(activeCtx, rect);
      }
      const [sr, sg, sb] = rgb(strokeHex);
      cg.strokeColor(activeCtx, sr, sg, sb, strokeAlpha);
      cg.lineWidth(activeCtx, 1.5);
      cg.strokeEllipse(activeCtx, rect);
      if (spokeX !== undefined && spokeY !== undefined) {
        cg.beginPath(activeCtx);
        cg.moveTo(activeCtx, cx, cy);
        cg.lineTo(activeCtx, spokeX, spokeY);
        cg.strokePath(activeCtx);
      }
    },
    drawCapsule(x1, y1, x2, y2, r, fillHex, fillAlpha, strokeHex, strokeAlpha) {
      if (!activeCtx) return;
      const [fr, fg, fb] = rgb(fillHex);
      cg.save(activeCtx);
      cg.lineCap(activeCtx, kCGLineCapRound);
      cg.lineWidth(activeCtx, r * 2);
      cg.strokeColor(activeCtx, fr, fg, fb, fillAlpha);
      cg.beginPath(activeCtx);
      cg.moveTo(activeCtx, x1, y1);
      cg.lineTo(activeCtx, x2, y2);
      cg.strokePath(activeCtx);
      cg.restore(activeCtx);

      const [sr, sg, sb] = rgb(strokeHex);
      cg.strokeColor(activeCtx, sr, sg, sb, strokeAlpha);
      cg.lineWidth(activeCtx, 1.5);
      cg.strokeEllipse(activeCtx, NSMakeRect(x1 - r, y1 - r, r * 2, r * 2));
      cg.strokeEllipse(activeCtx, NSMakeRect(x2 - r, y2 - r, r * 2, r * 2));
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * r;
      const ny = (dx / len) * r;
      cg.beginPath(activeCtx);
      cg.moveTo(activeCtx, x1 + nx, y1 + ny);
      cg.lineTo(activeCtx, x2 + nx, y2 + ny);
      cg.moveTo(activeCtx, x1 - nx, y1 - ny);
      cg.lineTo(activeCtx, x2 - nx, y2 - ny);
      cg.strokePath(activeCtx);
    },
    drawRectOutline(x, y, w, h, hex, alpha) {
      if (!activeCtx) return;
      const [r, g, b] = rgb(hex);
      cg.strokeColor(activeCtx, r, g, b, alpha);
      cg.strokeRect(activeCtx, NSMakeRect(x, y, w, h), 1.0);
    },
    drawText(x, y, text, hex, alpha) {
      const [r, g, b] = rgb(hex);
      const col = sendDouble4(cls("NSColor"), "colorWithRed:green:blue:alpha:", r, g, b, alpha);
      const attrs = dictWithFontColor(labelFont, col);
      drawAtPoint(ns(text), "drawAtPoint:withAttributes:", NSMakePoint(x, y), attrs);
    },
    drawHud(topText, bottomText, width, height) {
      if (!activeCtx) return;
      cg.fillColor(activeCtx, 16 / 255, 20 / 255, 26 / 255, 0.84);
      cg.fillRect(activeCtx, NSMakeRect(0, height - 32, width, 32));
      cg.fillRect(activeCtx, NSMakeRect(0, 0, width, 28));
      drawAtPoint(ns(topText), "drawAtPoint:withAttributes:", NSMakePoint(12, height - 23), hudTopAttrs);
      drawAtPoint(ns(bottomText), "drawAtPoint:withAttributes:", NSMakePoint(12, 8), hudBotAttrs);
    },
  };

  const defineClass = (name, superclass, methods) => {
    const existing = cls(name);
    if (existing) return existing;
    const k = objcAllocClassPair(cls(superclass), name, 0);
    for (const [selectorName, encoding, fn] of methods) {
      classAddMethod(k, sel(selectorName), fn, encoding);
    }
    objcRegClassPair(k);
    return k;
  };

  const viewPoint = (view, event) => convertPoint(view, "convertPoint:fromView:", getPoint(event, "locationInWindow"), nil);

  const app = send(cls("NSApplication"), "sharedApplication");
  setInt(app, "setActivationPolicy:", hidden ? 1 : 0);

  const stopApplication = () => {
    setId(app, "stop:", nil);
    const ev = otherEvent(
      cls("NSEvent"),
      "otherEventWithType:location:modifierFlags:timestamp:windowNumber:context:subtype:data1:data2:",
      NSEventTypeApplicationDefined,
      NSMakePoint(0, 0),
      0,
      0,
      0,
      nil,
      0,
      0,
      0,
    );
    postEvent(app, "postEvent:atStart:", ev, YES);
  };

  let frameCount = 0;
  let view = nil;

  const ViewClass = defineClass("NodeCtypesBox2DView", "NSView", [
    ["acceptsFirstResponder", "B@:", imp(IMP_B, () => YES)],
    ["isOpaque", "B@:", imp(IMP_B, () => YES)],
    [
      "drawRect:",
      "v@:{CGRect={CGPoint=dd}{CGSize=dd}}",
      imp(IMP_v, (self) => {
        const framePool = poolPush();
        try {
          const nsCtx = send(cls("NSGraphicsContext"), "currentContext");
          activeCtx = nsCtx ? send(nsCtx, "CGContext") : nil;
          if (!activeCtx) return;
          const bounds = getRect(self, "bounds");
          scene.render(renderer, bounds.size.width, bounds.size.height);
        } finally {
          activeCtx = nil;
          poolPop(framePool);
        }
      }),
    ],
    [
      "mouseDown:",
      "v@:@",
      imp(IMP_v_id, (self, _cmd, ev) => {
        const pt = viewPoint(self, ev);
        const shift = (getUInt(ev, "modifierFlags") & NSEventModifierFlagShift) !== 0n;
        if (shift) {
          lastPanViewPt = { x: pt.x, y: pt.y };
        } else {
          scene.onLeftClick(pt.x, pt.y);
        }
      }),
    ],
    [
      "rightMouseDown:",
      "v@:@",
      imp(IMP_v_id, (self, _cmd, ev) => {
        const pt = viewPoint(self, ev);
        scene.onRightClick(pt.x, pt.y);
      }),
    ],
    [
      "otherMouseDown:",
      "v@:@",
      imp(IMP_v_id, (self, _cmd, ev) => {
        const pt = viewPoint(self, ev);
        lastPanViewPt = { x: pt.x, y: pt.y };
      }),
    ],
    [
      "mouseDragged:",
      "v@:@",
      imp(IMP_v_id, (self, _cmd, ev) => {
        const pt = viewPoint(self, ev);
        if (lastPanViewPt && (getUInt(ev, "modifierFlags") & NSEventModifierFlagShift) !== 0n) {
          scene.onPanDelta(pt.x - lastPanViewPt.x, pt.y - lastPanViewPt.y);
          lastPanViewPt = { x: pt.x, y: pt.y };
        } else {
          scene.onMouseMove(pt.x, pt.y);
        }
      }),
    ],
    [
      "otherMouseDragged:",
      "v@:@",
      imp(IMP_v_id, (self, _cmd, ev) => {
        const pt = viewPoint(self, ev);
        if (lastPanViewPt) {
          scene.onPanDelta(pt.x - lastPanViewPt.x, pt.y - lastPanViewPt.y);
        }
        lastPanViewPt = { x: pt.x, y: pt.y };
      }),
    ],
    [
      "mouseMoved:",
      "v@:@",
      imp(IMP_v_id, (self, _cmd, ev) => {
        const pt = viewPoint(self, ev);
        scene.onMouseMove(pt.x, pt.y);
      }),
    ],
    [
      "scrollWheel:",
      "v@:@",
      imp(IMP_v_id, (self, _cmd, ev) => {
        const pt = viewPoint(self, ev);
        const delta = getDouble(ev, "scrollingDeltaY");
        scene.onZoom(pt.x, pt.y, delta);
      }),
    ],
    [
      "keyDown:",
      "v@:@",
      imp(IMP_v_id, (_self, _cmd, ev) => {
        const code = getUShort(ev, "keyCode");
        const special = MAC_KEYCODES.get(code);
        if (special === "escape") return stopApplication();
        if (special === "f1") return scene.toggleDebug("drawShapes");
        if (special === "f2") return scene.toggleDebug("drawBounds");
        if (special === "f3") return scene.toggleDebug("drawContacts");
        if (special === "f4") return scene.toggleDebug("drawMass");
        if (special === "f5") return scene.toggleDebug("drawIslands");
        if (special === "f6") return scene.toggleDebug("drawGraphColors");

        const chars = getStr(send(ev, "charactersIgnoringModifiers"), "UTF8String") || "";
        const ch = chars.toLowerCase();
        if (ch >= "1" && ch <= "5") return scene.setTool(Number(ch) - 1);
        if (ch === "q") return scene.setPreset("pyramid");
        if (ch === "w") return scene.setPreset("domino");
        if (ch === "e") return scene.setPreset("tower");
        if (ch === "r") return scene.reset();
        if (ch === " ") return scene.togglePause();
        if (ch === "s") return scene.singleStep();
        if (ch === "g") return scene.cycleGravity();
      }),
    ],
  ]);

  const ControllerClass = defineClass("NodeCtypesBox2DController", "NSObject", [
    ["windowWillClose:", "v@:@", imp(IMP_v_id, () => stopApplication())],
    [
      "tick:",
      "v@:@",
      imp(IMP_v_id, () => {
        scene.step();
        if (hidden) {
          send(view, "display");
        } else {
          setBool(view, "setNeedsDisplay:", YES);
        }
        frameCount++;
        if (frameCount >= maxFrames) {
          stopApplication();
        }
      }),
    ],
  ]);

  const controller = send(send(ControllerClass, "alloc"), "init");
  const window = initWindow(
    send(cls("NSWindow"), "alloc"),
    "initWithContentRect:styleMask:backing:defer:",
    NSMakeRect(0, 0, winW, winH),
    NSWindowStyleMaskDefault,
    NSBackingStoreBuffered,
    NO,
  );
  setBool(window, "setReleasedWhenClosed:", NO);
  setId(window, "setTitle:", ns("Box2D v3 + macOS AppKit NSView / CoreGraphics (node-ctypes)"));
  setBool(window, "setAcceptsMouseMovedEvents:", YES);
  setId(window, "setDelegate:", controller);

  view = sendRect(send(ViewClass, "alloc"), "initWithFrame:", NSMakeRect(0, 0, winW, winH));
  setId(window, "setContentView:", view);
  setId(window, "makeFirstResponder:", view);
  release(view);

  if (hidden) {
    setDouble(window, "setAlphaValue:", 0.0);
    setId(window, "orderBack:", nil);
  } else {
    sendVoid(window, "center");
    setId(window, "makeKeyAndOrderFront:", nil);
    setBool(app, "activateIgnoringOtherApps:", YES);
  }

  const timer = retain(
    timerWithInterval(cls("NSTimer"), "timerWithTimeInterval:target:selector:userInfo:repeats:", 1 / 60, controller, sel("tick:"), nil, YES),
  );
  setIdId(send(cls("NSRunLoop"), "currentRunLoop"), "addTimer:forMode:", timer, NSRunLoopCommonModes);

  try {
    sendVoid(app, "run");

    if (selfTest) {
      const m = scene.getMetrics();
      assert.ok(frameCount >= 5, `expected at least 5 frames, got ${frameCount}`);
      assert.ok(m.drawCalls > 0, `expected non-zero NSView drawCalls, got ${m.drawCalls}`);
      assert.ok(m.rayHits > 0, `expected raycast hits, got ${m.rayHits}`);
      assert.ok(m.callbackKinds.has("sp"), "expected solid polygon callback");
      assert.ok(m.callbackKinds.has("sc"), "expected solid circle callback");
      assert.ok(m.callbackKinds.has("cap"), "expected solid capsule callback");
      assert.ok(m.callbackKinds.has("bb"), "expected AABB callback");
      console.log(
        `Self-test OK: Box2D v${m.version} + macOS AppKit NSView/CGContext, ${m.drawCalls} drawCalls (${[...m.callbackKinds].join(",")}), ${m.rayHits} ray hits`,
      );
    }
  } finally {
    sendVoid(timer, "invalidate");
    release(timer);
    setId(window, "setDelegate:", nil);
    setId(app, "setDelegate:", nil);
    setId(window, "orderOut:", nil);
    release(window);
    release(controller);
    release(hudTopAttrs);
    release(hudBotAttrs);
    release(hudTopColor);
    release(hudBotColor);
    release(hudFont);
    release(labelFont);
    poolPop(pool);
    for (const cb of impCallbacks) cb.release();
    impCallbacks.length = 0;
    scene.dispose();
    for (const lib of [appkit, coregraphics, foundation, libobjc]) lib.close();
  }
  void selGetName;
}
