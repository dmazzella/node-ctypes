#pragma once

#include "call/call_types.h"
#include "runtime/foreign_fault.h"
#include "runtime/library.h"
#include "runtime/napi_fast.h"

namespace ctypes {

#if defined(_MSC_VER)
// I buffer inline di ritorno e stringhe richiedono alignas(16); il padding della classe è voluto.
#pragma warning(push)
#pragma warning(disable : 4324)
#endif

// Wrapper per una funzione C chiamabile da JavaScript
class FFIFunction : public Napi::ObjectWrap<FFIFunction> {
  // Campi caldi di dispatch per-call raggruppati nelle prime cache-line (prima di
  // native_plan_, CallScratch e inline_strings_[512]).
  void* fn_ptr_ = nullptr;
  CTypesAddon* addon_ = nullptr;
  Library* library_ = nullptr;
  uint32_t call_depth_ = 0;
  CType return_type_ = CType::CTYPES_VOID;
  bool simple_call_ = false;
  bool entry_defer_ = false;
  bool entry_allow_fixed_box_ = true;
  bool capture_last_error_ = false;
  bool capture_errno_ = false;
  bool struct_as_buffer_ = false;
  bool scalar_as_buffer_ = false;
  bool raw_call_ = false;
  bool struct_result_shared_ = false;
  bool has_string_args_ = false;
  bool has_explicit_name_ = false;
  bool needs_large_scratch_ = false;
  uint8_t unary_struct_size_ = 0;  // Layout già finalizzato per UnaryStructCall.
  std::vector<CType> arg_types_;
  uint8_t* struct_result_data_ = nullptr;
  void* numeric_return_ptr_ = nullptr;
  std::array<void*, 2> numeric_fast_args_{};
  NativeCallState native_plan_;

 public:
  static Napi::Function GetClass(Napi::Env env);

  FFIFunction(const Napi::CallbackInfo& info);
  ~FFIFunction();

  Napi::Value Call(const Napi::CallbackInfo& info);
  Napi::Value CallAsync(const Napi::CallbackInfo& info);
  Napi::Value CallAsyncResult(const Napi::CallbackInfo& info);
  Napi::Value CallChecked(const Napi::CallbackInfo& info);
  Napi::Value CallAsyncChecked(const Napi::CallbackInfo& info);
  Napi::Value SetAsyncResultHandler(const Napi::CallbackInfo& info);
  // callOn(call, ...args) e _callOnWithErrcheck(call, handler, ...args): la
  // chiamata va sull'Executor di `call` ({ executor, signal, job }), un oggetto
  // della singola invocazione che riceve l'id del job.
  Napi::Value CallOn(const Napi::CallbackInfo& info);
  Napi::Value CallOnChecked(const Napi::CallbackInfo& info);
  Napi::Value MakeCheckedCall(const Napi::CallbackInfo& info);
  // _makeEntry(fallback, name): la funzione restituita da CDLL.func (vedi
  // FastEntry); _setEntryDefer(bool): tutte le chiamate al fallback (errcheck).
  Napi::Value MakeEntry(const Napi::CallbackInfo& info);
  Napi::Value SetEntryDefer(const Napi::CallbackInfo& info);
  Napi::Value InitNumericCall(Napi::Env env);
  Napi::Value CompileExtraPic(Napi::Env env, const Napi::Array& extra_types_arr, uint32_t word_pair_mask);
  Napi::Value CloneAtAddress(const Napi::CallbackInfo& info);
  Napi::Value MakeFastFuncPtr(const Napi::CallbackInfo& info);
  Napi::Value UpdateFastFuncPtr(const Napi::CallbackInfo& info);
  Napi::Value InstallFastAsync(const Napi::CallbackInfo& info);

  // ==========================================================================
  // CallContext — mutable state shared tra le fasi di Call().
  // Oggi è usato solo dal path sincrono. Le fasi sono 4 helper privati:
  //   1. MarshalArguments      — loop di marshalling per-argomento
  //   2. SelectReturnPtr       — gestisce il return buffer per struct/array grandi
  //   3. CaptureErrorState     — snapshot di errno/GetLastError al ritorno da C
  //   4. FinalizeCall          — conversione del ritorno + errcheck
  // La selezione della firma extra resta nel frame della chiamata per
  // mantenere vivi gli array SBO dei tipi e dei valori dedotti.
  // ==========================================================================
  struct CallContext {
    Napi::Env env;
    const FunctionArguments& info;
    size_t argc = 0;
    size_t expected_argc = 0;
    const abi::CallPlan* plan = nullptr;
    ExtraCallCache* cache_entry = nullptr;
    size_t num_extra = 0;
    // Prefisso numerico extra gia' copiato negli slot inline durante l'inferenza.
    size_t num_marshaled_extra = 0;
    // Puntatore al primo elemento dell'array di tipi extra (che risiede
    // su stack o heap nel frame di Call()). Valido solo se need_reprep.
    const CType* extra_types_ptr = nullptr;
    const Napi::Value* extra_values = nullptr;
    // Layout delle strutture extra (dello slot della firma), per posizione extra.
    std::span<const std::shared_ptr<StructInfo>> extra_structs{};
    uint8_t* arg_storage = nullptr;
    void** arg_values = nullptr;
    void* return_ptr = nullptr;
    // Stato della singola chiamata (stack di Call() o scratch dell'istanza):
    // mai condiviso con una chiamata rientrante.
    CallScratch* scratch = nullptr;
    char* inline_strings = nullptr;
    size_t inline_string_offset = 0;
    size_t heap_string_offset = 0;
    ReturnValue* return_value = nullptr;
    const Napi::Function* errcheck = nullptr;
  };

  // Lega la funzione alla libreria da cui proviene: la libreria resta caricata
  // finché la funzione è viva, e le chiamate dopo close() sono un errore.
  void AttachLibrary(Napi::Object library);
  Napi::Value GetName(const Napi::CallbackInfo& info);
  Napi::Value GetAddress(const Napi::CallbackInfo& info);
  Napi::Value SetErrcheck(const Napi::CallbackInfo& info);

