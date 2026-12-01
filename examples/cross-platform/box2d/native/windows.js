/**
 * windows.js - Native Windows Win32 + double-buffered GDI+ backend
 * (user32.dll + gdi32.dll + gdiplus.dll + kernel32.dll) for Box2D v3 physics.
 *
 * Uses zero third-party libraries: renders anti-aliased, true ARGB translucent
 * polygons, circles, capsules, grid lines, and HUD bars through Windows GDI+.
 */

import assert from "node:assert/strict";
import {
  Structure,
  WINFUNCTYPE,
  WinDLL,
  array,
  byref,
  c_char_p,
  c_float,
  c_int,
  c_uint,
  c_uint32,
  c_void,
  c_void_p,
  sizeof,
  wintypes,
} from "node-ctypes";
import { createBox2DScene } from "../scene.js";

const {
  BOOL,
  BYTE,
  DWORD,
  HANDLE,
  HBRUSH,
  HDC,
  HICON,
  HINSTANCE,
  HMENU,
  HWND,
  INT,
  LPARAM,
  LPCWSTR,
  LPVOID,
  LRESULT,
  MSG,
  POINT,
  RECT,
  UINT,
  WPARAM,
} = wintypes;

const WNDPROC = WINFUNCTYPE(LRESULT, HWND, UINT, WPARAM, LPARAM);

class WNDCLASSEXW extends Structure {
  static _fields_ = [
    ["cbSize", UINT],
    ["style", UINT],
    ["lpfnWndProc", WNDPROC],
    ["cbClsExtra", INT],
    ["cbWndExtra", INT],
    ["hInstance", HINSTANCE],
    ["hIcon", HICON],
    ["hCursor", HANDLE],
    ["hbrBackground", HBRUSH],
    ["lpszMenuName", LPCWSTR],
    ["lpszClassName", LPCWSTR],
    ["hIconSm", HICON],
  ];
}

class PAINTSTRUCT extends Structure {
  static _fields_ = [
    ["hdc", HDC],
    ["fErase", BOOL],
    ["rcPaint", RECT],
    ["fRestore", BOOL],
    ["fIncUpdate", BOOL],
    ["rgbReserved", array(BYTE, 32)],
  ];
}

class GdiplusStartupInput extends Structure {
  static _fields_ = [
    ["GdiplusVersion", c_uint32],
    ["DebugEventCallback", c_void_p],
    ["SuppressBackgroundThread", BOOL],
    ["SuppressExternalCodecs", BOOL],
  ];
}

class GpPointF extends Structure {
  static _fields_ = [
    ["x", c_float],
    ["y", c_float],
  ];
}

const WM_DESTROY = 0x0002;
const WM_PAINT = 0x000f;
const WM_ERASEBKGND = 0x0014;
const WM_KEYDOWN = 0x0100;
const WM_TIMER = 0x0113;
const WM_MOUSEMOVE = 0x0200;
const WM_LBUTTONDOWN = 0x0201;
const WM_RBUTTONDOWN = 0x0204;
const WM_MBUTTONDOWN = 0x0207;
const WM_MOUSEWHEEL = 0x020a;

const WS_OVERLAPPEDWINDOW = 0x00cf0000;
const SW_SHOW = 5;
const SW_HIDE = 0;
const CW_USEDEFAULT = 0x80000000 | 0;
const SRCCOPY = 0x00cc0020;
const TRANSPARENT = 1;
const DEFAULT_GUI_FONT = 17;
const MK_LBUTTON = 0x0001;
const MK_MBUTTON = 0x0010;
const MK_SHIFT = 0x0004;

const VK_SPACE = 0x20;
const VK_ESCAPE = 0x1b;
const VK_F1 = 0x70;
const VK_F6 = 0x75;

// GDI+ Flat C API constants (gdiplusenums.h)
const FillModeAlternate = 0;
const UnitPixel = 2;
const LineCapRound = 2;
const SmoothingModeAntiAlias = 4;

