// Functional definitions, object initializers, create() and toObject() are Node APIs.
import assert from "node:assert";
import { describe, it } from "node:test";
import { inspect } from "node:util";
import * as ctypes from "node-ctypes";

describe("Node functional aggregate and object conversion APIs", function () {
  it("should create and use simple struct", function () {
    const Point = ctypes.struct({
      x: ctypes.c_int32,
      y: ctypes.c_int32,
    });

    const p = Point.create({ x: 10, y: 20 });
    assert.strictEqual(Point.get(p, "x"), 10);
    assert.strictEqual(Point.get(p, "y"), 20);

    Point.set(p, "x", 100);
    assert.strictEqual(Point.get(p, "x"), 100);
  });

  it("should have correct size and alignment", function () {
    const Point = ctypes.struct({
      x: ctypes.c_int32,
      y: ctypes.c_int32,
    });

    assert.strictEqual(Point.size, 8);
  });

  it("should support nested structs with dot notation", function () {
    const Point = ctypes.struct({
      x: ctypes.c_int32,
      y: ctypes.c_int32,
    });

    const Rectangle = ctypes.struct({
      topLeft: Point,
      bottomRight: Point,
      color: ctypes.c_uint32,
    });

    const rect = Rectangle.create({
      topLeft: { x: 0, y: 0 },
      bottomRight: { x: 100, y: 200 },
      color: 0xff0000,
    });

    assert.strictEqual(Rectangle.get(rect, "topLeft.x"), 0);
    assert.strictEqual(Rectangle.get(rect, "topLeft.y"), 0);
    assert.strictEqual(Rectangle.get(rect, "bottomRight.x"), 100);
    assert.strictEqual(Rectangle.get(rect, "bottomRight.y"), 200);
    assert.strictEqual(Rectangle.get(rect, "color"), 0xff0000);
  });

  it("should also support bitfield() helper function", function () {
    // Alternative syntax with bitfield() helper
    const Flags = ctypes.struct({
      enabled: ctypes.bitfield(ctypes.c_uint32, 1),
      mode: ctypes.bitfield(ctypes.c_uint32, 3),
    });

    const f = Flags.create({ enabled: 1, mode: 5 });

    assert.strictEqual(Flags.get(f, "enabled"), 1);
    assert.strictEqual(Flags.get(f, "mode"), 5);
  });

  it("should support nested anonymous structures", function () {
    const Coords = ctypes.struct({
      x: ctypes.c_int32,
      y: ctypes.c_int32,
    });

    const Entity = ctypes.struct({
      id: ctypes.c_uint32,
      pos: { type: Coords, anonymous: true },
      health: ctypes.c_int32,
    });

    const ent = Entity.create({
      id: 1,
      x: 100,
      y: 200,
      health: 100,
    });

    assert.strictEqual(Entity.get(ent, "id"), 1);
    assert.strictEqual(Entity.get(ent, "x"), 100); // From anonymous Coords
    assert.strictEqual(Entity.get(ent, "y"), 200); // From anonymous Coords
    assert.strictEqual(Entity.get(ent, "health"), 100);
  });

  it("should support packed structs", function () {
    const Unpacked = ctypes.struct({
      a: ctypes.c_uint8,
      b: ctypes.c_uint32,
      c: ctypes.c_uint8,
    });

    const Packed = ctypes.struct(
      {
        a: ctypes.c_uint8,
        b: ctypes.c_uint32,
        c: ctypes.c_uint8,
      },
      { packed: true },
    );

    // Unpacked has padding for alignment
    assert(Unpacked.size >= 6); // At least 1 + 4 + 1

    // Packed has no padding
    assert.strictEqual(Packed.size, 6); // Exactly 1 + 4 + 1
  });

  it("should support arrays in struct fields", function () {
    const IntArray10 = ctypes.array(ctypes.c_int32, 10);

    const Data = ctypes.struct({
      count: ctypes.c_int32,
      values: IntArray10,
    });

    const data = Data.create({
      count: 3,
      values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    });

    assert.strictEqual(Data.get(data, "count"), 3);

    // Access array field
    const values = Data.get(data, "values");
    assert.strictEqual(values[0], 1);
    assert.strictEqual(values[9], 10);
  });

  it("should convert struct to/from JavaScript object", function () {
    const Point = ctypes.struct({
      x: ctypes.c_int32,
      y: ctypes.c_int32,
    });

    const Rectangle = ctypes.struct({
      topLeft: Point,
      bottomRight: Point,
    });

    const rect = Rectangle.create({
      topLeft: { x: 0, y: 0 },
      bottomRight: { x: 100, y: 200 },
    });

    const obj = Rectangle.toObject(rect);
    assert.deepStrictEqual(obj, {
      topLeft: { x: 0, y: 0 },
      bottomRight: { x: 100, y: 200 },
    });
  });

  it("should support class extends Structure with positional args and properties", function () {
    class PointCls extends ctypes.Structure {
      static _fields_ = [
        ["x", ctypes.c_int],
        ["y", ctypes.c_int],
      ];
    }

    const p = new PointCls(10, 20);
    assert.strictEqual(p.x, 10);
    assert.strictEqual(p.y, 20);

    const p2 = PointCls.create({ x: 1, y: 2 });
    assert.ok(p2 instanceof PointCls);
    assert.strictEqual(p2.x, 1);
  });

  it("should support anonymous nested fields via static _anonymous_", function () {
    const Inner = ctypes.struct({ a: ctypes.c_int32, b: ctypes.c_int32 });
    class OuterCls extends ctypes.Structure {
      static _fields_ = { inner: Inner, tag: ctypes.c_int32 };
      static _anonymous_ = ["inner"];
    }

    const o = new OuterCls({ a: 5, b: 6, tag: 9 });
    assert.strictEqual(o.a, 5);
    assert.strictEqual(o.b, 6);
    assert.strictEqual(o.tag, 9);
  });

  it("should support Union subclassing", function () {
    class UCls extends ctypes.Union {
      static _fields_ = [
        ["i", ctypes.c_int32],
        ["f", ctypes.c_float],
      ];
    }
    const u = UCls.create({ f: 2.5 });
    assert.ok(u.i !== undefined);
  });

  it("should handle 3-level nested structs", function () {
    const Point2D = ctypes.struct({ x: ctypes.c_int32, y: ctypes.c_int32 });
    const Point3D = ctypes.struct({ point2d: Point2D, z: ctypes.c_int32 });
    const BoundingBox = ctypes.struct({ min: Point3D, max: Point3D });

    const bbox = BoundingBox.create();
    bbox.min.point2d.x = 10;
    bbox.min.point2d.y = 20;
    bbox.min.z = 30;
    bbox.max.point2d.x = 100;
    bbox.max.point2d.y = 200;
    bbox.max.z = 300;

    assert.strictEqual(bbox.min.point2d.x, 10);
    assert.strictEqual(bbox.min.point2d.y, 20);
    assert.strictEqual(bbox.min.z, 30);
    assert.strictEqual(bbox.max.point2d.x, 100);
    assert.strictEqual(bbox.max.point2d.y, 200);
    assert.strictEqual(bbox.max.z, 300);
  });

  it("should calculate correct size for nested structs", function () {
    const Inner = ctypes.struct({ value: ctypes.c_int32 });
    const Middle = ctypes.struct({ inner: Inner, extra: ctypes.c_int32 });
    const Outer = ctypes.struct({ middle: Middle, final: ctypes.c_int32 });

    assert.strictEqual(ctypes.sizeof(Inner), 4);
    assert.strictEqual(ctypes.sizeof(Middle), 8);
    assert.strictEqual(ctypes.sizeof(Outer), 12);
  });

  it("should handle fixed-size byte arrays in structs", function () {
    const Point = ctypes.struct({
      x: ctypes.c_int32,
      y: ctypes.c_int32,
      reserved: ctypes.array(ctypes.c_uint8, 4),
    });

    const pt = Point.create();
    pt.x = 100;
    pt.y = 200;
    pt.reserved[0] = 1;
    pt.reserved[1] = 2;
    pt.reserved[2] = 3;
    pt.reserved[3] = 4;

    assert.strictEqual(pt.x, 100);
    assert.strictEqual(pt.y, 200);
    assert.strictEqual(pt.reserved[0], 1);
    assert.strictEqual(pt.reserved[1], 2);
    assert.strictEqual(pt.reserved[2], 3);
    assert.strictEqual(pt.reserved[3], 4);
  });

  it("should handle network packet structure", function () {
    const IPv4Address = ctypes.struct({ octets: ctypes.array(ctypes.c_uint8, 4) });
    const MACAddress = ctypes.struct({ bytes: ctypes.array(ctypes.c_uint8, 6) });
    const EthernetHeader = ctypes.struct({
      destination: MACAddress,
      source: MACAddress,
      etherType: ctypes.c_uint16,
    });
    const IPv4Header = ctypes.struct({
      versionAndHeaderLength: ctypes.c_uint8,
      typeOfService: ctypes.c_uint8,
      totalLength: ctypes.c_uint16,
      identification: ctypes.c_uint16,
      flagsAndFragmentOffset: ctypes.c_uint16,
      timeToLive: ctypes.c_uint8,
      protocol: ctypes.c_uint8,
      headerChecksum: ctypes.c_uint16,
      sourceAddress: IPv4Address,
      destinationAddress: IPv4Address,
    });
    const Packet = ctypes.struct({ ethernet: EthernetHeader, ipv4: IPv4Header });

    const packet = Packet.create();
    for (let i = 0; i < 6; i++) packet.ethernet.destination.bytes[i] = 0xff;
    packet.ethernet.source.bytes[0] = 0x00;
    packet.ethernet.source.bytes[1] = 0x11;
    packet.ethernet.source.bytes[2] = 0x22;
    packet.ethernet.source.bytes[3] = 0x33;
    packet.ethernet.source.bytes[4] = 0x44;
    packet.ethernet.source.bytes[5] = 0x55;
    packet.ethernet.etherType = 0x0800;
    packet.ipv4.versionAndHeaderLength = 0x45;
    packet.ipv4.typeOfService = 0;
    packet.ipv4.totalLength = 40;
    packet.ipv4.timeToLive = 64;
    packet.ipv4.protocol = 6;
    packet.ipv4.sourceAddress.octets[0] = 192;
    packet.ipv4.sourceAddress.octets[1] = 168;
    packet.ipv4.sourceAddress.octets[2] = 1;
    packet.ipv4.sourceAddress.octets[3] = 100;
    packet.ipv4.destinationAddress.octets[0] = 8;
    packet.ipv4.destinationAddress.octets[1] = 8;
    packet.ipv4.destinationAddress.octets[2] = 8;
    packet.ipv4.destinationAddress.octets[3] = 8;

    assert.strictEqual(packet.ethernet.destination.bytes[0], 0xff);
    assert.strictEqual(packet.ethernet.source.bytes[0], 0x00);
    assert.strictEqual(packet.ethernet.etherType, 0x0800);
    assert.strictEqual(packet.ipv4.versionAndHeaderLength, 0x45);
    assert.strictEqual(packet.ipv4.protocol, 6);
    assert.strictEqual(packet.ipv4.sourceAddress.octets[0], 192);
    assert.strictEqual(packet.ipv4.sourceAddress.octets[1], 168);
    assert.strictEqual(packet.ipv4.destinationAddress.octets[0], 8);
    assert.strictEqual(packet.ipv4.destinationAddress.octets[3], 8);
  });

  it("should handle alignment in nested structs", function () {
    const Inner = ctypes.struct({ byte1: ctypes.c_uint8, int1: ctypes.c_int32 });
    const Outer = ctypes.struct({
      byte2: ctypes.c_uint8,
      nested: Inner,
      byte3: ctypes.c_uint8,
    });

    assert.ok(ctypes.sizeof(Outer) > 0);
    assert.ok(ctypes.sizeof(Inner) > 0);

    const outer = Outer.create();
    outer.byte2 = 1;
    outer.nested.byte1 = 2;
    outer.nested.int1 = 12345;
    outer.byte3 = 3;

    assert.strictEqual(outer.byte2, 1);
    assert.strictEqual(outer.nested.byte1, 2);
    assert.strictEqual(outer.nested.int1, 12345);
    assert.strictEqual(outer.byte3, 3);
  });

  it("should support nested struct setter in union.toObject and anonymous/mirrored nested views", function () {
    const Inner = ctypes.struct({ lo: ctypes.c_uint16, hi: ctypes.c_uint16 });
    const WithAnon = ctypes.struct({ inner: { type: Inner, anonymous: true }, tag: ctypes.c_uint32 });
    const U = ctypes.union({
      raw: ctypes.c_uint64,
      pair: Inner,
      anon: WithAnon,
    });

    // 1. toObject() setter for nested struct (plain object + Buffer/instance) refreshes view & underlying bytes
    const buf = Buffer.alloc(U.size);
    const obj = U.toObject(buf);
    assert.strictEqual(obj.pair.lo, 0);
    obj.pair = { lo: 0x1234, hi: 0x5678 };
    assert.strictEqual(obj.pair.lo, 0x1234);
    assert.strictEqual(obj.pair.hi, 0x5678);
    assert.strictEqual(Number(obj.raw & 0xffffffffn), 0x56781234);

    const other = Inner.create({ lo: 0x00aa, hi: 0x00bb });
    obj.pair = other;
    assert.strictEqual(obj.pair.lo, 0x00aa);
    assert.strictEqual(obj.pair.hi, 0x00bb);
    // Writing another aliased field must also invalidate cached nested snapshots
    obj.raw = 0x0000cafe0000beefn;
    assert.strictEqual(obj.pair.lo, 0xbeef);
    assert.strictEqual(obj.pair.hi, 0x0000);

    // 2. union.get() uses buildWrapper: nested anonymous fields and mirrored views stay synchronized
    const u = U.create();
    u.anon.lo = 0x1122;
    u.anon.hi = 0x3344;
    u.anon.tag = 0x55667788;
    assert.strictEqual(u.pair.lo, 0x1122);
    assert.strictEqual(u.pair.hi, 0x3344);
    assert.strictEqual(u.anon.tag, 0x55667788);

    class LiveUnion extends ctypes.Union {
      static _fields_ = [
        ["raw", ctypes.c_uint64],
        ["pair", Inner],
        ["anon", WithAnon],
      ];
    }
    const addr = ctypes.addressof(u._buffer);
    const view = LiveUnion.from_address(addr);
    const nestedView = view.anon;
    assert.strictEqual(nestedView.lo, 0x1122);
    assert.strictEqual(nestedView.tag, 0x55667788);
    nestedView.lo = 0x9988;
    nestedView.tag = 0x11223344;
    assert.strictEqual(u.pair.lo, 0x9988);
    assert.strictEqual(u.anon.tag, 0x11223344);
  });

  it("union toObject() reads and writes a field replaced by an anonymous one as the instance does", function () {
    class Inner extends ctypes.Structure {
      static _fields_ = [
        ["q", ctypes.c_int32],
        ["z", ctypes.c_int32],
      ];
    }
    for (const outer of [ctypes.POINTER(ctypes.c_int32), ctypes.c_int64, ctypes.ARRAY(ctypes.c_int32, 2)]) {
      class U extends ctypes.Union {
        static _anonymous_ = ["s"];
        static _fields_ = [
          ["s", Inner],
          ["q", outer],
        ];
      }
      const u = new U();
      u.q = 3;
      const obj = u.toObject();
      assert.strictEqual(obj.q, 3);
      assert.strictEqual(obj.q, u.q);
      obj.q = 4;
      assert.strictEqual(u.s.q, 4);
      assert.strictEqual(U.toObject(u._buffer).q, 4);
    }
  });
});