  // Helper statici condivisi tra Call() sincrona e le chiamate asincrone
  [[nodiscard]] static CType InferTypeFromJS(const Napi::Value& val, size_t arg_index = 0);
  [[nodiscard]] static CType VariadicNumberType(double d);
  // Tipo e valore di un argomento oltre gli argtypes.
  [[nodiscard]] static VariadicValue InferVariadic(const Napi::Value& val, size_t arg_index, size_t named);
  [[nodiscard]] Napi::Value ConvertReturn(Napi::Env env,
                                          void* return_data,
                                          CType type,
                                          const std::shared_ptr<StructInfo>& struct_info,
                                          const std::shared_ptr<ArrayInfo>& array_info,
                                          bool struct_as_buffer,
                                          bool scalar_as_buffer = false);
  // memory: se non nullo, true quando l'argomento era memoria JS (Buffer o
  // ArrayBuffer passato a un intero a 64 bit, estensione node-ctypes).
  [[nodiscard]] static inline bool MarshalPrimitive(const Napi::Value& val,
                                                    CType type,
                                                    uint8_t* slot,
                                                    bool* memory = nullptr);
  // Converte l'argomento `index` di tipo scalare come la chiamata, senza
  // eseguirla: ArgumentError se la chiamata lo rifiuterebbe. Non esegue
  // JavaScript (nessun valueOf). Il wrapper JS converte così ogni argomento
  // prima del successivo, come Python (from_param e conversione in C per
  // argomento). Restituisce il valore C come primitivo JS, che la chiamata
  // riconverte allo stesso valore: la conversione è completa anche se codice
  // eseguito dopo modifica l'originale (un Buffer per c_char). La memoria
  // passata per indirizzo (Buffer per un intero a 64 bit) resta il valore originale.
  [[nodiscard]] static Napi::Value CheckArgument(Napi::Env env, size_t index, CType type, const Napi::Value& val);
  // In sincrona avanza arg_index all'ultimo argomento convertito (o a quello che ha lanciato).
  void MarshalStructArg(Napi::Env env,
                        const Napi::Value& val,
                        size_t& arg_index,
                        const std::shared_ptr<StructInfo>& struct_info,
                        uint8_t* slot,
                        void** arg_value_ptr,
                        std::vector<std::vector<uint8_t>>& large_buffers,
                        CallContext* sync,
                        std::vector<size_t>* large_indices = nullptr,
                        std::vector<Napi::ObjectReference>* owners = nullptr,
                        std::vector<Napi::ObjectReference>* copied = nullptr);
  static void MarshalArrayArg(Napi::Env env,
                              const Napi::Value& val,
                              size_t arg_index,
                              const std::shared_ptr<ArrayInfo>& array_info,
                              uint8_t* slot,
                              void** arg_value_ptr,
                              std::vector<std::vector<uint8_t>>& large_buffers,
                              std::vector<size_t>* large_indices,
                              std::vector<Napi::ObjectReference>* owners = nullptr);

 private:
  bool PrepareCall(Napi::Env env);
  [[nodiscard]] bool PrepareFFI(Napi::Env env);
  [[nodiscard]] bool PrepareAsyncFFI(Napi::Env env,
                                     size_t argc,
                                     std::span<const CType> extra_types,
                                     std::span<const std::shared_ptr<StructInfo>> extra_structs,
                                     NativeAsyncCallState& state);

