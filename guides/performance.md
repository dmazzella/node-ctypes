---
title: Performance
---

# Performance

The repository compares node-ctypes with [Koffi](https://koffi.dev/) and with
Node's experimental `node:ffi`, calling the same C functions with matching
native signatures. The results depend on the machine: run the comparisons on
yours with the commands in [Running the comparisons](#running-the-comparisons).

Record `Version.aotffi` when comparing builds. Eligible signatures can call C
directly; others use the AOT trampoline. The historical results below apply
to the stated release, not necessarily to the current build.

For a hot synchronous `paramflags` binding with only scalar inputs, pass all
arguments as positional numbers when that fits the call. With finite numbers
and no argument adapter, result conversion, or `errcheck` hook, the wrapper can
call the underlying binding directly. Named arguments, omitted defaults and
output parameters keep the behavior described under _Output parameters_ in
[Errors and results](errors.md).

In a callback that receives a struct by value, read a numeric array field once
if you need several elements. For an `array(c_uint8, 33)` field, for example,
`const bytes = value.bytes;` followed by `bytes[0] + bytes[32]` avoids
creating a second view. Both elements still come from the same callback
argument. Take the view from the current argument on each call.
Run `npm run bench:koffi -- --filter "C -> JS callback (indirect bytes33"`
to compare no field read, one view and two views on the same C fixture.

For low-level `Library.func()` calls with small numeric `StructType` layouts,
the binding can compile a converter with fixed property names and byte offsets.
Synchronous float/double record inputs are still read once in declaration
order; numeric record results are fresh ordinary objects. The generated
program can be reused across bindings without sharing their argument scratch.
For short, exact synchronous signatures with multiple floating-point records,
one generated writer can pack them together, including intervening float or
double arguments. If a later value needs ordinary conversion, packing stops
before observing it: earlier getters are not repeated. Asynchronous and
variadic calls retain their original conversion paths.
Packed input views take the regular byte-copy path. If the host forbids
compilation from strings, or the layout is not supported (for example it
contains a pointer or a union), the native conversion remains available.
Use `npm run bench:js-paths -- --filter call_native_record` to compare plain
object and prepacked inputs without changing the native signature.

## Results

Measured on 2026-12-07 with node-ctypes 2.18.1 (aotffi 0.2.0), Koffi 3.4.1 and Node.js
26.14.0. Both addons ran natively on a physical MacBook Pro (Mac14,7) with an
Apple M2 (4 performance and 4 efficiency cores, 16 GB) running macOS 27.2.1.
The node-ctypes run used external buffers.

Median times in nanoseconds per call (asynchronous rows: per completed call,
scheduling included); the ratio is node-ctypes divided by Koffi, below 1 favors
node-ctypes.

![Ratio of node-ctypes time to Koffi time for every case](images/koffi-summary.svg)

### Synchronous calls

![Synchronous calls: node-ctypes and Koffi times](images/koffi-synchronous-calls.svg)

| Case                              | node-ctypes (ns) | Koffi (ns) | Ratio |
| --------------------------------- | ---------------: | ---------: | ----: |
| zero arguments                    |            13.99 |      13.59 | 1.03x |
| echo i8 (number)                  |            16.68 |      15.85 | 1.05x |
| echo u8 (number)                  |            18.16 |      17.01 | 1.07x |
| echo i16 (number)                 |            16.40 |      15.99 | 1.03x |
| echo u16 (number)                 |            18.04 |      16.98 | 1.06x |
| echo bool (boolean)               |            15.19 |      15.61 | 0.97x |
| echo i32 (number)                 |            16.74 |      15.91 | 1.05x |
| echo u32 (number)                 |            23.14 |      24.13 | 0.96x |
| echo i64 (bigint)                 |            25.18 |      27.77 | 0.91x |
| echo float (number)               |            22.91 |      23.67 | 0.97x |
| echo double (number)              |            22.84 |      23.72 | 0.96x |
| mixed arguments (i32,f64,f32,i32) |            37.99 |      32.11 | 1.18x |

### Stack arguments

![Stack arguments: node-ctypes and Koffi times](images/koffi-stack-arguments.svg)

| Case                                | node-ctypes (ns) | Koffi (ns) | Ratio |
| ----------------------------------- | ---------------: | ---------: | ----: |
| 16 narrow arguments (i64 -> number) |            86.52 |      76.39 | 1.13x |
| 26 mixed narrow/GP/FP arguments     |           187.10 |     156.23 | 1.20x |

### Prototype callers

![Prototype callers: node-ctypes and Koffi times](images/koffi-prototype-callers.svg)

| Case                         | node-ctypes (ns) | Koffi (ns) | Ratio |
| ---------------------------- | ---------------: | ---------: | ----: |
| zero arguments via CFUNCTYPE |            14.35 |      13.76 | 1.04x |
| echo i32 via CFUNCTYPE       |            16.88 |      16.03 | 1.05x |

### Strings and buffers

![Strings and buffers: node-ctypes and Koffi times](images/koffi-strings-and-buffers.svg)

| Case                           | node-ctypes (ns) | Koffi (ns) | Ratio |
| ------------------------------ | ---------------: | ---------: | ----: |
| string length 16 B -> number   |            46.10 |      34.52 | 1.34x |
| string length 4096 B -> number |           207.09 |     195.45 | 1.06x |
| buffer argument (4 x i32)      |            23.99 |      21.72 | 1.10x |

In a separate node-ctypes-only comparison, a synchronous `strlen` binding took
either a JS string or `Buffer.from(text + "\0", "utf8")`. For 4096 bytes of
four-byte UTF-8 characters, preparing one buffer and passing it to four calls
reduced time per call by 60% on Windows, 83% on Ubuntu and 48% on Alpine in
the repeat run, **including buffer creation**. On Alpine, preparing a fresh
buffer for just one call was 88% slower. For 4096 bytes of ASCII or 16 bytes
of four-byte characters, the string was faster on all three systems at every
reuse count tested (1, 2, 4 and 8). Measure with the text and reuse count
your application actually has; byte length alone does not predict the winner.

Asynchronous `c_char_p` calls encode a JS string directly into memory owned by
that call. This removes an intermediate copy; it does not skip encoding when
you pass the same string again.

With direct encoding enabled, the same read-only `strlen` fixture was measured
with eight async calls in flight and 4096 bytes of four-byte UTF-8 characters.
Each group of eight passed the same JS string eight times or created a fresh
`Buffer.from(text + "\0", "utf8")` for every 1, 2, 4 or 8 calls. **Buffer
creation is included.** The table shows the change in time per completed call
in the repeat run (negative means the buffer was faster). This measures
throughput, not the latency of an individual call. The Windows column in this
table used x64 Node under emulation on ARM64; it is not a native Windows result.

| Calls per buffer | Windows | Ubuntu | Alpine |
| ---------------: | ------: | -----: | -----: |
|                1 |   +2.2% | −32.1% | +12.2% |
|                2 |  −26.3% | −40.2% | −16.3% |
|                4 |  −50.1% | −45.3% | −40.3% |
|                8 |  −53.2% | −45.5% | −40.3% |

Two calls per buffer was the first tested count that beat the string on all
three systems in both runs. With calls awaited **one at a time**, eight calls
per buffer saved only 10–13% in the repeat run. Neither 4096 bytes of ASCII nor
16 bytes of four-byte characters showed a consistent advantage across platforms
with eight calls in flight.

Even the same byte **and** character counts can give different results. A
follow-up on native ARM64 alternated strings and buffers in the same process,
again with eight calls in flight and buffer creation included. For 2048 copies
of `λ` (4096 UTF-8 bytes), using each buffer twice reduced time per completed
call in the repeat run by 19.9% on Windows, 34.3% on Ubuntu and 8.6% on Alpine.
For 2048 copies of `é`, the same comparison was 4.6% faster, 2.9% slower and
5.3% faster, respectively. Test representative text rather than converting
automatically at a particular size. Share a buffer only with a read-only
callee, and leave its contents unchanged until every call using it has settled.

### Aggregate values

![Aggregate values: node-ctypes and Koffi times](images/koffi-aggregate-values.svg)

| Case                                | node-ctypes (ns) | Koffi (ns) | Ratio |
| ----------------------------------- | ---------------: | ---------: | ----: |
| struct return {x,y}                 |            29.04 |      66.33 | 0.44x |
| struct argument {x,y}               |            45.07 |      63.05 | 0.71x |
| HFA float4 return                   |            34.82 |      68.98 | 0.50x |
| HFA float4 argument                 |            78.57 |      77.68 | 1.01x |
| HFA double4 return                  |            41.83 |      70.63 | 0.59x |
| HFA double4 argument                |            90.32 |      80.79 | 1.12x |
| struct mixed GP return and argument |            90.63 |     113.76 | 0.80x |
| struct double5 return (indirect)    |            32.68 |      68.80 | 0.47x |
| struct double5 argument (indirect)  |            76.51 |      79.88 | 0.96x |

### Async calls (scheduling included)

![Async calls (scheduling included): node-ctypes and Koffi times](images/koffi-async-calls.svg)

| Case                                         | node-ctypes (ns) | Koffi (ns) |   Ratio |
| -------------------------------------------- | ---------------: | ---------: | ------: |
| async HFA double4 return (1 in flight)       |             6136 |       6108 |   1.00x |
| async HFA double4 return (8 in flight)       |             2876 |       2918 |   0.99x |
| async HFA double4 argument (1 in flight)     |             6105 |       6024 |   1.01x |
| async HFA double4 argument (8 in flight)     |             2850 |       2973 |   0.96x |
| async thread-safe callback i32 (1 in flight) |            13487 |      12567 |   1.07x |
| async thread-safe callback i32 (8 in flight) |             5597 |       5217 |   1.07x |
| async inferred mixed (1 in flight)           |             6269 |       6044 |   1.04x |
| async inferred mixed (8 in flight)           |             3040 |       2913 |   1.04x |
| async i32 (1 in flight)                      |             5983 |       6005 |   1.00x |
| async i32 (8 in flight)                      |             2894 |       2842 |   1.02x |
| async double5 return (1 in flight)           |             6165 |       6033 |   1.02x |
| async double5 return (8 in flight)           |             2866 |       2945 |   0.97x |
| async double5 argument (1 in flight)         |             6107 |       5975 |   1.02x |
| async double5 argument (8 in flight)         |             2853 |       2927 |   0.97x |

### Memory access

![Memory access: node-ctypes and Koffi times](images/koffi-memory-access.svg)

| Case                | node-ctypes (ns) | Koffi (ns) | Ratio |
| ------------------- | ---------------: | ---------: | ----: |
| read two i32 fields |             7.99 |     104.59 | 0.08x |

### Callbacks

![Callbacks: node-ctypes and Koffi times](images/koffi-callbacks.svg)

| Case                                                | node-ctypes (ns) | Koffi (ns) | Ratio |
| --------------------------------------------------- | ---------------: | ---------: | ----: |
| C -> JS callback (i32)                              |           116.86 |      89.73 | 1.30x |
| C -> JS callback (i8)                               |           147.11 |      90.25 | 1.63x |
| C -> JS callback (u8)                               |           148.88 |      95.59 | 1.56x |
| C -> JS callback (i16)                              |           148.65 |      95.47 | 1.56x |
| C -> JS callback (u16)                              |           149.88 |      96.16 | 1.56x |
| JS -> C callback result (i8, 1x)                    |           130.17 |      93.50 | 1.39x |
| JS -> C callback result (i8, 64x)                   |             4257 |       4150 | 1.03x |
| JS -> C callback result (u8, 1x)                    |           139.26 |      96.57 | 1.44x |
| JS -> C callback result (u8, 64x)                   |             4245 |       4124 | 1.03x |
| JS -> C callback result (i16, 1x)                   |           136.75 |      96.20 | 1.42x |
| JS -> C callback result (i16, 64x)                  |             4194 |       4107 | 1.02x |
| JS -> C callback result (u16, 1x)                   |           141.22 |      95.75 | 1.47x |
| JS -> C callback result (u16, 64x)                  |             4282 |       4131 | 1.04x |
| JS -> C callback result (i32, 1x)                   |           138.24 |      96.53 | 1.43x |
| JS -> C callback result (i32, 64x)                  |             4228 |       4113 | 1.03x |
| C -> JS callback (i32, 64 C-loop calls)             |             4237 |       4137 | 1.02x |
| C -> JS callback (GP Point)                         |           185.85 |     135.25 | 1.37x |
| C -> JS callback (HFA double4)                      |           336.63 |     359.83 | 0.94x |
| C -> JS callback (indirect bytes33)                 |           327.52 |     353.40 | 0.93x |
| C -> JS thread-safe callback (GP Point)             |           205.31 |     134.87 | 1.52x |
| C -> JS thread-safe callback (HFA double4)          |           348.09 |     360.39 | 0.97x |
| C -> JS thread-safe callback (indirect bytes33)     |           332.22 |     352.32 | 0.94x |
| C -> JS callback (indirect bytes33, no field read)  |           178.27 |     351.61 | 0.51x |
| C -> JS callback (indirect bytes33, one field view) |           322.82 |     373.14 | 0.87x |
| C -> JS thread-safe callback (i32 host thread)      |           129.05 |      89.98 | 1.43x |

### Variadic calls

![Variadic calls: node-ctypes and Koffi times](images/koffi-variadic-calls.svg)

| Case                         | node-ctypes (ns) | Koffi (ns) |   Ratio |
| ---------------------------- | ---------------: | ---------: | ------: |
| variadic sum (3 integers)    |            57.03 |      35.53 |   1.61x |
| variadic doubles (10 values) |           281.85 |      90.45 |   3.12x |

### Inferred calls

![Inferred calls: node-ctypes and Koffi times](images/koffi-inferred-calls.svg)

| Case                              | node-ctypes (ns) | Koffi (ns) |   Ratio |
| --------------------------------- | ---------------: | ---------: | ------: |
| inferred mixed (without argtypes) |            92.74 |      36.23 |   2.56x |
| declared mixed (argtypes control) |            38.32 |      36.01 |   1.06x |
| inferred stack (10 integers)      |            68.70 |      49.93 |   1.38x |
| declared stack (argtypes control) |            66.91 |      50.04 |   1.34x |


Asynchronous rows include Promise completion; the two libraries use
different worker pools. Koffi 3.4.1 has no asynchronous entry for variadic
functions, so asynchronous variadic calls are not compared. Structure
arguments of callbacks are by-value copies with the same field values: ctypes
instances in node-ctypes, plain objects in Koffi.

## Running the comparisons

There are two JavaScript comparisons, both against another FFI library.
From the repository root, after building node-ctypes:

```bash
npm --prefix tests install             # includes Koffi
npm run build:test-fixture             # shared C functions for both libraries
npm run bench:koffi                    # node-ctypes vs Koffi; Node 24+
npm run bench:ffi                      # node-ctypes vs node:ffi; Node 26+
```

The private test package explicitly approves the install script for Koffi 3.3.8.
When upgrading Koffi, review the new version before updating that approval with
`npm --prefix tests install-scripts approve koffi`; future versions are not
automatically authorized.

`bench:ffi` adds `--experimental-ffi` automatically. Both comparisons
print a table grouped by workload and automatically generate HTML reports:

- `tests/benchmarks/results/koffi.html`
- `tests/benchmarks/results/node-ffi.html`

These paths are relative to the repository root, regardless of the working
directory. Each successful run replaces its previous report; generated results
are ignored by Git. Open the HTML file directly in a browser: it is responsive
and self-contained, with native HTML/CSS bar charts and no browser JavaScript,
external resources or server requirements.

| Column                   | Meaning                                               |
| ------------------------ | ----------------------------------------------------- |
| Case                     | The same operation and inputs for both libraries      |
| node-ctypes / competitor | Median time +/- MAD (dispersion), in ns per operation |
| Ratio                    | node-ctypes time divided by competitor time           |

A ratio of `0.50x` means node-ctypes took half the time; `2.00x` means it
took twice the time. Lower times are better. There is no overall score
combining unrelated calls, memory access and asynchronous scheduling.
In the charts, **shorter bars are better**. Each workload group shares a linear
scale starting at zero; different groups use different scales. Bars show
medians, with +/- MAD whiskers (not confidence intervals). Each library also
shows its total measured operation count and elapsed time across the samples.

Reports record library/runtime versions, CPU, OS/kernel, buffer mode, start/
finish timestamps and Git revision/working-tree status. Missing CPU or Git
metadata produces an explicit warning rather than invented values.

Both comparisons cover narrow scalars, mixed GP/FP stack arguments, short/long
strings, buffer arguments, field reads, scalar callbacks and 64-callback C loops.
The node:ffi comparison includes 25 workloads. Koffi also covers structures by value,
variadic calls and async calls with 1/8 calls in flight. Cases without an
equivalent documented node:ffi API are listed as **not compared**, not
emulated with a different native signature.

Inferred rows omit node-ctypes `argtypes`, while both competitors use explicit
fixed signatures for the same C functions: these rows include node-ctypes
inference overhead, not equivalent automatic-inference APIs.
To measure the cost of omitting `argtypes`, run
`npm run bench:koffi -- --filter "without argtypes,inferred stack,argtypes control"`.
Compare the **node-ctypes** times within each pair: both bindings call the same
C function with the same values and return type. The inferred pair passes its
double as a `c_double` instance, as CPython requires without `argtypes`; the
14–18% penalty measured for 2.15.5 (a plain number inferred as `double`) does
not apply to it. The ten-integer case did not show a consistent penalty across
platforms.

The node:ffi bool row passes numeric `1` and compares normalized Number results:
node:ffi represents bool arguments/results as uint8 values, whereas node-ctypes
returns a JavaScript Boolean. Koffi's bool row uses Boolean input/output.
The thread-safe scalar callback rows measure node-ctypes dispatch on its host
thread against a competitor callback on the same thread, not cross-thread handoff.
The C-loop times are per batch of 64 completed callbacks, not per callback.

The `CFUNCTYPE` rows measure calls through an already-bound node-ctypes
prototype, against an independently bound competitor function with the same
C signature. Bindings are separate to avoid sharing optimization feedback
with the direct-call rows. These cases do not include prototype construction
or callback registration.

Both sides call the same C fixture and verify results before/after timing.
String contents are encoded on every call; node-ctypes reuses scratch storage,
not previously encoded strings. Measurements describe warmed repeated calls,
not cold-start allocation costs.
String lengths, narrow/inferred-stack i64 results and C-loop sums are compared
as Numbers, including conversion where the API returns BigInt; wide integers
are BigInt in both APIs. Structures are plain
objects. Async times include scheduling and are reported per completed call,
with the concurrency shown in the case name. With one call in flight, the
runner awaits each Promise before submitting the next call. With eight, it
submits a batch and waits for all eight before starting another. The latter
number measures throughput, not the latency of an individual call. Run
`npm run bench:koffi -- --filter "async i32 ("` to compare the two on the same
declared scalar signature.

Defaults are nine samples of at least 250 ms per library after warmup,
alternating library order. Each native signature has a separate call-site to
avoid mixing V8 optimization feedback between cases.
Each row is printed when its measurements finish.
Run comparisons serially, not concurrently. Optional arguments:

```bash
npm run bench:koffi -- --filter string,callback
npm run bench:ffi -- --samples 11 --duration 500
npm run bench:koffi -- --output comparison.json
```

`--output comparison.json` additionally saves medians, dispersion and all sample
durations/operation counts as JSON, and writes `comparison.html` next to it
instead of the default HTML report. Parent directories are created automatically.
HTML generation runs only after all measurements finish.
`benchmark_koffi.js` and `benchmark_node_ffi.js` define the actual side-by-side
comparisons; `runner.js` shares timing, table output and HTML generation without
extra dependencies or a separate renderer script. Benchmarks are not run by the
functional/parity test suite.

The charts on this page are static SVG files generated from such a JSON report:

```bash
npm run bench:koffi -- --output comparison.json
npm run bench:charts -- comparison.json                # writes guides/images/
npm run bench:charts -- comparison.json --out charts   # another directory
```

`charts.js` writes `<competitor>-summary.svg` (the ratio of every case) and one
`<competitor>-<group>.svg` per workload group (medians with +/- MAD whiskers),
with light and dark colors; the tables are not regenerated. The steps to
replace the published results are in the
[benchmarks guide](../tests/benchmarks/README.md#updating-the-published-results).