describe("Node object-initialized aggregate instances", function () {
  it("should support bit fields with Python-style syntax", function () {
    // Python: _fields_ = [("enabled", c_uint32, 1), ("mode", c_uint32, 3), ...]
    class Flags extends ctypes.Structure {
      static _fields_ = [
        ["enabled", ctypes.c_uint32, 1],
        ["mode", ctypes.c_uint32, 3],
        ["priority", ctypes.c_uint32, 4],
        ["reserved", ctypes.c_uint32, 24],
      ];
    }

    const f = new Flags({ enabled: 1, mode: 5, priority: 15 });

    assert.strictEqual(f.enabled, 1);
    assert.strictEqual(f.mode, 5);
    assert.strictEqual(f.priority, 15);
  });

  it("should handle bit field overflow correctly", function () {
    // Python: _fields_ = [("value", c_uint32, 3)]
    class Flags extends ctypes.Structure {
      static _fields_ = [
        ["value", ctypes.c_uint32, 3], // Max 7 (0b111)
      ];
    }

    const f = new Flags({ value: 15 }); // 0b1111 - overflow
    assert.strictEqual(f.value, 7); // Truncated to 0b111
  });

  it("should support anonymous union fields", function () {
    // Python: class Inner(Union): _fields_ = [("i", c_int32), ("f", c_float)]
    class Inner extends ctypes.Union {
      static _fields_ = [
        ["i", ctypes.c_int32],
        ["f", ctypes.c_float],
      ];
    }

    // Python: class Outer(Structure): _fields_ = [("tag", c_uint32), ("data", Inner)]; _anonymous_ = ["data"]
    class Outer extends ctypes.Structure {
      static _fields_ = [
        ["tag", ctypes.c_uint32],
        ["data", Inner],
      ];
      static _anonymous_ = ["data"];
    }

    const obj = new Outer({ tag: 1, i: 42 });

    // Anonymous field members are promoted to parent level
    assert.strictEqual(obj.i, 42);
    assert.strictEqual(obj.tag, 1);
  });

  it("should resolve field reads inside custom methods via `this`", function () {
    class Point extends ctypes.Structure {
      static _fields_ = [
        ["x", ctypes.c_int32],
        ["y", ctypes.c_int32],
      ];
      mag2() {
        return this.x * this.x + this.y * this.y;
      }
      scaled(f) {
        return new Point({ x: this.x * f, y: this.y * f });
      }
    }
    const p = new Point({ x: 3, y: 4 });
    assert.strictEqual(p.mag2(), 25);
    const q = p.scaled(2);
    assert.strictEqual(q.x, 6);
    assert.strictEqual(q.y, 8);
  });
});