  // Ingresso della funzione `call` propria dell'istanza: l'FFIFunction* è il
  // dato N-API della funzione, quindi il percorso caldo evita il napi_unwrap di InstanceMethod.
  // Capacità iniziale secondo la firma: 2, 4, 8, 16 o 32 (kMaxSimpleArgs) slot.
  // napi_get_cb_info scrive undefined negli slot oltre argc.
  template <size_t Capacity, bool PublicCheck = false>
  static napi_value FastCall(napi_env env, napi_callback_info info);
  template <size_t Capacity, int ShortArity = -1, typename T = int32_t>
  CTYPES_NOINLINE static napi_value FastEntry(napi_env env, napi_callback_info info) noexcept;
  template <typename T>
  static napi_value NullaryEntry(napi_env env, napi_callback_info info) noexcept;
  template <typename T, bool PublicCall = false, bool RawCall = false>
  static napi_value UnarySameEntry(napi_env env, napi_callback_info info) noexcept;
  template <typename T>
  CTYPES_NOINLINE static napi_value UnarySameObjectOrSlow(napi_env env,
                                                          napi_callback_info info,
                                                          FFIFunction* self,
                                                          napi_value arg0,
                                                          size_t argc) noexcept;
  template <typename T>
  CTYPES_NOINLINE static napi_value UnarySameCapturedEntry(napi_env env, FFIFunction* self, T arg) noexcept;
  template <typename T, bool PublicCall = false, bool RawCall = false>
  static napi_value BinarySameEntry(napi_env env, napi_callback_info info) noexcept;
  template <typename T>
  CTYPES_NOINLINE static napi_value BinarySameObjectOrSlow(napi_env env,
                                                           napi_callback_info info,
                                                           FFIFunction* self,
                                                           const napi_value* argv,
                                                           size_t argc) noexcept;
  template <typename T>
  CTYPES_NOINLINE static napi_value BinarySameCapturedEntry(napi_env env, FFIFunction* self, T arg0, T arg1) noexcept;
  template <typename R, size_t Arity>
  static napi_value CoreDirectEntry(napi_env env, napi_callback_info info) noexcept;
  template <typename R>
  CTYPES_NOINLINE static napi_value CoreDirectEntrySlow(napi_env env, napi_callback_info info) noexcept;
  template <size_t Capacity>
  static napi_value AllInt32Entry(napi_env env, napi_callback_info info) noexcept;
  template <size_t Capacity>
  CTYPES_NOINLINE static napi_value AllInt32EntrySlow(napi_env env, napi_callback_info info) noexcept;
  template <size_t Capacity>
  static napi_value ScalarFrameEntry(napi_env env, napi_callback_info info) noexcept;
  template <size_t Capacity>
  CTYPES_NOINLINE static napi_value ScalarFrameEntrySlow(napi_env env, napi_callback_info info) noexcept;
  static napi_value InferredEntry(napi_env env, napi_callback_info info) noexcept;
  template <typename Frame>
  napi_value MatchInferredExtras(napi_env env,
                                 ExtraCallCache& plan,
                                 std::span<napi_value> args,
                                 Frame& frame,
                                 bool& matched) noexcept;
  napi_value MatchVariadicExtras(napi_env env,
                                 ExtraCallCache& plan,
                                 size_t fixed_argc,
                                 std::span<const napi_value> extra_args,
                                 aotffi::DirectCallFrame& frame,
                                 bool& matched) noexcept;
  CTYPES_NOINLINE static napi_value InferredEntryWithArgs(napi_env env,
                                                          napi_callback_info info,
                                                          FFIFunction* self,
                                                          std::span<napi_value> preloaded,
                                                          size_t preloaded_argc) noexcept;
  CTYPES_NOINLINE static napi_value InferredEntryWithSelf(napi_env env,
                                                          napi_callback_info info,
                                                          FFIFunction* self) noexcept;
  CTYPES_NOINLINE static napi_value VariadicFrameEntryWithCount(napi_env env,
                                                                napi_callback_info info,
                                                                FFIFunction* self,
                                                                size_t argc,
                                                                std::span<const napi_value> preloaded = {}) noexcept;
  template <typename R>
  static napi_value UnaryStringEntry(napi_env env, napi_callback_info info) noexcept;
  CTYPES_NOINLINE static napi_value UnaryStringEntrySlow(napi_env env, napi_callback_info info) noexcept;
  CTYPES_NOINLINE static napi_value UnaryStringCapturedEntry(napi_env env, FFIFunction* self, const char* str) noexcept;
  // VerifiedView: `_callView` del wrapper JS, che ha appena letto byteLength
  // diverso da zero (vedi napi_fast::TryVerifiedViewData); altrimenti `call`.
  template <bool VerifiedView, typename R>
  static napi_value UnaryPointerCall(napi_env env, napi_callback_info info) noexcept;
  template <bool VerifiedView>
  CTYPES_NOINLINE static napi_value UnaryPointerCallSlow(napi_env env, napi_callback_info info) noexcept;
  CTYPES_NOINLINE static napi_value UnaryPointerCapturedCall(napi_env env,
                                                             FFIFunction* self,
                                                             void* ptr,
                                                             bool memory,
                                                             const napi_value* args) noexcept;
  template <bool ReturnsStruct>
  static napi_value UnaryStructCall(napi_env env, napi_callback_info info);
  static napi_value DirectPointerCall(napi_env env, napi_callback_info info) noexcept;
  CTYPES_NOINLINE static napi_value DirectPointerCallSlow(napi_env env, napi_callback_info info) noexcept;
  static napi_value ExtraPointerCall(napi_env env, napi_callback_info info) noexcept;
  CTYPES_NOINLINE static napi_value ExtraPointerCallSlow(napi_env env, napi_callback_info info) noexcept;
  // Percorso generico di UnaryPointerCall e DirectPointerCall, con gli
  // argomenti extra già presi (TakeTypedExtras): SimpleCall o CallFromInfo.
  napi_value PointerCallFallback(napi_env env,
                                 napi_callback_info info,
                                 std::span<napi_value> args,
                                 size_t argc,
                                 TypedExtras typed,
                                 bool try_extra_frame = true);
  // UnaryPointerCall con argomenti extra in attesa: li prende e passa a PointerCallFallback.
  CTYPES_NOINLINE napi_value PendingPointerCall(napi_env env,
                                                napi_callback_info info,
                                                std::span<napi_value> args,
                                                size_t argc);
  // Come PointerCallFallback, per una chiamata con strutture extra
  // (TypedExtras::structs): la sola istanza di SimpleCall che le converte,
  // fuori linea, così le altre restano invariate.
  CTYPES_NOINLINE napi_value
  StructExtrasCall(napi_env env, napi_callback_info info, std::span<napi_value> args, size_t argc, TypedExtras typed);
  napi_value CallEntryFallback(napi_env env, napi_callback_info info);
  [[nodiscard]] bool NeedsEntryFallback(const Napi::CallbackInfo& info) const;
  Napi::Value CallFromInfo(const Napi::CallbackInfo& info, TypedExtras typed = {});
  static Napi::Value FastCheckedCall(const Napi::CallbackInfo& info);
  static napi_value FastCallAsync(napi_env env, napi_callback_info info);
  static napi_value FastCallAsyncResult(napi_env env, napi_callback_info info);
  void InstallFastCall(Napi::Env env);
  napi_callback SelectNullaryFastEntry(napi_callback default_callback) const noexcept;
  napi_callback SelectScalarFastEntry(napi_callback default_callback) const noexcept;
  napi_callback SelectUnarySameCall(bool public_call) const noexcept;
  napi_callback SelectBinarySameCall(bool public_call) const noexcept;
  napi_callback SelectPointerFastEntry(napi_callback default_callback) const noexcept;
  napi_callback SelectDirectCallEntry(napi_callback default_callback,
                                      napi_callback& aux_callback,
                                      const char*& aux_name) noexcept;
  CTYPES_NOINLINE bool SimpleEntryCall(const RawArguments& info, Napi::Value& result, bool* needs_js);
  const std::string& EnsureName();

