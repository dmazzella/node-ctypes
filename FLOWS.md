# Flussi di node-ctypes

Diagrammi Mermaid dei percorsi nel livello JavaScript e nell'addon C++.
L'addon usa esclusivamente `aotffi`. I diagrammi descrivono i registri,
`DirectCallFrame` e gli stub statici. Vedi la [guida di build](./guides/getting-started.md#building-from-source).
Riferimento: versione 2.21.0 (`2026-12-31`, sezione
[2.21.0](./CHANGELOG.md#2210---2026-12-31) del CHANGELOG: inline cache
polimorfica su memoria condivisa `ExtraPic` / `compileExtraPic` in
[extra-pic.js](./lib/call/plan/extra-pic.js) con `CallFrame` pre-compilato per
 variante e letture word-pair a 32 bit per chiamate variadiche e `argtypes === null`,
storage privato pigro `#val` senza `Buffer` per istanze `SimpleCData` non esposte
(`SimpleCData.tryReadUnexposed`) con unboxing JS diretto senza Node-API,
estensione di `VisitHotNumericPod` a `24..64 B` con passaggio zero-copy dei
puntatori indiretti ABI e placement `::new` NRVO su `sret`, wrapper `directProps`
senza `try/catch` sui ritorni struct da argomenti scalari, fast-path private-brand
`CallbackCarrier.fastAddressOf` con sentinella `ScopelessCallbacks::HasActiveSyncCall()`,
e consolidamento di `fast_scalars.cc` e `fast-binders.js`; oltre a
[2.20.4](./CHANGELOG.md#2204---2026-12-29): pinning una tantum
dell'immagine `ctypes.node` (`PinAddonImageOnce` e `-Wl,-z,nodelete` su Linux)
per mantenere mappata `aotffi_cb_table` dopo l'uscita dell'ultimo `Worker`,
`Napi::Env::CleanupHook` LIFO su `ThreadSafeCallback` per `worker.terminate()`,
guardia RAII `Rollback` `noexcept` nei costruttori `Callback` /
`ThreadSafeCallback`, e fallback `EPERM` / `ERR_ACCESS_DENIED` in `isMusl()` di
[loader.js](./lib/native/loader.js); oltre a
[2.20.3](./CHANGELOG.md#2203---2026-12-29): `aotffi::CallFrame`
pre-compilato con catena threaded di copie a 128 bit STLF-clean e
`NumericCodecInvokePrebaked<R, NeedsExtract>` con `RawFastCallGuard` per le
firme generali di `NumericCall`, ed estensione di `VisitHotNumericPod` alle
forme POD/HFA a 12 byte (`kHfaF3`, `kHfaD3`, `kBytes12`, `kSysv*12`) con ritorni
`float`, `bool` e `void`; oltre a
[2.20.2](./CHANGELOG.md#2202---2026-12-28): unboxing rapido a
singola `napi_unwrap` tramite `ScalarFastBox.fixed_data` per istanze
`SimpleCData` possedute con `#buffer` non esposto, incapsulamento di `#callback`
sui wrapper callback e dello stato interno di `CDLL` dietro `Symbol`, rimozione
degli export interni orfani e guardrail AST in
[check_modules.mjs](./tests/check_modules.mjs); oltre a
[2.20.1](./CHANGELOG.md#2201---2026-12-27): fast-path diretto
`[callbackPointer]` nei binder JS `c_void_p` per arità 1–4 e ritorni puntatore,
cache handle locale `scopeless_undef`/`scopeless_last_fn` in
`ScopelessCallbacks` per loop sincroni di callback C con layout cache-line caldo
su `CTypesAddon`, invoker in registri `NumericCodecBinaryScalarToPod<A0, A1, Pod>`
e viste `AggregateBytes` sui ritorni struct, `ScalarFastBox` compatto a 32 byte
con unboxing C++ fino a 2 extra variadici `SimpleCData` distinti e rimozione di
`VoidPtrPrefixEntry` / `PointerFastBox`; oltre a
[2.20.0](./CHANGELOG.md#2200---2026-12-22): protocollo callback a
zero allocazioni V8 tramite Smi slab-offset (`_setSlabNotifier`, `CallbackSlab`,
`SlabBytes` con bounds isolati `[kBoundedView]` e `kHasDefaultConstructor` per
`Structure`/`Union`), `InvokeCallbackOnJsThread` `noexcept` con jump-table
`TryStoreRawCallbackResult` e `NoexceptCallbackHandler` in `aotffi_cb_dispatch`,
arena per-environment `ScalarBoxArena` per unboxing nativo diretto di
`SimpleCData` senza rimbalzo C++ → JS su chiamate fisse,
inferred e variadiche, invoker diretti in registri `NumericCodecInvokeUnary<ArgPod, R>`,
radicamento GC trailing nello stack C++ `argv` per `UnaryPointerCall`/`DirectPointerCall`,
preload single-call in `InferredEntry`/`VariadicCachedEntry`, `PreparedCall` incorporata
per valore in `CallWorker` in `callAsync`, accessor `Structure`/`Union` senza guardie
ridondanti, `ByrefBuffer` a singola allocazione, `FastArrayView` con accessor indicizzati
e deduplicazione codegen in [codegen-utils.js](./lib/call/plan/codegen-utils.js);
oltre a [2.19.0](./CHANGELOG.md#2190---2026-12-22): riorganizzazione
architetturale interna C++20 ed ESM senza modifiche all'API pubblica con DAG
statici verificati in CI da [check_native_includes.mjs](./tests/check_native_includes.mjs)
e [check_modules.mjs](./tests/check_modules.mjs), wrapper sincroni compilati per
`Structure` / `Union` / `byref()` / `POINTER(T)` in
[struct-call.js](./lib/call/plan/struct-call.js) (con azzeramento selettivo dei soli gap di padding per struct non sovrapposte, copia diretta di `_buffer` per istanze `struct()`/`Structure` corrispondenti e `NumericCodecInvokeFixed<R>`), fast-path `POINTER(T)` con
allocazione pigra di `_slot` e dereferenziazione rapida, trampolini nativi
`CFUNCTYPE(addr)` in [fast_funcptr.cc](./src/call/fast/fast_funcptr.cc) con
clonazione leggera `_cloneAtAddress` e fallback JS pigro, `SelectUnarySameCall` / `SelectBinarySameCall` (`BinarySameEntry<T>`) per firme `(T) -> T` e `(T, T) -> T`, specializzazioni tipizzate `UnaryStringEntry<R>`, `UnaryPointerCall<VerifiedView, R>` e `CoreDirectEntry<R, Arity>`, callback scalari diretti senza closure wrapper JS con fallback oggetto cold-path (`adaptCallbackWithFallback` / `_setObjectResultConverter`), Startup Mirror Strategy con live-binding no-op in
[mirror.js](./lib/memory/mirror.js), descrittori null-proto precalcolati in
`StructType.create()` e wrapper class-based per i callback; oltre a
[2.18.4](./CHANGELOG.md#2184---2026-12-21): `NAPI_VERSION=10`, invocazioni
`CallRefInScope` senza `EscapableHandleScope`, percorsi Smi per interi stretti
nei callback, estrazione single-call `TryBufferBytes`/`TypedArrayBytes`, chiave
`"_buffer"` internalizzata `key_buffer`, pool nativo `Uint8Array` +
`StructCallbackView`/`FastArrayView` estesi anche alla modalità mirror e
protezione `napi_cannot_run_js` allo shutdown dei Worker; oltre a
[2.18.3](./CHANGELOG.md#2183---2026-12-14), [2.18.2](./CHANGELOG.md#2182---2026-12-13)
e [2.18.1](./CHANGELOG.md#2181---2026-12-07): `c_wchar_p` su `DirectCallFrame`
e `_makeEntry`, scratch esterno riutilizzabile oltre 1 KiB, `ResetKeepingCapacity`,
`SummarizeAggregate`, `Library::ResultScope` durante `errcheck`/`_check_retval_`,
lettura singola di `_as_parameter_` in `from_param` e sincronizzazione mirror su
slot puntatore; oltre a [2.18.0](./CHANGELOG.md#2180---2026-12-06): `aotffi 0.2.0` con
ritorno di aggregati by-value nei callback su tutte e 5 le ABI — `CallbackFrame`
da `288 B`, `alignas(64)` HFA scratch, `ClassifyStatus`, `CreateCallbackSlot`,
`getCallbackPoolStats()` — integrati nei callback Node-specific con retention
degli owner puntatore `setAggregateOwnershipHooks`/`retainCallbackResultBytes`,
simbolo privato `structLayout` e parità CPython invariata su `CFUNCTYPE`; oltre
a [2.17.3](./CHANGELOG.md#2173---2026-12-06): riorganizzazione
modulare di `src/` e `lib/` con verifica statica del grafo moduli
([check_modules.mjs](./tests/check_modules.mjs)), codec `DataView` compilati per
record numerici ([record-codec.js](./lib/call/plan/record-codec.js) /
`setNumericRecordFactory`), scratch allineato per ritorni aggregati scartati,
validazione del suffisso variadico standalone e visibilità ELF privata dei
simboli `aotffi` verificata da [check-linux-elf.sh](./.github/scripts/check-linux-elf.sh);
oltre a [2.17.2](./CHANGELOG.md#2172---2026-12-04): `Version.aotffi` al
posto di `Version.libffi`, conservazione della classe ABI per campi floating-point
packed (`storage_align`), classificazione delle union annidate System V x86-64,
aggregati variadici Windows ARM64 divisi tra `x7` e stack, preservazione di
`errno`/last-error al teardown dei callback e matrice test `aotffi_test_matrix`
a 14 suite; oltre a [2.17.1](./CHANGELOG.md#2171---2026-12-04): hardening ELF Linux
(`-Wl,-z,relro,-z,now`, `-fcf-protection=branch`, `-mbranch-protection=bti`,
verifica [check-linux-elf.sh](./.github/scripts/check-linux-elf.sh)),
conservazione della larghezza degli scalari tipizzati senza `argtypes` (anche
async/`callOn`), isolamento per-chiamata di `ConvertEntryExtras`,
lifetime `c_wchar_p` nei callback con `RuntimeWarning`, fix allineamento HFA
Linux ARM64 e scalari byte-swapped a 8 byte, e ingressi `noexcept` estesi
incluso `InferredEntry`; oltre a [2.17.0](./CHANGELOG.md#2170---2026-12-03):
backend FFI AOT C++20 e assembly standalone in [deps/aotffi](./deps/aotffi/README.md) al posto di
`libffi`, `DirectCallFrame` e trampolini callback statici in `.text` con
supporto Windows Control Flow Guard (`/guard:cf`), costruzione incrementale
$O(1)$ di `StructLayout` e ingressi sincroni `noexcept` senza frame C++ EH;
oltre a [2.16.4](./CHANGELOG.md#2164---2026-12-02) e
[2.16.3](./CHANGELOG.md#2163---2026-12-01): invoker diretti C++ per
aggregati/HFA e parità completa x86-64 System V / Win64, encoder/reader
`DataView` compilati per `struct()`, chiamate async struct con riuso di
handler `_callAsyncResult` e snapshot indipendenti per invocazione,
e percorsi rapidi variadici/inferred via `_callExtra`, `TryExtraFrameCall` ed
`entryRead`; oltre a [2.16.2](./CHANGELOG.md#2162---2026-11-30) e
[2.16.1](./CHANGELOG.md#2161---2026-11-29)). Gli hook `nativeContext`, descritti nella sezione 14, richiedono
un addon che implementi l'estensione introdotta nella 2.6.0: non basta
aggiornare soltanto wrapper JavaScript e dichiarazioni.

I diagrammi separano preparazione della firma, conversioni, invocazione nativa e
gestione della memoria. I rami ottimizzati non sono API alternative: vengono
selezionati internamente quando ne ricorrono le condizioni.

I diagrammi mostrano le decisioni principali, non ogni istruzione o guardia.
Le sezioni distinguono il wrapper JavaScript dall'API nativa quando i percorsi
non coincidono. Le fonti collegate restano il riferimento per i dettagli e
le condizioni specifiche di ciascun ramo.

## Indice

1. [Architettura](#1-architettura)
2. [Import e caricamento dell'addon](#2-import-e-caricamento-delladdon)
3. [Caricamento delle librerie e binding dei simboli](#3-caricamento-delle-librerie-e-binding-dei-simboli)
4. [Prototipi CFUNCTYPE e paramflags](#4-prototipi-cfunctype-e-paramflags)
5. [Conversione degli argomenti e owner temporanei](#5-conversione-degli-argomenti-e-owner-temporanei)
6. [Chiamata sincrona](#6-chiamata-sincrona)
7. [Argomenti senza firma completa e variadici](#7-argomenti-senza-firma-completa-e-variadici)
8. [Chiamata asincrona](#8-chiamata-asincrona)
   - [Executor e callOn](#81-executor-e-callon)
9. [Risultati, errcheck ed errori di sistema](#9-risultati-errcheck-ed-errori-di-sistema)
10. [Layout di strutture, union e array](#10-layout-di-strutture-union-e-array)
11. [Puntatori, alias e durata della memoria](#11-puntatori-alias-e-durata-della-memoria)
12. [Memoria nativa diretta e mirrored](#12-memoria-nativa-diretta-e-mirrored)
13. [Callback sul thread di creazione](#13-callback-sul-thread-di-creazione)
14. [Callback da thread esterni](#14-callback-da-thread-esterni)
    - [Estensione opt-in nativeContext](#141-api-opt-in-e-preparazione-della-firma)
15. [Chiusura della libreria e rilascio delle risorse](#15-chiusura-della-libreria-e-rilascio-delle-risorse)
16. [Riscontri di verifica](#16-riscontri-di-verifica)

## 1. Architettura

```mermaid
flowchart TD
    APP["Applicazione JavaScript o TypeScript"]
    API["API JavaScript: CDLL, tipi, strutture, puntatori e callback"]
    CONVERT["Adattamento argomenti, conversione risultati e ownership"]
    ADDON["Addon C++ tramite Node-API"]
    LOADER["Loader del sistema operativo"]
    MEMORY["Accesso e copia della memoria"]
    DIRECT["Invoker diretto C++ per firme scalari e aggregati/HFA comuni <= 64 B"]
    FRAME["DirectCallFrame AOT: scrittura diretta fino a 32 argomenti semplici -> aotffi_call"]
    FFI["Backend aotffi (deps/aotffi): CallSignature C++20, trampolino assembly e pool statico callback"]
    LIB["Codice della libreria nativa"]
    APP --> API --> CONVERT --> ADDON
    API -->|"Ingresso sync eleggibile, chiamata accettata"| ADDON
    ADDON --> LOADER
    ADDON --> MEMORY
    ADDON --> DIRECT --> LIB
    ADDON --> FRAME --> LIB
    ADDON --> FFI --> LIB
    LIB -->|"Ingresso nello stub statico del callback"| FFI
```

Il pacchetto esegue moduli JavaScript ESM; TypeScript usa le dichiarazioni dei
tipi. Non viene compilato codice C per ogni firma dichiarata dall'applicazione.
Gli invoker diretti C++ vengono selezionati al binding per le firme scalari
(inclusi argomenti `float`/`double` su x86-64 System V e Win64) e per gli
aggregati/HFA comuni per valore fino a 64 byte (`SelectAggregate` in
[call_fixed.h](./src/abi/call_fixed.h)) sull'ABI di default a 64 bit little-endian:
al binding non servono firme `CallSignature` AOT. `SimpleCall` e gli ingressi specializzati possono scrivere gli argomenti direttamente nel `DirectCallFrame` (`CallSignature::direct`) con al massimo 32 argomenti effettivi (sezione 6). Il percorso sincrono generale, anche in caso di rientranza, invoca il piano AOT: è il piano a scegliere l'invoker fisso o `ExecuteCall`. Le chiamate asincrone con firma fissa
riusano l'invoker diretto, se disponibile; altrimenti usano il backend AOT. Con
argomenti extra il worker usa sempre una `CallSignature` AOT. I callback ordinari e thread-safe usano stub statici AOT precompilati in `.text` (`aotffi_cb_stubs_base` su POSIX, `aotffi_cb_stub_0..N-1` registrati in `.gfids` per `/guard:cf` su Windows)
e condividono helper di chiamata JS e conversione del risultato, ma non il dispatch:
i secondi distinguono l'ingresso nativo dalla consegna al thread JavaScript.

Un binding sincrono eleggibile può esporre un nuovo ingresso Node-API con fallback
al wrapper JavaScript. Non basta che gli argomenti siano primitivi: contano anche
la firma, i controlli sul risultato, gli owner, lo stato e i valori effettivi (sezione 3).

Node-ctypes non aggiunge una coda globale che serializza le chiamate delle
applicazioni. La sicurezza di accessi concorrenti alla libreria nativa rimane
parte del contratto di quella libreria. Un `Executor` (sezione 8.1) e una coda
opt-in con un proprio thread: serializza soltanto le chiamate inviate a
quell'istanza con `callOn`.

Fonti: [index.js](./lib/index.js), [library.js](./lib/call/library.js),
[function.cc](./src/call/function.cc), [callback.cc](./src/callback/callback.cc).

### 1.1. Confini dei sorgenti nativi

Il modulo pubblico [index.js](./lib/index.js) riesporta l'API costruita da [bootstrap.js](./lib/bootstrap.js)
(`lib/protocol`, `lib/utils`, `lib/native`, `lib/memory`, `lib/platform`, `lib/cdata/{scalars,pointers,aggregates}` e `lib/call/{arguments,plan,callback}`, verificati da [check_modules.mjs](./tests/check_modules.mjs)).
Il codice nativo è organizzato in un DAG aciclico a livelli (`src/version.h`, `src/runtime`, `src/abi`, `src/types`, `src/marshal`, `src/call` con `src/call/fast`, e `src/callback`, verificato da [check_native_includes.mjs](./tests/check_native_includes.mjs) senza forward declaration né dipendenze incrociate `call/` ↔ `callback/`);
le unità di traduzione dei percorsi caldi e le TSFN di callback ed Executor restano separate.
Il [piano di chiamata](./src/abi/call_plan.cc) riceve i descrittori `aotffi::TypeDesc` e il numero
di argomenti dichiarati. Lo [stato del callback](./src/callback/callback.h) possiede direttamente
lo slot AOT. Conversione JS, owner, consegna dei callback ed Executor restano nell'addon.

- [call_platform.h](./src/abi/call_platform.h) e [c_types.h](./src/types/c_types.h) definiscono
  convenzioni, tipi scalari e slot di ritorno. [types.h](./src/types/types.h),
  [struct.cc](./src/types/struct.cc) e [layout.cc](./src/types/layout.cc) mantengono le conversioni JS, i descrittori null-proto precalcolati di `StructType.create()` e i layout dell'addon, delegando offset, dimensioni e allineamenti incrementali in $O(1)$ ad `aotffi::StructLayout` (con garanzia *strong exception safety* su `std::bad_alloc`).
  I descrittori contengono i metadati di layout (incluso `StructInfo::HasAddressFields()`, calcolato in `Finalize` per distinguere le struct prive di campi puntatore, stringa o 64-bit); `Finalize` congela ricorsivamente il layout senza allocare descrittori FFI intermedi.
  Lo storage dei ritorni conserva il contratto condiviso di estensione degli interi.
- In `deps/aotffi`, [frame.h](./deps/aotffi/include/aotffi/frame.h) definisce il contratto binario (`CallFrame`, `DirectCallFrame`, `CallbackFrame`) condiviso tra C++20 e i file assembly in [deps/aotffi/src/asm/](./deps/aotffi/src/asm/aot_aarch64_posix.S).
  [types.h](./deps/aotffi/include/aotffi/types.h), [classify.h](./deps/aotffi/include/aotffi/classify.h) e [classify.cc](./deps/aotffi/src/classify.cc) modellano i tipi target LP64/LLP64, classificano firme forward e callback sulle ABI Win64, System V x86-64 e ARM64 (Linux, Apple, Windows) e precalcolano gli offset di scrittura diretta (`DirectFramePlan`) per firme semplici fino a 32 argomenti; [call.h](./deps/aotffi/include/aotffi/call.h) implementa `ExecuteCall`, `InitDirectFrame` e `InvokeDirectFrame`.
- [scalar_raw.h](./src/marshal/scalar_raw.h) fattorizza nel layer `src/marshal/` le conversioni scalari raw, le guardie `GuardNapiCall` / `RaiseForeignFault` e gli helper `ReturnScalar` / `RawReturnScalar` condivisi tra marshalling generale e fast path.
  [call_types.h](./src/call/call_types.h), [function.h](./src/call/function.h), [function.cc](./src/call/function.cc),
  [function_marshal.h](./src/call/function_marshal.h), [function_marshal.cc](./src/call/function_marshal.cc),
  [entry_prologue.h](./src/call/fast/entry_prologue.h), [fast_dispatch.cc](./src/call/fast/fast_dispatch.cc),
  [fast_scalars.cc](./src/call/fast/fast_scalars.cc), [fast_pointers.cc](./src/call/fast/fast_pointers.cc),
  [fast_funcptr.h](./src/call/fast/fast_funcptr.h), [fast_funcptr.cc](./src/call/fast/fast_funcptr.cc) e
  [function_async.cc](./src/call/function_async.cc) separano strutture valore, ciclo di vita/chiamata generale,
  marshalling e conversioni, ingressi caldi Node-API (inclusi i trampolini standalone per puntatori a funzione e la guardia `RawFastCallGuard` banalmente distruttibile per compatibilità SEH su MSVC) e chiamate asincrone (`PreparedCall`
  con SBO inline fino a 8 argomenti e ritorni fino a 64 byte, incorporata per valore in
  `CallWorker` con stringa risorsa persistente `async_resource_name`).
  [foreign_fault.h](./src/runtime/foreign_fault.h) fornisce `InvokeForeign` e `FilterForeignFault` per eseguire la
  funzione esterna (anche tramite SEH `__try` / `__except` inline negli ingressi `noexcept` AOT) e, nelle build Windows MSVC, ne converte le
  eccezioni strutturate in errori JavaScript (§9).
- [callback_common.h](./src/callback/callback_common.h), [callback.cc](./src/callback/callback.cc) e [callback_threadsafe.cc](./src/callback/callback_threadsafe.cc)
  condividono il teardown delle reference persistenti, gli accessor comuni e il nucleo di esecuzione sul thread JS (`InvokeCallbackOnJsThread` su
  `CallbackBaseData`), separando `Callback` da `ThreadSafeCallback` (`TSFN`, `nativeContext`,
  `drain`, `EnvClosingListener`).
  [call_fixed.h](./src/abi/call_fixed.h) implementa il percorso C++ diretto (Tier 1) su
  AArch64, x86-64 System V e Win64 per firme scalari esatte e aggregati ABI comuni
  fino a 64 byte. Usa `VisitScalarCType` da [c_types.h](./src/types/c_types.h) e legge
  i layout finalizzati forniti dall'addon, senza dipendere da `StructInfo`.
- [addon.h](./src/runtime/addon.h), [addon.cc](./src/runtime/addon.cc), [memory_ops.cc](./src/runtime/memory_ops.cc), [library.cc](./src/runtime/library.cc) e [module.cc](./src/runtime/module.cc) separano nel layer `src/runtime/` il ciclo di vita dell'addon e gli hook per environment dalle operazioni pure di memoria/stringhe e dal caricamento dei moduli dinamici. `CTypesAddon` mantiene per environment: `callback_epoch`, il budget di
  `CTypesAddon::ScopelessCallbacks` (2048 callback con sentinella `kExhausted = 1` per `HasActiveSyncCall()`, gestito da `ScopelessCallbacks` e da `EnterScopelessCallbacks`/`LeaveScopelessCallbacks` con cache locale `scopeless_undef`/`scopeless_last_fn` azzerata al primo consumo del budget o all'uscita dallo scope `ScopelessCallbacks`), l'arena condivisa da 4 KiB `numeric_arena_` (`SharedArrayBuffer` pooled per gli slot di `NumericCall` ed `ExtraPic`), l'arena per-environment `scalar_box_arena` (`ScalarBoxArena` refcounted sui box vivi per unboxing `O(1)` di `SimpleCData` esposti senza TLS), il pool nativo di snapshot da 8192 byte (`callback_snapshot_pool`,
  `callback_snapshot_data`, `callback_snapshot_offset`), la chiave internalizzata `"_buffer"` (`key_buffer`), il nome risorsa persistente `"ctypes:callAsync"` (`async_resource_name`), i costruttori/metodi globali catturati all'avvio (`object_create`, `object_define_properties`, `shared_array_buffer_ctor`, `buffer_from`), il convertitore e il
  buffer scratch condiviso da 80 byte per gli extra `SimpleCData` in `FastEntry`
  (`entry_extras_converter`, `entry_extras_scratch`), i puntatori temporanei di clonazione sincrona `_cloneAtAddress` (`cloning_ffi_source`, `cloning_ffi_name`), il resolver pigro dei fallback `FastFuncPtr` (`funcptr_fallback_resolver`), i listener di chiusura
  dell'environment (`closing_listeners_` con potatura O(N) ammortizzata) e i
  risultati Buffer trattenuti dai callback (`callback_results_`).
- [napi_fast.h](./src/runtime/napi_fast.h) isola tutti gli helper Node-API C (`NAPI_VERSION=10`) del percorso
  caldo (con verifica sistematica dello stato di ritorno), inclusi gli helper `noexcept` (`TryGetArityAndData`, `TryGetArguments`, `TryRawDouble`, `TryRawBigIntWord`, `RawInt32`, ecc.) usati dagli ingressi senza frame C++ EH, `CallRefInScope` (invocazioni `FunctionReference` nello `HandleScope` attivo senza `EscapableHandleScope`), `TryBufferBytes`/`TypedArrayBytes` (estrazione single-call dei byte) e `IsArrayBufferDetached`/`CreateUint8Array` usati dal pool
  nativo degli snapshot nei callback.
- [executor.cc](./src/call/executor.cc) possiede il thread, la coda FIFO e la TSFN
  di completamento di un `Executor`; esegue la `PreparedCall` costruita da
  [function_async.cc](./src/call/function_async.cc) senza conoscerne firma o conversioni.
- [deps/aotffi](./deps/aotffi/README.md) fornisce la libreria statica standalone `aotffi::aotffi` (zero dipendenze da Node-API, [callback.h](./deps/aotffi/include/aotffi/callback.h) e [callback.cc](./deps/aotffi/src/callback.cc)): classificatore ABI C++20, esecuzione `CallSignature` / `DirectCallFrame` sul trampolino assembly `aotffi_call`, pool privato del binario da 4096 stub in `.text` (`SlotHandle`, `AllocateCallbackSlot`, `ActivateCallbackSlot`, configurabile in `1..65535` con `CTYPES_MAX_CALLBACKS` / `AOTFFI_MAX_CALLBACKS` ed esposto sull'addon nativo come `maxCallbacks`), compatibilità Control Flow Guard (`/guard:cf`) su Windows e conteggio lock-free `in_flight` in `aotffi_cb_dispatch`.
- [signature.cc](./src/call/signature.cc) prepara il piano per le firme fisse e per gli extra; [closure_binding.cc](./src/callback/closure_binding.cc) collega `Callback` e `ThreadSafeCallback` agli slot AOT.
  `PreparedCall::Run` invoca il piano e cattura gli errori di sistema sul thread che ha chiamato C.

[CMakeLists.txt](./CMakeLists.txt) elenca i sorgenti con `target_sources` e collega staticamente `aotffi::aotffi`. La build abilita Control Flow Guard (`/guard:cf` in compilazione e link) su MSVC
e collega dinamicamente la Universal CRT (`ucrt.lib`) mantenendo statico
`vcruntime` (`/MT`) così che `use_errno` condivida l'`errno` di `ucrtbase.dll`.

## 2. Import e caricamento dell'addon

```mermaid
flowchart TD
    IMPORT["Import di node-ctypes"]
    ROOTS["Radici di ricerca: pacchetto e risorse unpacked di Electron"]
    SEARCH["Per ogni radice: Release prima di Debug"]
    LOCAL{"Esiste ctypes.node?"}
    PREBUILT{"Esiste il prebuilt per OS, architettura e variante musl?"}
    REQUIRE["Carica il primo file trovato con createRequire"]
    EXTERNAL{"Flag external buffer diverso da false e NODE_CTYPES_NO_EXTERNAL_BUFFERS diverso dalla stringa 1?"}
    NORMAL["Usa direttamente l'addon"]
    MIRROR["Abilita mirror e avvolge alcune funzioni di memoria"]
    INIT["Inizializza costanti, classi, factory e API JavaScript"]
    ERROR["Errore con elenco dei percorsi cercati"]
    IMPORT --> OVERRIDE{"NODE_CTYPES_NATIVE_PATH impostato?"}
    OVERRIDE -->|"File .node assoluto valido"| REQUIRE
    OVERRIDE -->|"Non valido"| ERROR
    OVERRIDE -->|"No"| ROOTS --> SEARCH --> LOCAL
    LOCAL -->|"Si"| REQUIRE
    LOCAL -->|"No"| PREBUILT
    PREBUILT -->|"Si"| REQUIRE
    PREBUILT -->|"No, configurazione o radice successiva"| SEARCH
    PREBUILT -->|"No, ricerca esaurita"| ERROR
    REQUIRE -->|"Addon inizializzato"| EXTERNAL
    REQUIRE -->|"Caricamento fallito"| LOADERROR["Propaga errore di require, senza retry"]
    EXTERNAL -->|"Si"| NORMAL --> INIT
    EXTERNAL -->|"No"| MIRROR --> INIT
```

L'ordine effettivo, per ciascuna radice, contiene quattro candidati:
build locale Release, prebuilt Release, build locale Debug, prebuilt Debug.
La directory corrente non viene cercata. Un bundle con binario esterno deve
indicarne esplicitamente il percorso assoluto in `NODE_CTYPES_NATIVE_PATH`.
Nella radice del pacchetto viene sostituita una sola componente `app.asar` delimitata
da separatori con `app.asar.unpacked`; la radice delle risorse Electron è condizionale.

Su Linux il nome del prebuilt distingue glibc e musl tramite un'euristica. Il loader cerca un file
esistente: se il caricamento di quel file fallisce, l'errore di `require` viene
propagato, senza riprovare automaticamente gli altri candidati.

Il wrapper verifica che il flag dell'addon non sia `false` (anche l'assenza del flag supera il test);
non prova un'allocazione. `NODE_CTYPES_NO_EXTERNAL_BUFFERS=1` forza il ramo mirrored anche su Node.js.
In modalità default (`externalBuffers !== false`), `isMirror`, `mirrorAddress`, `refresh`, `flush` e
`syncDefinition` in [mirror.js](./lib/memory/mirror.js) restano live-binding ESM `export let` legati a
funzioni no-op monomorfiche pure; solo quando il ramo mirror è attivo `enableMirrors()` li commuta una
volta all'avvio alle implementazioni sincronizzate (e [check_modules.mjs](./tests/check_modules.mjs)
vieta catture top-level per valore che congelerebbero il binding iniziale).
Su Windows l'inizializzazione risolve subito le importazioni delay-load di `node.exe`
(`__HrLoadAllImportsForDll` in `CTypesAddon`) e carica `kernel32.dll` (`initSystemLastError`)
per legare `GetLastError`/`SetLastError`, evitando che la prima chiamata utente a
`GetLastError()`/`WinError()` venga sovrascritta dal caricamento lazy.

Fonti: [loader.js](./lib/native/loader.js) (`findNativeModule`), [bootstrap.js](./lib/bootstrap.js), [mirror.js](./lib/memory/mirror.js), [addon.cc](./src/runtime/addon.cc), [win-errors.js](./lib/platform/win-errors.js).

## 3. Caricamento delle librerie e binding dei simboli

```mermaid
flowchart TD
    CDLL["new CDLL, WinDLL oppure OleDLL"]
    LOAD["Crea Library: carica per nome, apre il programma su Unix con null, oppure avvolge un handle OS esistente"]
    PROXY["Restituisce il wrapper JavaScript con accesso per attributo"]
    STYLE{"Stile di binding"}
    ATTR["Accesso lib.nome al Proxy"]
    KEY{"Chiave stringa?"}
    LOOKUP["Un solo Map.get sulla cache dei wrapper"]
    CACHED{"Wrapper gia presente?"}
    PROPERTY{"Proprieta esistente, dunder o probe di protocollo JS (then, toJSON, ...)?"}
    REFLECT["Reflect.get con receiver originale (o undefined per probe)"]
    RESOLVE_ATTR["Cerca subito il simbolo (dlsym / GetProcAddress): AttributeError se assente"]
    NEW["Crea e memorizza FunctionWrapper per nome"]
    ATTRRETURN["Restituisce il FunctionWrapper"]
    LAZY["Prima chiamata (o dopo cambio argtypes/restype): compila la firma"]
    FUNC["lib.func: cerca nella LRU per nome, tipi e opzioni"]
    HIT{"Firma in cache?"}
    SYMBOL["Risolve il simbolo con GetProcAddress oppure dlsym"]
    FFI["Nel costruttore FFIFunction finalizza i layout acquisiti e prepara il dispatch"]
    FIXED{"Invoker fisso eleggibile e abilitato?"}
    SELECT["Seleziona l'invoker direct senza preparare CallSignature AOT"]
    FALLBACK["Prepara CallSignature AOT (con DirectFramePlan se eleggibile)"]
    WRAPPER["Prepara convertitori e wrapper callable"]
    ELIGIBLE{"Tutti i converter pass-through e senza requiresOwners, risultato senza conversioni o controlli?"}
    ENTRY["Tenta _makeEntry: ingresso nativo solo se simple_call_, altrimenti resta il metodo JS"]
    RETURN["Restituisce la funzione"]
    CDLL --> LOAD --> PROXY --> STYLE
    STYLE -->|"Attributo"| ATTR --> KEY
    KEY -->|"Si"| LOOKUP --> CACHED
    KEY -->|"No"| PROPERTY
    CACHED -->|"Si"| ATTRRETURN
    CACHED -->|"No"| PROPERTY
    PROPERTY -->|"Si"| REFLECT
    PROPERTY -->|"No"| RESOLVE_ATTR -->|"Trovato"| NEW --> ATTRRETURN
    RESOLVE_ATTR -->|"Assente"| ATTRERR["AttributeError"]
    ATTRRETURN -->|"Quando deve compilare la firma"| LAZY --> FFI
    STYLE -->|"func"| FUNC --> HIT
    HIT -->|"Si"| RETURN
    HIT -->|"No"| SYMBOL --> FFI --> FIXED
    FIXED -->|"Si"| SELECT --> OWNER["Dopo la costruzione, collega Library"] --> WRAPPER
    FIXED -->|"No"| FALLBACK -->|"Preparazione riuscita"| OWNER
    WRAPPER --> ELIGIBLE
    ELIGIBLE -->|"Si"| ENTRY --> RETURN
    ELIGIBLE -->|"No"| RETURN
```

- Il Proxy consulta prima la cache dei wrapper: per un nome gia cercato esegue
  un solo `Map.get`, senza il controllo `in` che percorre la catena dei
  prototipi. Le trap `defineProperty` e `deleteProperty` invalidano la voce
  prima di delegare a `Reflect`, anche se l'operazione fallisce. La normale
  assegnazione di una nuova proprietà dati passa da `defineProperty`, non
  necessariamente quella gestita da un setter ereditato. Dopo una cancellazione
  riuscita, se non emerge una proprietà esistente, il nome FFI riceve un nuovo
  wrapper con `argtypes` vuoto e `restype` di default (`c_int` per `CDLL`).
- Per un nome assente dalla cache, proprietà già esistenti (anche con valori
  falsy), chiavi Symbol, nomi dunder e probe di protocollo JS (`then`, `toJSON`,
  `$$typeof`, `asymmetricMatch`, `nodeType`, `inspect`, `__esModule`, `default`,
  `__v_isRef`, …) non risolvono simboli C (`CDLL` non è un thenable).
- Come in CPython, l'accesso a un attributo C (`lib.nome`) verifica **subito**
  l'esistenza del simbolo (`GetProcAddress` / `dlsym`): un export assente lancia
  `AttributeError` all'accesso (non alla prima chiamata), e `nome in lib` è `true`
  per i simboli risolvibili. `lib.__getitem__(name)` permette di ottenere un
  simbolo C anche quando ha lo stesso nome di un metodo della libreria (`close`,
  `func`, `symbol`, …).
- Il `FunctionWrapper` è un metodo non costruibile che inoltra direttamente gli
  argomenti per le arità comuni `0..3` (usando `Reflect.apply` oltre 3 argomenti),
  senza costruire un array rest nel sorgente;
  quando `errcheck` è impostato su un attributo di libreria, inoltra al dispatcher JS
  (`kJsCall`) evitando il doppio salto di defer dell'ingresso nativo. `CDLL.prototype.callback`
  condivide `createNativeCallback` e `snapshotAllocator` con `callback()`.
- **Funzione nativa d'ingresso.** Il wrapper prova `_makeEntry` quando tutti i
  convertitori hanno `passesPrimitives` o `passesStrings`, nessuno richiede owner
  e il risultato non richiede conversione o controllo (le librerie con `use_last_error`
  o `use_errno` mantengono l'ingresso nativo, perché `lib.get_last_error()` /
  `lib.get_errno()` leggono lo slot privato del thread nell'addon). Anche allora
  `_makeEntry` può restituire `undefined` se la firma non ammette `SimpleCall`:
  resta il metodo JS. Se creato, l'ingresso conserva `_ffiFunction` e tiene vivo
  con `_fallback` il wrapper riferito debolmente dal nativo.
  `CDLL.func()` passa il nome del simbolo; i prototipi eleggibili da indirizzo o da
  coppia nome/libreria senza paramflags non passano il nome. Quelli costruiti da
  una funzione JavaScript mantengono il callback e non espongono questo ingresso.
  `FastEntry` tenta `SimpleCall` solo senza defer JS né `errcheck` nativo, con almeno
  gli argomenti dichiarati e al massimo 32 effettivi. Verifica anche i valori:
  per STRING accetta stringhe o nullish, altrimenti rinvia al wrapper. Se i filtri
  iniziali falliscono, o il tentativo rifiutato segnala `needs_js` o contiene oggetti
  o funzioni, il fallback riceve il `this` originale e tutti gli argomenti. Un rifiuto
  senza queste condizioni (ad esempio per rientranza) passa a `CallFromInfo`.
  In un ingresso nativo `length` vale 0; `name` è il simbolo per `CDLL`, `callMethod`
  per il prototipo (che espone `funcName` esadecimale). La rappresentazione da
  funzione nativa riguarda l'ingresso, non i wrapper JS.
- Su Windows il caricamento per nome usa `LoadLibraryExW` e rifiuta `CDLL(null)`
  senza `{ handle }` con `TypeError` (come CPython); su Unix usa `dlopen` con
  `RTLD_NOW` combinato con il `mode` e `CDLL(null)` apre il processo corrente.
  Un `dlopen()` fallito senza messaggio di `dlerror()` riporta `dlopen failed`
  invece di leggere un puntatore nullo.
  Un path contenente NUL interni viene rifiutato. L'opzione `{ handle }` avvolge
  un handle OS già aperto (anche `0`/`0n`, es. `RTLD_DEFAULT` su glibc) senza
  acquisirne la proprietà (`close()` non scarica il modulo). `CDLL` espone `_name`
  e `_handle` immutati dopo `close()`.
- `WinDLL` richiede `stdcall` di default, distinto solo se supportato dalla build.
  `OleDLL` usa `HRESULT` di default e controlla l'`HRESULT` per qualsiasi `restype`
  ctypes (anche esplicito, come `FUNCFLAG_HRESULT` di CPython); un `restype`
  callable JS puro non è soggetto a quel controllo.
- `lib.nome` usa `c_int` come restype iniziale in `CDLL`; i suoi hook sono
  indipendenti dalla funzione ottenuta tramite `func`. Assegnare `argtypes` o
  `restype` su una funzione restituita da `CDLL.func()`, da un prototipo o da
  `paramflags` lancia `TypeError` (sono getter in sola lettura); per modificare
  la firma usare l'attributo della libreria (`lib.nome`) o creare un nuovo prototipo.
- Assegnare `argtypes` o `restype` su un `FunctionWrapper` invalida la risoluzione;
  dopo un setter riuscito il suo `errcheck` viene conservato. Per cambiare la firma
  occorre usare gli appositi setter, non modificare soltanto l'array restituito da `argtypes`.
- `cdll.nomeLibreria` memorizza una libreria per nome nel namespace lazy;
  `cdll.LoadLibrary(...)` crea invece una nuova istanza.

Fonti: [library.js](./lib/call/library.js), [lazy-loader.js](./lib/call/lazy-loader.js),
[library.cc](./src/runtime/library.cc), [function.cc](./src/call/function.cc).

## 4. Prototipi CFUNCTYPE e paramflags

```mermaid
flowchart TD
    TYPE["CFUNCTYPE oppure WINFUNCTYPE: restype e argtypes"]
    SIGNATURE["Riusa o costruisce la factory per la firma"]
    INPUT{"Argomento della factory"}
    JS["Funzione JavaScript: crea un callback C"]
    ADDRESS["Indirizzo grezzo: usa il puntatore senza owner di libreria implicito"]
    SYMBOL["Risolve il simbolo; collega l'owner solo se riconosce una Library nativa"]
    FUNCTION["Costruisce FFIFunction e wrapper di conversione"]
    FLAGS{"Binding con paramflags?"}
    VALIDATE["Prima del lookup: controlla array e lunghezza, normalizza tuple e verifica i requisiti di puntatore"]
    BIND["Dopo il binding privato: applyParamflags valida le direzioni e acquisisce slot e default"]
    NORMAL["Funzione normale: conversioni ed errcheck senza estrazione paramflags"]
    PARAMS["Prepara input, default e istanze dei parametri out"]
    CALL["Invoca la funzione con la firma dichiarata"]
    CHECK["Applica eventuale errcheck"]
    OUTPUT["Sostituzione dell'hook oppure estrazione out/inout; senza output, risultato della funzione"]
    TYPE --> SIGNATURE -->|"Invocazione della factory"| INPUT
    INPUT -->|"JS callable"| JS --> FUNCTION
    INPUT -->|"Indirizzo"| ADDRESS --> FUNCTION
    INPUT -->|"Nome e libreria"| FLAGS
    SIGNATURE -->|"bind con libreria, nome e paramflags"| VALIDATE
    FLAGS -->|"No"| SYMBOL --> FUNCTION
    FUNCTION --> NORMAL
    FLAGS -->|"Si"| VALIDATE --> BIND
    BIND -->|"Alla chiamata"| PARAMS --> CALL --> CHECK --> OUTPUT
    BIND -->|"Sync: soli input, arità esatta, numeri finiti eleggibili e nessuno dei due hook"| FASTINPUT["Chiama direttamente senza preparare slot né applicare finish"]
```

`CFUNCTYPE(...)(jsFunction)` crea un callback ordinario, non un callback
thread-safe. `WINFUNCTYPE` richiede stdcall, non una convenzione macchina distinta ovunque.
Entrambe le factory accettano un oggetto opzioni finale `{ use_errno, use_last_error }`:
i prototipi da `[name, library]` non ereditano i flag della libreria, ma applicano
solo i propri (come in CPython). I callback creati da un prototipo con `use_errno` o
`use_last_error` scambiano `errno`/`GetLastError` con lo slot privato attorno alla
funzione JS.

Su Windows i prototipi supportano anche la forma metodo COM di CPython:
`prototype(vtblIndex, name[, paramflags[, iid]])`. Il primo argomento deve essere
un'istanza ctypes il cui primo puntatore è l'interfaccia COM (rifiuta numeri, BigInt,
`null` e `byref`), resta in vita per tutta la durata di `callAsync`/`callOn` e non
viene passato a `errcheck`.

Prima del lookup il wrapper verifica array, lunghezza e requisiti di puntatore e
normalizza le tuple. Solo dopo il binding privato `applyParamflags` completa i
controlli di direzione e acquisisce slot e default. Il percorso sync per soli input
eleggibili (specializzato per arità `0..4`), con arità esatta, numeri finiti e nessuno dei due hook, chiama la
funzione senza preparare gli slot né passare da `finish`. Nel percorso con preparazione,
i parametri `out` vengono allocati dal wrapper e passati per riferimento (passando l'hook di estrazione dedicato senza mutare `rawFn.errcheck`, così da evitare commutazioni ripetute di `_setEntryDefer`). Un solo output
viene restituito direttamente; piu output formano un array. Gli `inout` conservano
l'istanza fornita dal chiamante e rifiutano valori scalari/BigInt grezzi (`0`/`0n`)
con `ArgumentError`.

Il binding `paramflags` rifiuta argomenti posizionali in eccesso, chiavi sconosciute
o riferite a parametri `out`, e non interpreta come oggetto di argomenti nominati un
plain-object struct, un adattatore `_as_parameter_` o un wrapper callback passato in
posizione. I paramflags si applicano al binding di un simbolo di libreria tramite
`Prototype([name, library], paramflags)`, `Prototype.bind(library, name, paramflags)`
oppure alla forma metodo COM `Prototype(vtblIndex, name, paramflags)`.

Se `errcheck` restituisce **lo stesso** `rawArgs` (valori JS e istanze out prima del
marshalling, non gli slot C), continua l'estrazione normale; ogni altro valore sostituisce
il risultato. Gli input e gli inout mancanti senza default generano un errore, gli out
non richiedono input. Il flag 4 fornisce zero; `undefined` per nome usa il default,
mentre `undefined` esplicito in posizione genera un errore.

I puntatori a funzione creati da un indirizzo condividono gli accessor dei metadati
su `FuncPtrPrototype` con uno stato simbolico unico (`FuncPtrState`); `restype` e `argtypes`
sono getter in sola lettura. La factory prepara una volta sola una `FFIFunction` template e,
ad ogni `prototype(address)`, ne clona il piano nativo tramite `_cloneAtAddress` (passando il
puntatore sorgente su `CTypesAddon::cloning_ffi_source` senza allocare un `Napi::External` né
riclassificare la firma). Per firme nullarie `() -> T` (incluso `void`) e unarie `(T) -> T`
con invoker diretto disponibile, senza `scalar_as_buffer_` né cattura di `errno`/`GetLastError`,
`_makeFastFuncPtr` ([fast_funcptr.cc](./src/call/fast/fast_funcptr.cc)) espone direttamente una
callback Node-API `noexcept` (`FastFuncPtrNullary<T>` / `FastFuncPtrUnarySame<T>`) con stato
nativo leggero `FastFuncPtrData` e materializzazione pigra del binding JS: il wrapper completo
viene costruito solo al primo accesso a `errcheck`, `_ffi`, `callAsync`, `callOn` o a un
argomento non primitivo (tramite `funcptr_fallback_resolver` e memorizzato in `d->js_fallback`
tramite `_updateFastFuncPtr` per evitare ririsoluzioni successive). Un numero o
BigInt che rappresenta un indirizzo non prova che il codice sia ancora caricato:
l'indirizzo deve essere non nullo. Solo una `Library` nativa riconosciuta e collegata
fornisce i controlli di caricamento e chiamata attiva; un prototipo da funzione JS
trattiene invece il proprio callback.

Fonti: [funcptr.js](./lib/call/funcptr.js) e [fast_funcptr.cc](./src/call/fast/fast_funcptr.cc) per i prototipi, i trampolini rapidi e i metodi COM,
[paramflags.js](./lib/call/paramflags.js) per default, argomenti e output.

## 5. Conversione degli argomenti e owner temporanei

```mermaid
flowchart TD
    CALL["Invocazione del wrapper"]
    SNAPSHOT["Acquisisce l'hook errcheck per questa chiamata, se presente"]
    OWNERS["Se necessario registra una lista vuota; la riempie durante la conversione"]
    DECLARED{"Posizione con tipo dichiarato?"}
    ADAPTER["Applica from_param se definito"]
    RESOLVE["Convertitore del tipo dichiarato: protocolli e valori registrati dove applicabili"]
    EXTRA["coerceVariadic: primitivi invariati, snapshot dei soli scalari eleggibili o adattamento/retention"]
    NEXT{"Altri argomenti da convertire?"}
    MARSHAL["Addon: traduce i valori in slot C, puntatori e stringhe"]
    INVOKE["Esegue chiamata e processamento del risultato"]
    RELEASE["Rimuove i riferimenti di chiamata, anche su errore"]
    CALL --> SNAPSHOT --> OWNERS --> ARITY{"Argomenti sufficienti?"}
    ARITY -->|"No: errore"| RELEASE
    ARITY -->|"Si, con argomenti"| DECLARED
    ARITY -->|"Si, zero argomenti"| MARSHAL
    DECLARED -->|"Si, con hook"| ADAPTER --> RESOLVE --> NEXT
    DECLARED -->|"Si, senza hook"| RESOLVE
    DECLARED -->|"No"| EXTRA --> NEXT
    NEXT -->|"Si"| DECLARED
    NEXT -->|"No"| MARSHAL
    MARSHAL --> INVOKE --> RELEASE
    ADAPTER -->|"Errore"| RELEASE
    RESOLVE -->|"Errore"| RELEASE
    EXTRA -->|"Errore"| RELEASE
    MARSHAL -->|"Errore di conversione"| RELEASE
    INVOKE -->|"Errore"| RELEASE
```

Il diagramma rappresenta il contratto comune: i wrapper per firme semplici
possono essere specializzati per evitare array e cicli di conversione generici.
`specializeCall` ha casi per zero-sei argomenti. Nel caso unario sincrono, senza
convertitore del risultato né adattatori `from_param`, il wrapper usa
`ffiFunc.call` senza memorizzare il metodo al binding. Con arità esatta e senza
`errcheck`, verifica gli owner, legge il metodo e converte l'argomento, in
quest'ordine. Quando il primo parametro è `c_void_p` senza modalità mirror,
`voidPointerArgument` marca il convertitore con `passesPlainView`: nei casi
sincroni 1–4 senza convertitore del risultato né adattatori `from_param`
(catturando `ffiFunc.call` una sola volta per binding), il wrapper verifica
gli argomenti senza invocare i convertitori JS per ogni chiamata tramite
`passesVoidPDirect`, `passesStringDirect` e `makeDirectCheck`:

- nel caso unario (`1`), nel ramo `c_void_p` (`directSync && passesPlainView`),
  se `a0` è `BigInt`, `null` o `undefined` chiama direttamente `ffiFunc.call(a0)`;
  per un oggetto controlla prima `ArrayBuffer.isView(a0) && !("_buffer" in a0) && !("_as_parameter_" in a0)`
  (usando `_callView(a0)` o `call(a0)` per viste non vuote), poi il private-brand
  `CallbackCarrier.fastAddressOf(a0)` (chiamando direttamente `ffiFunc.call(ptr)` senza
  `try/finally` su `activeOwnerStack`, protetto da `HasActiveSyncCall()` contro il riciclo
  rientrante dello slot) o un oggetto custom con `[callbackPointer]` (spingendolo su
  `activeOwnerStack`), oppure `callOwned1`. Nel ramo separato per
  argomento `struct()`, sia sync sia async riusano `makeSyncPlainResolver` (`E0`)
  per convertire i plain object;
- nei casi `2–4`, se `passesVoidPDirect(a0)` è vero (`BigInt`, `null`,
  `undefined` o vista non vuota senza `_buffer`/`_as_parameter_`) e `a1..aN`
  soddisfano `makeDirectCheck(Ci)` (`passesPrimitives`, `passesPlainView` o
  `passesStrings`, cioè `c_char_p`), inoltrano direttamente a
  `ffiFunc.call(a0, ...)` (gestendo nel caso 2 anche oggetti struct tramite
  `makeSyncPlainResolver` e varargs con `arguments.length > 2` e `<= CTYPES_MAX_ARGCOUNT` tramite
  `callExtra = ffiFunc._callExtra ?? call`, con argomenti diretti per lunghezze
  3–6 prima di `Reflect.apply`); se `CallbackCarrier.fastAddressOf(a0)` restituisce
  l'indirizzo di un `CallbackWrapper` attivo nei casi `1–4` e gli altri argomenti non
  richiedono owner, chiama direttamente `ffiFunc.call(ptr, ...)` senza frame `try/finally`,
  mentre per un carrier custom `[callbackPointer]` spinge `a0` su `activeOwnerStack`. Nei casi sync `2–4` di `specializeCall` (e `2–3`
  di `buildResultSyncMethod`) con `makeSyncPlainResolver`, una guardia `scratchBusy`
  protegge il buffer scratch condiviso dalle rientranze ricadendo su `allocTransient`.
  Oltre sei inoltra `arguments`
  con `Reflect.apply` solo con arità esatta, tutti i converter `passesPrimitives`,
  valori primitivi o null e nessun hook acquisito; altrimenti usa il percorso
  generico, anche con extra. I prototipi oltre sei usano direttamente l'invocazione
  generica del wrapper. Un ingresso nativo (sezione 3) salta il wrapper solo se
  accetta la chiamata: arità, stato e valori possono rinviare anche soli primitivi.
  I protocolli `from_param` e `_as_parameter_` restano parte del percorso quando
  applicabili, con i controlli previsti per il tipo dichiarato.

Per gli argomenti extra, `coerceVariadic` restituisce subito `null` e gli altri
primitivi. Gli oggetti e le funzioni mantengono i controlli sugli adattamenti,
gli snapshot e la registrazione degli owner: il bypass non modifica l'ordine
di conversione degli argomenti.

Per un parametro dichiarato con classe `SimpleCData` scalare non-pointer, il convertitore
del valore memorizzato riconosce i CData registrati prima dei probe pubblici di
`_as_parameter_`; un descrittore CType numerico grezzo segue un altro percorso. `scalarArgumentValue` legge
`_buffer` tramite il reader del tipo, aggiornando prima il mirror e scegliendo
il reader swapped quando necessario: non consulta un getter pubblico `.value`
ridefinito dall'applicazione.

Le istanze costruite conservano i metadati in `#scalarInfo` (pre-associati
staticamente tramite `[kScalarInfo]` sulle classi scalari built-in con getter/setter
`.value` monomorfi sul prototipo) e mantengono inizialmente il valore in `#val`
con `#buffer === null` finché lo storage non viene esposto (`_buffer`, `addressof()`,
`byref()`, `pointer()`, `resize()`): i binder JS compilati (`fast-binders.js`,
`struct-call.js`, `extra-pic.js` e `scalar.js`) estraggono direttamente `#val` (o leggono
i byte se `#buffer !== null`) in V8 tramite `SimpleCData.tryReadUnexposed` /
`ctypesScalarFastCondition` senza attraversare Node-API. Quando un'istanza raggiunge
direttamente un ingresso C++ nativo, registra pigramente un fast-box in
`CTypesAddon::scalar_box_arena` (`ensureScalarFastBox`), consentendo agli ingressi
C++ rapidi, a `SimpleCall` e ai fallback variadici/inferred di estrarre il valore
C direttamente in C++ senza rimbalzare nel wrapper JS.
Gli oggetti non riconosciuti conservano il percorso generico, che puo leggere
`.value`.

Per uno scalare riconosciuto passato per valore tramite questo convertitore, la lettura
avviene durante la conversione del suo argomento, prima del convertitore successivo. Se quest'ultimo
modifica lo storage originale, C riceve comunque il valore gia acquisito. Il
wrapper continua a passare gli argomenti originali al proprio `errcheck` e a
trattenerne gli owner. Questo vale per il controllo del wrapper, non descrive
l’`errcheck` nativo di `_ffi`.

Un risultato CData di `from_param` puo appartenere a una classe diversa da
quella dichiarata quando il suo kind nativo coincide. L'uguaglianza del kind non
è il solo criterio: può valere `instanceof` e il convertitore booleano non esegue
questo controllo. La firma ABI dichiarata non cambia.

Il resolver generico `_as_parameter_` segue ricorsivamente gli adattamenti: **non**
implementa un rilevamento esplicito dei cicli. Le catene devono terminare;
non considerare un eventuale esaurimento dello stack un controllo di validazione.
Per i parametri puntatore a funzione, invece, `functionPointerArgument` in
[convert.js](./lib/call/arguments/convert.js) limita la catena di adattamento a
`maxFunctionPointerAdapterDepth = 1000` (sollevando `ArgumentError` in sync o
rigettando in async sui cicli/superamento, pur ammettendo getter stateful che
risolvono entro il limite).

| Valore o tipo                    | Trattamento principale                                                                                                                                               |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scalare ctypes compatibile       | Verifica tipo/alias di piattaforma (non sottoclassi utente); `needsOwners` salta il frame owner per scalari built-in; legge i byte col reader/endianness             |
| Risultato CData di `from_param`  | Ogni tipo ctypes (`SimpleCData`, `Structure`/`Union`, `POINTER`, `ARRAY`, `CFUNCTYPE`) espone `from_param` built-in; i tipi `__ctype_be__` non equivalgono ai nativi |
| `c_bool`                         | Verità Python: `NaN` vero, puntatore NULL falso, Buffer/array vuoti falsi, istanze `SimpleCData` vere se almeno un byte è non nullo (con refresh mirror)             |
| `Structure` / `Union` per valore | Accetta istanza della classe, plain object o `struct()`/`union()`; rifiuta Buffer/TypedArray/DataView/ArrayBuffer raw                                                |
| Array dichiarato nel wrapper     | Decade a puntatore; verifica tipo, lunghezza e `byref()` compatibili; `create_string_buffer`/`create_unicode_buffer` validati per tipo e lunghezza                   |
| `POINTER(T)` / `c_void_p`        | `POINTER(T)` rifiuta indirizzi interi grezzi; `c_void_p` converte stringhe JS in `wchar_t *` e rifiuta scalari non-puntatore / `Structure` (usare `byref`)           |
| `c_char_p` / `c_wchar_p`         | Rifiutano indirizzi interi e buffer di larghezza opposta (`c_wchar_p` rifiuta Buffer generici); accettano `byref(c_char)` / `byref(c_wchar)`                         |
| `DataView` e viste memoria       | Accettati dove è ammessa memoria JS; istanze su mirror passate per riferimento usano l'indirizzo nativo originale; per valore fanno refresh prima della copia        |

Gli owner JavaScript temporanei sopravvivono fino al termine del processamento
del risultato; per una chiamata asincrona il rilascio segue il completamento o il
rigetto. Questo **non** estende automaticamente la durata oltre la chiamata
quando il codice C conserva un puntatore per usarlo successivamente.

Durante la conversione gli owner restano raggiungibili da un registro che fa da
radice per il GC, anche se un getter o `from_param` rientra in JavaScript. Per le
chiamate sincrone il registro e uno stack: le conversioni annidate terminano in
ordine inverso: il registro usa push/pop anziché inserire ed eliminare voci in un `Set`.
Anche `callAsync` inizia sullo stack; dopo l'invio riuscito l'array passa a un `Set`
fino al `finally` della Promise. Nel percorso sync specializzato con owner, arità
esatta da uno a tre e nessun `errcheck` acquisito o trattamento esterno del risultato,
la conversione usa un solo array di owner e nessun array intermedio di valori convertiti.

Alcuni percorsi specializzati trattano diversamente i temporanei:

- per una struct per valore, un oggetto con prototipo esattamente `Object.prototype`
  e senza `_as_parameter_` né `_buffer` nella catena (test `in`, senza leggere i
  valori) salta `resolveParameter`: usa la factory registrata oppure costruzione/`create`
  e coercizione. Con una delle due chiavi segue il percorso generico. Gli errori
  del resolver sono avvolti con la causa originale; se il getter restituisce
  `undefined` e resta lo stesso oggetto, può essere letto ancora fuori da quel catch.
  Per `struct()` funzionali con 1–16 campi scalari semplici (dimensione totale fino a 256 byte, senza `c_char`/`c_wchar`/`VARIANT_BOOL`/nomi non sicuri o ereditati da `Object.prototype`), `compiledScalarSpec` genera `compiledEncodeInto`, che legge ciascun campo proprio (`hasOwnField` / `Object.prototype.hasOwnProperty`) una sola volta prima di scrivere: `makeSyncPlainResolver` valida e scrive i campi con `DataView` direttamente in un `Buffer` scratch per binding quando la rientranza non è attiva (`!scratchBusy`), evitando `allocTransient` e `writers` per chiamata; con valori non primitivi, `scratchBusy` attivo oppure `create`/`set` ridefiniti ricade su `allocTransient` e sui `writers`. Per altri `struct()` con soli campi scalari, writer disponibili e `create` e
  `set` originali, la factory usa i writer acquisiti alla definizione e restituisce
  direttamente il buffer di `createScalar`, anche in modo mirrored. `allocTransient`
  usa un pool di 8192 byte; oltre 2048 byte usa `Buffer.alloc`. Le slice non sono
  riutilizzate: possono essere ancora in uso durante callback o lavoro asincrono.
  Il pool è interno al percorso standard, non isolato da writer modificati che
  ricevono il buffer. La factory legge `create` una volta: chiama un override con
  la definizione come receiver e ne converte il risultato. Controlla `set` prima
  del ciclo: se modificato usa `createBuffer` e coercizione. L'ordine dei campi
  resta lo stesso, ma il writer standard legge il valore una volta; `createBuffer`
  lo legge per il test su `undefined` e di nuovo se lo passa a `set`;
- per le chiamate sincrone con parametri `Structure`/`Union` (o `struct()`/`union()`) per valore,
  parametri `byref()` / `POINTER(T)` / scalari `SimpleCData`, ritorni aggregati o `errcheck`,
  `buildCtypesStructEntry` in [struct-call.js](./lib/call/plan/struct-call.js) compila e memorizza
  in cache (LRU da 128 programmi) un wrapper JS monomorfico per la firma del binding (supportato lato nativo da `NumericCodecInvokeFixed<R>`, `NumericCodecUnaryPod<Pod, R>` con passaggio zero-copy dei puntatori indiretti ABI `kIsIndirectPtrArgPod<Pod>` fino a 64 B, `NumericCodecBinaryPod<Pod, R>`, `NumericCodecScalarToPod<A0, Pod>`, `NumericCodecBinaryScalarToPod<A0, A1, Pod>` con placement `::new` NRVO su `sret` e `RawNumericInUseGuard`, e, per firme generali multi-argomento senza `plan.fixed`, `NumericCodecInvokePrebaked<R, NeedsExtract>` su `CallFrame` pre-compilato con catena di copie threaded a 128 bit e `RawFastCallGuard` quando non è attiva la cattura errori): separa i rami per plain object (estrazione single-read dei campi e scrittura word-pair in `SharedArrayBuffer`) e istanze `struct()`/`Structure`, per struct non sovrapposte azzera in anticipo soltanto i gap di padding (`computeStructZeroPlan` in [codegen-utils.js](./lib/call/plan/codegen-utils.js)) e azzera i singoli campi omessi (`undefined`), mantenendo l'azzeramento completo per le union; copia direttamente i byte di `_buffer` tramite intrinseci catturati per istanze `struct()` (`[structLayout]`) e `Structure` (`[structClass]` con `from_param` di default) corrispondenti (differendo la copia immediatamente prima di `invoke()` quando `size <= sizeof(void*)` e seguono altri argomenti, in parità con CPython), emette un wrapper `directProps` privo di `try/catch` per ritorni aggregati da soli argomenti scalari, materializza i ritorni `Structure` e `struct()` con una singola copia (`AggregateBytes` / `kFromBytes`) e mantiene `ResultScope` attivo per impedire `lib.close()` durante i getter degli argomenti, ricadendo automaticamente sul percorso generale in
  caso di rientranza (`busy`), `from_param` custom, `Proxy` o argomenti che richiedono gestione owner estesa;
- per le firme puntatore rapide (`bindUnaryTypedPointer`, `bindBinaryVoidPPrimitive` in [fast-binders.js](./lib/call/plan/fast-binders.js)), il wrapper valida `ByrefBuffer` (che incorpora owner, tipo e offset in un singolo campo `#record`) e passa l'owner temporaneo come argomento trailing opzionale a `UnaryPointerCall` / `DirectPointerCall`, radicandolo direttamente nello stack C++ `argv` di V8 senza `activeOwnerStack.push/pop` né `try/finally` in JS;
- i wrapper di `callback()` e `threadSafeCallback()` (con base comune `CallbackCarrier` in [brands.js](./lib/protocol/brands.js) e [callback.js](./lib/call/callback/callback.js)) espongono sia `#fastPtr` (`CallbackCarrier.fastAddressOf`, azzerato a `release()`) sia `[callbackPointer]`: vengono risolti senza leggere
  `_as_parameter_`, che resta comunque disponibile con lo stesso valore.

Gli errori di adattamento e marshalling includono, ove previsto, la posizione
dell'argomento tramite `ArgumentError`. Nessuna conversione corregge una firma
C dichiarata con ABI o tipi sbagliati.

Fonti: [convert.js](./lib/call/arguments/convert.js) converte gli argomenti;
[parameters.js](./lib/protocol/parameters.js) risolve `_as_parameter_`;
[invocation.js](./lib/call/invocation.js), [fast-binders.js](./lib/call/plan/fast-binders.js), [struct-call.js](./lib/call/plan/struct-call.js) ed [extra-pic.js](./lib/call/plan/extra-pic.js) specializzano i binding e mantengono vivi gli owner durante la chiamata.
Per snapshot e scalari: [ownership.js](./lib/memory/ownership.js) e
[scalar-protocol.js](./lib/cdata/scalars/scalar-protocol.js).

## 6. Chiamata sincrona

```mermaid
flowchart TD
    ENTRY["FastCall (metodo call) o FastEntry (ingresso opzionale)"]
    READ["Prima napi_get_cb_info: argc, dati e array con capacità 2, 4, 8, 16 o 32"]
    SIMPLE{"Firma simple_call_, argc tra il dichiarato e 32, nessun errcheck nativo e, per FastEntry, defer disattivato?"}
    FAST["SimpleCall: marshalling per frame fisso o slot, con viste e fixup se necessari"]
    ACCEPT{"Preparazione riuscita prima del dispatch?"}
    JSNEED{"Dopo il rifiuto: needs_js oppure almeno un oggetto o funzione?"}
    WRAP["CallEntryFallback: wrapper JS con this e argomenti"]
    GENERAL["CallArguments: controlla arita e prepara scratch e slot generici"]
    SFIXED{"Nessun extra e invoker diretto disponibile?"}
    DIRECT["Invoca l'entry direct preselezionata"]
    SFRAME{"Nessun extra e DirectFramePlan attivo?"}
    FRAMECALL["InvokeDirectFrame su DirectCallFrame -> aotffi_call"]
    EFRAME{"Extra con DirectFramePlan nella firma concreta?"}
    EFRAMECALL["Copia gli slot in DirectCallFrame della firma concreta"]
    GFIXED{"Nessun extra e invoker diretto disponibile?"}
    AOTCALL["ExecuteCall -> aotffi_call"]
    RESULT["Acquisisce errori richiesti, verifica il distacco se previsto, converte e applica eventuale hook; esce dallo scope"]
    ENTRY --> READ --> SIMPLE
    SIMPLE -->|"Si: rilegge sullo stack solo se argc supera la capacità"| FAST --> ACCEPT
    SIMPLE -->|"No, FastEntry"| WRAP
    SIMPLE -->|"No, FastCall"| INFO["CallFromInfo costruisce CallbackInfo e passa a InvokeCall"]
    ACCEPT -->|"Si"| SFIXED
    ACCEPT -->|"Rifiuto da FastEntry"| JSNEED
    ACCEPT -->|"Rifiuto da FastCall"| INFO
    ACCEPT -->|"Eccezione o errore di preparazione"| ERROR["Termina con errore, senza retry"]
    JSNEED -->|"Si"| WRAP
    JSNEED -->|"No"| INFO
    INFO --> RETRY{"InvokeCall: secondo tentativo SimpleCall ammesso e riuscito, anche con errcheck?"}
    RETRY -->|"Si"| SFIXED
    RETRY -->|"Non ammesso o rifiutato"| GENERAL
    RETRY -->|"Eccezione"| ERROR
    SFIXED -->|"Si"| DIRECT --> RESULT
    SFIXED -->|"No"| SFRAME
    SFRAME -->|"Si"| FRAMECALL --> RESULT
    SFRAME -->|"No"| EFRAME
    EFRAME -->|"Si"| EFRAMECALL --> FRAMECALL
    EFRAME -->|"No"| AOTCALL
    GENERAL --> GFIXED
    GFIXED -->|"Si"| DIRECT
    GFIXED -->|"No"| AOTCALL
    AOTCALL --> RESULT
```

`FFIFunction::PrepareCall` finalizza i layout. Nella build AOT è il
[piano di chiamata](./src/abi/call_plan.cc) a selezionare l'invoker prima di costruire la firma AOT.
Se trova un invoker C++ fisso compatibile, non prepara `CallSignature`.
In assenza di invoker diretto prepara `CallSignature` tramite `ClassifyCall`,
che calcola insieme il piano generale (`ArgPlacement`) e, quando la firma ha al
massimo 32 argomenti semplici e ritorno scalare, gli offset diretti di
`DirectFramePlan`. La stessa `CallSignature` serve così sia agli ingressi
diretti su `DirectCallFrame` sia a `ExecuteCall` (chiamata generale e worker async).
Le chiamate con argomenti extra usano firme concrete proprie (sezione 7),
senza cambiare l'invoker fisso o la `CallSignature` già selezionati.

**Ingresso.** Il metodo `call` di ogni FFIFunction usa una callback Node-API diretta
(`FastCall`). Se supera i filtri del wrapper e `_makeEntry` riesce, `CDLL.func()`
usa normalmente `FastEntry`; altrimenti espone `callMethod`. Quando il risultato
non è richiesto come buffer (`!scalar_as_buffer_`), `_makeEntry` può scegliere un
ingresso specializzato al posto del generico `FastEntry`:

- **Prototipi nullari esatti `() → T` (`NullaryEntry<T>`)**: con invoker
  diretto disponibile, per `T` tra `void`, `bool`, `int8`, `uint8`, `int16`, `uint16`,
  `int32`, `uint32`, `int64`, `uint64`, `float` e `double`. Ingresso `noexcept` senza frame C++ EH (con helper Node-API grezzi controllati in `napi_fast.h` e `RawFastCallGuard` + guardia SEH `__try/__except` inline su MSVC): con arità zero,
  senza defer, rientranza, cattura errori o `errcheck` nativo, invoca direttamente il prototipo C esatto in registri (`NullaryEntry<T>` espone lo stesso trampolino anche sul metodo `.call` e su `MakeCheckedCall.direct` quando la funzione è avvolta da un wrapper JS per `errcheck` o conversione del risultato; i prototipi unari e binari scalari `(T) → R` / `(T0, T1) → R` sono gestiti da `CoreDirectEntry<R, Arity>`, `AllInt32Entry` e `ScalarFrameEntry`). Tra gli interi, solo `int64` e `uint64` restituiscono
  `bigint`; arità diverse o casi lenti ricadono su `FastEntry<2>`.
- **Singola stringa `c_char_p → R` (`UnaryStringEntry<R>`)**: ingresso `noexcept` specializzato per `R` (`void`, `int32_t`, `uint32_t`, `int64_t`/`ssize_t`, `uint64_t`/`size_t`, `double` e `AnyScalarReturn` per gli altri scalari/puntatori diretti `IsDirectPointerReturn`, inclusi `c_long`/`c_ulong` LLP64). Con
  arità 1, senza defer/rientranza/`errcheck`, copia la stringa UTF-8 direttamente in
  `inline_strings_` tramite `TryRawCopyUtf8IfString` (o in `scratch_.strings` se `long_string_hints_`
  ha il bit 0 impostato o la stringa supera i 512 B inline) e, in assenza di cattura errori, usa `RawFastCallGuard` invocando direttamente il puntatore C tipizzato `R (*)(const char*)` (o `InvokeUnaryPointer` + `RawReturnScalar` per `AnyScalarReturn`), evitando la preparazione degli slot, del `DirectCallFrame` e lo scambio di `errno`/last-error;
  i valori non stringa/nullish ricadono su `UnaryStringSlow` / `FastEntry<2>`.
- **Firme direct 1–4 argomenti `{int32, double, float}` con ritorno scalare
  o struct (`CoreDirectEntry<R, Arity>` e `CoreDirectEntry<StructReturn, Arity>`)**: con
  un invoker fisso disponibile e arità srotolata `Arity ∈ {1..4}` sui tipi inline `fast_arg_types_`, copre `void`, `int32`, `float`, `double`, tutti
  gli altri ritorni scalari/puntatore tramite `AnyScalarReturn` (`uint32`,
  `int64`, `uint64`, interi a 8/16 bit, `bool`, `void*`) e ritorni `struct`
  fino a 64 byte e allineamento fino a 16 tramite `StructReturn` (`StructResult`).
  Converte gli argomenti direttamente in un piccolo array di `Arity` slot sullo stack
  (senza `DirectCallFrame`, stringhe, puntatori o indirizzamento `std::vector`), invoca l'indirizzo tipizzato del piano tramite `RawFastCallGuard` (senza scambio errori quando non richiesto) e
  converte direttamente il ritorno. Un oggetto o funzione rinvia a
  `CallEntryFallback`; arità o valori non gestiti ricadono su `FastEntry<4>`.
- **Firme omogenee di soli `int32` da 1 a 32 argomenti (`AllInt32Entry<Capacity>`)**:
  ingresso `noexcept` con invoker fisso omogeneo (`1..12` in `call_fixed.h`) o `sig_.CanDirectFrame()` disponibile e ritorno diretto scalare/puntatore.
  Converte ogni argomento come `int32` (usando `RawFastCallGuard` quando non è richiesta la cattura errori) senza switch sul tipo per argomento e restituisce tramite
  `ReturnScalar` / `RawReturnScalar`; oggetti/funzioni vanno a `CallEntryFallback`, il resto a
  `FastEntry<Capacity>`.
- **Firme numeriche miste da 0 a 32 argomenti (`ScalarFrameEntry<Capacity>`) e variadiche calde (`VariadicCachedEntry`)**:
  ingressi `noexcept` con `sig_.CanDirectFrame()` disponibile e ritorno diretto scalare/puntatore
  (con preload singolo fino a 8 argomenti su `VariadicCachedEntry` quando `last_extra_cache_ != nullptr`, evitando la doppia `napi_get_cb_info`), scrivono direttamente
  negli offset di `DirectCallFrame` evitando lo stato di stringhe/puntatori di `SimpleCall`.
- **Chiamate senza `argtypes` / inferred (`InferredEntry`)**:
  ingresso `noexcept` con preload inline fino a 16 argomenti e `RawFastCallGuard` che, tramite `MatchInferredExtras` (e unwrap C++ diretto di `ScalarFastBox` quando compaiono `<= 2` extra oggetto), verifica lo slot MRU (o `tag_hashes`) e
  scrive direttamente gli argomenti dedotti nel `DirectCallFrame` (rispettando
  la larghezza degli scalari esplicitamente tipizzati come `c_float`, senza
  promozione implicita a `double` quando il prefisso dichiarato è vuoto).
- **Sequenze cicliche `(int8, uint8, int16, uint16)` (`MixedEntry`)**: per 4 o
  8–16 argomenti in quell'ordine con ritorno `int32` o `int64` e `sig_.CanDirectFrame()`
  disponibile (`MixedEntry<4|8|12|16>`, o `MixedEntry<0>` per ultimo gruppo
  incompleto). Ingresso `noexcept` che, con il numero esatto di `Number` o `BigInt` (anche combinati),
  senza defer, rientranza o `errcheck`, converte inline direttamente negli offset di
  `DirectCallFrame`; `int64` restituisce un `bigint`. Quando serve il wrapper JS per un
  oggetto passa `this` e gli argomenti originali; gli altri casi ricadono su
  `FastEntry`.

Per qualsiasi firma unaria `POINTER → R` con `sig_.CanDirectFrame()` disponibile,
`!scalar_as_buffer_` e ritorno diretto (`IsDirectPointerReturn`: `void`, `bool`,
interi, `long`/`ulong`, `size_t`/`ssize_t`, `float`, `double`, `void*`,
`c_char_p`), `InstallFastCall` specializza il metodo `call` con
`UnaryPointerCall<VerifiedView, R>` (specializzato per `void`, `int32_t`, `uint32_t`, `int64_t`, `uint64_t` e `AnyScalarReturn` con `RawFastCallGuard` quando non è attiva la cattura errori; e per firme unarie `CTYPES_STRUCT → R` / `Struct` fino a
64 byte con allineamento fino a 16 byte, se il piano dispone di un invoker fisso,
con `UnaryStructCall<ReturnsStruct>`; per firme `2–4` argomenti di
puntatori/interi con ritorno diretto, con l'ingresso `noexcept` `DirectPointerCall`). Con `argc == 1`,
`simple_call_`, senza rientranza né `errcheck` nativo,
`UnaryPointerCall<false>` e `DirectPointerCall` risolvono ciascun argomento
puntatore tramite `ResolveHintedPointer` / `TryRawHintedPointer` usando
`pointer_hints_` per posizione (`kBigInt`, `kNullish`, `kNone`): accettano viste
`Buffer`/TypedArray (`TryViewData` / `TryRawViewData`), indirizzi `BigInt` (`TryBigIntWord` / `TryRawBigIntWord`),
`null` e `undefined` e invocano direttamente `InvokeUnaryPointer` /
`InvokeDirectFrame` + `ReturnScalar` / `RawReturnScalar` (che converte anche `CTYPES_STRING` in
stringa UTF-8 o `null`) senza allocare gli slot di `SimpleCall`, mantenendo
controllo libreria aperta, profondità chiamata, `ScopelessCallbacks`, scambio errori e
controllo `IsDetachedView` al cambio di `CallbackEpoch` (solo quando `memory`
è vero). Altri valori (`Number` interi, stringhe su `c_void_p`, oggetti) o arità diverse ricadono su `PointerCallFallback` preservando lo stesso `ArgumentError` del percorso freddo per numeri frazionari. Per queste firme `InstallFastCall` aggiunge `_callView`, la stessa chiamata senza rileggere la lunghezza della vista né gestire gli hint non-vista: il wrapper JS la usa solo per una vista di cui ha appena letto `byteLength` diverso da zero (per ultimo, senza codice JS tra la lettura e la chiamata), così la vista vuota, staccata o fuori dai limiti resta esclusa una sola volta. Quando il callback selezionato è `DirectPointerCall`, `InstallFastCall` installa anche `_callExtra` (`FFIFunction::ExtraPointerCall`), che legge fino a 8 argomenti e invoca direttamente `TryExtraFrameCall` per le chiamate variadiche `len > 2`. Argomenti extra in attesa passano da `PendingPointerCall`, fuori dal percorso diretto.

Le due callback generiche (`FastCall` e `FastEntry`) leggono
`argc`, dati e argomenti con una prima `napi_get_cb_info`; la capacità iniziale è
2, 4, 8, 16 o 32 (`kMaxSimpleArgs`) secondo il numero di argomenti dichiarati
(cinque specializzazioni per template). Solo dopo i filtri rapidi, se `argc` supera
la capacità iniziale ma non supera 32, rileggono esattamente `argc` argomenti in
`std::span(all).first(argc)` (evitando che V8 riempia di `undefined` gli slot
eccedenti). In ciascuna callback un unico sito di chiamata a `SimpleCall` serve
entrambi gli array.
Il successo evita `Napi::CallbackInfo`; `FastCall` in fallback usa `CallFromInfo`,
`FastEntry` usa il wrapper o, dopo un rifiuto senza `needs_js` né oggetti/funzioni,
`CallFromInfo`. `InvokeCall` può ancora tentare `SimpleCall`, anche con `errcheck`,
prima di `CallArguments`. Un'eccezione non è un rifiuto da ritentare: al confine
Node-API sono gestiti `Napi::Error`, `std::exception` e le altre eccezioni C++.

**SimpleCall** lavora con al massimo 32 argomenti (`kMaxSimpleArgs`), compresi
gli extra. Ammette scalari, puntatori, STRING, WSTRING dichiarato e argomenti struct con
layout senza un analogo limite di dimensione; un ritorno struct richiede il buffer
riutilizzabile, non può superare 64 byte e non può essere allineato oltre 16
(`kInlineReturnAlignment`, l'allineamento dello storage di ritorno sullo stack di
`SimpleCall`). Un `c_wchar_p` dichiarato passa in
`SimpleCall` sia come stringa JS corta (convertita in `wchar_t` negli stessi 512 byte
inline) sia come stringa JS più lunga nello scratch riutilizzabile (`scratch_.strings` via
`CopyWideToScratch` e `long_string_hints_`), oltre a `null` o `undefined`; una firma con
WSTRING ha ora la funzione d'ingresso (`_makeEntry`) e il percorso `DirectCallFrame`.
Oggetti, viste e valori non stringa/nullish vengono rinviati al wrapper JS (anche su
chiamata rientrante, tramite `NeedsEntryFallback`, sia per `c_char_p` sia per
`c_wchar_p`). Per aggregati con scratch di chiamata > 1 KiB (`call_scratch`), lo scratch
viene preparato prima di `SwapInErrorState` e rilasciato subito dopo `CaptureErrorState`
quando supera la soglia di ritenzione (`256 KiB`). Per un argomento struct la vista deve
fornire dati non nulli e sufficienti, non necessariamente essere un Buffer: fino a
16 byte (`ARG_SLOT_SIZE`) i byte sono copiati nello slot, oltre si usa l'indirizzo
della vista per il marshalling **per valore**. Il passaggio via registri, stack o
copia indiretta dipende dall'ABI e dall'aggregato. Una vista non valida o corta può
far rifiutare il tentativo prima di C. `FastEntry` può rinviare prima ancora: per
tipi non STRING, inclusi numeri e booleani, rinvia gli argomenti object-like; per
STRING rinvia i valori diversi da stringa e nullish. Gli extra numerici vengono classificati e
scritti con una sola lettura del valore.

**Memoria del risultato.** Il percorso generico scrive il ritorno in
`ReturnValue` (16 byte allineati a 16) oppure, per un aggregato più grande o
allineato oltre 16 (`_align_` maggiore di 16), in un'area di
`scratch_.return_buffer` allineata con `AlignedReturnArea`: il chiamato può
scriverci con istruzioni che richiedono l'allineamento dell'aggregato. Con
`struct_buffer` (ritorno di una struttura per valore richiesto dal wrapper JS)
i byte sono copiati in un Buffer della funzione, riusato a ogni chiamata
(`StructResult`); il wrapper JS ne copia subito i byte (`copyResultBytes`, poi
`kFromBytes` per le classi). Quel Buffer è esposto anche dall'API grezza
(`fn._ffi.call()`): `NewResultBuffer` lo crea su uno `SharedArrayBuffer`, che
non si può staccare. Dove `SharedArrayBuffer` manca
(`--enable-sharedarraybuffer-per-context`) è un Buffer ordinario: se chi lo ha
ricevuto ne ha staccato la memoria, `ReplaceStructResult` ne crea uno nuovo
invece di scriverci.

**Stringhe.** Le stringhe strette condividono 512 byte inline (`inline_strings_`),
terminatori inclusi. Il controllo conservativo può passare allo scratch riutilizzabile
(`scratch_.strings`) prima di esaurire lo spazio. La maschera `long_string_hints_`
(un bit per posizione) ricorda gli argomenti `c_char_p` che hanno superato
`inline_strings_`: alle chiamate successive (in assenza di altro `pointer_hints_`),
`SimpleCall` e `UnaryStringEntry` copiano direttamente in `scratch_.strings`,
evitando la copia parziale a vuoto nei 512 byte inline. `SimpleCall` rifiuta una chiamata
già attiva e imposta la guardia di profondità (`CountScope depth_scope(&call_depth_)`)
**prima** del marshalling: così eventuali getter JS di argomenti extra che richiamano
la stessa funzione in modo rientrante non sovrascrivono `inline_strings_` né `scratch_.strings`
e passano invece a `Call()` con stato locale. Le chiamate annidate da C o dall'errcheck
usano uno scratch proprio. Lo scratch può spostarsi crescendo: lo slot riceve intanto
l'offset (un bit per argomento in una maschera) e il puntatore dopo il ciclo. `Reset`
avviene al primo tentativo di spill (anche un probe non-stringa) o all'ingresso del
percorso generico; oltre 10 MiB di capacità richiede `clear`/`shrink_to_fit`, non impone
un tetto rigido.
Non resetta dopo C: un risultato come quello di `strchr` può puntare nell'argomento
per la conversione immediata e l'hook. I byte riutilizzabili durano fino al riuso;
quelli dello scratch locale di una chiamata annidata solo fino alla sua fine.
Con il buffer inline quasi pieno `TryCopyUtf8IfString` rinuncia senza
verificare il tipo del valore: lo scratch lo verifica, e un valore che non e una
stringa segue, dalla funzione d'ingresso, le regole di `c_char_p` (`null` e
`undefined` sono un puntatore nullo, ogni altro valore va al wrapper
JavaScript), altrimenti il percorso generico.

Per gli scalari nel percorso little-endian, gli interi stretti sono estesi con
segno o zero a 64 bit e un `float` occupa i 32 bit bassi con zero sopra. Non tutti
gli argomenti passano da `StoreArgument`. Per un Number destinato a un intero si
prova il cast controllato del tipo; altrimenti `IntegerBitsFromDouble` rifiuta
valori non finiti o frazionari e riduce gli interi finiti modulo 2^64 prima della
riduzione alla larghezza richiesta. `IntegerBitsFromNumber` è un altro helper
controllato, usato ad esempio per un indirizzo Number suggerito.

**Puntatori.** `pointer_hints_` può ricordare per posizione una rappresentazione
accettata (vista, BigInt, Number, nullish), non necessariamente l'ultimo valore.
`HintedPointer` prova il suggerimento con un probe Node-API, con eventuale controllo
aggiuntivo di compatibilità Buffer. Un miss lo azzera e riprende la sequenza completa.
Per `c_void_p` la sequenza prova gia per prima la vista, quindi il suggerimento
vista serve solo a `c_char_p`, che prova prima la copia della stringa; dalla
funzione d'ingresso, per `c_char_p`, vale solo il suggerimento `null`.

**Scrittura diretta nel frame AOT (`DirectCallFrame`).** `CallSignature::direct`
(`DirectFramePlan` in [classify.h](./deps/aotffi/include/aotffi/classify.h)) precalcola per ogni
argomento semplice l'offset in byte dentro `DirectCallFrame` (`frame.gp[r]`,
`frame.fp[r]` o `stack + stack_offset`), in un array inline
`std::array<uint16_t, 32>` senza allocazione heap.
Con una firma fissa, `SimpleCall` e gli ingressi specializzati (`AllInt32Entry`,
`ScalarFrameEntry`, `MixedEntry`, `DirectPointerCall`) convertono direttamente in
quella posizione; con argomenti extra `TryExtraFrameCall` scrive direttamente nel
`DirectCallFrame` della entry MRU e `SimpleCall` vi copia una parola da 8 byte per
argomento dagli slot. `InitDirectFrame` azzera selettivamente solo i banchi di
registri e i byte di stack effettivamente usati dalla firma (con azzeramento fisso inline fino a 64 byte), e `InvokeDirectFrame`
invoca direttamente il trampolino statico `aotffi_call` (normalizzando anche gli interi stretti di ritorno con `StoreNarrowIntegerValue`):

| ABI                                     | Registri in `CallFrame`                    | Particolarità variadiche / stack                                                       |
| --------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------- |
| AArch64 (Linux, Apple, Windows ARM64)   | `gp[0..7]` (`x0-x7`), `fp[0..7]` (`v0-v7`) | Apple: stack fisso packed, anonimi in slot da 8 B; WinARM64 var: FP e HFA<=16B in GP   |
| x86-64 System V (Linux, macOS x64)      | `gp[0..5]`, `fp[0..7]` (`xmm0-xmm7`)       | `sse_count` caricato in `AL` dal trampolino assembly                                   |
| Win64                                   | `gp[0..3]`, `fp[0..3]` (`xmm0-xmm3`)       | `win64_fp_mask` duplica `fp[r]` in `gp[r]` per compatibilità con callee variadiche     |

Su Apple ARM64 per gli argomenti fissi ogni scalare occupa la sua dimensione al
suo allineamento naturale (`TypeSize`, `TypeAlignment`) invece di uno slot di 8
byte, mentre su Linux ARM64 gli aggregati passati sullo stack usano l'allineamento naturale ereditato dai membri anziché il solo `_align_` esterno del tipo (pur mantenendo l'allineamento completo per la copia consegnata ai callback). Ogni argomento diretto è scritto come parola da 8 byte dal suo offset, in ordine:
la parola di un argomento stretto copre anche i byte successivi, scritti subito
dopo, con 16 byte di margine in coda a `DirectCallFrame::stack`. Per le chiamate
variadiche su Apple ARM64, `ClassifyArguments` esaurisce i banchi di registri al
termine di `named_args` e colloca ogni argomento anonimo sullo stack in slot da 8
byte allineati a 8 byte. In `SimpleCall`, il flag `use_frame` richiede
l'assenza di un invoker fisso quando `num_extra == 0`, evitando di inizializzare
`DirectCallFrame` se viene invocato un invoker diretto.

Su Windows ARM64, per una firma standalone dichiarata realmente variadica,
MSVC può dividere un aggregato di due parole tra `x7` e il primo slot sullo
stack. Le firme fisse e la convenzione scelta dal wrapper JS per gli extra
non cambiano.

Il percorso generico mantiene storage inline fino a 16 argomenti totali e usa
invoker diretto o `ExecuteCall` AOT; stringhe e grandi aggregati possono comunque
richiedere storage separato. La fusione per il **prefisso contiguo** di extra
Number (sezione 7) è generica; `SimpleCall` fonde lettura e scrittura anche per
il singolo extra numerico.

Il percorso diretto C++ (Tier 1) richiede target 64-bit little-endian (`AArch64`, `x86-64
System V` oppure `Win64`), ABI default, massimo quattro argomenti e una delle
firme scalari esatte o forme aggregato/HFA comuni fino a 64 byte (`() -> S`,
`(scalar) -> S`, `(T, T) -> S`, `(S) -> S`, `(S) -> void | scalar`) selezionate
in `call_fixed.h` (che protegge internamente strutture ABI, `static_assert` e
invoker con `#if CTYPES_DIRECT_ABI_64`, esponendo lo stub `Select -> nullptr`
sui target 32-bit / ILP32). Non comprende puntatori o stringhe (eccetto il caso
unario `InvokeUnaryPointer`). Non basta che due tipi
occupino registri compatibili: deve esistere l'invoker per i tipi effettivi o
per la classe ABI dell'aggregato (`ClassifyAggregate` / `VisitAggregate`,
inclusi `SysvGD`, `SysvDG`, `SysvSse12`, `SysvGS12`, `SysvSG12` su SysV e
`<= 8 B` potenza di due vs indiretto `> 8 B` su Win64). Le combinazioni
ammesse dipendono dall'architettura: su `x86-64` System V le firme con argomenti
FP usano il prototipo variadico `R (*)(A..., ...)` per impostare `AL` (senza
promuovere `float`), mentre su Win64 i multi-argomento scalari con FP usano
`R (*)(...)` con `ToWin64DualReg` per duplicare i bit in entrambi i banchi.

`SimpleCall`, invoker diretto C++ e scrittura diretta in `DirectCallFrame` hanno
ruoli complementari: il primo ottimizza il marshalling Node-API sul thread JS,
gli altri due eseguono la chiamata nativa (Tier 1 C++ o Tier 2 AOT).

[test_function_abi.js](./tests/node_specific/test_function_abi.js)
verifica sia la chiamata sincrona sia `callAsync` dopo l'esaurimento dei
registri: uno scalare stretto prima del puntatore e un aggregato con
allineamento a 16 byte. `Version.backend` espone `"aot"`; `Version.aotffi`
riporta la versione della libreria collegata, distinta dalla versione di `node-ctypes`.

Gli scope controllano che la libreria associata sia aperta e contano le chiamate
attive. Una chiamata rientrante usa stato separato quando lo scratch riutilizzabile
della chiamata esterna non deve essere sovrascritto.

Durante una chiamata sincrona sul thread JS, un callback può rientrare in
JavaScript e staccare il backing store trasferibile di una vista o di un
ArrayBuffer passato come argomento, mentre C ne conserva l'indirizzo.
Trattenere l'oggetto non impedisce il distacco: il controllo successivo a C
è diagnostico, non protegge l'accesso nativo in corso. Ogni environment ha un contatore
`callback_epoch` in `CTypesAddon`, incrementato da `DispatchCallback` e da
`InvokeThreadSafeCallback` prima di eseguire JavaScript. `SimpleCall` e
`CallArguments` lo leggono prima e dopo l'invocazione nativa e, solo se e
cambiato, controllano i propri argomenti: un argomento staccato, o una vista
rimasta fuori dai limiti di un `ArrayBuffer` ridimensionabile ridotto, fa lanciare
`argument N: memory was detached (transfer() or a transfer list) or shrunk out of bounds ...`
al posto del risultato. Entrambi i casi riportano lunghezza zero: solo allora
`IsDetachedView` esegue il controllo completo (`IsUnusableEmptyMemory`, con
`%TypedArray%.prototype.at` e il getter `DataView.prototype.byteLength` presi
all'avvio), come `isUnusableMemory` in JavaScript. `SimpleCall`
controlla soltanto gli argomenti che ha marcato come memoria JavaScript durante
il marshalling (una maschera di bit per posizione: viste, oggetti e struct), e
solo se la maschera non è vuota. Ogni chiamata conserva localmente l'epoch
precedente all'invocazione e lo confronta con quello successivo. Una chiamata
esterna può quindi ricontrollare i propri argomenti dopo una chiamata annidata:
questo specifico errore richiede il distacco di un suo argomento. Il controllo copre gli
argomenti passati come viste o ArrayBuffer, non gli indirizzi memorizzati in
struct o ottenuti con `addressof()`.

`SimpleCall` e `CallArguments` aprono anche, per la durata dell'invocazione,
`CTypesAddon::ScopelessCallbacks`: fino a 2048 callback JavaScript eseguiti sul
thread JavaScript durante la chiamata usano lo scope degli handle della
chiamata esterna invece di aprirne uno ciascuno (sezione 13).

Fonti: [function.cc](./src/call/function.cc), [fast_dispatch.cc](./src/call/fast/fast_dispatch.cc), [fast_scalars.cc](./src/call/fast/fast_scalars.cc), [fast_pointers.cc](./src/call/fast/fast_pointers.cc), [entry_prologue.h](./src/call/fast/entry_prologue.h), [scalar_raw.h](./src/marshal/scalar_raw.h), [call_fixed.h](./src/abi/call_fixed.h),
[frame.h](./deps/aotffi/include/aotffi/frame.h), [call.h](./deps/aotffi/include/aotffi/call.h), [classify.cc](./deps/aotffi/src/classify.cc),
[signature.h](./src/call/signature.h), [signature.cc](./src/call/signature.cc),
[callback.cc](./src/callback/callback.cc), [addon.h](./src/runtime/addon.h).

## 7. Argomenti senza firma completa e variadici

```mermaid
flowchart TD
    INPUT["Uno o più argomenti extra: tutti se il prefisso è assente o vuoto"]
    PRIMITIVE{"Valore primitivo, incluso null?"}
    BYPASS["JavaScript: conserva direttamente il valore"]
    CONVERT["JavaScript: riconosce CData o risolve gli adattamenti"]
    SCALAR{"Scalare registrato con kind non nullo e non-pointer?"}
    SNAPSHOT["Snapshot del valore dai byte, conservando il kind"]
    OTHER["Mantiene il percorso degli altri valori e scalari pointer-valued"]
    TYPES["Addon: deduce i tipi extra da primitivi, snapshot o altri valori"]
    PROMOTE["Durante l'inferenza applica le promozioni dei tipi riconosciuti"]
    MODE{"Percorso già selezionato dal chiamante"}
    SIGNATURE{"Firma concreta nella cache sync del binding (16 slot)?"}
    SLOT["Sceglie slot non in uso oppure storage locale alla chiamata"]
    OWNED["Destinazione async: CallSignature privata della chiamata"]
    FFI_TYPES["ClassifyCall costruisce CallSignature (incluso DirectFramePlan se eleggibile)"]
    FIXED{"Prefisso dichiarato non vuoto su POSIX (kVariadicExtras)?"}
    CIFVAR["POSIX: ClassifyCall variadico con named_args = prefisso"]
    CIF["Prefisso vuoto o assente, o Windows come CPython: ClassifyCall ordinario con tutti gli argomenti"]
    CALL["Dopo preparazione e marshalling: TryExtraFrameCall / SimpleCall usano DirectCallFrame se attivo, altrimenti ExecuteCall AOT"]
    INPUT -->|"Se passa dal wrapper"| PRIMITIVE
    INPUT -->|"Se accettato direttamente dal nativo"| TYPES
    PRIMITIVE -->|"Si"| BYPASS --> TYPES
    PRIMITIVE -->|"No"| CONVERT --> SCALAR
    SCALAR -->|"Si"| SNAPSHOT --> TYPES
    SCALAR -->|"No"| OTHER --> TYPES
    TYPES --> PROMOTE --> MODE
    MODE -->|"Sync"| SIGNATURE
    SIGNATURE -->|"Si"| READY{"PrepareExtraFFI: CallSignature già pronta?"}
    READY -->|"Si"| CALL
    READY -->|"No, anche dopo un errore precedente"| FFI_TYPES
    SIGNATURE -->|"No"| SLOT --> FFI_TYPES
    MODE -->|"Async"| OWNED --> REUSE{"Fino a 16 argomenti totali e firma inattiva con gli stessi tipi ABI?"}
    REUSE -->|"Si"| CALL
    REUSE -->|"No"| FFI_TYPES
    FFI_TYPES --> FIXED
    FIXED -->|"Si"| CIFVAR --> CALL
    FIXED -->|"No"| CIF --> CALL
    CIFVAR -->|"Preparazione fallita"| ERR["Errore, nessuna invocazione"]
    CIF -->|"Preparazione fallita"| ERR
```

`coerceVariadic` converte gli argomenti extra in ordine, saltando i probe per
oggetti quando riceve un primitivo. Per uno scalare non-pointer riconosciuto,
`scalarArgumentSnapshot` crea un oggetto JavaScript
interno con il valore gia letto e un `constructor` che conserva il kind nativo.
Lo snapshot precede il convertitore dell'argomento successivo, non soltanto
l'ingresso nel codice C. L'addon usa l'inferenza gia esistente senza rileggere
il getter `.value` dell'istanza originale.

Gli scalari pointer-valued, come `c_void_p`, `c_char_p` e `c_wchar_p`, e i valori
non riconosciuti non vengono forzati nello snapshot numerico: restano soggetti
agli adattamenti, alla retention e alla coercizione pertinenti.

Una chiamata con extra richiede una `CallSignature` concreta preparata da `ClassifyCall`, ma può riusarla. Con prefisso assente o vuoto, `ClassifyCall` prepara
l'ABI ordinaria per i tipi dedotti; con
un prefisso dichiarato non vuoto, su POSIX `ClassifyCall(..., named_args, true)` distingue i
parametri nominati dal suffisso anonimo.
Su Darwin ARM64 (non Darwin x86-64) gli anonimi non usano i registri ancora
liberi ma slot da 8 byte sullo stack allineati a 8 byte.
Su Windows la scelta segue CPython 3.14 (`kVariadicExtras` falso in [call_platform.h](./src/abi/call_platform.h), usato da `PrepareExtraFFI` e `PrepareAsyncFFI`): anche con un prefisso dichiarato, gli argomenti extra vengono classificati come argomenti ordinari. Su Windows x64 non cambia nulla di osservabile, perché gli argomenti FP nei primi 4 slot sono duplicati sia nel registro XMM sia nel registro intero. Su Windows ARM64 gli extra seguono la
convenzione delle funzioni non variadiche: una funzione non variadica con
`argtypes` incompleti riceve float, double e aggregati floating point nei
registri FP, mentre una funzione davvero variadica non riceve correttamente
gli argomenti floating point anonimi, come in CPython.

Quando tutti gli argomenti (fissi + extra, fino a 32) sono scalari semplici e il ritorno è scalare, `ClassifyCall` abilita `CallSignature::direct` (`DirectFramePlan`) su tutte le ABI supportate (Win64, System V x86-64 e Linux/Apple/Windows ARM64); `TryExtraFrameCall` e `SimpleCall` lo usano per scrivere direttamente in `DirectCallFrame` senza passare per `PopulateCallFrame`, mentre il percorso generico e quello async usano `ExecuteCall` sulla stessa `CallSignature`. Inoltre, per i binding sincroni variadici (`_variadic`) o senza `argtypes` (`argtypes === null`) con ritorno scalare/puntatore, senza cattura errori né modalità mirror, `buildExtraPicWrapper` in [extra-pic.js](./lib/call/plan/extra-pic.js) compila fino a 4 varianti polimorfiche `(arità, tipi extra)` in un wrapper V8 monomorfico su `SharedArrayBuffer` (`compileExtraPic` / `NumericCodecInvokeExtraPic<R>`): estrae in JS sia i primitivi sia le istanze `SimpleCData` built-in (`scalarPicUnboxers` / `SimpleCData.tryReadUnexposed`), scrive gli slot direttamente nell'arena condivisa e invoca C++ con un solo Smi `variant_idx` (caricando gli slot a 64 bit tramite coppie di word a 32 bit `wordPairMask` nella catena threaded pre-compilata `ExtraPicVariant` per evitare stall STLF dopo lo splitting a 32 bit di TurboFan), ricadendo in modo trasparente sul percorso generale su miss o oltre 4 forme distinte.

Nel percorso sincrono, `AcquireExtraCall` riusa una cache allocata **pigramente**
(`std::unique_ptr<std::array<ExtraCallCache, 16>>`, risparmiando ~6 KB per ogni
`FFIFunction` non variadica) limitata a 16 firme concrete per binding (chiave:
arità e sequenza dei tipi extra). Ogni `ExtraCallCache` conserva fino a 32 tipi
extra inline (`std::array<CType, 32>` e `extra_count`), ricorrendo a
`extra_types_overflow` solo oltre 32 extra; `FFIFunction` ricorda inoltre
l'ultimo slot usato (`last_extra_cache_`), verificato per primo con `memcmp`
prima di scorrere i 16 slot. In `SimpleCall` e in `ExtraPointerCall` (`_callExtra`),
`TryExtraFrameCall` separa i loop degli argomenti fissi ed extra aggiungendo
un percorso rapido per gli argomenti fissi `CTYPES_INT32` (`TryExactInt`) e un
ciclo rapido per soli `int32_t` extra quando `typed.code == 0 && !mru->needs_typed_extras`
(flag impostato in `PrepareExtraFFI` solo se compaiono tipi extra diversi da `CTYPES_INT32`),
usando un percorso MRU speculativo diretto nel `DirectCallFrame` di `last_extra_cache_` senza
passare dagli `slots[]` intermedi; `PrepareExtraFFI` viene chiamato solo quando
la firma dello slot non è ancora preparata (quindi può ancora ritentare dopo un errore precedente).
Uno slot in uso si può condividere su hit, non sostituire: su miss si sceglie
un altro slot a rotazione o, se tutti occupati, storage locale. L'async non
prende in prestito queste entry. Sul thread JavaScript, il binding conserva al
massimo una `AotAsyncSignature` inattiva per chiamate con non più di 16 argomenti totali. `PrepareAsyncFFI`
la trasferisce alla chiamata: a parità di arità e tipi ABI del suffisso è già pronta;
se i tipi cambiano, riesegue `ClassifyCall`. Se lo slot non è disponibile o la firma è
più lunga, la chiamata alloca la propria. La `AotAsyncSignature` resta privata
fino alla distruzione della `PreparedCall`, anche durante `errcheck` o una chiamata
rientrante. Nessun worker consulta lo slot.

**Semantica CPython 3.14 degli argomenti extra / senza `argtypes`:**

- **Numeri**: un intero (Number o BigInt) che rientra nel range di C `long` o
  `unsigned long` viene passato come C `int` (`CTYPES_INT32`); interi più larghi
  sollevano `ArgumentError` `OverflowError: int too long to convert`, mentre
  frazionari, `NaN` e `Infinity` sollevano `ArgumentError`
  `TypeError: Don't know how to convert parameter N`. Per `double` o interi a
  64 bit passare istanze esplicite (`new c_double(...)`, `new c_int64(...)`).
- **Stringhe JS**: una stringa JS oltre `argtypes` passa come stringa wide
  NUL-terminated (`wchar_t *`, `CTYPES_WSTRING`), come `str` in CPython; per un
  `char *` passare un `Buffer` NUL-terminated, un `c_char_p` o `create_string_buffer()`.
- **Strutture e union**: una `Structure` / `Union` oltre `argtypes` passa **per valore**
  con il suo layout esatto (`StructExtras`, sia sync sia async); gli array continuano
  a passare come puntatori. I layout di ogni insieme distinto sono registrati una volta
  per funzione (`_registerStructExtras`, fino a 8 insiemi; oltre, `_setStructExtras` a
  ogni chiamata): una chiamata passa solo l'indice con `_setTypedExtras(code, argc, set)`
  e prende la via rapida `SimpleCall`, con il piano AOT in cache.
- **Percorso rapido per istanze `SimpleCData` extra**: `scalarInstanceInfo()`
  conserva in cache `primaryScalarAccessor` al primo `registerScalarAccessor`
  evitando di scorrere `scalarAccessors` nel caso comune; le istanze `SimpleCData`
  built-in con `#buffer` posseduto e non ancora esposto (`!#bufferExposed`) agganciano
  `ScalarFastBox.fixed_data` per l'unboxing nativo a 1 chiamata `napi_unwrap`,
  passando automaticamente a `view_ref` tramite `rebindScalarFastBox` alla prima
  lettura di `_buffer` o a `resize()`; il wrapper JS e
  `FastEntry` (`convertEntryExtras()` + `ConvertEntryExtras` con snapshot sullo
  stack per singola chiamata dal buffer condiviso `entry_extras_scratch`, oppure
  `_setTypedExtras`) memorizzano `info.entryRead` per tipo in `scalarTypeInfo`,
  preservano la larghezza degli scalari tipizzati senza `argtypes` (inclusi
  `c_float`, `callAsync()` e `callOn()`) e impediscono a getter rientranti di
  sovrascrivere argomenti già convertiti.

Questo meccanismo non sostituisce una firma esplicita corretta, soprattutto per
chiamate variadiche e aggregati.

Fonti: [variadic.js](./lib/call/arguments/variadic.js), `coerceVariadic`;
[scalar-protocol.js](./lib/cdata/scalars/scalar-protocol.js), `scalarArgumentSnapshot`;
[function_marshal.cc](./src/call/function_marshal.cc), [fast_dispatch.cc](./src/call/fast/fast_dispatch.cc) e [fast_pointers.cc](./src/call/fast/fast_pointers.cc) (`InferVariadic`, `TryExtraFrameCall`, `ConvertEntryExtras`);
[function.cc](./src/call/function.cc) (`AcquireExtraCall`) e [function_async.cc](./src/call/function_async.cc) (`CallAsyncArguments`);
[signature.cc](./src/call/signature.cc), `PrepareExtraFFI` e `PrepareAsyncFFI`;
[classify.cc](./deps/aotffi/src/classify.cc), `ClassifyCall` e `DirectFramePlan`;
[call_platform.h](./src/abi/call_platform.h), `kVariadicExtras`;
[call_types.h](./src/call/call_types.h) e [function.h](./src/call/function.h) per i limiti e lo storage.

## 8. Chiamata asincrona

```mermaid
sequenceDiagram
    participant JS as Thread JavaScript
    participant N as Addon sul thread JavaScript
    participant W as CallWorker sul pool libuv
    participant C as Libreria C
    JS->>N: Argomenti convertiti a callAsync, _callAsyncResult o _callAsyncWithErrcheck
    N->>N: Valida arita e deduce eventuali tipi extra
    alt Nessun extra e invoker fisso disponibile
        N->>N: Riusa l'invoker direct senza preparare CallSignature AOT
    else Argomenti extra
        N->>N: Acquisisce AotAsyncSignature privata e la prepara se non corrisponde
    else Firma non coperta
        N->>N: Riusa la CallSignature fissa del binding
    end
    N->>N: Prepara storage e riferimenti persistenti agli oggetti, senza impedire il distacco
    N->>N: Crea la PreparedCall e corregge puntatori dopo i move
    Note over N: Trattiene FFIFunction e, indirettamente, la Library associata, su cui conta la chiamata attiva
    N->>W: callAsync accoda il CallWorker con la PreparedCall
    N-->>JS: Promise
    alt Invoker fisso direct acquisito
        W->>C: Entry direct con slot e risultato privati
    else Backend AOT
        W->>C: ExecuteCall -> aotffi_call con CallSignature fissa o posseduta dal worker
    end
    C-->>W: Risultato nativo
    W->>W: Su ritorno normale cattura gli errori di thread richiesti, altrimenti registra il fallimento
    W-->>N: Completamento sul thread JavaScript
    alt OnOK
        N->>N: Complete verifica stato e distacco, converte il risultato e applica l'handler (anche la conversione JS del restype) prima del rilascio delle copie
        N-->>JS: Resolve o reject
    else OnError
        N-->>JS: Reject senza Complete, conversione o handler
    end
    Note over N: La distruzione del worker rilascia PreparedCall e riferimenti nativi
    Note over JS: Solo sul percorso con owner il finally JS li rimuove dal Set
```

La `PreparedCall` possiede storage e valori degli argomenti, stringhe, riferimenti
persistenti, buffer del risultato, deferred ed eventuale errcheck con i suoi argomenti.
Su `callAsync()`, `CallWorker` incorpora la `PreparedCall` direttamente per valore
(una sola allocazione heap via `PrepareAsyncCall<Target>`) e salta la misura temporale
`steady_clock` in `Run(false)` (usata solo su `Executor::callOn`).
Il piano fisso può essere preso in prestito; gli owner JS e i dati puntati non sono
necessariamente privati. `Run()` esegue C senza V8 e cattura gli errori di thread
richiesti al ritorno normale. `Complete()` controlla il fallimento, pubblica gli
errori catturati, controlla il distacco e, sul successo, converte il risultato e
applica l'eventuale handler sul thread JS. `CallWorker::Execute()` chiama `Run(false)`
e segnala il fallimento con `SetError`; solo `OnOK()` chiama `Complete(Env(), false)`,
mentre `OnError()` rigetta direttamente. L'Executor riusa `Run(true)` e `Complete(env, true)`.
La chiamata è preparata e distrutta sempre sul thread JS (anche all'abbandono di un
Executor, dopo il `join()` del thread nativo, sezione 8.1).

Il risultato è scritto in `inline_return_storage_` (64 byte allineati a 16) oppure,
per un aggregato più grande o allineato oltre 16, in un'area di `return_buffer_`
allineata con `AlignedReturnArea` e azzerata, come nel percorso sincrono (sezione 6).

`Execute()` non accede a V8: conversioni JavaScript e hook vengono eseguiti sul
thread JavaScript dell'ambiente Node che ha creato la chiamata.
Senza extra, il worker acquisisce sul thread JavaScript l'invoker direct già
selezionato dal binding oppure la `CallSignature` fissa AOT. Con extra, possiede invece
la `NativeAsyncSignature` della propria firma concreta e non usa l'invoker fisso.
`Execute()` chiama direct se disponibile, altrimenti `ExecuteCall` (`aotffi_call`):
non consulta la cache sincrona e non cambia il backend.
Le `CallSignature` necessarie sono preparate prima di `Queue`, mai nel worker.
La preparazione lazy variadica non cambia l'invoker gia selezionato,
neanche durante un callback rientrante.

Il riferimento nativo alla FFIFunction tiene vivi metadati e Library fino
alla distruzione del worker. Ogni worker usa storage proprio per argomenti
e risultato; i piani per gli argomenti extra non dipendono dall'espulsione di entry dalla cache sync.

Le stringhe temporanee vengono conservate in storage del worker. I Buffer
passati come memoria vengono trattenuti, non necessariamente clonati:
mantenerli vivi non impedisce all'applicazione di modificarli mentre C li usa
(in `PrepareAsyncCall`, per una vista valida `napi_fast::TryViewData` di una
`CTYPES_STRUCT` con `!StructInfo::HasAddressFields()` — cioè certificata
priva di campi puntatore, stringa, 64-bit/long, bitfield o `byteRun` ambigui
tramite `hasAddressFields` da [native-aggregate.js](./lib/call/native-aggregate.js)
— viene omessa la retention di un riferimento `Napi::Persistent` in `copied_refs`,
poiché i byte vengono già copiati in locale).
Un riferimento persistente non rende il backing store non trasferibile. In `OnOK`,
`Complete` controlla le viste e gli ArrayBuffer trattenuti dalla chiamata: se ne
rileva uno staccato, o una vista fuori dai limiti del suo `ArrayBuffer`
ridimensionabile ridotto, rigetta con `buffer argument: memory was detached ...` invece
di convertire il risultato. È un controllo dopo C, non una protezione durante il
trasferimento. Più chiamate che condividono un oggetto possono rilevare lo stesso distacco.
Gli argomenti e la libreria devono essere usati senza conflitti concorrenti.

`callAsync()` e `callOn()` **non lanciano mai in modo sincrono**: errori di conversione
degli argomenti (compresi gli errori `from_param`), arità, `paramflags`, libreria chiusa
e callback rilasciati rigettano sempre la Promise restituita. Anche un `Napi::Error`
durante la conversione o l'hook in `Complete` rigetta la Promise.
In [invocation.js](./lib/call/invocation.js), quando la funzione richiede una conversione
o controllo del risultato (`convertResult !== undefined`), per i converter
di `struct()`/`union()` e di classi `Structure`/`Union` marcati `cacheAsyncHandler` (senza `errcheck` né owner)
`buildResultAsyncMethod` installa una volta l'handler via `_setAsyncResultHandler`
(trattenuto debolmente con `Napi::Weak` in C++ e mantenuto vivo in JS dalla
`WeakMap` `asyncResultHandlers` legata a `ffiFunc`) e invoca `_callAsyncResult(...)`:
`PreparedCall::Complete` passa una parola JS immutabile ai reader compilati
per layout di 4 o 8 byte (solo per `struct()`/`union()`), altrimenti un `Buffer::Copy` indipendente. Invoca
`async_result_handler_` senza un `Napi::Persistent` per chiamata e senza
prendere in prestito il buffer del binding.
Con `errcheck` oppure owner attivi, `finishAsync`
(`convertResult(result, true)`) resta passato come gestore nativo a
`_callAsyncWithErrcheck` / `_callOnWithErrcheck` (con `Buffer::Copy`
indipendente) invece che a `.then`:
`PreparedCall::Complete` lo esegue prima che la chiamata rilasci le copie degli
argomenti, così un risultato che punta in una stringa argomento (`strchr`) e un
`_check_retval_` leggono memoria ancora viva. Senza adattatori `from_param` e
con al più due argomenti dichiarati, `buildResultAsyncMethod` specializza il
metodo per arità 0, 1 e 2: con arità esatta e senza owner chiama direttamente
`ffiFunc._callAsyncResult(...)` o `ffiFunc._callAsyncWithErrcheck(finishAsync, ...)`
senza allocare array rest né una closure per invocazione; nel caso unario
asincrono di `specializeCall`, i plain object `struct()` riusano inoltre
`makeSyncPlainResolver`; con owner passa da `callWithArgumentOwners`, che
inoltra lo stesso gestore.
`callAsync()` non trasforma in asincrono il protocollo interno della libreria C,
non introduce un worker JavaScript dedicato e non garantisce cancellazione.
Ogni invio ordinario accettato crea e accoda un `CallWorker` tramite l'API async-work
di Node e riceve un completamento. I lavori possono aspettare, procedere in parallelo
o riusare un thread del pool; non c'è garanzia sull'ordine dei completamenti.
Alcune operazioni Node di `fs`, `dns` e `crypto` usano lo stesso pool. `callAsync`
continua a usare il pool; l'Executor (sezione 8.1) usa un thread proprio, lo sveglia
se è parcheggiato e può consegnare insieme più completamenti.

Fonte: [function_async.cc](./src/call/function_async.cc), `PrepareAsyncCall`,
`CallAsyncArguments`, `PreparedCall` e `CallWorker`;
[convert.js](./lib/call/arguments/convert.js) per gli adattamenti e la raccolta degli owner;
[invocation.js](./lib/call/invocation.js) per il loro mantenimento e il `finally`.

### 8.1. Executor e callOn

```mermaid
sequenceDiagram
    participant JS as Thread JavaScript
    participant N as Addon sul thread JavaScript
    participant E as Thread dell'Executor
    participant C as Libreria C
    JS->>JS: funzione.callOn(executor oppure { executor, signal }, argomenti)
    break Target non valido o signal gia annullato
        JS-->>JS: Promise rigettata, nessuna chiamata
    end
    JS->>JS: call = { executor, signal, job: 0 }, oggetto di questa invocazione
    JS->>JS: _callOn(call, args) adatta gli argomenti e trattiene gli owner se necessari
    JS->>N: FFIFunction.callOn o _callOnWithErrcheck con call e argomenti convertiti
    N->>N: CallAsyncArguments legge Executor e prepara storage, riferimenti e PreparedCall
    break Signal annullato durante la preparazione
        N-->>JS: Promise rigettata con signal.reason, nessun job
    end
    break Executor chiuso o abbandonato al Submit
        N-->>JS: Promise rigettata con "Executor is closed", job 0
    end
    N->>N: Avvio se necessario, assegna id, aggiorna last_job e pending, poi Hold
    N->>E: Accoda in FIFO e sveglia il thread se necessario
    alt Attesa ammessa e awaited_done osservato sotto lock
        E->>C: PreparedCall::Run
        C-->>E: Risultato
        E->>E: Inserisce il job tra i completati e segna awaited_done
        N->>N: Deliver in linea, poi scrive call.job
        N-->>JS: Promise dopo resolve/reject del deferred nativo
    else Nessuna attesa o awaited_done non osservato alla verifica
        N->>N: Scrive call.job
        N-->>JS: Promise del job
        alt Abort rimuove il job ancora in coda
            JS->>N: _cancel(id, signal.reason)
            N-->>JS: Rigetta senza eseguire C
        else Il thread ha preso il job
            Note over N,E: Il prelievo e Run possono precedere la scrittura di call.job e il ritorno a JS
            E->>C: PreparedCall::Run (una sola volta)
            C-->>E: Risultato
            E->>E: Inserisce il job tra i completati
            E-->>N: TSFN solo se serve una notifica nuova, altrimenti basta la consegna pendente
            N->>N: Deliver e Complete sul thread JavaScript
            N-->>JS: Risolve o rigetta la Promise
        end
    end
    N->>N: Con pending a zero rilascia i propri riferimenti a TSFN e oggetto JS
```

[executor.js](./lib/call/executor.js) instrada `callOn`: conversioni,
owner degli adattamenti, paramflags, errcheck e conversione del risultato sono
quelli di `callAsync` (sezione 8). Ogni invocazione crea il proprio oggetto
`call` (`{ executor, signal, job }`) e lo passa fino al nativo: ogni callable
(funzioni di libreria, attributi lazy, `CFUNCTYPE` da indirizzo, wrapper
paramflags) ha `_callOn(call, args)`, che segue gli stessi percorsi di
`callAsync` e termina in `FFIFunction.callOn(call, ...)` o
`_callOnWithErrcheck(call, handler, ...)` invece di `callAsync`. Le conversioni
degli argomenti (`from_param`) e gli errcheck possono eseguire altre callOn,
anche della stessa funzione, o callAsync: ognuna ha il proprio oggetto, quindi
nessun target ambientale da consumare o sovrascrivere. Coda, contatori e libreria
possono essere condivisi. In precedenza `setCallTarget` poteva consegnare il target
alla chiamata annidata e lasciare la chiamata esterna sul pool libuv.

Il nativo controlla `signal.aborted` dopo la preparazione degli argomenti e
prima di accodare: un segnale annullato da un adattatore rigetta la Promise con
`signal.reason` senza eseguire la chiamata. Dopo `Submit` scrive l'id del job in
`call.job`: l'abort annulla quel job e nessun altro.
Dopo il ritorno di `_callOn`, se il target è un oggetto di opzioni distinto
dall'executor e contiene `_job`, riceve l'id (anche zero). Un rigetto in fase
di validazione o per segnale già annullato non scrive la proprietà.

```mermaid
stateDiagram-v2
    [*] --> Inattivo: new Executor
    Inattivo --> Attivo: primo Submit accettato con avvio riuscito di TSFN e thread
    Attivo --> Attivo: accetta ed esegue job o resta avviato senza lavoro
    Attivo --> Chiusura: close() con chiamate in sospeso
    Attivo --> Fermo: close() senza chiamate in sospeso
    Chiusura --> Fermo: pending a zero per consegna o rimozione dell'ultimo job in attesa
    Inattivo --> Fermo: close()
    Inattivo --> Raccolto: eventuale GC se irraggiungibile
    Attivo --> Raccolto: eventuale GC se irraggiungibile e senza job pendenti
    Attivo --> Abbandonato: cleanup dell'environment
    Chiusura --> Abbandonato: cleanup durante il drenaggio
    Fermo --> Fermo: nuovi invii rigettati, close restituisce la stessa Promise
    Raccolto --> [*]: distruttore, stop e join se avviato e inattivo
    Abbandonato --> [*]: fine environment, NotifyEnvClosing + join sempre + distruzione job su JS
```

Il thread di ciascun Executor preleva ed esegue i job in FIFO; i completamenti
nativi ordinari sono consegnati in ordine di esecuzione. Non è l'ordine garantito
delle Promise pubbliche: rigetti per abort o chiusura possono precedere job
anteriori, e un thenable può ritardare il risultato. La TSFN ha coda illimitata;
la notifica non bloccante non attende conferma da JS, ma la funzione C può essa
stessa bloccarsi su un callback. La consegna preleva tutti i completati disponibili
e azzera `notify_pending` sotto lo stesso lock. Il thread non invia una nuova
notifica ordinaria se ne esiste già una pendente: il numero di consegne dipende
da quando viene svuotata la coda.

**Attesa attiva** (opzione `spin`, in microsecondi, predefinita 50, 0 la
disattiva su entrambi i lati). Le due attese usano segnali diversi: il thread
dell'Executor osserva gli invii, quello JavaScript osserva i completamenti.

- quando non deve fermarsi e la coda è vuota, anche all'avvio, il thread nativo
  controlla il contatore atomico degli invii per `min(spin, 50 µs)` (`kMaxIdleSpin`),
  poi attende sulla condition variable se manca ancora lavoro. `Submit` notifica
  se trova il thread parcheggiato (`parked`). I cicli non chiamano esplicitamente
  `yield`; ciò non esclude la prelazione da parte dello scheduler;
- l'attesa JS termina anche se **un qualsiasi** thread nativo risulta in attesa di
  JS (`native_threads_awaiting_js`, aggiornato da `AwaitingJsThread` durante l'invio
  e l'attesa della risposta a un callback thread-safe). Non deve trattarsi del job
  atteso o dello stesso environment: restituire il controllo a JS permette al
  callback di progredire;
- `Submit` può osservare il contatore dei completati entro il budget della funzione
  solo con budget non nullo, fuori da `Deliver`, superati i controlli di backoff
  e fetta e senza job **in attesa** davanti. Può esserci un predecessore già in
  esecuzione: il suo completamento può terminare il polling. Il limite vale per il
  polling, non per l'intero `Submit` o `Deliver`. Il job è marcato `awaited` sotto
  lock; al completamento il thread lo mette tra i completati e, se ancora atteso,
  imposta `awaited_done` senza notificarlo. Se JS osserva quel flag sotto lock,
  consegna in linea tutti i completati in ordine; altrimenti rimuove il marchio
  sotto lock e resta il percorso di notifica ordinario. Decide lo stato sotto lock,
  non il confronto tra l'istante del completamento e la scadenza.
- **Budget per funzione** (`InlineBudget`): `PreparedCall::Run` misura con
  `steady_clock` la propria durata (scambio degli errori di thread, dispatch e
  gestione degli errori inclusi), esclusa la latenza in coda. Ogni normale consegna,
  anche via TSFN, aggiorna `FunctionTiming` per indirizzo e per executor. Il primo
  campione inizializza la stima; i campioni sono limitati a quattro volte lo
  `spinLimit` effettivo. Il peso è 1/2 per la variazione verso il basso, 1/8 verso
  l'alto. Per un indirizzo mai visto il budget è `spin`; altrimenti si calcola
  `wanted = expected * 3 / 2 + 10 µs`. Oltre il limite effettivo il budget è zero,
  altrimenti `max(spin, wanted)`. Il limite effettivo è il massimo tra `spin` e
  `spinLimit` configurato (500 µs di default). La storia di una funzione non modifica
  quella delle altre, ma coda e fetta restano condivise. A 4096 voci l'inserimento
  di un nuovo indirizzo svuota la tabella, non espelle soltanto la voce meno recente.
- **Backoff per funzione**: se esiste una voce per l'indirizzo, tentativi eleggibili
  consecutivi senza consegna in linea fanno saltare le successive 1, 3, 7, ... fino
  a 1023 attese (`FunctionTiming::misses`/`skip`); un successo azzera il conteggio.
  Un miss non implica necessariamente un timeout. La consegna in linea dipende dalla schedulazione.

Quando `Deliver` consegna in linea, l'eventuale handler nativo di risultato gira
e il deferred nativo riceve resolve/reject prima del ritorno di `callOn`. Con un
thenable o una catena JS `then`/`finally` la Promise pubblica può essere ancora
pendente; i passaggi solo JS possono seguire. `await` riprende in un microtask.
Gli errori ordinari dell'hook rigettano la Promise. Il primo `Napi::Error` inatteso
restituito da `Deliver` può essere conservato e segnalato tramite un marker come
eccezione JS pendente in una consegna TSFN successiva, se non prevale un nuovo errore.

**Equità verso l'event loop.** Una catena non limitata di chiamate concluse in
linea potrebbe proseguire di microtask in microtask senza restituire il controllo
al loop. L'Executor limita **l'ammissione** di nuove attese: verifica se è trascorso
1 ms di tempo reale dal primo controllo della fetta. Non è un tetto alla durata
dei completamenti o alla somma dei tempi degli hook: un'attesa già ammessa e il
relativo handler possono oltrepassarlo. Al primo controllo invia un marker TSFN se
non è pendente, anche prima dell'ultimo controllo sulla coda. La sua consegna
incrementa il contatore e permette di riaprire la fetta al controllo successivo.
Questi intervalli sono definiti dai marker, non misurano i giri libuv. Esaurita
la fetta si sospendono nuove attese in linea, senza garantire quando gireranno
timer o I/O né quanti job resteranno in coda.

Con chiamate in sospeso l'Executor tiene la TSFN referenziata, quindi il
processo resta vivo, e mantiene un riferimento al proprio oggetto JS. Senza
chiamate rilascia entrambi: un Executor inattivo non trattiene il processo e,
se non più referenziato, può essere raccolto; il distruttore ferma il thread
inattivo, attende la sua uscita e rilascia la TSFN.

`close()` imposta lo stato chiuso, quindi le nuove chiamate vengono rigettate,
e restituisce sempre la stessa Promise. Quando `pending` arriva a zero per consegna
o cancellazione, ferma e attende il thread avviato e risolve; con zero pendenti
la chiusura è immediata. Non attende catene JS derivate. Un Executor chiuso non riparte.

L'annullamento rimuove dalla coda soltanto un job non ancora iniziato: la sua
Promise viene rigettata con `signal.reason` e la `PreparedCall` distrutta senza
eseguire la chiamata. Un job già prelevato non è cancellabile dal segnale, ma può
ancora fallire. Il listener registrato è monouso e viene rimosso nel `finally`.

Il cleanup hook dell'environment (`Env::AddCleanupHook`) è registrato dopo la TSFN,
contando sull'ordine inverso di cleanup di Node. `Executor::Abandon()` segna
l'executor come abbandonato, svuota sotto lock la coda `waiting` (le chiamate in
coda vengono scartate senza essere eseguite), sveglia il thread, notifica tutti
i listener dell'environment con `addon_->NotifyEnvClosing()` (così i
`ThreadSafeCallback` pendenti o invocati durante lo shutdown restituiscono subito
zero senza bloccare il thread nativo), poi **attende sempre il thread con `join()`**
(mai `detach`) prima di rilasciare la TSFN e distruggere sul thread JS tutte le
`PreparedCall` completate (compresa quella che era in esecuzione). In questo modo
l'isolate non può mai liberare Buffer JS, slot callback o stato AOT sotto
una chiamata nativa ancora in esecuzione (una chiamata C che non ritorna mai
blocca quindi `worker.terminate()`). `NODE_API_SWALLOW_UNTHROWABLE_EXCEPTIONS`
riguarda specifici stati di shutdown in cui un'eccezione non può essere sollevata.

Come per `callAsync`, la `PreparedCall` conta come attiva sulla Library associata
fino alla propria distruzione, non solo fino al ritorno da C o alla richiesta di
abort. Finché il conteggio è non nullo, `close()` della libreria è rifiutato. Se C
chiama direttamente un callback sul thread dell'Executor, è il **trampolino nativo**
a girare lì: per eseguire JS occorre un callback thread-safe, consegnato al thread
JS di creazione. La libreria C può anche invocare il callback da un altro thread.

Fonti: [executor.cc](./src/call/executor.cc) e [executor.h](./src/call/executor.h);
[function.cc](./src/call/function.cc), `CallAsyncArguments`;
[addon.cc](./src/runtime/addon.cc) registra ed esporta `Executor`;
[executor.js](./lib/call/executor.js) per il routing verso `CallAsyncArguments` e `Executor::Submit`.

## 9. Risultati, errcheck ed errori di sistema

```mermaid
flowchart TD
    CALL["Invocazione della funzione C"]
    ERRNO["Cattura subito errno o GetLastError se richiesto"]
    NATIVE["Converte il valore C nella rappresentazione nativa JavaScript"]
    RESTYPE["Applica la rappresentazione restype del wrapper"]
    CHECK["Esegue il controllo HRESULT o _check_retval_ quando previsto"]
    HOOK{"errcheck acquisito per questa chiamata?"}
    CUSTOM["errcheck: risultato convertito, callable pubblico, vettore pre-adattamento"]
    OUT["Applica il protocollo di estrazione degli out"]
    RETURN["Restituisce il risultato"]
    ERROR["Eccezione sincrona o Promise rigettata"]
    CALL --> ERRNO --> GATE["Controlla gli argomenti tracciati, se previsto; su worker al completamento"] --> NATIVE --> RESTYPE --> CHECK --> HOOK
    CALL -->|"Fallimento del worker"| ERROR
    GATE -->|"Distacco rilevato"| ERROR
    NATIVE -->|"Errore di conversione"| ERROR
    RESTYPE -->|"Eccezione"| ERROR
    CHECK -->|"Controllo fallito"| ERROR
    HOOK -->|"Sì"| CUSTOM
    CUSTOM -->|"Risultato sostitutivo o binding ordinario"| RETURN
    CUSTOM -->|"paramflags: restituisce lo stesso vettore"| OUT --> RETURN
    CUSTOM -->|"Eccezione"| ERROR
    HOOK -->|"No, binding ordinario"| RETURN
    HOOK -->|"No, paramflags"| OUT
```

Il diagramma descrive i wrapper pubblici `CDLL` e `CFUNCTYPE`; l'API
`FFIFunction` nativa ha la propria rappresentazione dei risultati. Il diagramma
parte dalla chiamata C: la preparazione può lanciare anche prima che esista una Promise.

- Un restype `POINTER(T)` produce un puntatore tipizzato, oppure `null` per NULL.
  Un restype funzione produce un callable, oppure `null`. Un restype callable JS
  puro o una classe JS (costruita con `new`, incluse classi built-in, bound e
  `Proxy`) riceve il valore `c_int` grezzo sia su sync sia su async e prototipi.
- Per un restype classe `Structure`/`Union`, il risultato sincrono viene
  copiato dal buffer riutilizzabile; quello asincrono dispone già di un buffer
  indipendente via `_callAsyncWithErrcheck` (`Buffer::Copy`). In entrambi i casi
  la vista conserva il prototipo dichiarato senza eseguire il costruttore. Per
  `struct()`/`union()`, i byte sincroni vengono stabilizzati prima di leggere
  `toObject`. Il reader compilato conserva valori e bit grezzi (padding incluso)
  in variabili locali: materializza un Buffer indipendente solo per un override.
  Il percorso non compilato copia i byte prima di accedere alla definizione.
  In asincrono il risultato è già indipendente (parola immutabile o `Buffer::Copy`).
- Il controllo del restype precede `errcheck`: un errore HRESULT non viene
  ignorato soltanto perche esiste un hook applicativo. Su `OleDLL`, il controllo
  `HRESULT` si applica a qualsiasi `restype` ctypes (non ai callable JS puri) e
  solleva un errore con forma `OSError` di CPython (messaggio
  `[WinError <signed>] <testo di sistema>`, `winerror`/`hresult` firmato, `errno`,
  `strerror`, `filename: null`, `function`).
- `errcheck` è quello acquisito per la chiamata, non quello presente al
  completamento. Nel percorso sync senza adattatori né stringhe (0–3 argomenti),
  `createCheckedInvoker` può usare l'ingresso `direct` di `_makeCheckedCall()`
  senza eseguire l'hook raw né il round-trip C++ → JS `ApplyErrcheck`.
  Durante `restype` callable, `_check_retval_` ed `errcheck` lo stato
  `ResultScope` condiviso per libreria impedisce `close()` ed è ripristinato
  anche in caso di rientro o eccezione. Negli altri casi il risultato viene
  nello scope nativo. Con `paramflags` l'hook riceve il vettore
  costruito per la firma C, inclusi default e out allocati, non la lista
  posizionale o nominata del chiamante. Restituire proprio quel vettore prosegue
  come in assenza di hook: senza out resta il risultato convertito, un out viene
  estratto, più out formano una lista. Un valore diverso sostituisce il risultato.
- Un codice numerico C non viene interpretato automaticamente come errore:
  occorre il controllo appropriato al contratto della funzione.

Con `use_errno` e `use_last_error`, il codice nativo scambia lo stato privato
con quello del thread durante la chiamata, cattura i valori immediatamente
dopo C e ripristina lo stato del thread. Su Windows l'addon collega dinamicamente
la Universal CRT (`ucrt.lib`), quindi `use_errno` cattura l'`errno` di `ucrtbase.dll`
e delle DLL `/MD` come in CPython. Nel percorso asincrono il valore privato iniziale
è acquisito prima del dispatch; lo scambio avviene sul worker e il completamento
pubblica i valori nello slot privato dell'environment prima di `errcheck`, salvo
fallimento del worker.

- `get_errno()` / `set_errno()` e `get_last_error()` / `set_last_error()`
  (nonché `lib.get_errno()` / `lib.get_last_error()`, che leggono lo stesso slot
  privato del thread quando la libreria è aperta con il flag) accedono allo slot
  privato ctypes; le librerie con `use_errno` / `use_last_error` mantengono
  comunque l'ingresso nativo `_makeEntry`.
- `GetLastError()` e `SetLastError()` sono Windows-only e leggono/scrivono
  direttamente `kernel32.GetLastError` / `SetLastError` di sistema (come
  `ctypes.GetLastError`). `WinError()` e `FormatError()` senza codice leggono
  il `GetLastError()` di sistema, usano `FORMAT_MESSAGE_ALLOCATE_BUFFER`,
  validano il codice nel range di C `long` e restituiscono `"<no description>"`
  per i codici sconosciuti.

Una firma errata o un indirizzo non valido possono causare un crash nativo.
Su Windows, nelle build MSVC (`_WIN32` e `_MSC_VER`: le prebuild pubblicate
`win32-x64` e `win32-arm64`, compilate da `cmake-js` con il generatore Visual
Studio), [foreign_fault.h](./src/runtime/foreign_fault.h) racchiude la sola chiamata
alla funzione esterna in `__try`/`__except` (`InvokeForeign`, usato dai
percorsi sincroni di [function.cc](./src/call/function.cc) e
[fast_dispatch.cc](./src/call/fast/fast_dispatch.cc) — oltre ai blocchi SEH inline con `RawFastCallGuard` in [fast_scalars.cc](./src/call/fast/fast_scalars.cc), [fast_pointers.cc](./src/call/fast/fast_pointers.cc) e [fast_funcptr.cc](./src/call/fast/fast_funcptr.cc) — e da `PreparedCall::Run` in
[function_async.cc](./src/call/function_async.cc), quindi anche da `callAsync()` e
`callOn()`), come `_ctypes/callproc.c` di CPython: un access violation o
un'altra eccezione strutturata diventa un `Error` JavaScript
(`exception: access violation reading 0x...`, `exception: <descrizione>` o
`[WinError N] <testo di sistema>`, costruito da `ForeignFaultError`) oppure il
rifiuto della promise; i breakpoint e le eccezioni C++ MSVC proseguono
la ricerca dell'handler e uno stack overflow ripristina la pagina di guardia
con `_resetstkoflw`. Su x64 e ARM64 `__try` è a tabelle, quindi il percorso
senza eccezioni non esegue istruzioni in più oltre alla chiamata non inline a
`GuardForeignCall`. Su POSIX e nelle build Windows non MSVC (MinGW/GCC)
`kGuardsForeignCalls` è falso e la chiamata non è protetta, come in CPython su
POSIX. Anche le copie e le letture di `string_at`, `wstring_at`, `memmove` e
`memset` (chiamate FFI in CPython) passano per `InvokeForeign` in
[memory_ops.cc](./src/runtime/memory_ops.cc) (`ReadCString`, `ReadWString`, `Memmove`,
`Memset`: ricerca del NUL e copia in una destinazione allocata prima della
barriera); il layer JS le usa anche per i Buffer, che possono essere viste
esterne di memoria non valida. Gli altri accessi alla memoria fatti
dall'addon (`readValue`, `readMemory`, letture di istanze `from_address`) non
passano per la barriera, come gli accessi ai campi in CPython.

Fonti: [results.js](./lib/call/results.js), [invocation.js](./lib/call/invocation.js), [paramflags.js](./lib/call/paramflags.js), [funcptr.js](./lib/call/funcptr.js), [library.js](./lib/call/library.js),
[function.cc](./src/call/function.cc), [foreign_fault.h](./src/runtime/foreign_fault.h).

## 10. Layout di strutture, union e array

Il diagramma segue la costruzione delle istanze Structure/Union; gli array
usano una propria definizione di elementi e lunghezza.

```mermaid
flowchart TD
    DECLARE["Dichiara campi, tipi e opzioni di layout"]
    BUILD["Primo uso: costruisce o riusa la definizione del tipo"]
    LAYOUT["Calcola offset, dimensione, allineamento e bitfield"]
    ACCESS["Prepara lettori e scrittori dei campi"]
    STORAGE{"Origine della memoria dell'istanza"}
    ALLOC["Allocazione di un Buffer azzerato"]
    BUFFER["Avvolge un Buffer esistente sufficientemente grande"]
    ADDRESS["from_address oppure in_dll: vista della memoria nativa"]
    INSTANCE["Istanza con definizione e memoria"]
    READWRITE["Accesso tipizzato ai campi e alle viste annidate"]
    DECLARE --> BUILD
    BUILD -->|"Nuova definizione"| LAYOUT --> ACCESS --> STORAGE
    BUILD -->|"Definizione già pronta"| STORAGE
    BUILD -->|"Definizione non valida"| FAIL["Eccezione"]
    STORAGE -->|"Nuova istanza"| ALLOC --> INIT["Applica eventuali inizializzatori"] --> INSTANCE
    INIT -->|"Inizializzazione non valida"| FAIL
    STORAGE -->|"Buffer fornito"| BUFFER --> INSTANCE
    STORAGE -->|"Memoria esterna"| ADDRESS --> INSTANCE
    STORAGE -->|"from_buffer_copy"| COPY["Copia i byte in memoria distinta"] --> INSTANCE
    BUFFER -->|"Intervallo insufficiente"| FAIL
    ADDRESS -->|"Risoluzione o binding falliti"| FAIL
    INSTANCE --> READWRITE
```

Per `Structure` e `Union` (due classi distinte che condividono la base interna
esportata `CDataAggregate`: `unionInstance instanceof Structure` è `false`), il
layout deriva da `_fields_`, eventuale classe base, `_pack_`, `_align_`, `_layout_`
ed endianness. I layout supportati sono `ms` e `gcc-sysv`; il default è `ms` su
Windows o con `_pack_` esplicito diverso da `null` (anche zero), altrimenti
`gcc-sysv`. Un `_pack_` esplicito non si combina con `gcc-sysv`.
L'endianness influisce su codifica e posizione dei bit, non sui normali offset
in byte; `BigEndianStructure` / `BigEndianUnion` (e `swapped: true`) rifiutano
puntatori, `CFUNCTYPE`, `c_void_p`, `c_char_p`, `c_wchar_p`, `c_wchar`,
`VARIANT_BOOL` e loro array con `TypeError` (`This type does not support other endian`).
I descrittori di classe `CField` (`S.field.offset`, `.size`, `.byte_offset`,
`.byte_size`, `.bit_offset`, `.bit_size`, `.is_bitfield`, `.is_anonymous`) sono
installati subito dopo la definizione della classe (senza attendere `sizeof()` o
la prima istanza). `_anonymous_` può nominare campi ereditati e promuove/oscura
eventuali campi esterni omonimi.

`_align_` (e l'opzione `align` di `struct()`, `union()` e `defineStruct()`) passa
da `normalizeAlign`, come in CPython: un valore che non è un numero dà
`TypeError` (`'<' not supported ...`), un negativo `RangeError` (ValueError),
`0` vale 1, un booleano o un BigInt è un int Python (`8n` è 8, `true` 1). Un
numero non intero è un float Python: resta ammesso finché prevale un
allineamento di campo maggiore (`0.5`), altrimenti `computeLayout` lancia
`TypeError: an integer is required`; oltre `Py_ssize_t` è
`RangeError: Python int too large to convert to C ssize_t`.

In un layout con byte order scambiato, un campo di una sottoclasse di un tipo
semplice è un'istanza del suo tipo scambiato (`MyInt` in una
`BigEndianStructure` è `MyInt_be`, derivato dalla base di `MyInt`) e i tipi
array sono gli `ARRAY(T.__ctype_be__, n)` internati. Un bitfield di una
sottoclasse restituisce un'istanza sull'intera unità di memoria
(`PyCData_FromBaseObj`).

`new S(buffer)` non avvolge più il Buffer ma lo tratta come inizializzatore
posizionale del primo campo (come in CPython); per condividere memoria esistente
usare `S.from_buffer(buf)` o `S.create(buf)`. Le assegnazioni a campi struct/array
annidati (istanze, tuple JS, plain object) sono **atomiche**, controllano tipo e
dimensione esatta (rifiutando Buffer/array di altro tipo o byte order) e usano
un buffer scratch in pool per plain object senza puntatori.

Le union sovrappongono i campi; le strutture li collocano secondo offset e
allineamenti. Gli array espongono `_type_`, `_length_`, `.name` in stile Python
(es. `c_int32_Array_3` o `c_int32_be_Array_3`), `instanceof` e `from_buffer` /
`from_buffer_copy` su qualsiasi `ArrayBufferView`, e supportano `util.inspect`
senza aggiungere proprietà sul Buffer del chiamante. `Object.keys()`, `in` e
`Object.getOwnPropertyDescriptor()` di un array (istanza o campo) vedono gli
indici degli elementi, non quelli dei byte. I descrittori nativi
`StructType` / `ArrayType` richiedono dimensioni esatte sui Buffer aggregati e
rifiutano `CType.VOID` o codici aggregati non tipizzati. Il setter di un campo
di un'istanza `StructType` nativa converte un oggetto in una copia del campo
(inline fino a 64 byte) e la scrive alla fine, rileggendo memoria e lunghezza
dello stesso `_buffer`: un getter o
`valueOf()` eseguito dalla conversione che ne stacca la memoria fa lanciare
`TypeError: Invalid struct buffer` invece di scrivere memoria liberata. Un
valore primitivo per un campo scalare non esegue JS e viene scritto direttamente.

`sizeof()` e gli accessi ai campi usano la definizione del tipo.
Ogni lettura di un campo `Structure`/`Union` annidato restituisce una nuova
vista: `s.inner === s.inner` è falso, ma entrambe le viste leggono e scrivono
gli stessi byte. Per esporre memoria già esistente (campo annidato, elemento
di array, `from_buffer`, `from_address`, `in_dll`) non vengono eseguiti né il
costruttore della sottoclasse né gli inizializzatori dei suoi campi JavaScript.
`from_buffer()` condivide i byte della sorgente; `from_buffer_copy()` crea
memoria distinta per i byte copiati, trasferendo gli owner noti senza clonare
le allocazioni puntate. `in_dll` trattiene un owner del simbolo, `from_address`
da solo no; in modalità mirror la vista è sincronizzata come in §12.
Per passare un aggregato a C per valore viene usata la descrizione nativa del
layout (`StructInfo` / `ArrayInfo`). Il percorso di normalizzazione costruisce descrittori nativi a partire
dal layout JavaScript; rifiuta tipi non gestiti, allineamenti non potenze di due,
aggregati di dimensione zero o discrepanze di dimensione o allineamento.
Il packing modifica l'allineamento di storage del campo, non la classe ABI
di due `float` contigui. Bitfield e primitivi realmente disallineati possono
ancora essere rappresentati come sequenze di byte. Su System V x86-64 la
classificazione considera gli offset assoluti e determina le classi di ciascun
sottoaggregato prima di fonderle nel padre.
La definizione JS conserva offset effettivi, posizione dei bit, allineamenti ed
endianness.

Fonti: [Structure.js](./lib/cdata/aggregates/Structure.js), [Union.js](./lib/cdata/aggregates/Union.js),
[define-class.js](./lib/cdata/aggregates/define-class.js), [layout.js](./lib/cdata/aggregates/layout.js),
[aggregate-factory.js](./lib/cdata/aggregates/aggregate-factory.js), [struct-factory.js](./lib/cdata/aggregates/struct-factory.js),
[union-factory.js](./lib/cdata/aggregates/union-factory.js), [array.js](./lib/cdata/aggregates/array.js),
[struct.cc](./src/types/struct.cc), [layout.cc](./src/types/layout.cc), [classify.cc](./deps/aotffi/src/classify.cc),
[native-aggregate.js](./lib/call/native-aggregate.js) (descrittori nativi per
valore dal layout JS), [brands.js](./lib/protocol/brands.js) (identità
interna degli aggregati: factory degli argomenti, lettori dei risultati, getter
dei campi e simbolo della classe, condivisi da conversioni, risultati e helper
senza modificare le dichiarazioni utente).

## 11. Puntatori, alias e durata della memoria

```mermaid
flowchart TD
    INPUT["Istanza ctypes, Buffer, puntatore oppure indirizzo"]
    OP{"API scelta per un input ammesso"}
    BYREF["byref: riferimento con owner e offset; fuori intervallo, parametro senza vista"]
    POINTER["pointer: punta allo storage e lo trattiene"]
    CAST["cast: reinterpreta secondo il tipo di destinazione"]
    TARGET{"Destinazione del cast"}
    SCALAR["Lettura per tipo: primitivo, vista di sottoclasse scalare o oggetto aggregato"]
    ADDRESS["addressof: indirizzo della memoria oppure dello slot del puntatore"]
    VIEW["Wrapper o parametro; conserva solo gli owner noti"]
    ACCESS["Operazioni secondo il tipo: passaggio a C, chiamata, contents o accessi tipizzati"]
    RAW["Solo indirizzo numerico: durata della memoria esterna al wrapper"]
    INPUT --> OP
    OP -->|"Riferimento"| BYREF --> VIEW
    OP -->|"Puntatore tipizzato"| POINTER --> VIEW
    OP -->|"Cast"| CAST --> TARGET
    CAST -->|"Sorgente o destinazione non ammessa"| BAD["Eccezione"]
    TARGET -->|"Puntatore, callable, scalare puntatore o definizione con dimensione"| VIEW
    TARGET -->|"Lettura con readValue"| SCALAR
    OP -->|"Indirizzo"| ADDRESS --> RAW
    VIEW --> ACCESS
```

`POINTER(T)` restituisce una **classe chiamabile** (`typeof` `"function"`,
`.name = LP_<T>`, `instanceof`, `from_param`, `POINTER()` senza argomenti lancia
`TypeError`, `POINTER(null)` / `undefined` restituisce `c_void_p`), implementata
tramite una classe `PointerInstance` (con allocazione pigra dello slot `_pointerSlot`
e calcolo differito dell'indirizzo `getBufferAddress` fino al primo uso effettivo,
oltre a `_fromSlot` con offset senza `subarray()` anticipata) e un unico handler
`Proxy` condiviso per tipo (con dispatch rapido su proprietà nominali `address`,
`contents`, `_buffer`, `_pointerType`, `isNull`, `_objects`, indici scalari a
singola cifra `0..9` e unwrap diretto `kExactPointerTarget` per il marshalling).
`byref` e `pointer` non accettano un semplice indirizzo numerico. `byref`
registra tipo, owner e offset: restituisce una sottovista se in intervallo,
altrimenti un parametro con indirizzo calcolato. `pointer` trattiene lo storage:
per `create_string_buffer()` / `create_unicode_buffer()` punta a un array di
caratteri della loro lunghezza, per un `CFUNCTYPE` restituisce `LP_CFunctionType`
e per un `Buffer` generico usa `POINTER(c_void_p)`.

- **Limiti di memoria sui Buffer del chiamante (`foreignExtents`)**: i puntatori
  su Buffer o viste del chiamante (`pointer(buf)`, `cast`, `create`, `fromBuffer`,
  `set`, `from_buffer`, `wrap`, `add`) restano confinati ai byte registrati della
  vista e non sconfinano nell'intero slab pool da 8 KB di Node (`RangeError` fuori
  dai limiti). [ownership.js](./lib/memory/ownership.js) mantiene gli intervalli
  per `ArrayBuffer` ordinati e non sovrapposti (`hi_k <= lo_{k+1}`, senza fondere
  slice adiacenti di Buffer distinti) con fast-path O(1) in coda e ricerca binaria
  O(log N) in `addRange()` e `memoryBounds()`. Le allocazioni di proprietà ctypes
  (`kInstanceMemory`) mantengono l'aritmetica C sull'intera allocazione.
- **Viste live e keepalive**: i puntatori letti da campi struct, elementi array o
  `POINTER(POINTER(T)).contents` sono viste live dello slot. `byref(p)` e
  `addressof(p)` riferiscono lo slot del puntatore (mentre `p.address` è l'indirizzo
  puntato). Alla sincronizzazione `_sync()`, se lo slot è cambiato adotta l'owner
  eventualmente già registrato tramite `pointerOwner(slot, 0, addr)` invece di
  azzerare il keepalive.
- **`cast()` e `string_at`/`wstring_at`**: `cast()` rifiuta target non puntatore
  (`TypeError`) anche per sorgenti `null`; `cast(null, CFUNCTYPE)` restituisce un
  puntatore a funzione NULL. `string_at(addr)` restituisce sempre Latin1 lossless
  (con o senza `size`), ed entrambe `string_at`/`wstring_at` accettano `size = -1`
  e `BigInt`.
- **Campi puntatore e `.contents`**: campi `POINTER(T)`, elementi array e `pp[i]`
  rifiutano interi, Buffer raw, `byref()` e tipi incompatibili (accettano array di
  elementi compatibili); `POINTER(CFUNCTYPE)` accetta solo puntatori a funzione.
  Assegnare `.contents` con un'istanza ctypes re-punta il puntatore.
- Un indirizzo restituito da C o costruito da un BigInt non fornisce da solo un
  oggetto proprietario della memoria. Se l'API C richiede una funzione di free,
  resta compito dell'applicazione chiamarla nel momento corretto.

I controlli su Buffer e puntatori NULL non dimostrano che un indirizzo arbitrario
sia valido o che la memoria appartenga ancora al chiamante.

La memoria passata a una chiamata ancora in corso (una `callAsync()` non
completata, oppure la chiamata esterna mentre esegue un callback) non va
staccata con `transfer()` o una transfer list: C ne conserva l'indirizzo anche
se il backing viene trasferito. I riferimenti impediscono il GC, non il distacco.
Il controllo è a posteriori e riguarda gli argomenti tracciati **dopo** la
conversione (anche snapshot sostitutivi), non ogni wrapper originale. Nel sync
dipende dal rientro di callback e dagli argomenti di memoria; al completamento
del worker riguarda le viste trattenute. Non segue indirizzi numerici né
puntatori incorporati in struct (sezioni 6 e 8).

Fonti: [pointer-type.js](./lib/cdata/pointers/pointer-type.js), [pointer-ops.js](./lib/cdata/pointers/pointer-ops.js),
[pointer-field.js](./lib/cdata/pointers/pointer-field.js), [pointer-cache.js](./lib/cdata/pointers/pointer-cache.js),
[ownership.js](./lib/memory/ownership.js), [field-access.js](./lib/cdata/aggregates/field-access.js),
[operations.js](./lib/cdata/operations.js), [function.cc](./src/call/function.cc).

## 12. Memoria nativa diretta e mirrored

```mermaid
flowchart TD
    VIEW["Richiesta di vista su un indirizzo nativo"]
    MODE{"External buffer abilitati all'avvio?"}
    DIRECT["Buffer come vista diretta dei byte nativi"]
    MIRROR["Copia i byte e associa la base nativa all'ArrayBuffer"]
    ACCESS{"Uso della copia"}
    READ["Refresh dell'intervallo o dell'aggregato; per viste annidate può essere differito"]
    WRITE["Scrittura: modifica il campo e flush verso la memoria nativa"]
    BITS["Read-modify-write dell'unità del bitfield"]
    FFI["Vista byte riconosciuta: base nativa più offset"]
    VALUE["Aggregato per valore: refresh prima di leggere i byte"]
    VIEW -->|"Indirizzo NULL"| NIL["null"]
    VIEW -->|"Dimensione non valida"| BAD["Possibile eccezione"]
    VIEW -->|"Indirizzo non nullo e dimensione valida"| MODE
    MODE -->|"Si"| DIRECT
    MODE -->|"No"| MIRROR --> ACCESS
    ACCESS -->|"Leggi"| READ
    ACCESS -->|"Scrivi"| WRITE
    ACCESS -->|"Scrivi bitfield"| BITS
    ACCESS -->|"Indirizzo tramite API mirror-aware"| FFI
    ACCESS -->|"Accesso diretto ai byte"| RAW["Sola copia locale, senza sincronizzazione"]
    ACCESS -->|"Copia per valore"| VALUE
```

Il probe all'avvio seleziona il mirror se la creazione di un Buffer esterno non
riesce; `NODE_CTYPES_NO_EXTERNAL_BUFFERS=1` lo forza anche se il probe riesce.
Non è un test per vista o per marca di runtime. La mappa riconosce Buffer e
sottoviste `Uint8Array`; calcola l'indirizzo dalla base associata all'ArrayBuffer
e dall'offset della vista. Con `addressof` su `DataView` o viste non byte dello
stesso backing si ottiene invece l'indirizzo della copia. Per un puntatore ctypes
`byref` e `addressof` continuano a designare lo slot.

La sincronizzazione avviene attraverso gli accessi ctypes e le funzioni di memoria
previste: non esiste un osservatore continuo delle modifiche C. Il lettore
scalare aggiorna il campo; una vista annidata può rinviare la lettura, mentre
`toObject` può aggiornare l'intero aggregato. I setter dei bitfield aggiornano
e riscrivono l'unità; aggregati annidati, campi promossi e array sincronizzano
il proprio intervallo senza riscrivere i campi adiacenti. Non è atomico rispetto a C.
Per un aggregato passato per valore, il converter pubblico aggiorna e copia
quelli più grandi di un puntatore; nei piccoli mirror il refresh è rinviato al marshaling.
Un accesso diretto a `_buffer`, a un suo metodo o a una TypedArray sopra la copia
non esegue automaticamente refresh o flush.
Le istanze create su normali Buffer non richiedono questa sincronizzazione.

I mirror non possiedono automaticamente l'allocazione nativa e non la rendono
valida dopo il suo rilascio. Per le letture da indirizzo grezzo (`BigInt` /
`number` non nullo), [bootstrap.js](./lib/bootstrap.js) registra in `nativeReadTypes`
oltre ai tipi numerici anche `c_void_p`, `c_size_t`, `c_ssize_t` e `c_bool`,
delegando `readValue()` direttamente a `native.readValue()` senza creare
`Buffer` esterni temporanei tramite `ptrToBuffer` (mantenendo `scalarView` per
eventuali sottoclassi).

Le viste create con `memoryview_at` usano un `Proxy` in [memoryview.js](./lib/cdata/memoryview.js):
quando `readonly` è vero nascondono `.buffer` e `.parent`, rifiutano i metodi
mutanti (inclusi `setFromHex` e `setFromBase64` quando presenti su `view`) con
`TypeError`, passano la facciata live in sola lettura ai callback di iterazione
(`visitors`, `map`, `filter`) ed eseguono eventuali metodi non lettori di byte
su `ownedBytes(view)` invece che sul backing store. In modalità mirrored
(`synced`), i decoder in-place scrivibili (`setFromHex`, `setFromBase64`)
eseguono `refresh(view)` prima e `flush(view, 0, written)` nel blocco `finally`,
sincronizzando anche eventuali prefissi già decodificati prima di un
`SyntaxError`.

Fonti: [mirror.js](./lib/memory/mirror.js), [memoryview.js](./lib/cdata/memoryview.js),
[operations.js](./lib/cdata/operations.js), [pointer-type.js](./lib/cdata/pointers/pointer-type.js),
[index.js](./lib/index.js).

## 13. Callback sul thread di creazione

```mermaid
flowchart TD
    CREATE["callback oppure CFUNCTYPE con funzione JavaScript"]
    CLOSURE["Prepara CallbackSignature e acquisisce uno slot statico in aotffi (SlotHandle); trattiene la funzione JS"]
    PASS["Passa il callback o il suo pointer a C"]
    INVOKE["C invoca il trampoline"]
    THREAD{"Thread uguale a quello di creazione?"}
    CONVERT["Conversione nativa degli argomenti, con snapshot quando richiesto"]
    JS["Adapter JS: adatta gli argomenti, chiama la funzione utente e adatta il risultato"]
    VOID{"Restype void?"}
    RETURN["Converte il risultato JavaScript nel tipo C"]
    DONE["Restituisce a C"]
    ERROR["Registra errore della chiamata JS; chiama handler o tenta warning"]
    FOREIGN["Registra errore di thread senza eseguire JavaScript"]
    CONVERSION["Registra errore di conversione nativa e tenta warning, senza handler"]
    ZERO["Azzera lo slot ABI; nessuna scrittura per void"]
    CREATE --> CLOSURE
    CLOSURE -->|"Preparazione fallita"| FAIL["Eccezione, nessun puntatore utilizzabile"]
    CLOSURE -->|"Se passata a C"| PASS
    PASS -->|"Se C la invoca"| INVOKE --> LIVE{"Stato marcato released?"}
    LIVE -->|"Sì"| ZERO
    LIVE -->|"No"| THREAD
    THREAD -->|"Si"| CONVERT --> JS --> VOID
    CONVERT -->|"Eccezione di conversione"| CONVERSION --> ZERO
    VOID -->|"Si"| DONE
    VOID -->|"No"| RETURN
    RETURN -->|"Conversione riuscita"| DONE
    THREAD -->|"No"| FOREIGN --> ZERO
    JS -->|"Eccezione"| ERROR
    ERROR --> ZERO
    RETURN -->|"Fallimento senza eccezione né nuova diagnostica"| ZERO
    RETURN -->|"Eccezione di conversione"| CONVERSION --> ZERO
```

Un callback ordinario non entra in V8 da un thread diverso: registra il problema
e restituisce zero. In quel ramo non viene eseguito l'error handler JavaScript
dal thread esterno. Sia i wrapper di `callback()` sia quelli di `threadSafeCallback()`
espongono direttamente `getLastError()` e `setErrorHandler()`, mantenendo l'istanza
nativa incapsulata nel campo privato `#callback`. Il controllo `released` nel dispatch non protegge l'ingresso in
un trampoline già liberato. Per questo `release()` libera subito la closure solo
se nessun callback JavaScript è in esecuzione sull'environment
(`running_callbacks`) e nessun altro thread l'ha mai invocata (`foreign_calls`):
altrimenti il codice C in corso (es. `qsort`) o un thread ancora nel trampoline
lo trovano valido, restituisce zero senza eseguire JS, e la closure resta fino
al GC del callback.

Il risultato di un callback `CFUNCTYPE(c_bool)` è convertito per valore di
verità, come `bool_set` di CPython: `[]` e un Buffer vuoto sono falsi, ogni altro
oggetto è vero (`_as_parameter_` non viene consultato).

`callback()`, `threadSafeCallback()` e `CFUNCTYPE` rifiutano `restype` che non
sono tipi ctypes oppure tipi `POINTER(T)` / `CFUNCTYPE` (`TypeError: invalid result
type for callback function`). Per `c_char_p`, `c_wchar_p` e `c_void_p` (e i raw
`CType.STRING` / `WSTRING` / `POINTER`), il risultato segue il setfunc di CPython:
`null`, intero, booleano, stringa JS (per `c_char_p`/`c_wchar_p`, copiata e
trattenuta per valore sull'addon) oppure, solo per `c_char_p`, un `Buffer`
(copiato e trattenuto con `RuntimeWarning: memory leak in callback function.`).
TypedArray, DataView, `create_string_buffer()` e altre istanze ctypes (nonché
`Buffer` su `c_void_p` / `Library.callback(CType.POINTER)`) vengono rifiutati
con `TypeError`. I callback con `argtypes` o `restype` `__ctype_be__` convertono
automaticamente i valori byte-swapped. I callback `CFUNCTYPE`/`WINFUNCTYPE` con
`use_errno`/`use_last_error` scambiano `errno`/`GetLastError` con lo slot privato
attorno all'esecuzione JS nel trampoline nativo.

Le eccezioni JavaScript gestite e gli errori di conversione del risultato non
attraversano il frame C: `NotifyCallbackError` registra l'errore, chiama
l'eventuale `setErrorHandler` configurato (o in sua assenza emette un warning di
processo) e azzera lo slot di ritorno — sia per `callback` sia per `threadSafeCallback`.
I callback devono produrre un risultato sincrono compatibile con il tipo C:
una Promise non viene attesa; può essere ignorata, convertita o rifiutata in
base al restype, ma il suo adempimento successivo non torna a C.

La funzione riceve gli argomenti dichiarati senza consultare le sue proprietà
`call` o `apply`. Il receiver fornito è `undefined`; la funzione può osservare
un `this` diverso, ad esempio se non è strict o è già legata con `bind`.

**Scope degli handle.** Durante una
chiamata nativa sincrona dal thread JavaScript (`SimpleCall`, `CallArguments` o
ingressi rapidi con `RawFastCallGuard`)
`CTypesAddon::ScopelessCallbacks` concede un budget di 2048 callback (partendo da
`kInitial = 2049` fino alla sentinella non nulla `kExhausted = 1`, così
`HasActiveSyncCall()` distingue sempre una chiamata sincrona attiva da `0` anche
dopo l'esaurimento del budget, impedendo a `Callback::ReleaseResources` di
riciclare uno slot `aotffi` mentre un frame nativo può ancora rientrarvi): ciascuno
consuma un'unità con `Take` e crea i propri handle nello scope della chiamata
esterna, che li rilascia al ritorno. Esaurito il budget, o fuori da una
chiamata sincrona (consegna TSFN dall'event loop), il callback apre il proprio
scope: il budget limita i gruppi di handle lasciati nello scope esterno,
non il totale degli handle o delle allocazioni. Una chiamata annidata, fatta
da un callback, salva il budget della chiamata esterna, ne apre uno proprio e
al ritorno lo ripristina. Il contatore è privato a `CTypesAddon` e lo modifica
solo questa classe. Vale anche per i callback thread-safe eseguiti
direttamente sul thread di creazione.

**Thread.** La creazione salva l'ID del thread per ogni callback; il dispatch
lo confronta con `CurrentThreadId()`, che conserva l'ID corrente in `thread_local`.

**Risultato numerico.** Per i tipi `INT`/`UINT` a 8, 16, 32 e 64 bit, `float`
e `double`, `StoreNumberResult` legge il Number con una sola chiamata Node-API.
Non è il percorso di ogni tipo integrale. Per un intero
`IntegerBitsFromNumber` controlla il range prima del cast: un valore fuori
dall'intervallo di int64 viene ridotto modulo 2^64, mentre NaN, infiniti e non
interi lanciano "cannot be interpreted as an integer", errore registrato con
ritorno azzerato. Il percorso rapido estende direttamente i tipi stretti.
Fuori da quel percorso, dopo l'eventuale adattamento JS, si usa `JSToC`;
`StoreNarrowIntegerValue` estende gli interi più stretti dello slot di ritorno.

Lo stesso contratto vale per i ritorni delle chiamate: il backend AOT (`AbiWord`) e
gli invoker diretti (`StoreReturnValue` in [c_types.h](./src/types/c_types.h)) scrivono
un intero più stretto della parola ABI esteso alla parola intera, e ogni
lettore dello slot (`ReturnScalar` / `RawReturnScalar` in [scalar_raw.h](./src/marshal/scalar_raw.h), i ritorni come Buffer di `ConvertReturn`,
le entry rapide di [fast_dispatch.cc](./src/call/fast/fast_dispatch.cc) e `src/call/fast/`) lo legge con
`LoadReturnValue`, che carica la parola e la tronca: corretto anche in
big-endian, dove il valore sta negli ultimi byte della parola.

Conservare il callback finche C puo invocarlo, quindi annullare la registrazione
nel codice C prima di `release()` o `Symbol.dispose`. La sola copia numerica di
`pointer` non mantiene vivo il wrapper (costruito tramite le classi `CallbackWrapper` /
`ThreadSafeCallbackWrapper` in [callback.js](./lib/call/callback/callback.js)).

Ogni callback prepara la propria `CallbackSignature` e acquisisce uno slot nella tabella statica `.text` di `aotffi` (`AllocateCallbackSlot` + `ActivateCallbackSlot` one-shot su `SlotHandle`).
Gli argomenti struct/union per valore usano i descrittori di layout (con copia in scratch allineata quando lo slot del frame non soddisfa l'allineamento richiesto dal tipo).
Per i valori di ritorno, `CFUNCTYPE` e `WINFUNCTYPE` rifiutano `restype` aggregati per parità CPython, mentre le API Node-specific (`callback()`, `threadSafeCallback()`, `lib.callback()`) ammettono ritorni `Structure`, `Union`, `struct()`/`union()` e `StructType` per valore su tutte e 5 le ABI a 64 bit (con retention degli owner puntatore tramite `retainCallbackResultBytes`), continuando a rifiutare `POINTER(T)`, `CFUNCTYPE` e array. Lo stub entra in `aotffi_cb_entry` e nel
dispatch C++ comune (`aotffi_cb_dispatch`), che pinna `in_flight` e passa il controllo all'handler Node-API con le regole del thread.

Per gli argomenti che richiedono byte, `snapshotAllocator(argTypes)` in
[callback.js](./lib/call/callback/callback.js) seleziona una delle tre strategie passate
allo slot 7 del costruttore nativo (`Callback` / `ThreadSafeCallback`):

- `undefined` se la firma contiene almeno una sottoclasse `Structure`/`Union` con
  costruttore JavaScript custom (`!type[kHasDefaultConstructor]()`), disabilitando il
  pool condiviso per la firma e usando `Napi::Buffer::Copy` + `new this()` per
  preservare l'esecuzione di `__init__` come in CPython;
- `allocSnapshot` (pool JS in [buffer.js](./lib/memory/buffer.js)) se la firma
  contiene sottoclassi scalari (`scalarResult`) o oggetti descrittori nativi che
  non sono `struct()`/`union()` né `POINTER()` (ad esempio un `StructType` nativo grezzo);
- `true` negli altri casi (`struct()`/`union()` funzionali e classi `Structure`/`Union`
  con catena di costruttori di default, sia con external buffer sia in modalità mirror),
  abilitando `use_native_snapshot_pool` in C++.

Quando `use_native_snapshot_pool` è attivo e l'adapter JS registra `_setSlabNotifier`
(`slab_notifier_ref`), [CallbackArgToJS](./src/callback/callback.cc) taglia le porzioni
allineate a 8 byte (fino a 2048 byte e allineamento ≤ 8) direttamente in C++ dal pool
`CTypesAddon::callback_snapshot_pool` (un `ArrayBuffer` da 8192 byte), copia i byte con
`std::memcpy` e passa al wrapper JS **soltanto l'offset `uint32_t` (Smi)** tramite
`napi_fast::RawUint32` (**zero allocazioni `napi_create_typedarray` per callback**),
notificando `CallbackSlab` solo all'allocazione iniziale o alla rotazione/distacco
dell'`ArrayBuffer` da 8192 byte (nei rami privi di `slab_notifier_ref` restituisce
invece una vista `Uint8Array` tramite `napi_fast::CreateUint8Array`). Le copie trattenute
sopravvivono a rotazione, rientro e rilascio del callback; per le classi `Structure`/`Union`
con costruttore di default, `[kFromCallbackSlab]` avvolge la porzione in `SlabBytes`
(`[kBoundedView]`), isolando i limiti dell'aritmetica dei puntatori ai soli byte
dell'istanza senza esporre il resto dello slab da 8 KiB. Oltre 2048 byte, con allineamento
superiore a 8, nei callback nativi grezzi o con allocatore custom si mantengono
`allocator.Call` (`CallRefInScope`) o `Napi::Buffer::Copy`.

Il `.buffer` sottostante appartiene al pool da 8192 byte: il pool ruota a esaurimento e,
se il backing `ArrayBuffer` viene staccato dal codice utente (`transfer()`),
la chiamata successiva alloca un nuovo pool e aggiorna automaticamente `CallbackSlab`.

**Viste prototipali e adapter per i callback scalari, `struct()`/`union()`, `Structure` e `POINTER()`.**
In [conversions.js](./lib/call/callback/conversions.js),
`adaptCallbackWithFallback` (usato da `callback()`, `threadSafeCallback()` e `CDLL.prototype.callback()`) evita del tutto la closure JS intermedia per i callback puramente scalari (senza sottoclassi scalari o `__ctype_be__` negli argomenti, senza `VARIANT_BOOL`, puntatori o struct, e con ritorno `void` o scalare numerico nativo standard, incluso `c_bool`): registra direttamente la funzione utente `fn` presso l'addon C++ (`InvokeCallbackOnJsThread`, con fast-path `noexcept` privo di frame C++ EH, conversioni scalari `napi_fast::Raw*`, jump-table unico `TryStoreRawCallbackResult` e handler `NoexceptCallbackHandler` in `aotffi_cb_dispatch` che evita riallineamenti `alignas(64)` e letture TLS `errno`/`GetLastError` sul percorso caldo) e installa su `CallbackBaseData` un convertitore JS cold-path opzionale (`_setObjectResultConverter` -> `object_result_converter_ref`), invocato da C++ soltanto quando il risultato restituito da `fn` è un oggetto o funzione (`SimpleCData` o `valueOf`/`_as_parameter_`). Negli altri casi gli adapter specializzano le arità `0..3` per scalari, aggregati (via slab-offset Smi o byte view) e puntatori (`T.fromAddress(a)`), evitando l'array rest `...args` e `Reflect.apply`. Per i tipi `struct()`/`union()`
funzionali (`_isStructType === true`), sia in modalità default sia in modalità mirror, `structView`
usa [buildCallbackStructView](./lib/cdata/aggregates/wrap.js) invece di un
`Proxy` per invocazione.
`buildCallbackStructView(def)` genera e memorizza in cache una classe
`StructCallbackView` (completa di `toObject()` e `toJSON()`) con getter e setter sul prototipo:

- i campi scalari primitivi little-endian (non bitfield, non annidati, non
  puntatori, non swapped, non sottoclassi scalari) leggono direttamente da
  `(CallbackSlab, offset)` tramite viste tipizzate create pigramente sullo slab
  (`u8`, `i32`, `u32`, `f32`, `f64` e `dv` per offset non allineati o `int64`/`uint64`),
  controllando il distacco e senza materializzare né una `Uint8Array` per chiamata né un `Buffer`; le scritture usano `fieldWriters` o `def.set`
  su `this._buffer`;
- `get _buffer()` materializza e memorizza in cache un `Buffer` reale
  sugli stessi byte (isolato con `SlabBytes`) solo quando richiesto;
- per i campi array numerici nativi fino a 64 elementi (non char, non puntatori, non swapped, non
  sottoclassi scalari e senza sottoclasse `ctypes.Array` custom) usa `arrType._wrapFast` / `_wrapFastAt` in
  [array.js](./lib/cdata/aggregates/array.js) (`FastArrayView(slab.u8, base + fieldOffset)`, classe con
  accessor `0..count-1` sul prototipo e guardia `Proxy` in sola scrittura per gli indici fuori intervallo, che legge direttamente dallo slab
  senza creare `subarray()` e scrivono tramite `elemWriter` mantenendo l'intera validazione CPython e degli indici canonici,
  `_buffer` lazy, `_arrayType`, `length` e `byteLength` dinamico read-only,
  `Symbol.iterator` e `elementMethods`, memorizzata pigramente sulla vista struct quando `def.get` è quello originale). Gli array di caratteri
  possono restituire valori stringa. Uno snapshot ordinario non è un mirror live.

Per un parametro callback dichiarato come classe `Structure`/`Union`, quando la
catena di costruttori è quella di default (`kHasDefaultConstructor`), `[kFromCallbackSlab]`
materializza direttamente l'istanza sui byte dello slab (`SlabBytes`) senza eseguire
`new this()`; se invece una sottoclasse definisce un costruttore custom, il wrapper
chiama `new this()` senza argomenti e poi copia i byte nello storage dell'istanza,
così anche una vista o stato inizializzati dal costruttore osservano il valore passato da C.

Fonti: [callback.js](./lib/call/callback/callback.js), [conversions.js](./lib/call/callback/conversions.js),
[callback_common.h](./src/callback/callback_common.h), [callback.cc](./src/callback/callback.cc), [closure_binding.cc](./src/callback/closure_binding.cc),
[funcptr.js](./lib/call/funcptr.js), [buffer.js](./lib/memory/buffer.js),
[wrap.js](./lib/cdata/aggregates/wrap.js), [array.js](./lib/cdata/aggregates/array.js),
[addon.h](./src/runtime/addon.h) per `ScopelessCallbacks` e `callback_snapshot_pool`,
[napi_fast.h](./src/runtime/napi_fast.h) per `IsArrayBufferDetached`, `CreateUint8Array` e `CallRefInScope`,
[shared.h](./src/runtime/shared.h) per `CurrentThreadId`, [types.cc](./src/types/types.cc) per `IntegerBitsFromNumber`.

## 14. Callback da thread esterni

Il **thread host** e il thread Node.js che crea il callback, anche quando si
tratta di un Worker. Non e necessariamente il thread principale del processo.
Il diagramma mostra la consegna via coda di un `threadSafeCallback` senza
`nativeContext`, non il callback ordinario della sezione 13.

```mermaid
sequenceDiagram
    participant C as Thread C esterno
    participant H as Stub AOT thread-safe (deps/aotffi)
    participant Q as Node-API ThreadSafeFunction
    participant D as Dispatch nativo sul thread host
    participant JS as Funzione JS sullo stesso host
    C->>H: Invoca il puntatore del callback
    H->>H: Crea e pubblica la richiesta in pending
    H->>Q: Acquire sotto tsfn_mutex, se la TSFN è ancora aperta
    H->>Q: BlockingCall; Release del thread solo se lo stato non è napi_closing
    par Chiamante dopo la submission
        H->>H: Verifica done sotto mutex, attende solo se necessario
    and Consegna sul thread host
        Q->>D: Dispatch della richiesta
        opt Acquisisce claimed
            alt Ambiente e funzione disponibili, callback non rilasciato
                D->>JS: Converte gli argomenti e invoca l'adapter
                JS-->>D: Risultato o eccezione gestita
                D->>D: Scrive il risultato ABI se non void
            else Nessuna esecuzione JS
                D->>D: Azzera lo slot se non void
            end
            D-->>H: Complete rimuove da pending, imposta done e notifica
        end
    end
    H-->>C: Restituisce il risultato oppure zero su errore gestito
```

`threadSafeCallback()` usa uno slot statico in `aotffi` e una ThreadSafeFunction. Se la chiamata
arriva gia sul thread JavaScript di creazione (senza `nativeContext`), `DispatchThreadSafeNative` invoca direttamente `InvokeCallbackOnJsThread`,
senza il passaggio in coda né il frame lento mostrato dal diagramma (`DispatchThreadSafeSlow`).

Il thread esterno resta in attesa del risultato effettivo. Chiamate concorrenti
allo stesso callback hanno stati di completamento distinti e trattengono lo
stato con `data->shared_from_this()`.
Prima di accodare, il thread acquisisce la TSFN (`Acquire`) sotto `tsfn_mutex`,
lo stesso mutex con cui `release()` (`ReleaseResources`) e il finalizzatore la
chiudono (`tsfn_open`): la TSFN non può chiudersi tra il controllo e
l'acquisizione. Se è già chiusa la richiesta viene completata senza JS, con
risultato zero. L'helper `QueueAcquiredCallback` in [callback.h](./src/callback/callback.h)
invia il payload con `BlockingCall`: con `napi_closing` Node ha consumato l'acquisizione: il thread
non usa più la TSFN e completa senza JS. Negli altri casi rilascia la propria acquisizione:
una richiesta già in coda viene consegnata comunque, perché la TSFN si chiude
solo a coda vuota. Senza questa acquisizione `release()` poteva chiudere la TSFN
tra il controllo e l'accodamento (asserzione libuv `UV_HANDLE_CLOSING`).
`BlockingCall` sottopone la richiesta a una TSFN con coda illimitata: non
attende il risultato. Il predicato `done` può essere già vero al primo controllo.
Se la submission fallisce, il chiamante registra l'errore e tenta il dispatch
senza JS. Come nella consegna senza ambiente, senza funzione o dopo il rilascio,
azzera il ritorno solo se acquisisce `claimed`; questi ultimi casi non impostano
una nuova diagnostica. `drain()` può avere già acquisito la richiesta pubblicata:
il suo risultato non viene sovrascritto e nessuno segnala `done` due volte.

**Chiusura dell'environment (`OnEnvClosing`):** ogni `ThreadSafeCallbackState`
implementa `EnvClosingListener` e si registra presso `CTypesAddon`. Quando
`Executor::Abandon()` (o lo shutdown dell'environment) invoca `NotifyEnvClosing()`,
`ThreadSafeCallbackState::OnEnvClosing()` imposta `env_closing = true` sotto
`pending_mutex`, registra il messaggio diagnostico e completa immediatamente con
risultato zero tutte le richieste già in `pending` e qualsiasi invocazione
successiva da thread esterni, evitando deadlock con il `join()` dell'Executor.

**Vincolo di avanzamento:** non bloccare il thread JavaScript aspettando
sincronicamente un thread C che a sua volta attende questo callback. La coda
JavaScript non potrebbe essere eseguita: usare il percorso asincrono (`callAsync`
o `Executor.callOn`) della chiamata C quando necessario.

`ref()` e `unref()` regolano il riferimento della ThreadSafeFunction all'event
loop, non la durata del puntatore conservato dal codice C. Non sostituiscono il
protocollo applicativo di arresto e rilascio.

La richiesta prende in prestito gli slot ABI degli argomenti e del ritorno fino
al completamento sincronizzato. Le copie di byte consegnate a JS hanno durata
distinta; la validità dei dati puntati resta un contratto del chiamante.

### 14.1. API opt-in e preparazione della firma

L'estensione aggiunge un contesto nativo opzionale al callback thread-safe:

```typescript
type NativeCallbackHook =
  | bigint
  | (({ readonly _as_parameter_: bigint } | { readonly address: bigint }) & {
      readonly release?: never;
    });

interface NativeCallbackContext {
  suspend: NativeCallbackHook;
  resume: NativeCallbackHook;
  onError: NativeCallbackHook;
  notify?: NativeCallbackHook;
}

interface ThreadSafeCallbackOptions {
  abi?: FunctionOptions["abi"];
  nativeContext?: NativeCallbackContext;
}
```

Il quarto argomento pubblico di `threadSafeCallback(fn, returnType, argTypes,
abiOrOptions)` puo essere la stringa ABI gia accettata a runtime oppure
`{ abi, nativeContext }`. Anche la firma TypeScript ora rappresenta questo
quarto argomento. Omettere il contesto mantiene il comportamento precedente;
non cambia i callback ordinari creati con `callback` o `CFUNCTYPE`.
Il wrapper espone inoltre `setNativeError(pointer)` e `drain()`, inoltrati al callback nativo.

Gli hook possono essere funzioni ctypes ottenute da `.func()`, attributi della
libreria o `CFUNCTYPE` costruiti da indirizzi nativi; sono accettati anche gli
handle nativi con `address` e i precedenti `BigInt`. Il wrapper risolve una sola
volta per ciascun hook `_as_parameter_` e, solo se è `undefined`, `address`.
La presenza del simbolo `[callbackPointer]` (o di un'istanza `Callback`/`ThreadSafeCallback`) esclude il wrapper anche se ereditato. Il risultato
deve essere un `BigInt`: non applica le conversioni generali di buffer o memoria.
Funzioni JavaScript senza un target nativo e wrapper callback noti
vengono rifiutati. Un indirizzo grezzo non permette di verificare la provenienza.

Oggetti e funzioni forniti come hook restano in `_objects` di una nuova funzione
dispatcher. Il riferimento persistente nativo viene azzerato al release; la TSFN
riceve separatamente la funzione di dispatch. Non viene modificata la funzione
JS dell'utente. I riferimenti non bloccano `close()` o `release()` espliciti:
callback e librerie devono comunque sopravvivere a tutte le invocazioni.
Un `BigInt` non conserva alcun owner. Gli hook sono chiamati direttamente:
converter JavaScript ed `errcheck` dei rispettivi wrapper non vengono eseguiti.

Il forwarder pubblico in [bootstrap.js](./lib/bootstrap.js) passa il quarto argomento
al factory di [callback.js](./lib/call/callback/callback.js). Questo separa ABI e
contesto senza modificare l'adattamento degli argomenti o del risultato:

| Argomento del costruttore nativo | Contenuto quando `nativeContext` e presente                                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1                                | Funzione adattata, oppure dispatcher con `_objects` se ci sono owner                                                                 |
| 2                                | Tipo nativo di ritorno                                                                                                               |
| 3                                | Tipi nativi degli argomenti                                                                                                          |
| 4                                | ABI richiesta, oppure `"default"`                                                                                                    |
| 5                                | Un flag booleano per ogni argomento dichiarato; vuoto solo senza argomenti                                                           |
| 6                                | Oggetto con i tre indirizzi obbligatori e `notify` opzionale                                                                         |
| 7 (se servono buffer)            | `snapshotAllocator(argTypes)`: `true` (pool nativo C++ / slab-offset), `allocSnapshot` (pool JS) oppure `undefined` con costruttori `Structure`/`Union` custom |

Questo formato interno conserva la posizione gia usata dai metadati scalari.
Lo slot 7 è passato per sottoclassi scalari o tipi argomento nativi che sono
oggetti non nulli. La firma pubblica resta a quattro argomenti.
L'ABI della closure e quella scelta dal chiamante; **gli hook usano sempre
l'ABI C di default**, con le firme seguenti:

| Hook      | Firma C                | Thread ed effetto                                                                                                               |
| --------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `suspend` | `void *suspend(void)`  | Thread esterno: salva/stacca il contesto prima dell'accodamento; restituisce lo stato opaco da ripristinare                     |
| `resume`  | `void resume(void *)`  | Stesso thread esterno: riceve esattamente lo stato restituito da `suspend`, dopo il completamento o il fallimento del dispatch  |
| `onError` | `void onError(void *)` | Thread chiamante originale, host oppure esterno: consuma il payload impostato con `setNativeError`, dopo l'eventuale ripristino |
| `notify`  | `void notify(void)`    | Opzionale, thread esterno: dopo l'accodamento riuscito, prima dell'attesa e mentre il contesto e sospeso                        |

Il costruttore C++ richiede tutti e tre gli indirizzi quando il contesto e
specificato. `NativeContextAddress` accetta soltanto `BigInt` non nulli,
rappresentabili senza perdita in un puntatore della piattaforma. Un tipo
diverso produce `TypeError`; zero, valori negativi o fuori intervallo
producono `RangeError`. La stessa validazione viene usata per `notify`, se presente,
e per il payload.
Non verifica che l'indirizzo punti realmente a codice o dati validi, ne che
la funzione abbia la firma corretta.

### 14.2. Stato per invocazione e rientranza

Le strutture in [callback.h](./src/callback/callback.h) separano configurazione, stato
della singola chiamata e contatore di rilascio:

| Campo o struttura                                | Ambito e responsabilita                                                                                                                       |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `NativeCallbackContext`                          | Alias nominati per stato, errore e firme native; tre hook obbligatori e un notifier opzionale                                                 |
| `ThreadSafeCallbackData.native_context`          | `std::optional<NativeCallbackContext>`: disimpegnato per un callback thread-safe senza contesto; il callback ordinario usa un'altra struttura |
| `PendingCallbackCall.native_error`               | Payload opaco, inizialmente nullo, appartenente a quella invocazione; non e un errore globale del callback                                    |
| `ThreadSafeCallbackData.active_call`             | Puntatore alla chiamata attualmente eseguita sul thread host; non viene letto o scritto dai thread esterni                                    |
| `ThreadSafeCallbackData.active_calls`            | Contatore atomico degli ingressi nello scope `NativeCallbackScope`, usato dalla guardia di rilascio quando gli hook sono abilitati            |
| `ThreadSafeCallbackState.tsfn`, `tsfn_finalized` | Consegna sul thread host e stato di finalizzazione della TSFN; il finalizzatore trattiene l'owner condiviso fino allo svuotamento della coda  |

Il parsing usa gli alias `Suspend`, `Resume`, `ErrorHandler` e `Notify` per
convertire gli indirizzi. Costruisce prima la configurazione locale e valorizza
l'optional soltanto dopo aver validato anche il notifier, se presente.
L'assenza del contesto non e rappresentata da una struttura di puntatori nulli.
Questa rappresentazione interna conserva le firme C e l'API opt-in descritte in §14.1.

`PendingCallbackCall` contiene indirizzi degli argomenti ABI, buffer di ritorno, mutex,
condition variable, `done` e il flag atomico `claimed`. E allocato con ownership
condivisa, non sullo stack del chiamante. Per una richiesta esterna pubblicata,
chiamante, lista `pending` protetta da mutex e payload della consegna TSFN
possono trattenerla separatamente. Non possiedono gli slot ABI. Solo sul
percorso esterno il chiamante attende `done`; l'host con contesto ritorna
direttamente senza impostarlo e senza contesto non crea una richiesta pendente.

TSFN e `drain()` usano lo stesso `DispatchThreadSafeCallback`: soltanto chi
acquisisce `claimed` puo accedere agli argomenti, eseguire JS e completare.
La conclusione rimuove la richiesta da `pending` prima di segnalare `done`.
Una consegna TSFN tardiva libera il proprio handle condiviso senza toccare
gli argomenti ormai scaduti. Il medesimo protocollo vale anche senza contesto nativo.

Dentro `InvokeThreadSafeCallback`, lo scope C++ `ActiveCall` salva il valore
precedente di `active_call` e lo ripristina all'uscita. Se JavaScript rientra
sincronicamente nello stesso callback, la chiamata interna ha un payload
distinto e il ritorno ripristina la chiamata esterna. Il payload non viene
quindi confuso tra rientri o richieste concorrenti.

Il thread host scrive risultato e payload prima della segnalazione `done`.
Il mutex e l'attesa sulla condition variable sincronizzano la lettura del
thread esterno; `native_error` non richiede un contatore o un registro globale.

### 14.3. Dispatch con contesto nativo

```mermaid
sequenceDiagram
    participant C as Thread C chiamante esterno
    participant H as Handler trampoline
    participant CTX as Hook C del runtime applicativo
    participant Q as ThreadSafeFunction
    participant D as Dispatch nativo sul thread host
    participant JS as Adapter e handler JS sullo stesso host
    C->>H: Invoca il callback con contesto
    H->>H: Crea PendingCallbackCall e incrementa active_calls
    H->>CTX: suspend() sul thread chiamante
    CTX-->>H: Stato opaco salvato
    H->>H: Pubblica in pending sotto mutex
    par Chiamante esterno
        H->>Q: BlockingCall con la richiesta
        alt Submission riuscita
            opt notify configurato
                H->>CTX: notify()
            end
        else Submission fallita
            H->>H: Registra errore, azzera e completa solo se acquisisce claimed
        end
        H->>H: Verifica done sotto mutex, attende solo se necessario
    and Host dopo la pubblicazione
        Note over D: drain dalla lista o consegna TSFN dopo submission riuscita
        opt Il dispatch host acquisisce claimed
            alt Ambiente e funzione disponibili, callback non rilasciato
                D->>D: Salva active_call e attiva la richiesta
                D->>JS: Converte gli argomenti e invoca l'adapter
                opt Errore applicativo trasferito esplicitamente
                                    JS->>JS: setNativeError(payload), sceglie il sentinel
                end
                JS-->>D: Risultato o eccezione gestita
                D->>D: Scrive lo slot non void e ripristina active_call
            else Nessuna esecuzione JS
                D->>D: Azzera lo slot non void, nessun payload sintetico
            end
            D-->>H: Complete rimuove da pending, pubblica done e notifica
        end
    end
    H->>CTX: resume(stato) sul thread chiamante
    opt Payload non nullo
        H->>CTX: onError(payload) sul thread chiamante
    end
    H->>H: Decrementa active_calls
    H-->>C: Ritorna il valore C prodotto dal callback
```

La classe RAII `NativeCallbackScope`, interna a [callback.cc](./src/callback/callback.cc),
racchiude sospensione, dispatch e consegna dell'errore. Non e copiabile ne
spostabile: questi vincoli sono verificati anche con `static_assert` e i
concept C++20 `std::copyable`/`std::movable`. Lo stato sospeso e uno
`std::optional<NativeCallbackContext::State>`: distingue la mancata sospensione
da una sospensione che ha restituito `nullptr`, anch'essa da ripristinare.
Il distruttore `noexcept` ripristina prima lo stato nativo, poi chiama `on_error` solo
se esiste un payload e infine decrementa il contatore.
Il ripristino avviene anche nel ramo in cui `BlockingCall` fallisce, oppure
la coda viene completata senza eseguire JavaScript durante la chiusura
dell'environment. Solo il dispatch vincente azzera il ritorno in assenza di JS;
non crea un payload. Se `drain()` ha già acquisito la richiesta, conserva il
risultato e l'eventuale payload; la consegna tardiva non tocca gli slot.

Quando il chiamante e gia il thread host, non vengono chiamati `suspend`
e `resume`, e non si usa la coda TSFN. Con contesto abilitato si crea comunque
uno stato per invocazione, si esegue direttamente JavaScript e si consegna
l'eventuale payload con `onError` sullo stesso thread chiamante.
Senza contesto resta il fast path host, senza questo scope aggiuntivo.

Con `notify` configurato, l'handler esterno lo chiama dopo `BlockingCall` riuscita,
prima del controllo di `done`, ma non necessariamente prima dell'esecuzione JS.
Il consumer può risvegliare il proprio runtime e rientrare sul thread host.
Anche senza hook o contesto, `drain()` copia sotto mutex la lista `pending`
(non la coda TSFN), esegue il dispatch fuori dal lock e conta le richieste
acquisite, non i successi JS. I rientri nello stesso drain sono consentiti:
le richieste gia acquisite non vengono rieseguite; quelle accodate dopo lo
snapshot richiedono un'altra consegna o un altro drain. Il metodo rifiuta
callback rilasciati. Gli hook non vengono invocati dal drain sul thread host.

### 14.4. Errori JavaScript ed errori nativi sono canali distinti

`setNativeError(pointer)` associa il puntatore opaco alla chiamata corrente.
Il metodo rifiuta:

- Un callback gia rilasciato.
- Un callback senza contesto nativo o senza un'invocazione attiva sul thread host.
- Un secondo payload nella stessa invocazione.
- Un payload che non rispetta i vincoli di rappresentazione del puntatore.

Il core **non** alloca, copia, interpreta, incrementa riferimenti o libera il
payload. Dopo l'accettazione, il suo consumo spetta a `onError` sul thread
originale. Se il metodo rifiuta il puntatore, il trasferimento non e avvenuto
e la risorsa resta da gestire al produttore.
Il valore salvato da `suspend` e separato dal payload errore.

Impostare un errore **non modifica il valore di ritorno**. L'handler deve
restituire anche il sentinel previsto dall'API C, per esempio `NULL` o `-1`.
Questo consente di rispettare protocolli diversi, invece di imporre zero per
qualsiasi errore nativo.

Un semplice `throw` JavaScript continua invece a seguire il protocollo
preesistente: messaggio registrato, error handler oppure tentativo di warning e ritorno
azzerato. Non diventa automaticamente un payload nativo e non attiva
`onError` se nessuno ha chiamato `setNativeError`.
I metodi `setErrorHandler` e `getLastError` del wrapper
restano distinti dal nuovo trasporto opaco.

### 14.5. Ownership, rilascio e limiti

Gli hook devono essere funzioni C compatibili con le firme dichiarate:
non devono lanciare eccezioni ne eseguire JavaScript. Le precondizioni del
runtime applicativo, incluso lo stato iniziale del thread chiamante, devono
essere rispettate dall'integratore; il core non puo verificarle.

Gli indirizzi sono grezzi. Conservare sia il wrapper callback sia gli owner
delle librerie che contengono gli hook fino al ritorno di tutti i chiamanti.
Ne l'oggetto opzioni ne i `BigInt` costituiscono un lease automatico sul codice
nativo. `ref` e `unref` continuano a riguardare soltanto l'event loop.

`ThreadSafeCallback::Release` rifiuta il rilascio esplicito quando il contesto
e configurato e `active_calls` e diverso da zero. La guardia vale anche per
`Symbol.dispose`, che chiama direttamente il `release` nativo. Non estende la stessa regola a
qualsiasi callback ordinario e non rende sicura una chiusura concorrente
arbitraria: occorre ancora fermare i produttori C e conservarne gli owner.

Il ciclo di vita della TSFN trattiene lo stato condiviso fino al finalizzatore,
dopo lo svuotamento della coda, anche se il wrapper viene raccolto dal GC.
Lo slot statico AOT di un `threadSafeCallback` appartiene a quello stato (condiviso
in un pool da 4096 slot condiviso dai thread dello stesso binario, configurabile a compilazione con
`CTYPES_MAX_CALLBACKS` / `AOTFFI_MAX_CALLBACKS`; l'esaurimento solleva `Failed to allocate FFI closure`):
`release()` non lo ricicla subito nella free-list, perché un thread esterno può trovarsi nel trampoline. Ogni ingresso in `aotffi_cb_dispatch` mantiene vivo il descrittore dello slot tramite il contatore atomico `in_flight` e blocca `ThreadSafeCallbackState` via `weak_ptr::lock()`; lo slot viene restituito al pool solo quando terminano sia l'ultimo owner (wrapper e TSFN) sia l'ultima chiamata nativa in volo.
Fino ad allora un'invocazione dopo il rilascio
restituisce zero senza eseguire JS, invece di raggiungere uno slot riassegnato
a un altro callback. Questo non sostituisce il protocollo
applicativo di arresto dei chiamanti C.

L'estensione non acquisisce automaticamente il contesto sul thread host.
Senza un wakeup del consumer che rientri sul thread corretto e invochi `drain`,
non elabora la coda mentre quel thread e bloccato e non risolve il deadlock.
Non aggiunge Python, GIL, subinterpreti o un nuovo scheduler al core.

Fonti: [callback.cc](./src/callback/callback.cc), [callback.h](./src/callback/callback.h),
[callback_threadsafe.cc](./src/callback/callback_threadsafe.cc), [closure_binding.cc](./src/callback/closure_binding.cc),
[callback.js](./lib/call/callback/callback.js), [index.js](./lib/index.js),
[conversions.js](./lib/call/callback/conversions.js), [dichiarazioni TypeScript](./lib/index.d.ts),
[test del contesto](./tests/node_specific/test_callback_native_context.js) e
[fixture C](./tests/fixtures/ctypes_test_fixture.c).

## 15. Chiusura della libreria e rilascio delle risorse

```mermaid
flowchart TD
    CLOSE["CDLL.close oppure Symbol.dispose"]
    ACTIVE{"Chiamate associate ancora attive?"}
    REFUSE["Errore; libreria ancora aperta"]
    OPEN{"Library logicamente aperta?"}
    VIEWS{"Altri owner del LibraryHandle, per esempio viste in_dll?"}
    UNLOAD["FreeLibrary oppure dlclose per handle posseduti"]
    DEFER["Rilascia il riferimento del wrapper senza scaricare fisicamente"]
    CLOSED["Invalida Library"]
    CACHE["Svuota solo la cache func del wrapper"]
    LATER["Ultima vista o owner rilasciato"]
    DESTROY["Distruttore: rilascia l'handle OS se posseduto, segnala errori su stderr"]
    CLOSE --> ACTIVE
    ACTIVE -->|"Si"| REFUSE
    ACTIVE -->|"No"| OPEN
    OPEN -->|"No, già invalida"| CACHE
    OPEN -->|"Si"| VIEWS
    VIEWS -->|"No"| UNLOAD
    UNLOAD -->|"Successo o handle non posseduto"| CLOSED
    UNLOAD -->|"Errore OS"| KEEP["Eccezione: handle, stato e cache invariati"]
    VIEWS -->|"Si"| DEFER --> CLOSED
    CLOSED --> CACHE
    DEFER -.->|"In seguito"| LATER --> DESTROY
```

La chiusura esplicita viene rifiutata durante chiamate sync o async associate
alla Library, comprese quelle accodate su un Executor, e i percorsi che
coinvolgono callback durante la chiamata. Il solo ingresso in un callback non
conta come chiamata associata. Dopo il successo (anche se la libreria era già
chiusa) si svuota la cache di `func`, non la mappa separata dei wrapper per attributo.
Se lo scaricamento immediato OS fallisce, viene propagato l'errore senza
completare la chiusura. Un fallimento dello scaricamento differito viene segnalato
su stderr dal distruttore.

**GC e handle presi in prestito:** come in CPython, la raccolta dal GC di un
oggetto `CDLL` / `Library` **non** chiama `FreeLibrary` / `dlclose` (`~LibraryHandle()`
scarica il modulo solo se è stato richiesto un `close()` esplicito), così gli
indirizzi ottenuti da `symbol()` o `cast()` non diventano mai puntatori pendenti.
Allo stesso modo, una libreria aperta con `{ handle }` (`owned = false`) non viene
mai scaricata da `close()`.

Le funzioni create da una Library trattengono la Library, non una quota
indipendente del `LibraryHandle`, e non ne impediscono la
chiusura esplicita quando non ci sono chiamate attive: dopo la chiusura non
possono piu invocarla. Una vista `in_dll()` trattiene invece un owner del
LibraryHandle sul backing store per mantenere utilizzabile la memoria del simbolo.
Questo non rende nuovamente aperta la Library per nuove chiamate.
Il rilascio di un handle OS non garantisce da solo lo scaricamento fisico:
altri handle o vincoli del loader possono mantenere il modulo residente.

Una funzione creata soltanto da un indirizzo grezzo non partecipa automaticamente
a questi controlli: l'applicazione deve conservare il proprietario del codice.

I callback hanno risorse separate. `release()` rilascia i riferimenti previsti;
lo slot statico AOT di un `callback()` è restituito subito alla free-list solo se non può essere in
uso (sezione 13), quello di un `threadSafeCallback()` resta allo stato condiviso
fino al GC del wrapper e allo svuotamento della coda (sezione 14.5). Non
invocare piu un puntatore dopo il rilascio, anche se il valore numerico è
ancora leggibile; fermare prima i produttori C e attendere il ritorno
dei chiamanti.

Il callable prodotto da `CFUNCTYPE(...)(jsFunction)` rifiuta `release()` mentre
sono attive chiamate eseguite attraverso quel callable. Non trattare questo
contatore come una prova generale che nessun codice C esterno usi il puntatore.

Il callback thread-safe configurato con `nativeContext` ha una guardia distinta:
`release()` viene rifiutato finche il contatore `active_calls` non torna a zero.
Il contatore copre lo scope di dispatch, il ripristino e l'eventuale hook errore,
non l'intero protocollo di arresto della libreria che conserva il puntatore.
Gli indirizzi degli hook non partecipano automaticamente ai controlli di
`Library.close`: mantenere e chiudere i loro owner resta responsabilita
dell'applicazione, come descritto nella sezione 14.

Il distruttore nativo pulisce anche callback raccolti dal GC, ma non puo sapere
se C ne conserva ancora il puntatore. Il tracker opzionale
`NODE_CTYPES_DEBUG_CALLBACKS` può avvertire alla finalizzazione, che non è
garantita. Osserva il `.release()` pubblico strumentato, non `Symbol.dispose`
sul wrapper sottostante; rimuove la registrazione **prima** del
rilascio, perciò anche un tentativo rifiutato può sopprimere l'avviso.
Il tracker non trattiene né rilascia la closure.

Fonti: [library.js](./lib/call/library.js), [library.cc](./src/runtime/library.cc),
[library.h](./src/runtime/library.h), [function.cc](./src/call/function.cc),
[field-access.js](./lib/cdata/aggregates/field-access.js), [callback.cc](./src/callback/callback.cc),
[tracker.js](./lib/call/callback/tracker.js), [ownership.js](./lib/memory/ownership.js),
[funcptr.js](./lib/call/funcptr.js), [callback.js](./lib/call/callback/callback.js).

## 16. Riscontri di verifica

La controverifica confronta diagrammi e testo con i rami dei sorgenti, non
soltanto con il README. I seguenti test esistenti forniscono riscontri sui
comportamenti principali; non ogni guardia o ramo di errore viene esercitato da
questo sottoinsieme.

| Flussi                                           | Riscontro                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1-3: architettura, import e caricamento          | Verifica statica dei grafi DAG ESM e C++20 tramite [check_modules.mjs](./tests/check_modules.mjs) (68 moduli, sottolivelli `cdata/*` e `call/*`, live-binding di `mirror.js`, 112 value export TypeScript) e [check_native_includes.mjs](./tests/check_native_includes.mjs) (45 file C++20, `#pragma once`, zero forward declarations, confinamento Node-API in `napi_fast.h`, isolamento `call/` ↔ `callback/` e sincronia versione `2.21.0` in `npm run test:types`); [test_native_module_resolution.js](./tests/node_specific/test_native_module_resolution.js) verifica radice del pacchetto, `app.asar.unpacked` di Electron, assenza di fallback su `process.cwd()`, fallback `isMusl()` su `EPERM`/`ERR_ACCESS_DENIED` e validazione di `NODE_CTYPES_NATIVE_PATH` |
| 3: lookup per attributo                          | [test_library_lookup.js](./tests/node_specific/test_library_lookup.js) e coppia [test_library_attributes.js](./tests/cpython_parity/calls/test_library_attributes.js)/[.py](./tests/cpython_parity/calls/test_library_attributes.py): identità dei wrapper, `AttributeError` all'accesso di simboli mancanti, `in`, `__getitem__`, probe di protocollo JS (`then`, `toJSON`), `_name`/`_handle`, `{ handle }`, `CDLL(null)`                                                                                                                                                                                                                                                                                     |
| 4: prototipi, COM e paramflags                   | [test_api_pointer_functions.js](./tests/cpython_parity/calls/test_api_pointer_functions.js), [test_prototype_cache.js](./tests/cpython_parity/calls/test_prototype_cache.js), coppie [test_com_methods.js](./tests/cpython_parity/calls/test_com_methods.js)/[.py](./tests/cpython_parity/calls/test_com_methods.py) e [test_paramflags.js](./tests/cpython_parity/calls/test_paramflags.js)/[.py](./tests/cpython_parity/calls/test_paramflags.py), [test_native_call_extensions.js](./tests/node_specific/test_native_call_extensions.js) (inclusi `_cloneAtAddress`, `FastFuncPtr` e caching del fallback dopo accesso a `_ffi` o `errcheck`)                                                                   |
| 5: adattamenti, from_param e owner               | Coppie [test_as_parameter.py](./tests/cpython_parity/calls/test_as_parameter.py)/[.js](./tests/cpython_parity/calls/test_as_parameter.js), [test_from_param.py](./tests/cpython_parity/pointers/test_from_param.py)/[.js](./tests/cpython_parity/pointers/test_from_param.js), [test_parameter_conversions.py](./tests/cpython_parity/calls/test_parameter_conversions.py)/[.js](./tests/cpython_parity/calls/test_parameter_conversions.js), [adattatori Node](./tests/node_specific/test_as_parameter.js), [test_call_lifetime_runtime.js](./tests/node_specific/test_call_lifetime_runtime.js)                                                                                                               |
| 5, 7: scalari, alias, endian e snapshot          | Coppie [test_scalar_marshalling.py](./tests/cpython_parity/calls/test_scalar_marshalling.py)/[.js](./tests/cpython_parity/calls/test_scalar_marshalling.js), [test_platform_aliases.py](./tests/cpython_parity/scalars/test_platform_aliases.py)/[.js](./tests/cpython_parity/scalars/test_platform_aliases.js), [test_byte_swapped_types.py](./tests/cpython_parity/scalars/test_byte_swapped_types.py)/[.js](./tests/cpython_parity/scalars/test_byte_swapped_types.js), [test_pointer_scalars.py](./tests/cpython_parity/scalars/test_pointer_scalars.py)/[.js](./tests/cpython_parity/scalars/test_pointer_scalars.js), [regressioni Node](./tests/node_specific/test_scalar_marshalling.js)                |
| 6-7: sync, fallback e variadici                  | [test_call_fast_path_runtime.js](./tests/node_specific/test_call_fast_path_runtime.js) (puntatori `c_void_p` e `c_char_p`, `CallbackCarrier` e `HasActiveSyncCall()`, `UnaryPointerCall` / `DirectPointerCall` con `BigInt`/`null`/`undefined`/viste e ritorni `CTYPES_STRING`, `readValue` nativo per `c_void_p`/`c_bool`, `Case 4` `c_char_p`, stringhe lunghe/corte e `long_string_hints_`, ingressi specializzati `FastEntry<bool>`, `CoreDirectEntry<AnyScalarReturn|StructReturn>`, `AllInt32Entry`, `ScalarFrameEntry`, `UnaryStringEntry`, `UnaryStructCall`, `ExtraPic` / `compileExtraPic`, `SimpleCData` `#val` non esposti, POD indiretti `24..64 B`, `_callExtra` (`ExtraPointerCall`), `TryExtraFrameCall` (`needs_typed_extras`) e `ConvertEntryExtras`), [test_native_call_extensions.js](./tests/node_specific/test_native_call_extensions.js); benchmark percorsi JS in [benchmark_js_paths.js](./tests/benchmarks/benchmark_js_paths.js), [ab_js_paths.js](./tests/benchmarks/ab_js_paths.js) ([test_benchmark_comparison.js](./tests/node_specific/test_benchmark_comparison.js)) e [benchmark_koffi.js](./tests/benchmarks/benchmark_koffi.js) |
| 6-8, 10: ABI sync/async e firme dedotte          | [test_function_abi.js](./tests/node_specific/test_function_abi.js) e [test_call_async_conversions.js](./tests/node_specific/test_call_async_conversions.js): riferimento C compilato su AArch64 e x86-64 (SysV/Win64, aggregati/HFA `call_fixed.h` ed encoder/reader `compiledScalarSpec`), stack GP/FP, aggregati e HFA, `Structure`/`Union` per valore oltre `argtypes`, `StructInfo::HasAddressFields()` in `PrepareAsyncCall`, stringhe wide variadiche, `callAsync`/`callOn` sempre Promise-rejecting, storage privato, promozioni, soglie inline e rientranza della cache                                                                                                                                                                                                                                                                                               |
| 8-9: async, risultati e hook                     | [test_errcheck_lifetime_runtime.js](./tests/node_specific/test_errcheck_lifetime_runtime.js), [test_result_lifetime_runtime.js](./tests/node_specific/test_result_lifetime_runtime.js) (risultati per invocazione con `_callAsyncResult` e `_callAsyncWithErrcheck`), coppia [test_restype.js](./tests/cpython_parity/calls/test_restype.js)/[.py](./tests/cpython_parity/calls/test_restype.py), [test_native_call_extensions.js](./tests/node_specific/test_native_call_extensions.js) |
| 8.1: Executor e callOn                           | [test_executor_runtime.js](./tests/node_specific/test_executor_runtime.js): un solo thread diverso da quello JavaScript, FIFO ed esattamente una volta, loop libero, pool libuv occupato, conversioni/out/struct/variadici/errcheck come `callAsync`, paramflags, `CFUNCTYPE` e attributi, annullamento in coda e chiamata avviata, `close()` con drain, GC con errcheck rientrante, `worker.terminate()` con `join()` e `NotifyEnvClosing()` su `threadSafeCallback`, opzione `spin`, budget per funzione (`spinLimit`), notifiche coalescenti; per la modalità mirror, eseguire anche con `NODE_CTYPES_NO_EXTERNAL_BUFFERS=1`                                                                                 |
| 10: layout, CField, Union e aggregati            | [test_layout.js](./tests/cpython_parity/aggregates/test_layout.js), [test_struct_by_value.js](./tests/cpython_parity/aggregates/test_struct_by_value.js), coppie [test_field_descriptors.js](./tests/cpython_parity/aggregates/test_field_descriptors.js)/[.py](./tests/cpython_parity/aggregates/test_field_descriptors.py), [test_anonymous_fields.js](./tests/cpython_parity/aggregates/test_anonymous_fields.js)/[.py](./tests/cpython_parity/aggregates/test_anonymous_fields.py), [test_field_assignment.js](./tests/cpython_parity/aggregates/test_field_assignment.js)/[.py](./tests/cpython_parity/aggregates/test_field_assignment.py)                                                                |
| 11-12: puntatori, bounds, alias e mirror         | [test_pointers.js](./tests/cpython_parity/pointers/test_pointers.js), [test_pointer_bounds.js](./tests/node_specific/test_pointer_bounds.js) (bounds sui Buffer del pool, `foreignExtents` O(log N)/O(1), slice disgiunti e overlap), [test_memory_views.js](./tests/node_specific/test_memory_views.js) (viste `readonly`, occultamento `.buffer`/`.parent`, facciata per callback e `setFromHex`/`setFromBase64`); per verificare il percorso mirror, usare `NODE_CTYPES_NO_EXTERNAL_BUFFERS=1`                                                                                                                                                                                                                              |
| 6, 8, 11: buffer staccati in chiamata            | [test_call_lifetime_runtime.js](./tests/node_specific/test_call_lifetime_runtime.js): `qsort` con comparatore che stacca l'array (callback ordinari e thread-safe), controllo positivo senza distacco, `callAsync` con Buffer, typed array, DataView e ArrayBuffer staccati, viste fuori dai limiti dopo la riduzione di un `ArrayBuffer` ridimensionabile (sync con callback, `callAsync`, `callOn` con `Executor({ spin: 0 })`), riduzioni che lasciano la vista nei limiti e viste vuote                                                                                                                                                                                                                     |
| 6, 8: memoria del risultato                      | [test_result_lifetime_runtime.js](./tests/node_specific/test_result_lifetime_runtime.js): Buffer sincrono raw riusato, sostituzione dopo `transfer()` in assenza di `SharedArrayBuffer`, getter rientranti, padding e risultati asincroni indipendenti. [test_function_abi.js](./tests/node_specific/test_function_abi.js): buffer di ritorno allineati a 32, 64 e 128 byte in sync, `callAsync` e `callOn` (x86-64, fixture `fixture_store_own_address`). |
| 10: `_align_` e setter `StructType`              | Coppia [test_aligned_structures.js](./tests/cpython_parity/stdlib/test_aligned_structures.js)/[.py](./tests/cpython_parity/stdlib/test_aligned_structures.py) (`test_align_integer_kinds`), [test_aggregate_layout_internals.js](./tests/node_specific/test_aggregate_layout_internals.js): opzione `align` delle definizioni funzionali, setter che rifiuta la memoria staccata dalla conversione e azzera i campi omessi                                                                                                                                                                                                                                                                                      |
| 10-11, 13: parità 2.16.1                         | Coppie [test_simplesubclasses.js](./tests/cpython_parity/stdlib/test_simplesubclasses.js)/[.py](./tests/cpython_parity/stdlib/test_simplesubclasses.py), [test_endian_arrays.js](./tests/cpython_parity/aggregates/test_endian_arrays.js)/[.py](./tests/cpython_parity/aggregates/test_endian_arrays.py), [test_pointers.js](./tests/cpython_parity/pointers/test_pointers.js)/[.py](./tests/cpython_parity/pointers/test_pointers.py), [test_callbacks.js](./tests/cpython_parity/calls/test_callbacks.js)/[.py](./tests/cpython_parity/calls/test_callbacks.py) (`test_bool_result_truth`); [test_memory_views.js](./tests/node_specific/test_memory_views.js) per `util.inspect` delle viste in sola lettura |
| 13-14: callback e thread esterni                 | [test_callback_runtime.js](./tests/node_specific/test_callback_runtime.js), [test_call_lifetime_runtime.js](./tests/node_specific/test_call_lifetime_runtime.js), [test_callback_release.js](./tests/node_specific/test_callback_release.js) (`release()` di un `threadSafeCallback` mentre thread nativi lo chiamano, pinning dell'addon dopo uscita/terminazione dell'unico `Worker` e rollback `noexcept` su costruttori rientranti), coppia [test_callbacks.js](./tests/cpython_parity/calls/test_callbacks.js)/[.py](./tests/cpython_parity/calls/test_callbacks.py)                                                                                                                                                                                                                                                        |
| 13: pool degli snapshot e viste callback         | [test_callback_runtime.js](./tests/node_specific/test_callback_runtime.js): snapshot slab-offset indipendenti attraverso rotazione e rientro, isolamento dei bounds puntatore su `SlabBytes` (`[kBoundedView]`), `StructCallbackView.prototype.toJSON`, preservazione dei costruttori custom `Structure`/`Union` e delle sottoclassi `ctypes.Array`, temporanei assenti dal pool degli snapshot, ripristino dopo `transfer()` sul pool nativo, `_buffer` lazy e validazione CPython in scrittura su `FastArrayView`, snapshot sovra-allineati su allocatore nativo, rifiuto di `Buffer` su `CType.POINTER` (anche via `Library.callback()`)                                                                                                                                                                                                                                                                                        |
| 13-14: ABI callback                              | [test_callback_abi.js](./tests/node_specific/test_callback_abi.js): caller C indipendenti per callback ordinari e thread-safe, scalari, registri/stack, aggregati e HFA, contesti e snapshot indipendenti, 100.000 callback in una chiamata e callback di chiamate annidate (budget di 2048 scope), risultati Number interi fuori range ridotti modulo 2^64 e NaN/infiniti rifiutati, anche con `callAsync`                                                                                                                                                                                                                                                                                                     |
| 14: hook nativi, payload e rientranza            | [test_callback_native_context.js](./tests/node_specific/test_callback_native_context.js), con stato thread-local in [ctypes_test_fixture.c](./tests/fixtures/ctypes_test_fixture.c)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 14: contratti TypeScript (`skipLibCheck: false`) | [typings.ts](./tests/types/typings.ts): verifica strict dell'intero [index.d.ts](./lib/index.d.ts) con `skipLibCheck: false` (`npm run test:types`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 1, 6, 13-14: libreria standalone `deps/aotffi`   | `npm run test:aotffi`: le [cinque suite native](./deps/aotffi/guides/testing.md) usano lo stesso runner (`--list` o nome del gruppo). Coprono classificazione cross-ABI e modello dati LP64/LLP64, immutabilità dei layout, chiamate e callback confrontate con fixture C11 indipendenti, variadiche, `long double`, ritiro concorrente degli slot, allineamento sotto UBSan e consumer Windows protetto da Control Flow Guard (`/guard:cf`). |
| 15: close, GC e ownership dei simboli            | [test_library_views.js](./tests/node_specific/test_library_views.js), [test_call_lifetime_runtime.js](./tests/node_specific/test_call_lifetime_runtime.js), coppia [test_library_loading.js](./tests/cpython_parity/platform/test_library_loading.js)/[.py](./tests/cpython_parity/platform/test_library_loading.py)                                                                                                                                                                                                                                                                                                                                                                                            |

Per il flusso 5, le prove accoppiate verificano anche l'ordine di conversione,
l'arresto al primo errore, l'assenza di scritture C dopo un rifiuto e il contesto
dell'argomento nelle eccezioni di `from_param`, incluso `ArgumentError`.
I getter stateful possono rivisitare lo stesso oggetto: il comportamento
ricorsivo e intenzionale e non richiede un rilevamento esplicito dei cicli.
La corrispondenza dei nomi dei casi non dimostra da sola la parita semantica:
servono asserzioni equivalenti eseguite su entrambi i runtime.

Le coppie scalari verificano l'assenza di letture dei getter `.value`
ridefiniti, con e senza `argtypes`, lo snapshot prima degli adattatori
successivi e i risultati `from_param` di classi diverse con lo stesso kind.
Le regressioni Node aggiungono copertura di API, async, errcheck, rientranza,
GC, storage sostituito e reader ridefiniti. Le viste swapped e il percorso
mirror restano verifiche Node: non costituiscono da soli una certificazione
CPython per quelle combinazioni.

Le regressioni delle firme dedotte e variadiche attraversano le soglie di
`SimpleCall`, dei metadati extra e degli slot inline. Verificano anche promozioni,
numeri larghi e non finiti, snapshot prima degli adattatori e rientri che
occupano o sostituiscono altre firme in cache.
Il caso Darwin ARM64 non è più un TODO: `test_function_abi.js` chiama la
fixture sia in sincrono sia con `callAsync` e confronta i risultati con i
valori attesi nei due casi di allineamento descritti nella sezione 6.

La matrice lifetime Node incrocia `.func()`, attributi e `CFUNCTYPE` legati alla
libreria con chiamate sync/async, errori di conversione, costruttori del risultato
e hook che sollevano eccezioni. Verifica anche rientranza nello stesso callable,
rilascio degli owner e riuso dopo un errore, senza equiparare le diverse regole
di cattura dei converter o attribuire ownership ai semplici indirizzi grezzi.
Le prove GC e di scheduling Node non sono una certificazione del GC di CPython.

Le regressioni dedicate a `nativeContext` verificano indirizzi
rifiutati, percorso host senza sospensione, batch di 16 chiamate `callAsync`
con risultati distinti, ripristino dello stato thread-local, rilascio attivo
rifiutato, payload fuori invocazione o duplicati, errori distinti e rientro
nello stesso callback. La fixture conserva e ripristina anche lo stato
precedente delle chiamate annidate. Non richiede Python.
Il drain viene esercitato senza lasciare girare l'event loop, con 16 richieste,
rientro nel drain, notifiche sul chiamante sospeso e payload distinti.
Le consegne TSFN successive non duplicano l'esecuzione.
Un caso dedicato usa uno stato salvato nullo e verifica il ripristino prima
del ritorno del risultato oppure dell'installazione dell'errore, oltre al
percorso host senza sospensione e al successivo riuso con stato non nullo.
Le forme a oggetto coprono attributi, `.func()`, `CFUNCTYPE` da indirizzo e
handle di basso livello mescolati ai `BigInt`; verificano lo snapshot degli
indirizzi, getter falliti senza mascherarne l'errore e rifiuto dei wrapper JS.
Le prove GC confrontano owner usati e funzioni non usate: gli hook restano vivi
durante l'uso e diventano raccoglibili dopo rilascio e cleanup TSFN.

I test dedicati non provocano tutti i possibili fallimenti di accodamento,
shutdown dell'environment o scaricamento scorretto delle librerie: il cleanup
di quei rami viene descritto in base agli scope presenti nel sorgente, non
come una certificazione runtime esaustiva.

La validazione sintattica dei blocchi usa il parser Mermaid: non sostituisce
la verifica semantica dei percorsi C++/JavaScript o la revisione del rendering.
Le prove runtime su un singolo OS e architettura non certificano gli altri
target supportati.

## Altri riferimenti

- [README](./README.md): esempi e contratto pubblico delle API.
- [Dichiarazioni TypeScript](./lib/index.d.ts): firme pubbliche.
- [Flussi node-cryptoki](../@node-ctypes/node-cryptoki/FLOWS.md) (checkout locale separato): applicazione del
  binding a PKCS #11; la sua coda high-level non appartiene a node-ctypes.