describe("Node aggregate field assignment, inspection and definition options", function () {
  it("util.inspect shows the fields of struct()/union() instances, their array fields and arrays of them", function () {
    const IA = ctypes.ARRAY(ctypes.c_int32, 2);
    const SD = ctypes.struct({ a: ctypes.c_int32, arr: IA });
    const UD = ctypes.union({ a: ctypes.c_int32, b: ctypes.c_int32 });
    const s = SD.create({ a: 1, arr: [2, 3] });
    assert.strictEqual(inspect(s), "StructInstance { a: 1, arr: [ 2, 3 ] }");
    assert.strictEqual(inspect(s.arr), "[ 2, 3 ]");
    assert.strictEqual(inspect(UD.create({ a: 5 })), "UnionInstance { a: 5, b: 5 }");
    assert.match(inspect(ctypes.ARRAY(SD, 2)()), /NestedStructInstance \{ a: 0, arr: \[ 0, 0 \] \}/);
    class R extends ctypes.Structure {
      static _fields_ = [
        ["a", IA],
        ["s", SD],
        ["c", ctypes.ARRAY(ctypes.c_char, 4)],
      ];
    }
    const r = new R();
    r.a = [4, 5];
    assert.strictEqual(inspect(r), "R { a: [ 4, 5 ], s: { a: 0, arr: [ 0, 0 ] }, c: '' }");
    assert.strictEqual(inspect(ctypes.ARRAY(IA, 2)()), "[ [ 0, 0 ], [ 0, 0 ] ]");
    assert.match(inspect(ctypes.ARRAY(ctypes.c_char, 6).create("hi")), /hi/);
    assert.strictEqual(JSON.stringify(IA(1, 2)), "[1,2]");
  });

  it("struct()/union() create() zero-fills and still routes values through an overridden set", function () {
    const Pt = ctypes.struct({ x: ctypes.c_int32, y: ctypes.c_int32 });
    const p = Pt.create({ x: 1, y: 2 });
    assert.deepStrictEqual([p.x, p.y], [1, 2]);
    assert.deepStrictEqual([Pt.create().x, Pt.create().y], [0, 0]);
    const seen = [];
    const set = Pt.set;
    Pt.set = function (buf, name, value) {
      seen.push(name);
      return set.call(this, buf, name, value);
    };
    try {
      assert.strictEqual(Pt.create({ x: 3 }).x, 3);
      assert.deepStrictEqual(seen, ["x"]);
    } finally {
      Pt.set = set;
    }
    const U = ctypes.union({ i: ctypes.c_int32, f: ctypes.c_float });
    assert.strictEqual(U.create({ i: 0x3f800000 }).f, 1);
    assert.deepStrictEqual([...ctypes.ARRAY(ctypes.c_int32, 3)(1)], [1, 0, 0]);
  });

  it("struct() nested fields take an instance of the same definition or an atomic named update", function () {
    const Inner = ctypes.struct({ a: ctypes.c_int32, b: ctypes.c_int32 });
    const Other = ctypes.struct({ a: ctypes.c_int32, b: ctypes.c_int32 });
    const Outer = ctypes.struct({ inner: Inner, n: ctypes.c_int32 });
    const o = Outer.create();
    o.inner = Inner.create({ a: 1, b: 2 });
    assert.deepStrictEqual([o.inner.a, o.inner.b], [1, 2]);
    assert.strictEqual(o.inner._structDef, Inner);
    assert.throws(() => {
      o.inner = Other.create({ a: 9, b: 9 });
    }, TypeError);
    assert.throws(() => {
      o.inner = Buffer.alloc(8, 0xff);
    }, TypeError);
    o.inner = { b: 5 };
    assert.deepStrictEqual([o.inner.a, o.inner.b], [1, 5]);
    assert.throws(() => {
      o.inner = { a: 7, b: "x" };
    }, TypeError);
    assert.deepStrictEqual([o.inner.a, o.inner.b], [1, 5]);
    assert.strictEqual(ctypes.sizeof(o.inner), 8);
  });

  it("Structure nested fields take an atomic named update", function () {
    class P extends ctypes.Structure {
      static _fields_ = [
        ["x", ctypes.c_int32],
        ["y", ctypes.c_int32],
      ];
    }
    class S extends ctypes.Structure {
      static _fields_ = [
        ["pt", P],
        ["z", ctypes.c_int32],
      ];
    }
    const s = new S();
    s.z = 9;
    s.pt = { x: 1, y: 2 };
    s.pt = { y: 5 };
    assert.deepStrictEqual([s.pt.x, s.pt.y, s.z], [1, 5, 9]);
    assert.throws(() => {
      s.pt = { x: 7, y: "bad" };
    }, TypeError);
    assert.deepStrictEqual([s.pt.x, s.pt.y, s.z], [1, 5, 9]);
  });

  it("c_char array fields keep the JS string representation and reject other C data", function () {
    class S extends ctypes.Structure {
      static _fields_ = [
        ["name", ctypes.ARRAY(ctypes.c_char, 8)],
        ["w", ctypes.ARRAY(ctypes.c_wchar, 4)],
      ];
    }
    const s = new S();
    s.name = "abc";
    assert.strictEqual(s.name, "abc");
    assert.throws(() => {
      s.name = [97, 98];
    }, TypeError);
    assert.throws(() => {
      s.w = ctypes.create_string_buffer("ab");
    }, /unicode string expected instead of c_char_Array_3 instance/);
  });

  it("pointer fields accept repeated pointer assignments and function-pointer fields reject null and plain functions", function () {
    const F = ctypes.CFUNCTYPE(ctypes.c_int32);
    class S extends ctypes.Structure {
      static _fields_ = [
        ["p", ctypes.POINTER(ctypes.c_int32)],
        ["f", F],
      ];
    }
    const x = new ctypes.c_int32(42);
    const s = new S();
    const px = ctypes.pointer(x);
    for (let i = 0; i < 3; i++) s.p = px;
    assert.strictEqual(s.p.contents.value, 42);
    assert.strictEqual(s.toObject().p.address, s.p.address);
    assert.strictEqual(JSON.stringify(Object.keys(s.toObject())), '["p","f"]');
    // As in CPython, a function-pointer field requires a CFunctionType instance: `null` is rejected.
    assert.throws(() => {
      s.f = null;
    }, /expected CFunctionType instance, got NoneType/);
    assert.throws(() => {
      s.f = () => 1;
    }, TypeError);
    assert.throws(() => {
      s.p = 0x1000n;
    }, /expected LP_c_int32 instance, got int/);
  });

  it("field names shadowing Function members or type markers stay instance fields", function () {
    class S extends ctypes.Structure {
      static _fields_ = [
        ["toString", ctypes.c_int32],
        ["_pointerTo", ctypes.c_int32],
        ["_isSimpleCData", ctypes.c_int32],
        ["then", ctypes.c_int32],
        ["z", ctypes.c_double],
      ];
    }
    assert.match(String(S), /^class S/);
    assert.strictEqual(S._pointerTo, undefined);
    assert.strictEqual(S._isSimpleCData, undefined);
    assert.strictEqual(S.then, undefined);
    assert.strictEqual(S.z.offset, 16);
    const arr = ctypes.ARRAY(S, 2)();
    arr[1].z = 2;
    assert.strictEqual(arr[1].z, 2);
    const s = new S();
    s.toString = 5;
    s._pointerTo = 6;
    assert.deepStrictEqual([s.toString, s._pointerTo], [5, 6]);
    assert.strictEqual(ctypes.pointer(s).contents._pointerTo, 6);
  });

  it("fields named like class statics keep the library and user statics", function () {
    class S extends ctypes.Structure {
      static helper = "user";
      static _fields_ = [
        ["size", ctypes.c_int32],
        ["helper", ctypes.c_int32],
        ["v", ctypes.c_int32],
      ];
    }
    assert.strictEqual(S.size, 12);
    assert.strictEqual(S.helper, "user");
    assert.strictEqual(S.v.offset, 8);
    assert.strictEqual(S.name, "S");
    assert.strictEqual(ctypes.ARRAY(S, 1).name, "S_Array_1");
  });

  it("bitfield() rejects aggregate, array and pointer types by name and reports a concise width error", function () {
    class S extends ctypes.Structure {
      static _fields_ = [["x", ctypes.c_int32]];
    }
    assert.throws(() => ctypes.bitfield(S, 3), TypeError);
    assert.throws(() => ctypes.bitfield(ctypes.ARRAY(ctypes.c_int32, 2), 3), TypeError);
    assert.throws(() => ctypes.bitfield(ctypes.struct({ a: ctypes.c_int32 }), 3), { name: "TypeError", message: "bit fields not allowed for type struct" });
    assert.throws(() => ctypes.bitfield(ctypes.union({ a: ctypes.c_int32 }), 3), { name: "TypeError", message: "bit fields not allowed for type union" });
    assert.throws(() => ctypes.bitfield(ctypes.POINTER(ctypes.c_int32), 3), { name: "TypeError", message: "bit fields not allowed for type LP_c_int32" });
    assert.throws(
      () => ctypes.bitfield(ctypes.c_int32, 0),
      (err) => err instanceof RangeError && /c_int32/.test(err.message) && !err.message.includes("extends SimpleCData"),
    );
  });

  it("Structure.create(buffer) views the bytes while new S(buffer) is not a field value", function () {
    class S extends ctypes.Structure {
      static _fields_ = [
        ["a", ctypes.c_int32],
        ["b", ctypes.c_int32],
      ];
    }
    const bytes = Buffer.alloc(8);
    const view = S.create(bytes);
    view.b = 9;
    assert.strictEqual(bytes.readInt32LE(4), 9);
    assert.throws(() => S.create(Buffer.alloc(4)), RangeError);
    assert.throws(() => new S(Buffer.alloc(8)), TypeError);
  });

  it("defineStruct and defineUnion honor the pack, align and swapped options", function () {
    const Packed = ctypes.defineStruct({ a: ctypes.c_char, b: ctypes.c_int32 }, { pack: 1 });
    const Natural = ctypes.defineStruct({ a: ctypes.c_char, b: ctypes.c_int32 });
    const Aligned = ctypes.defineStruct({ a: ctypes.c_char }, { align: 16 });
    const Swapped = ctypes.defineStruct({ v: ctypes.c_uint32 }, { swapped: true });
    assert.strictEqual(ctypes.sizeof(Packed), 5);
    assert.strictEqual(ctypes.sizeof(Natural), 8);
    assert.strictEqual(ctypes.alignment(Aligned), 16);
    const sw = new Swapped({ v: 0x01020304 });
    assert.deepStrictEqual(Buffer.from(sw._buffer), Buffer.from([1, 2, 3, 4]));
    const AlignedUnion = ctypes.defineUnion({ a: ctypes.c_char, b: ctypes.c_int32 }, { align: 16 });
    assert.strictEqual(ctypes.alignment(AlignedUnion), 16);
  });

  it("a plain Uint8Array is bytes for c_char arrays (fields, .value, .raw), other typed arrays are not", function () {
    const C4 = ctypes.ARRAY(ctypes.c_char, 4);
    class S extends ctypes.Structure {
      static _fields_ = [["s", C4]];
    }
    const U = ctypes.union({ s: C4, n: ctypes.c_uint32 });
    const s = new S(new Uint8Array([0x61, 0x62]));
    assert.deepStrictEqual(Buffer.from(s._buffer), Buffer.from([0x61, 0x62, 0, 0]));
    s.s = new Uint8Array([0x63]);
    assert.strictEqual(s.s, "c");
    const u = U.create();
    u.s = new Uint8Array([1, 2, 3, 4]).subarray(1, 3);
    assert.strictEqual(u.n, 0x0302);
    const a = new C4();
    a.value = new Uint8Array([0x78, 0x79]);
    assert.deepStrictEqual(a.raw, Buffer.from([0x78, 0x79, 0, 0]));
    a.raw = new Uint8Array([1, 2, 3]);
    assert.deepStrictEqual(a.raw, Buffer.from([1, 2, 3, 0]));
    // JS strings stay UTF-8 bytes (Node extension).
    a.value = "é";
    assert.deepStrictEqual(a.raw, Buffer.from([0xc3, 0xa9, 0, 0]));
    for (const value of [new Int8Array([1]), new Uint8ClampedArray([1]), new Float64Array([1])]) {
      assert.throws(() => {
        s.s = value;
      }, TypeError);
      assert.throws(() => {
        u.s = value;
      }, TypeError);
      assert.throws(() => {
        a.value = value;
      }, TypeError);
    }
    assert.strictEqual(s.s, "c");
    assert.strictEqual(u.n, 0x0302);
  });
});