  // Firma semplice (vedi SimpleCall): scalari, puntatori, stringhe e piccoli
  // aggregati negli slot inline. Calcolato in PrepareCall.
  static constexpr size_t kMaxSimpleArgs = ctypes::kMaxSimpleArgs;
  // Argomenti letti da FastCall con la prima napi_get_cb_info.
  static constexpr size_t kFastCallArgs = 8;
  static constexpr size_t kMaxSimpleStructReturn = 64;
  // Percorso veloce delle firme semplici; false (senza effetti) se un
  // argomento richiede Call() (per esempio una chiamata rientrante).
  // Entry: dalla funzione d'ingresso, false anche per un oggetto o una
  // funzione, e allora *needs_js è true (il wrapper JS deve convertirlo).
  // Sempre espansa: con più chiamanti gcc ne farebbe una copia fuori linea
  // (+10% sulle chiamate brevi). WithStructExtras: converte anche le strutture
  // extra di `typed` (solo da StructExtrasCall); senza, typed.structs è nullptr.
  template <ArgumentList Args,
            bool HasErrcheck = true,
            bool Entry = false,
            bool WithStructExtras = false,
            bool CheckExtraFrame = true>
  [[nodiscard]] CTYPES_ALWAYS_INLINE bool SimpleCall(const Args& info,
                                                     Napi::Value& result,
                                                     const Napi::Function* errcheck,
                                                     bool* needs_js = nullptr,
                                                     TypedExtras typed = {});
  template <ArgumentList Args, bool HasErrcheck, bool Entry = false>
  [[nodiscard]] CTYPES_NOINLINE bool TryExtraFrameCall(
    Napi::Env env,
    const Args& info,
    size_t argc,
    size_t expected_argc,
    Napi::Value& result,
    const Napi::Function* errcheck,
    TypedExtras typed,
    std::span<uint64_t, TypedExtras::kMaxPositions>* entry_snapshot = nullptr,
    TypedExtras* out_typed = nullptr,
    bool* out_convert_failed = nullptr);
  // Copia una stringa lunga in scratch_.strings da heap_offset; std::nullopt
  // se il valore non è una stringa.
  [[nodiscard]] std::optional<size_t> CopyStringToScratch(const Napi::Value& val, size_t heap_offset);
  // Copia una stringa wide lunga in scratch_.strings (allineata a wchar_t);
  // false se il valore non è una stringa.
  [[nodiscard]] bool CopyWideToScratch(const Napi::Value& val,
                                       size_t arg_index,
                                       uint8_t* slot,
                                       size_t& heap_offset,
                                       uint32_t& long_strings);
  // c_wchar_p di SimpleCall in inline_strings_ o scratch_.strings;
  // false se l'argomento richiede Call() / wrapper JS.
  [[nodiscard]] bool InlineWideArgument(const Napi::Value& val,
                                        size_t arg_index,
                                        uint8_t* slot,
                                        size_t& string_offset,
                                        size_t& heap_offset,
                                        uint32_t& long_strings);
  template <typename Args, bool HasErrcheck = true>
    requires(std::same_as<Args, Napi::CallbackInfo> || std::same_as<Args, FunctionArguments>)
  Napi::Value InvokeCall(const Args& info, const Napi::Function* errcheck, TypedExtras typed = {});
  Napi::Value CallArguments(const FunctionArguments& info, const Napi::Function* errcheck, TypedExtras typed = {});
  // Sul pool libuv, o sull'Executor di `call` (callOn).
  Napi::Value CallAsyncArguments(const FunctionArguments& info,
                                 const Napi::Function* errcheck,
                                 const Napi::Object* call = nullptr,
                                 TypedExtras typed = {},
                                 bool use_cached_result_handler = false);
  // Il codice di _setTypedExtras e i layout di _setStructExtras valgono solo
  // per la chiamata che il wrapper JS fa subito dopo: li prende (azzerandoli)
  // ogni ingresso che riceve argomenti convertiti dal JavaScript, prima di
  // qualunque codice JS. `structs` possiede i layout per tutta la chiamata
  // (una chiamata rientrante prende i propri); quelli registrati
  // (_registerStructExtras) restano della funzione. `argc`: gli argomenti
  // convertiti ricevuti; uno stato per un altro numero di argomenti (una
  // chiamata mai partita, es. lo spread oltre il limite dello stack) è scartato.
  [[nodiscard]] TypedExtras TakeTypedExtras(std::unique_ptr<StructExtras>& structs, size_t argc) noexcept {
    if (numeric_call_ != nullptr) {
      *numeric_call_->ctrl &= ~NumericCall::kHasPendingExtras;
    }
    if (extra_pic_ != nullptr) {
      *extra_pic_->ctrl &= ~NumericCall::kHasPendingExtras;
    }
    structs = std::move(pending_struct_extras_);
    const StructExtras* const registered = std::exchange(pending_struct_set_, nullptr);
    const uint64_t code = std::exchange(pending_typed_extras_, 0);
    if (const size_t tag = std::exchange(pending_extras_argc_, kAnyExtrasArgc); tag != argc && tag != kAnyExtrasArgc)
      [[unlikely]] {
      structs.reset();
      return {};
    }
    return {code, nullptr, structs != nullptr ? structs.get() : registered};
  }
  // Stato in attesa per una chiamata con `argc` argomenti: quello rimasto da
  // una chiamata con un altro numero di argomenti è scartato.
  void TagPendingExtras(size_t argc) noexcept {
    if (numeric_call_ != nullptr) {
      *numeric_call_->ctrl |= NumericCall::kHasPendingExtras;
    }
    if (extra_pic_ != nullptr) {
      *extra_pic_->ctrl |= NumericCall::kHasPendingExtras;
    }
    if (pending_extras_argc_ != argc) {
      pending_typed_extras_ = 0;
      pending_struct_extras_.reset();
      pending_struct_set_ = nullptr;
      pending_extras_argc_ = argc;
    }
  }
  static napi_value SetTypedExtras(napi_env env, napi_callback_info info);
  // _setStructExtras(layouts): per posizione extra il StructType nativo di una
  // struttura passata per valore, undefined per gli altri argomenti.
  Napi::Value SetStructExtras(const Napi::CallbackInfo& info);
  // _registerStructExtras(layouts): registra una volta i layout di
  // _setStructExtras e ne restituisce l'indice, che _setTypedExtras(code,
  // argc, indice) usa per ogni chiamata senza ricostruirli; -1 se la funzione
  // ne ha già kMaxStructExtraSets (il wrapper JS usa allora _setStructExtras).
  Napi::Value RegisterStructExtras(const Napi::CallbackInfo& info);
  // Funzione d'ingresso: i valori C degli argomenti extra che sono istanze
  // SimpleCData native, dal convertitore JS (CTypesAddon::entry_extras_converter),
  // senza passare dal wrapper JS. std::nullopt: un argomento extra richiede il
  // wrapper (altri oggetti, sottoclassi, oltre TypedExtras::kMaxPositions).
  template <ArgumentList Args>
  [[nodiscard]] std::optional<TypedExtras> ConvertEntryExtras(const Args& info,
                                                              size_t argc,
                                                              size_t expected_argc,
                                                              std::span<uint64_t, TypedExtras::kMaxPositions> snapshot);
  [[nodiscard]] Napi::Function SnapshotErrcheck() const {
    return errcheck_callback_.IsEmpty() ? Napi::Function() : errcheck_callback_.Value();
  }