function toColorRef(hex24) {
  const r = (hex24 >> 16) & 255;
  const g = (hex24 >> 8) & 255;
  const b = hex24 & 255;
  return ((b << 16) | (g << 8) | r) >>> 0;
}

function toArgb(hex24, alpha = 1.0) {
  const a = Math.max(0, Math.min(255, Math.round(alpha * 255)));
  return ((a << 24) | (hex24 & 0xffffff)) >>> 0;
}

function lowWordSigned(lp) {
  const n = Number(BigInt(lp) & 0xffffn);
  return n >= 0x8000 ? n - 0x10000 : n;
}

function highWordSigned(lp) {
  const n = Number((BigInt(lp) >> 16n) & 0xffffn);
  return n >= 0x8000 ? n - 0x10000 : n;
}

export function runNativeBox2D(options = {}) {
  const selfTest = Boolean(options.selfTest);
  const hidden = Boolean(options.hidden) || selfTest;
  const maxFrames = options.frames ?? (selfTest ? 5 : Infinity);
  const winW = selfTest ? 640 : 1280;
  const winH = selfTest ? 480 : 800;

  const kernel32 = new WinDLL("kernel32.dll");
  const user32 = new WinDLL("user32.dll");
  const gdi32 = new WinDLL("gdi32.dll");
  const gdiplus = new WinDLL("gdiplus.dll");

  const GetModuleHandleW = kernel32.func("GetModuleHandleW", HINSTANCE, [LPCWSTR]);
  const RegisterClassExW = user32.func("RegisterClassExW", c_uint32, [c_void_p]);
  const UnregisterClassW = user32.func("UnregisterClassW", BOOL, [LPCWSTR, HINSTANCE]);
  const CreateWindowExW = user32.func("CreateWindowExW", HWND, [DWORD, LPCWSTR, LPCWSTR, DWORD, INT, INT, INT, INT, HWND, HMENU, HINSTANCE, LPVOID]);
  const DestroyWindow = user32.func("DestroyWindow", BOOL, [HWND]);
  const ShowWindow = user32.func("ShowWindow", BOOL, [HWND, INT]);
  const UpdateWindow = user32.func("UpdateWindow", BOOL, [HWND]);
  const GetDC = user32.func("GetDC", HDC, [HWND]);
  const ReleaseDC = user32.func("ReleaseDC", INT, [HWND, HDC]);
  const ScreenToClient = user32.func("ScreenToClient", BOOL, [HWND, c_void_p]);
  const GetClientRect = user32.func("GetClientRect", BOOL, [HWND, c_void_p]);
  const InvalidateRect = user32.func("InvalidateRect", BOOL, [HWND, c_void_p, BOOL]);
  const SetTimer = user32.func("SetTimer", c_void_p, [HWND, c_void_p, UINT, LPVOID]);
  const KillTimer = user32.func("KillTimer", BOOL, [HWND, c_void_p]);
  const BeginPaint = user32.func("BeginPaint", HDC, [HWND, c_void_p]);
  const EndPaint = user32.func("EndPaint", BOOL, [HWND, c_void_p]);
  const GetMessageW = user32.func("GetMessageW", BOOL, [c_void_p, HWND, UINT, UINT]);
  const TranslateMessage = user32.func("TranslateMessage", BOOL, [c_void_p]);
  const DispatchMessageW = user32.func("DispatchMessageW", LRESULT, [c_void_p]);
  const PostQuitMessage = user32.func("PostQuitMessage", c_void, [INT]);
  const DefWindowProcW = user32.func("DefWindowProcW", LRESULT, [HWND, UINT, WPARAM, LPARAM]);
  const LoadCursorW = user32.func("LoadCursorW", HANDLE, [HINSTANCE, c_void_p]);

  const CreateCompatibleDC = gdi32.func("CreateCompatibleDC", HDC, [HDC]);
  const DeleteDC = gdi32.func("DeleteDC", BOOL, [HDC]);
  const CreateCompatibleBitmap = gdi32.func("CreateCompatibleBitmap", HANDLE, [HDC, INT, INT]);
  const SelectObject = gdi32.func("SelectObject", HANDLE, [HDC, HANDLE]);
  const DeleteObject = gdi32.func("DeleteObject", BOOL, [HANDLE]);
  const GetStockObject = gdi32.func("GetStockObject", HANDLE, [INT]);
  const SetBkMode = gdi32.func("SetBkMode", INT, [HDC, INT]);
  const SetTextColor = gdi32.func("SetTextColor", DWORD, [HDC, DWORD]);
  const TextOutA = gdi32.func("TextOutA", BOOL, [HDC, INT, INT, c_char_p, INT]);
  const BitBlt = gdi32.func("BitBlt", BOOL, [HDC, INT, INT, INT, INT, HDC, INT, INT, DWORD]);

  const GdiplusStartup = gdiplus.func("GdiplusStartup", c_int, [c_void_p, c_void_p, c_void_p]);
  const GdiplusShutdown = gdiplus.func("GdiplusShutdown", c_void, [c_void_p]);
  const GdipCreateFromHDC = gdiplus.func("GdipCreateFromHDC", c_int, [HDC, c_void_p]);
  const GdipDeleteGraphics = gdiplus.func("GdipDeleteGraphics", c_int, [c_void_p]);
  const GdipSetSmoothingMode = gdiplus.func("GdipSetSmoothingMode", c_int, [c_void_p, c_int]);
  const GdipGraphicsClear = gdiplus.func("GdipGraphicsClear", c_int, [c_void_p, c_uint32]);
  const GdipCreateSolidFill = gdiplus.func("GdipCreateSolidFill", c_int, [c_uint32, c_void_p]);
  const GdipDeleteBrush = gdiplus.func("GdipDeleteBrush", c_int, [c_void_p]);
  const GdipCreatePen1 = gdiplus.func("GdipCreatePen1", c_int, [c_uint32, c_float, c_int, c_void_p]);
  const GdipDeletePen = gdiplus.func("GdipDeletePen", c_int, [c_void_p]);
  const GdipSetPenStartCap = gdiplus.func("GdipSetPenStartCap", c_int, [c_void_p, c_int]);
  const GdipSetPenEndCap = gdiplus.func("GdipSetPenEndCap", c_int, [c_void_p, c_int]);
  const GdipDrawLine = gdiplus.func("GdipDrawLine", c_int, [c_void_p, c_void_p, c_float, c_float, c_float, c_float]);
  const GdipFillPolygon = gdiplus.func("GdipFillPolygon", c_int, [c_void_p, c_void_p, c_void_p, c_int, c_int]);
  const GdipDrawPolygon = gdiplus.func("GdipDrawPolygon", c_int, [c_void_p, c_void_p, c_void_p, c_int]);
  const GdipFillEllipse = gdiplus.func("GdipFillEllipse", c_int, [c_void_p, c_void_p, c_float, c_float, c_float, c_float]);
  const GdipDrawEllipse = gdiplus.func("GdipDrawEllipse", c_int, [c_void_p, c_void_p, c_float, c_float, c_float, c_float]);
  const GdipFillRectangle = gdiplus.func("GdipFillRectangle", c_int, [c_void_p, c_void_p, c_float, c_float, c_float, c_float]);
  const GdipDrawRectangle = gdiplus.func("GdipDrawRectangle", c_int, [c_void_p, c_void_p, c_float, c_float, c_float, c_float]);

  const gdipToken = new c_void_p();
  const gdipInput = new GdiplusStartupInput(1, null, 0, 0);
  assert.equal(GdiplusStartup(byref(gdipToken), byref(gdipInput), null), 0, "GdiplusStartup failed");

  const scene = createBox2DScene({ yUp: false });
  if (selfTest) scene.configureSelfTest();

  const gpOut = new c_void_p();
  const brushOut = new c_void_p();
  const penOut = new c_void_p();
  const polyPoints = array(GpPointF, 16)();
  const uiFont = GetStockObject(DEFAULT_GUI_FONT);

  let activeG = null;
  let pendingText = [];
  let frameCount = 0;
  let lastPan = null;

  const withBrush = (argb, fn) => {
    if (GdipCreateSolidFill(argb, byref(brushOut)) !== 0) return;
    const brush = brushOut.value;
    try {
      fn(brush);
    } finally {
      GdipDeleteBrush(brush);
    }
  };

  const withPen = (argb, width, fn) => {
    if (GdipCreatePen1(argb, width, UnitPixel, byref(penOut)) !== 0) return;
    const pen = penOut.value;
    try {
      fn(pen);
    } finally {
      GdipDeletePen(pen);
    }
  };

  const renderer = {
    clear() {
      GdipGraphicsClear(activeG, toArgb(0x0d1117, 1.0));
    },
    drawLine(x1, y1, x2, y2, hex, alpha, lineWidth) {
      withPen(toArgb(hex, alpha), lineWidth, (pen) => {
        GdipDrawLine(activeG, pen, x1, y1, x2, y2);
      });
    },
    drawPolygon(coords, fillHex, fillAlpha, strokeHex, strokeAlpha) {
      const count = Math.min(16, Math.floor(coords.length / 2));
      if (count < 3) return;
      for (let i = 0; i < count; i++) {
        polyPoints[i].x = coords[i * 2];
        polyPoints[i].y = coords[i * 2 + 1];
      }
      if (fillAlpha > 0) {
        withBrush(toArgb(fillHex, fillAlpha), (brush) => {
          GdipFillPolygon(activeG, brush, polyPoints, count, FillModeAlternate);
        });
      }
      withPen(toArgb(strokeHex, strokeAlpha), 1.5, (pen) => {
        GdipDrawPolygon(activeG, pen, polyPoints, count);
      });
    },
    drawCircle(cx, cy, r, fillHex, fillAlpha, strokeHex, strokeAlpha, spokeX, spokeY) {
      const sr = Math.max(1, r);
      const x = cx - sr;
      const y = cy - sr;
      const d = sr * 2;
      if (fillAlpha > 0) {
        withBrush(toArgb(fillHex, fillAlpha), (brush) => {
          GdipFillEllipse(activeG, brush, x, y, d, d);
        });
      }
      withPen(toArgb(strokeHex, strokeAlpha), 1.5, (pen) => {
        GdipDrawEllipse(activeG, pen, x, y, d, d);
        if (spokeX !== undefined && spokeY !== undefined) {
          GdipDrawLine(activeG, pen, cx, cy, spokeX, spokeY);
        }
      });
    },
    drawCapsule(x1, y1, x2, y2, r, fillHex, fillAlpha, strokeHex, strokeAlpha) {
      const sr = Math.max(1, r);
      withPen(toArgb(fillHex, fillAlpha), sr * 2, (capPen) => {
        GdipSetPenStartCap(capPen, LineCapRound);
        GdipSetPenEndCap(capPen, LineCapRound);
        GdipDrawLine(activeG, capPen, x1, y1, x2, y2);
      });
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * sr;
      const ny = (dx / len) * sr;
      withPen(toArgb(strokeHex, strokeAlpha), 1.5, (pen) => {
        GdipDrawEllipse(activeG, pen, x1 - sr, y1 - sr, sr * 2, sr * 2);
        GdipDrawEllipse(activeG, pen, x2 - sr, y2 - sr, sr * 2, sr * 2);
        GdipDrawLine(activeG, pen, x1 + nx, y1 + ny, x2 + nx, y2 + ny);
        GdipDrawLine(activeG, pen, x1 - nx, y1 - ny, x2 - nx, y2 - ny);
      });
    },
    drawRectOutline(x, y, w, h, hex, alpha) {
      withPen(toArgb(hex, alpha), 1.0, (pen) => {
        GdipDrawRectangle(activeG, pen, x, y, Math.max(1, w), Math.max(1, h));
      });
    },
    drawText(x, y, text, hex) {
      pendingText.push({ x: Math.round(x), y: Math.round(y), text, hex });
    },
    drawHud(topText, bottomText, width, height) {
      withBrush(toArgb(0x10141a, 0.86), (brush) => {
        GdipFillRectangle(activeG, brush, 0, 0, width, 30);
        GdipFillRectangle(activeG, brush, 0, height - 28, width, 28);
      });
      pendingText.push({ x: 10, y: 7, text: topText, hex: 0xe6edf3 });
      pendingText.push({ x: 10, y: Math.round(height) - 21, text: bottomText, hex: 0x8b949e });
    },
  };

  const renderToDC = (hdc, w, h, blit) => {
    if (w <= 0 || h <= 0) return;
    const memDC = CreateCompatibleDC(hdc);
    const bmp = CreateCompatibleBitmap(hdc, w, h);
    const oldBmp = SelectObject(memDC, bmp);
    pendingText = [];
    try {
      assert.equal(GdipCreateFromHDC(memDC, byref(gpOut)), 0, "GdipCreateFromHDC failed");
      activeG = gpOut.value;
      try {
        GdipSetSmoothingMode(activeG, SmoothingModeAntiAlias);
        scene.render(renderer, w, h);
      } finally {
        GdipDeleteGraphics(activeG);
        activeG = null;
      }

      if (pendingText.length > 0) {
        const oldFont = SelectObject(memDC, uiFont);
        SetBkMode(memDC, TRANSPARENT);
        for (const item of pendingText) {
          SetTextColor(memDC, toColorRef(item.hex));
          TextOutA(memDC, item.x, item.y, item.text, Buffer.byteLength(item.text, "utf8"));
        }
        SelectObject(memDC, oldFont);
      }

      if (blit) BitBlt(hdc, 0, 0, w, h, memDC, 0, 0, SRCCOPY);
    } finally {
      pendingText = [];
      SelectObject(memDC, oldBmp);
      DeleteObject(bmp);
      DeleteDC(memDC);
    }
  };

  const wndProc = WNDPROC((hwnd, msg, wParam, lParam) => {
    switch (msg) {
      case WM_ERASEBKGND:
        return 1n;
      case WM_TIMER:
        scene.step();
        if (hidden) {
          const hdc = GetDC(hwnd);
          if (hdc) {
            try {
              renderToDC(hdc, winW, winH, false);
            } finally {
              ReleaseDC(hwnd, hdc);
            }
          }
        } else {
          InvalidateRect(hwnd, null, 0);
        }
        frameCount++;
        if (frameCount >= maxFrames) DestroyWindow(hwnd);
        return 0n;
      case WM_PAINT: {
        const ps = new PAINTSTRUCT();
        const hdc = BeginPaint(hwnd, byref(ps));
        try {
          const rc = new RECT();
          GetClientRect(hwnd, byref(rc));
          const w = Number(rc.right) - Number(rc.left);
          const h = Number(rc.bottom) - Number(rc.top);
          renderToDC(hdc, w, h, true);
        } finally {
          EndPaint(hwnd, byref(ps));
        }
        return 0n;
      }
      case WM_LBUTTONDOWN: {
        const x = lowWordSigned(lParam);
        const y = highWordSigned(lParam);
        if ((Number(wParam) & MK_SHIFT) !== 0) lastPan = { x, y };
        else scene.onLeftClick(x, y);
        return 0n;
      }
      case WM_RBUTTONDOWN:
        scene.onRightClick(lowWordSigned(lParam), highWordSigned(lParam));
        return 0n;
      case WM_MBUTTONDOWN:
        lastPan = { x: lowWordSigned(lParam), y: highWordSigned(lParam) };
        return 0n;
      case WM_MOUSEMOVE: {
        const x = lowWordSigned(lParam);
        const y = highWordSigned(lParam);
        const flags = Number(wParam);
        if (lastPan && ((flags & MK_MBUTTON) !== 0 || ((flags & MK_LBUTTON) !== 0 && (flags & MK_SHIFT) !== 0))) {
          scene.onPanDelta(x - lastPan.x, y - lastPan.y);
          lastPan = { x, y };
        } else {
          lastPan = null;
          scene.onMouseMove(x, y);
        }
        return 0n;
      }
      case WM_MOUSEWHEEL: {
        const delta = highWordSigned(wParam) / 120;
        const pt = new POINT(lowWordSigned(lParam), highWordSigned(lParam));
        ScreenToClient(hwnd, byref(pt));
        scene.onZoom(Number(pt.x), Number(pt.y), delta);
        return 0n;
      }
      case WM_KEYDOWN: {
        const vk = Number(wParam);
        if (vk === VK_ESCAPE) {
          DestroyWindow(hwnd);
          return 0n;
        }
        if (vk >= 0x31 && vk <= 0x35) scene.setTool(vk - 0x31);
        else if (vk === 0x51) scene.setPreset("pyramid");
        else if (vk === 0x57) scene.setPreset("domino");
        else if (vk === 0x45) scene.setPreset("tower");
        else if (vk === 0x52) scene.reset();
        else if (vk === VK_SPACE) scene.togglePause();
        else if (vk === 0x53) scene.singleStep();
        else if (vk === 0x47) scene.cycleGravity();
        else if (vk >= VK_F1 && vk <= VK_F6) {
          const flags = ["drawShapes", "drawBounds", "drawContacts", "drawMass", "drawIslands", "drawGraphColors"];
          scene.toggleDebug(flags[vk - VK_F1]);
        }
        return 0n;
      }
      case WM_DESTROY:
        KillTimer(hwnd, 1);
        PostQuitMessage(0);
        return 0n;
      default:
        return DefWindowProcW(hwnd, msg, wParam, lParam);
    }
  });

  const hInstance = GetModuleHandleW(null);
  const className = "NodeCtypesBox2DGDIPlus";
  const wc = new WNDCLASSEXW();
  wc.cbSize = sizeof(WNDCLASSEXW);
  wc.lpfnWndProc = wndProc;
  wc.hInstance = hInstance;
  wc.hCursor = LoadCursorW(null, 32512n); // IDC_ARROW
  wc.lpszClassName = className;

  assert.ok(RegisterClassExW(byref(wc)) !== 0, "RegisterClassExW failed");
  const hwnd = CreateWindowExW(
    0,
    className,
    "Box2D v3 + Win32 GDI+ (node-ctypes)",
    WS_OVERLAPPEDWINDOW,
    CW_USEDEFAULT,
    CW_USEDEFAULT,
    winW,
    winH,
    null,
    null,
    hInstance,
    null,
  );
  assert.ok(hwnd, "CreateWindowExW failed");

  try {
    ShowWindow(hwnd, hidden ? SW_HIDE : SW_SHOW);
    UpdateWindow(hwnd);
    SetTimer(hwnd, 1, 16, null);

    const msg = new MSG();
    while (Number(GetMessageW(byref(msg), null, 0, 0)) > 0) {
      TranslateMessage(byref(msg));
      DispatchMessageW(byref(msg));
    }

    if (selfTest) {
      const m = scene.getMetrics();
      assert.ok(m.drawCalls > 0);
      assert.ok(m.rayHits > 0);
      console.log(
        `Self-test OK: Box2D v${m.version} + Win32 GDI+, ${m.drawCalls} drawCalls (${[...m.callbackKinds].join(",")}), ${m.rayHits} ray hits`,
      );
    }
  } finally {
    UnregisterClassW(className, hInstance);
    wndProc.release();
    scene.dispose();
    GdiplusShutdown(gdipToken.value);
    gdiplus.close();
    gdi32.close();
    user32.close();
    kernel32.close();
  }
}