describe("CDataAggregate base class", function () {
  it("is inspectable, also through the module namespace", function () {
    assert.match(inspect(ctypes.CDataAggregate), /CDataAggregate/);
    assert.strictEqual(typeof inspect(ctypes), "string");
    assert.strictEqual(ctypes.CDataAggregate._fields_, undefined);
  });

  it("is abstract: no layout, no instances", function () {
    for (const get of [() => ctypes.CDataAggregate.size, () => ctypes.CDataAggregate.alignment, () => ctypes.CDataAggregate.fields, () => new ctypes.CDataAggregate()]) {
      assert.throws(get, { name: "TypeError", message: "abstract class" });
    }
    class X extends ctypes.CDataAggregate {
      static _fields_ = [["x", ctypes.c_int32]];
    }
    class Y extends ctypes.CDataAggregate {}
    assert.throws(() => new X(5), { name: "TypeError", message: "abstract class" });
    assert.throws(() => new Y(), { name: "TypeError", message: "abstract class" });
    assert.throws(() => X.from_buffer(Buffer.alloc(4)), { name: "TypeError", message: "abstract class" });
    // Structure and Union, its concrete kinds, are unaffected.
    assert.strictEqual(ctypes.Structure.size, 0);
    assert.strictEqual(ctypes.Union.alignment, 1);
  });

  it("keeps Function.prototype in the prototype chain of Structure and Union classes", function () {
    class S extends ctypes.Structure {
      static _fields_ = [["x", ctypes.c_int32]];
    }
    class U extends ctypes.Union {
      static _fields_ = [["x", ctypes.c_int32]];
    }
    for (const cls of [S, U, ctypes.Structure, ctypes.Union, ctypes.CDataAggregate]) {
      assert.ok(cls instanceof Function);
      assert.ok(Function.prototype.isPrototypeOf(cls));
    }
    // The lazy class field lookup still works through the chain.
    assert.strictEqual(S.x.offset, 0);
    assert.strictEqual(typeof S.bind, "function");
  });

  it("struct() and union() get/set take an instance as the memory", function () {
    const I = ctypes.struct({ a: ctypes.c_int32, b: ctypes.c_int32 });
    const D = ctypes.struct({ x: ctypes.c_int32, inner: I, arr: ctypes.array(ctypes.c_int32, 2), p: ctypes.c_void_p });
    const d = D.create();
    D.set(d, "inner", { a: 1 });
    D.set(d, "arr", [3, 4]);
    D.set(d, "p", null);
    D.set(d, "inner.b", 2);
    assert.deepStrictEqual([D.get(d, "inner").a, D.get(d, "inner.b"), [...D.get(d, "arr")], D.get(d, "p")], [1, 2, [3, 4], null]);
    const U = ctypes.union({ i: ctypes.c_int32, inner: I });
    const u = U.create();
    U.set(u, "inner", [5, 6]);
    assert.deepStrictEqual([U.get(u, "inner").b, U.get(u, "i")], [6, 5]);
  });

  it("create() views the memory of a create_string_buffer", function () {
    class P extends ctypes.Structure {
      static _fields_ = [
        ["x", ctypes.c_int32],
        ["y", ctypes.c_int32],
      ];
    }
    const b = ctypes.create_string_buffer(8);
    const p = P.create(b);
    b.writeInt32LE(5, 0);
    assert.strictEqual(p.x, 5);
    assert.strictEqual(ctypes.addressof(p), ctypes.addressof(b));
  });

  it("from_buffer and from_buffer_copy take BigInt offsets", function () {
    class P extends ctypes.Structure {
      static _fields_ = [["x", ctypes.c_uint8]];
    }
    const source = Buffer.from([1, 2, 3]);
    assert.deepStrictEqual([P.from_buffer(source, 1n).x, P.from_buffer_copy(source, 2n).x], [2, 3]);
    const A = ctypes.ARRAY(ctypes.c_uint8, 2);
    assert.deepStrictEqual([...A.from_buffer(source, 1n), ...A.from_buffer_copy(source, 0n)], [2, 3, 1, 2]);
    assert.throws(() => A.from_buffer(source, 2n ** 64n), { name: "RangeError", message: "Python int too large to convert to C ssize_t" });
  });
});