  // Un callback JS eseguito durante la chiamata può aver staccato un buffer
  // argomento: confronta l'epoch prima/dopo e solo allora controlla gli argomenti.
  [[nodiscard]] uint64_t CallbackEpoch() const noexcept { return addon_ != nullptr ? addon_->callback_epoch : 0; }
  [[nodiscard]] const napi_fast::ScalarBoxArena* BoxArena() const noexcept {
    return addon_ != nullptr ? addon_->scalar_box_arena.get() : nullptr;
  }
  // Gli argomenti per cui `by_value(i)` è falso: la memoria di una struttura o
  // di un array per valore è copiata prima della chiamata.
  template <ArgumentList Args, std::predicate<size_t> ByValue>
  static void ThrowIfArgumentDetached(const Args& info, ByValue by_value);
  // Solo gli argomenti segnati in `memory` (bit i: argomento i), le viste e
  // gli ArrayBuffer passati a SimpleCall.
  template <ArgumentList Args>
  static void ThrowIfArgumentDetached(const Args& info, uint32_t memory);

  // Per-section helpers for Call(). `always_inline` marcato sulla definition
  // (vedi function.cc) — vengono chiamati esattamente una volta dal
  // caller, l'overhead di call erode il hot path FFI.
  [[nodiscard]] bool MarshalArguments(CallContext& ctx);
  void SelectReturnPtr(CallContext& ctx);
  SavedErrorState SwapInErrorState() noexcept;
  void CaptureErrorState(const SavedErrorState& saved) noexcept;
  void PublishErrorState(uint32_t last_error, int last_errno);
  Napi::Value FinalizeCall(CallContext& ctx);

  // Helper condiviso tra Call() (sincrona) e CallAsync (asincrona):
  // valida info.Length() vs arg_types_.size(), produce argc effettivo
  // e flag is_variadic. In caso di errore, throws JS exception e
  // ritorna false (caller deve restituire env.Undefined()).
  [[nodiscard]] bool ValidateAndResolveArgc(Napi::Env env,
                                            const FunctionArguments& info,
                                            size_t& out_argc,
                                            bool& out_is_variadic) const;

  // Uno slot con la stessa firma (tipi e layout delle strutture extra), uno
  // libero o, se sono tutti in uso, `fallback`.
  [[nodiscard]] ExtraCallCache* AcquireExtraCall(size_t argc,
                                                 std::span<const CType> extra_types,
                                                 std::optional<ExtraCallCache>& fallback,
                                                 std::span<const std::shared_ptr<StructInfo>> extra_structs = {});
  [[nodiscard]] bool PrepareExtraFFI(Napi::Env env, ExtraCallCache& entry);

 public:
  // ============================================================
  // Chiamata asincrona preparata sul thread JS (callAsync, callOn):
  // argomenti convertiti, memoria trattenuta, Promise. Run() esegue la
  // chiamata nativa su un altro thread (pool libuv o Executor) senza V8;
  // Complete() converte il risultato, applica errcheck e risolve la Promise
  // sul thread JS. Creata e distrutta sul thread JS.
  // ============================================================
  class PreparedCall : private NativeAsyncCallState {
   public:
    static constexpr size_t kInlineArgs = 8;
    static constexpr size_t kInlineReturnSize = 64;
    // Con <= 4 argomenti la seconda metà di inline_arg_storage_ (64 B) ospita
    // 1 struct arg > 16 B senza aumentare sizeof(PreparedCall).
    static constexpr size_t kInlineLargeArgMaxArgs = 4;
    static constexpr size_t kInlineLargeArgOffset = kInlineLargeArgMaxArgs * ARG_SLOT_SIZE;
    static constexpr size_t kInlineLargeArgSize = kInlineArgs * ARG_SLOT_SIZE - kInlineLargeArgOffset;
    static constexpr uint8_t kNoInlineLargeArg = 0xFF;

    PreparedCall(Napi::Env env,
                 FFIFunction* ffi_function,
                 void* fn_ptr,
                 CType return_type,
                 std::shared_ptr<StructInfo> return_struct_info,
                 std::shared_ptr<ArrayInfo> return_array_info,
                 size_t argc,
                 std::span<const uint8_t> inline_arg_storage,
                 std::vector<uint8_t>&& heap_arg_storage,
                 std::vector<char>&& string_buffer,
                 std::vector<std::pair<size_t, size_t>>&& string_fixups,
                 std::vector<std::pair<size_t, size_t>>&& wstring_fixups,
                 std::vector<Napi::ObjectReference>&& buffer_refs,
                 size_t checked_refs,
                 NativeAsyncCallState&& native_call,
                 std::vector<std::vector<uint8_t>>&& large_arg_buffers,
                 std::vector<size_t>&& large_arg_indices,
                 uint8_t inline_large_arg_index,
                 const Napi::Function* errcheck,
                 bool result_handler,
                 bool use_cached_result_handler = false);
    ~PreparedCall();
    PreparedCall(const PreparedCall&) = delete;
    PreparedCall& operator=(const PreparedCall&) = delete;

    // Thread nativo: nessun accesso a V8. `measure_duration` è true solo per
    // Executor (`callOn`), che usa RunDuration() per l'attesa in linea.
    void Run(bool measure_duration = true) noexcept;
    [[nodiscard]] bool Failed() const noexcept { return failed_; }
    [[nodiscard]] const std::string& FailureMessage() const noexcept { return failure_; }
    [[nodiscard]] const ForeignFault& Fault() const noexcept { return fault_; }
    // Funzione chiamata e durata della chiamata nativa (misurata da Run()):
    // l'Executor ne ricava quanto attendere in linea le chiamate successive.
    [[nodiscard]] const void* Function() const noexcept { return fn_ptr_; }
    [[nodiscard]] std::chrono::nanoseconds RunDuration() const noexcept { return run_duration_; }

