#pragma once

#include "callback/callback.h"

namespace ctypes {

inline void ResetCallbackRefs(CallbackBaseData& data) {
  data.scopeless_id = 0;
  if (!data.js_function_ref.IsEmpty()) {
    data.js_function_ref.Reset();
  }
  if (!data.object_result_converter_ref.IsEmpty()) {
    data.object_result_converter_ref.Reset();
  }
  if (!data.error_handler_ref.IsEmpty()) {
    data.error_handler_ref.Reset();
  }
  data.buffer_allocator_ref.Reset();
}

inline void InstallCallbackPointerProperty(const Napi::CallbackInfo& info, const void* code_ptr) {
  Napi::Object obj = info.This().As<Napi::Object>();
  obj.Set("pointer", Napi::BigInt::New(info.Env(), reinterpret_cast<uint64_t>(code_ptr)));
}

inline Napi::Value CallbackGetPointer(const Napi::CallbackInfo& info,
                                      const CallbackBaseData* data,
                                      const char* released_msg) {
  Napi::Env env = info.Env();
  if (data == nullptr || data->released.load()) {
    Napi::Error::New(env, released_msg).ThrowAsJavaScriptException();
    return env.Undefined();
  }
  return Napi::BigInt::New(env, reinterpret_cast<uint64_t>(data->code_ptr));
}

inline Napi::Value CallbackSetErrorHandler(const Napi::CallbackInfo& info,
                                           CallbackBaseData* data,
                                           const char* released_msg) {
  Napi::Env env = info.Env();
  if (data == nullptr || data->released.load()) {
    Napi::Error::New(env, released_msg).ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // null / undefined ripristina il warning di processo predefinito.
  if (info.Length() < 1 || info[0].IsNull() || info[0].IsUndefined()) {
    data->error_handler_ref.Reset();
    return env.Undefined();
  }
  if (!info[0].IsFunction()) {
    Napi::TypeError::New(env, "Error handler must be a function").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  data->error_handler_ref = Napi::Persistent(info[0].As<Napi::Function>());
  return env.Undefined();
}

inline Napi::Value CallbackSetObjectResultConverter(const Napi::CallbackInfo& info,
                                                    CallbackBaseData* data,
                                                    const char* released_msg) {
  Napi::Env env = info.Env();
  if (data == nullptr || data->released.load()) {
    Napi::Error::New(env, released_msg).ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (info.Length() < 1 || info[0].IsNull() || info[0].IsUndefined()) {
    data->object_result_converter_ref.Reset();
    return env.Undefined();
  }
  if (!info[0].IsFunction()) {
    Napi::TypeError::New(env, "Object result converter must be a function").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  data->object_result_converter_ref = Napi::Persistent(info[0].As<Napi::Function>());
  return env.Undefined();
}

inline Napi::Value CallbackGetLastError(const Napi::CallbackInfo& info, CallbackBaseData* data) {
  Napi::Env env = info.Env();
  if (data == nullptr) {
    return env.Null();
  }
  std::scoped_lock lock(data->error_mutex);
  if (data->last_error.empty()) {
    return env.Null();
  }
  return Napi::String::New(env, data->last_error);
}

}  // namespace ctypes