    // Thread JS. `open_scope` è false da CallWorker::OnOK (AsyncWorker apre già
    // il proprio HandleScope).
    void Complete(Napi::Env env, bool open_scope = true);
    void Reject(Napi::Value reason);
    Napi::Promise GetPromise() { return deferred_.Promise(); }
    void KeepArguments(const FunctionArguments& info);

   private:
    void FixupPointers();

    FFIFunction* ffi_function_;
    void* fn_ptr_;
    CType return_type_;
    std::shared_ptr<StructInfo> return_struct_info_;
    std::shared_ptr<ArrayInfo> return_array_info_;
    size_t argc_ = 0;
    // SBO per chiamate comuni (<= kInlineArgs argomenti, ritorni <= kInlineReturnSize):
    // con <= 4 argomenti riusa gli ultimi 64 B di inline_arg_storage_ per 1 struct arg.
    alignas(16) std::array<uint8_t, kInlineArgs * ARG_SLOT_SIZE> inline_arg_storage_;
    std::array<void*, kInlineArgs> inline_arg_values_;
    alignas(kInlineReturnAlignment) std::array<uint8_t, kInlineReturnSize> inline_return_storage_{};
    std::vector<uint8_t> arg_storage_;
    std::vector<void*> arg_values_;
    std::vector<char> string_buffer_;
    std::vector<std::pair<size_t, size_t>> string_fixups_;
    std::vector<std::pair<size_t, size_t>> wstring_fixups_;
    std::vector<Napi::ObjectReference> buffer_refs_;
    // I primi checked_refs_ riferimenti sono memoria usata in place, controllata in
    // Complete(); gli altri (aggregati per valore, copiati) sono solo tenuti vivi.
    size_t checked_refs_;
    std::vector<std::vector<uint8_t>> large_arg_buffers_;  // overflow per struct/array > ARG_SLOT_SIZE
    std::vector<size_t> large_arg_indices_;  // slot degli argomenti che usano large_arg_buffers_ (in ordine)
    std::vector<uint8_t> return_buffer_;     // per ritorni struct/array > kInlineReturnSize
    void* return_ptr_;                       // inline_return_storage_ o area allineata in return_buffer_
    Napi::Promise::Deferred deferred_;
    Napi::FunctionReference errcheck_ref_;
    bool result_handler_;
    bool use_cached_result_handler_;
    Napi::ObjectReference args_ref_;  // argomenti JS, per errcheck(result, func, args)
    // use_last_error / use_errno: snapshot sul thread nativo subito dopo la chiamata.
    bool capture_last_error_;
    bool capture_errno_;
    bool struct_as_buffer_;
    bool scalar_as_buffer_;
    uint8_t inline_large_arg_index_ = kNoInlineLargeArg;
    uint32_t last_error_ = 0;
    int last_errno_ = 0;
    // Valori privati (get_last_error() / get_errno()) al momento della chiamata.
    uint32_t last_error_in_ = 0;
    int errno_in_ = 0;
    std::chrono::nanoseconds run_duration_{0};
    // Eccezione nativa durante Run(): la Promise viene rifiutata.
    bool failed_ = false;
    std::string failure_;
    // Eccezione SEH della funzione chiamata (vedi ForeignFault).
    ForeignFault fault_;
  };

 private:
  // Converte gli argomenti di callAsync / callOn e costruisce la destinazione
  // (PreparedCall per Executor, o CallWorker con PreparedCall incorporata in
  // un'unica allocazione per callAsync).
  template <typename Target>
  [[nodiscard]] std::unique_ptr<Target> PrepareAsyncCall(const FunctionArguments& info,
                                                         const Napi::Function* errcheck,
                                                         TypedExtras typed,
                                                         bool use_cached_result_handler = false);

  class CallWorker {
   public:
    template <typename... Args>
    explicit CallWorker(Napi::Env env, FFIFunction* parent, Args&&... args)
      : work_(env,
              parent->addon_ != nullptr ? napi_fast::RawRefValue(env, parent->addon_->async_resource_name) : nullptr,
              &CallWorker::OnExecute,
              &CallWorker::OnComplete,
              this),
        call_(env, parent, std::forward<Args>(args)...) {}

    PreparedCall& Call() noexcept { return call_; }
    void Queue() { work_.Queue(); }

   private:
    static void OnExecute(napi_env env, void* data) noexcept;
    static void OnComplete(napi_env env, napi_status status, void* data) noexcept;

    napi_fast::AsyncWorkHandle work_;
    PreparedCall call_;
  };

  std::string name_;

  // Argomenti puntatore di SimpleCall: il tipo di valore visto l'ultima volta in
  // ogni posizione (un call site passa di solito sempre lo stesso), letto per
  // primo con una sola chiamata a V8. Solo un suggerimento: se non corrisponde,
  // la sequenza completa.
  enum class PointerHint : uint8_t { kNone, kView, kBigInt, kNumber, kNullish };
  std::array<PointerHint, kMaxSimpleArgs> pointer_hints_{};
  // Posizioni c_char_p che hanno superato inline_strings_: copiano subito nello scratch.
  uint32_t long_string_hints_ = 0;
  [[nodiscard]] static bool HintedPointer(const Napi::Value& val,
                                          CType type,
                                          PointerHint hint,
                                          void*& ptr,
                                          bool& memory);
  [[nodiscard]] static bool ResolveHintedPointer(const Napi::Value& val, PointerHint& hint, void*& ptr, bool& memory);
  [[nodiscard]] static bool ResolveRawHintedPointer(napi_env env,
                                                    napi_value val,
                                                    PointerHint& hint,
                                                    void*& ptr,
                                                    bool& memory) noexcept;

  // Funzione d'ingresso: il wrapper JS (riferimento debole: lo tiene vivo una
  // proprietà della funzione d'ingresso) e se ogni chiamata va a lui.
  Napi::FunctionReference entry_fallback_;
  // Codice di _setTypedExtras per la prossima chiamata (vedi TakeTypedExtras).
  uint64_t pending_typed_extras_ = 0;
  // Layout di _setStructExtras per la prossima chiamata (vedi TakeTypedExtras).
  std::unique_ptr<StructExtras> pending_struct_extras_;
  // Layout registrati con _registerStructExtras, per indice: mai rimossi né
  // modificati, quindi un puntatore a uno di essi resta valido finché la
  // funzione esiste. pending_struct_set_: quello scelto da _setTypedExtras per
  // la prossima chiamata (vedi TakeTypedExtras).
  static constexpr size_t kMaxStructExtraSets = 8;
  std::vector<std::unique_ptr<const StructExtras>> struct_extra_sets_;
  const StructExtras* pending_struct_set_ = nullptr;
  // Argomenti convertiti della chiamata a cui appartiene lo stato in attesa
  // (secondo argomento dei setter); kAnyExtrasArgc: qualunque.
  static constexpr size_t kAnyExtrasArgc = SIZE_MAX;
  size_t pending_extras_argc_ = kAnyExtrasArgc;
  // Funzione d'ingresso: chiamate con extra oggetto che vanno subito al wrapper
  // JS senza il convertitore, dopo che il convertitore ha rifiutato un extra
  // (Buffer, array, byref...). La finestra raddoppia a ogni rifiuto
  // consecutivo e si azzera al primo successo: solo prestazioni, i due
  // percorsi danno lo stesso risultato.
  uint16_t entry_convert_skip_ = 0;
  uint16_t entry_convert_window_ = 0;

  // Callback di controllo degli errori (errcheck di Python ctypes) — accanto ai campi caldi
  Napi::FunctionReference errcheck_callback_;     // debole: il callback appartiene alla WeakMap JS dell'environment
  Napi::FunctionReference async_result_handler_;  // debole: l'handler appartiene alla WeakMap JS asyncResultHandlers
  static constexpr size_t kAsyncResultBorrowed = SIZE_MAX;
  size_t async_result_word_size_ = 0;
  ExtraCallCache* last_extra_cache_ = nullptr;  // Ultimo slot usato (lookup O(1) sul caso monomorfico)
  size_t next_cache_slot_ = 0;                  // Sostituzione round-robin

  // Struct/Array info per argomenti e return (se STRUCT/UNION/ARRAY)
  std::shared_ptr<StructInfo> return_struct_info_;
  std::shared_ptr<ArrayInfo> return_array_info_;
  std::vector<std::shared_ptr<StructInfo>> arg_struct_infos_;
  std::vector<std::shared_ptr<ArrayInfo>> arg_array_infos_;

  // ============================================================
  // Stato delle chiamate sincrone. Slot inline, return value e stringhe corte
  // stanno sullo stack di Call(); i buffer heap della chiamata più esterna
  // sono riusati tra le chiamate, una chiamata rientrante ne ha di propri.
  // ============================================================

  static constexpr size_t kInlineStringBufferSize = 512;
  CallScratch scratch_;
  // Stringhe corte della chiamata più esterna. Restano valide fino alla call
  // successiva, come prima: un puntatore restituito che punta dentro un
  // argomento stringa (es. strchr("abc", 'b')) resta leggibile dopo la call.
  alignas(16) std::array<char, kInlineStringBufferSize> inline_strings_;

  Napi::ObjectReference library_ref_;

  // ============================================================
  // Cache delle firme concrete con argomenti oltre gli argtypes
  // Allocata pigramente alla prima chiamata variadica/extra (~5 KB risparmiati
  // per ogni funzione non variadica).
  // ============================================================
  std::unique_ptr<std::array<ExtraCallCache, MAX_CACHED_EXTRA_CALLS>> extra_call_cache_;

  // Helper per applicare errcheck callback
  Napi::Value ApplyErrcheck(Napi::Env env,
                            Napi::Value result,
                            const FunctionArguments& info,
                            const Napi::Function& errcheck);

  // Con struct_as_buffer_: Buffer in cui una chiamata sincrona restituisce i
  // byte della struct, riusato a ogni chiamata (il chiamante JS li copia
  // subito nell'istanza). Buffer::Copy allocava con malloc e cambiava il
  // prototipo di un nuovo oggetto a ogni chiamata.
  Napi::Reference<Napi::Buffer<uint8_t>> struct_result_;
  Napi::Value StructResult(const void* bytes);
  // Crea il Buffer di struct_result_ (vedi struct_result_shared_).
  Napi::Buffer<uint8_t> NewResultBuffer(Napi::Env env, size_t size);
  // Sostituisce struct_result_ quando la sua memoria è stata staccata.
  Napi::Value ReplaceStructResult(Napi::Env env);
  uint32_t last_error_ = 0;  // DWORD-like (unsigned), parity Win32
  int last_errno_ = 0;       // errno è int in POSIX

  // Sul thread JS: al massimo una firma corta inattiva, mai prestata a due chiamate.
  std::unique_ptr<NativeAsyncSignature> idle_async_signature_;

  // Solo sul thread JS. I cloni possono condividere il reader; i writer sono
  // privati della funzione e inizializzati al primo argomento oggetto.
  struct NumericRecord {
    Napi::Reference<Napi::ArrayBuffer> storage;
    Napi::FunctionReference convert;
    size_t size = 0;
    uint32_t depth = 0;
  };
  std::shared_ptr<NumericRecord> numeric_result_;
  std::vector<std::optional<std::unique_ptr<NumericRecord>>> numeric_inputs_;
  std::unique_ptr<NumericRecord> MakeNumericRecord(Napi::Env env, const StructInfo& layout, bool input);
  struct NumericGroup {
    NumericRecord codec;
    std::array<size_t, MAX_INLINE_ARGS> offsets;
  };
  std::unique_ptr<NumericGroup> numeric_group_;
  uint8_t group_first_ = MAX_INLINE_ARGS;
  uint8_t group_end_ = 0;
  uint8_t fast_arg_count_ = 0;
  std::array<CType, abi::kMaxDirectArgs> fast_arg_types_{};
  std::unique_ptr<NumericGroup> MakeNumericGroup(Napi::Env env) const;
  [[nodiscard]] bool MarshalNumericGroup(CallContext& ctx, size_t& index);

  struct PrebakedCopyOp {
    using Fn = void (*)(const PrebakedCopyOp*) noexcept;
    Fn fn = nullptr;
    const uint8_t* src = nullptr;
    uint8_t* dst = nullptr;
    size_t size = 0;
  };

  // Wrapper JS compilato per `fn.call` su firme native con StructType / struct() numerici:
  // serializza gli argomenti e legge la struct di ritorno in JS su uno SharedArrayBuffer
  // privato non staccabile, attraversando N-API una sola volta.
  struct NumericCall {
    static constexpr uint32_t kInUse = 1u << 0;
    static constexpr uint32_t kHasErrcheck = 1u << 1;
    static constexpr uint32_t kHasPendingExtras = 1u << 2;
    static constexpr size_t kMaxArgs = kMaxSimpleArgs;
    static constexpr size_t kMaxPrebakedCopies = 48;

    NumericCall() = default;
    NumericCall(const NumericCall&) = delete;
    NumericCall& operator=(const NumericCall&) = delete;
    NumericCall(NumericCall&&) = delete;
    NumericCall& operator=(NumericCall&&) = delete;

    alignas(16) aotffi::CallFrame frame{};
    Napi::ObjectReference storage;
    uint8_t* storage_data = nullptr;
    size_t storage_size = 0;
    uint32_t* ctrl = nullptr;
    void* return_ptr = nullptr;
    std::array<void*, kMaxArgs> arg_ptrs{};
    std::array<size_t, kMaxArgs> arg_capacities{};
    std::array<PrebakedCopyOp, kMaxPrebakedCopies + 1> copies{};
    std::vector<uint8_t> scratch_storage;
    uint8_t copy_count = 0;
    bool prebaked = false;
  };
  std::unique_ptr<NumericCall> numeric_call_;
  static void PreparePrebakedFrame(const aotffi::CallSignature& sig,
                                   std::span<const CType> all_types,
                                   uint32_t word_pair_mask,
                                   void* return_ptr,
                                   std::span<void* const> arg_ptrs,
                                   aotffi::CallFrame& frame,
                                   std::span<PrebakedCopyOp, NumericCall::kMaxPrebakedCopies + 1> copies,
                                   std::vector<uint8_t>& scratch_storage,
                                   uint8_t& copy_count,
                                   bool& prebaked);
  void PreparePrebakedNumericCall(NumericCall& nc);
  [[nodiscard]] std::unique_ptr<NumericCall> PrepareNumericCallStorage(Napi::Env env,
                                                                       bool allow_empty_return_struct,
                                                                       bool allow_pure_scalar,
                                                                       Napi::Object& out_storage,
                                                                       size_t& out_base);
  void CommitNumericCall(std::unique_ptr<NumericCall> nc) noexcept;
  [[nodiscard]] Napi::Function MakeNumericCall(Napi::Env env, Napi::Function raw_call);
  [[nodiscard]] napi_callback SelectNumericCodecInvoker(const NumericCall& nc) const noexcept;
  static napi_value NumericCodecInvoke(napi_env env, napi_callback_info info) noexcept;
  template <typename R>
  static napi_value NumericCodecInvokeFixed(napi_env env, napi_callback_info info) noexcept;
  template <typename R, bool NeedsExtract>
  static napi_value NumericCodecInvokePrebaked(napi_env env, napi_callback_info info) noexcept;
  template <typename Pod, typename R>
  static napi_value NumericCodecUnaryPod(napi_env env, napi_callback_info info) noexcept;
  template <typename A0, typename Pod>
  static napi_value NumericCodecScalarToPod(napi_env env, napi_callback_info info) noexcept;
  template <typename A0, typename A1, typename Pod>
  static napi_value NumericCodecBinaryScalarToPod(napi_env env, napi_callback_info info) noexcept;
  template <typename Pod, typename R>
  static napi_value NumericCodecBinaryPod(napi_env env, napi_callback_info info) noexcept;
  static Napi::Value NumericCodecSlowArg(const Napi::CallbackInfo& info);
  static Napi::Value NumericCodecWrapError(const Napi::CallbackInfo& info);
  static Napi::Value NumericCodecReadReturn(const Napi::CallbackInfo& info);

  struct ExtraPicVariant {
    ExtraPicVariant() = default;
    ExtraPicVariant(const ExtraPicVariant&) = delete;
    ExtraPicVariant& operator=(const ExtraPicVariant&) = delete;

    FFIFunction* owner = nullptr;
    abi::CallPlan plan{};
    alignas(16) aotffi::CallFrame frame{};
    std::array<PrebakedCopyOp, NumericCall::kMaxPrebakedCopies + 1> copies{};
    std::vector<uint8_t> scratch_storage;
    uint8_t copy_count = 0;
    bool prebaked = false;
  };
  struct ExtraPic {
    static constexpr size_t kMaxVariants = 4;

    ExtraPic() = default;
    ExtraPic(const ExtraPic&) = delete;
    ExtraPic& operator=(const ExtraPic&) = delete;

    Napi::ObjectReference storage;
    uint8_t* storage_data = nullptr;
    size_t storage_size = 0;
    size_t base_offset = 0;
    uint32_t* ctrl = nullptr;
    void* return_ptr = nullptr;
    std::array<void*, kMaxSimpleArgs> arg_ptrs{};
    std::array<ExtraPicVariant, kMaxVariants> variants{};
    uint8_t variant_count = 0;
  };
  std::unique_ptr<ExtraPic> extra_pic_;
  [[nodiscard]] napi_callback SelectExtraPicInvoker(const ExtraPicVariant& var) const noexcept;
  static napi_value ExtraPicInvoke(napi_env env, napi_callback_info info) noexcept;
  template <typename R>
  static napi_value ExtraPicInvokeFixed(napi_env env, napi_callback_info info) noexcept;
  template <typename R, bool NeedsExtract>
  static napi_value ExtraPicInvokePrebaked(napi_env env, napi_callback_info info) noexcept;

 public:
  Napi::Value GetLastErrorCaptured(const Napi::CallbackInfo& info);
  Napi::Value GetErrnoCaptured(const Napi::CallbackInfo& info);
};

#if defined(_MSC_VER)
#pragma warning(pop)
#endif

}  // namespace ctypes
