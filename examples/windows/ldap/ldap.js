// LDAP — reusable LDAP wrapper for node-ctypes
// Uses wldap32.dll to query LDAP directories via the Windows LDAP C API
//
// https://learn.microsoft.com/en-us/windows/win32/api/winldap/ns-winldap-ldap
//
// This module provides QueryBegin, QueryEnd, Query, FindObjects and Modify
// using standard DLL exports from wldap32.dll.
//
// Usage:
//   import { Ldap, SCOPE } from "./ldap.js";
//
//   // Query with Windows integrated auth
//   const users = Ldap.query(
//     "(&(objectClass=user)(objectCategory=person))",
//     "LDAP://DC=example,DC=com",
//     SCOPE.SUBTREE,
//     ["cn", "sAMAccountName", "mail"]
//   );
//
//   // Query with explicit credentials
//   const results = Ldap.query(
//     "(objectClass=computer)",
//     "LDAP://DC=example,DC=com",
//     SCOPE.SUBTREE,
//     [],
//     { username: "admin", password: "secret", domain: "EXAMPLE" }
//   );
//
//   Ldap.close();

import { WinDLL, Structure, POINTER, array, byref, cast, pointer, memmove, create_string_buffer, create_unicode_buffer, wstring_at, c_void_p, c_void, c_uint32, c_wchar_p } from "node-ctypes";
import { wintypes } from "node-ctypes";
const { BOOL, DWORD, INT, LONG, ULONG, LPCWSTR, LPVOID, PVOID, HANDLE } = wintypes;
// LDAP-specific type aliases (all void* at the FFI level; semantic documentation
// only — keeps argtype tables readable for anyone used to the MSDN headers).
const LDAP = HANDLE; // LDAP* connection handle
const LDAPMessage = LPVOID; // LDAPMessage*
const BerElement = LPVOID; // BerElement*

// ─── LDAP Constants ─────────────────────────────────────────────────

export const SCOPE = Object.freeze({
  BASE: 0x00,
  ONELEVEL: 0x01,
  SUBTREE: 0x02,
});

export const OUTPUT_TYPE = Object.freeze({
  FLAT: 0, // flat array of objects (default)
  TREE: 1, // tree structure organized by OU path
});

export const MOD_OP = Object.freeze({
  ADD: 0x00, // add values to attribute
  DELETE: 0x01, // delete values (or entire attribute if no values)
  REPLACE: 0x02, // replace attribute values
});

const LDAP_PORT = 389;
const LDAP_VERSION3 = 3;
const LDAP_OPT_OFF = 0x00;
const LDAP_OPT_ON = 0x01; // ((void *) 1): passed as the value itself
const LDAP_OPT_VERSION = 0x11;
const LDAP_OPT_REFERRALS = 0x08;
const LDAP_OPT_SIGN = 0x95;
const LDAP_OPT_ENCRYPT = 0x96;
const LDAP_AUTH_NEGOTIATE = 0x0486;
const LDAP_SUCCESS = 0x00;
const SEC_WINNT_AUTH_IDENTITY_UNICODE = 0x02;
const DEFAULT_TIMEOUT_SECONDS = 10;

// ─── AD Attribute Syntax OIDs ───────────────────────────────────────
// https://learn.microsoft.com/en-us/windows/win32/adschema/syntaxes
//
// Loaded dynamically from the schema (CN=Schema,CN=Configuration,DC=…)
// to replicate ADSI's ADS_SEARCH_COLUMN.dwADsType type detection.

const AD_SYNTAX = Object.freeze({
  DN_STRING: "2.5.5.1",
  OBJECT_ID: "2.5.5.2",
  CASE_STRING: "2.5.5.3",
  CASE_IGNORE: "2.5.5.4",
  PRINT_STRING: "2.5.5.5",
  NUMERIC_STRING: "2.5.5.6",
  DN_BINARY: "2.5.5.7",
  BOOLEAN: "2.5.5.8",
  INTEGER: "2.5.5.9",
  OCTET_STRING: "2.5.5.10",
  TIME: "2.5.5.11",
  UNICODE_STRING: "2.5.5.12",
  ADDRESS: "2.5.5.13",
  DN_WITH_STRING: "2.5.5.14",
  NT_SEC_DESC: "2.5.5.15",
  LARGE_INTEGER: "2.5.5.16",
  SID: "2.5.5.17",
});

// ─── Schema cache ───────────────────────────────────────────────────

let _schemaCache = null; // Map<lowerAttrName, syntaxOID>
let _loadingSchema = false; // recursion guard: ensureSchema → query → ensureSchema

// Large Integer attributes that represent FILETIME — needed even WITH schema,
// because the schema only tells us "large integer", not "this is a date"
const LARGE_INT_DATE_ATTRIBUTES = new Set(["accountExpires", "badPasswordTime", "lastLogonTimestamp", "lastLogon", "lastLogoff", "lockoutTime", "pwdLastSet"]);

// ─── Structures ─────────────────────────────────────────────────────

class LDAP_BERVAL extends Structure {
  static _fields_ = [
    ["bv_len", ULONG],
    ["bv_val", LPVOID],
  ];
}
const PBERVAL = POINTER(LDAP_BERVAL);

// LDAPModW with string values (mod_vals.modv_strvals)
class LDAPModW extends Structure {
  static _fields_ = [
    ["mod_op", ULONG],
    ["mod_type", c_wchar_p],
    ["mod_vals", POINTER(c_wchar_p)],
  ];
}

class SEC_WINNT_AUTH_IDENTITY_W extends Structure {
  static _fields_ = [
    ["User", LPCWSTR],
    ["UserLength", ULONG],
    ["Domain", LPCWSTR],
    ["DomainLength", ULONG],
    ["Password", LPCWSTR],
    ["PasswordLength", ULONG],
    ["Flags", ULONG],
  ];
}

// struct l_timeval { LONG tv_sec; LONG tv_usec; } — the ldap_connect timeout
class LDAP_TIMEVAL extends Structure {
  static _fields_ = [
    ["tv_sec", LONG],
    ["tv_usec", LONG],
  ];
}

// ─── Lazy-loaded DLLs ───────────────────────────────────────────────

let _wldap32 = null;
let _advapi32 = null;
let _ole32 = null;
let _kernel32 = null;

function wldap32() {
  if (!_wldap32) {
    _wldap32 = new WinDLL("wldap32.dll");

    // Connection management
    _wldap32.ldap_initW.argtypes = [LPCWSTR, ULONG];
    _wldap32.ldap_initW.restype = LDAP;

    _wldap32.ldap_set_optionW.argtypes = [LDAP, INT, LPVOID];
    _wldap32.ldap_set_optionW.restype = ULONG;

    _wldap32.ldap_get_optionW.argtypes = [LDAP, INT, LPVOID];
    _wldap32.ldap_get_optionW.restype = ULONG;

    // ldap_initW only stores the host: ldap_connect opens the connection, with a timeout.
    _wldap32.ldap_connect.argtypes = [LDAP, LPVOID];
    _wldap32.ldap_connect.restype = ULONG;

    // Static message for an LDAP error code (not freed).
    _wldap32.ldap_err2stringW.argtypes = [ULONG];
    _wldap32.ldap_err2stringW.restype = LPVOID;

    // lpCred is either NULL or a pointer to SEC_WINNT_AUTH_IDENTITY_W — LPVOID.
    _wldap32.ldap_bind_sW.argtypes = [LDAP, LPCWSTR, LPVOID, ULONG];
    _wldap32.ldap_bind_sW.restype = ULONG;

    _wldap32.ldap_unbind.argtypes = [LDAP];
    _wldap32.ldap_unbind.restype = ULONG;

    // Search
    _wldap32.ldap_search_sW.argtypes = [LDAP, LPCWSTR, ULONG, LPCWSTR, LPVOID, ULONG, LPVOID];
    _wldap32.ldap_search_sW.restype = ULONG;

    // Result iteration
    _wldap32.ldap_count_entries.argtypes = [LDAP, LDAPMessage];
    _wldap32.ldap_count_entries.restype = ULONG;

    _wldap32.ldap_first_entry.argtypes = [LDAP, LDAPMessage];
    _wldap32.ldap_first_entry.restype = LDAPMessage;

    _wldap32.ldap_next_entry.argtypes = [LDAP, LDAPMessage];
    _wldap32.ldap_next_entry.restype = LDAPMessage;

    // DN
    _wldap32.ldap_get_dnW.argtypes = [LDAP, LDAPMessage];
    _wldap32.ldap_get_dnW.restype = LPVOID; // PWSTR caller-freed via ldap_memfreeW

    // Attribute iteration
    _wldap32.ldap_first_attributeW.argtypes = [LDAP, LDAPMessage, LPVOID];
    _wldap32.ldap_first_attributeW.restype = LPVOID; // PWSTR

    _wldap32.ldap_next_attributeW.argtypes = [LDAP, LDAPMessage, BerElement];
    _wldap32.ldap_next_attributeW.restype = LPVOID; // PWSTR

    // Values
    _wldap32.ldap_get_values_lenW.argtypes = [LDAP, LDAPMessage, LPCWSTR];
    _wldap32.ldap_get_values_lenW.restype = POINTER(PBERVAL); // berval**

    _wldap32.ldap_count_values_len.argtypes = [LPVOID];
    _wldap32.ldap_count_values_len.restype = ULONG;

    // Cleanup
    _wldap32.ldap_value_free_len.argtypes = [LPVOID];
    _wldap32.ldap_value_free_len.restype = ULONG;

    _wldap32.ldap_memfreeW.argtypes = [LPVOID];
    _wldap32.ldap_memfreeW.restype = c_void;

    _wldap32.ldap_msgfree.argtypes = [LDAPMessage];
    _wldap32.ldap_msgfree.restype = ULONG;

    _wldap32.ber_free.argtypes = [BerElement, INT];
    _wldap32.ber_free.restype = c_void;

    _wldap32.ber_bvfree.argtypes = [PBERVAL];
    _wldap32.ber_bvfree.restype = c_void;

    // Paged search
    _wldap32.ldap_search_ext_sW.argtypes = [LDAP, LPCWSTR, ULONG, LPCWSTR, LPVOID, ULONG, LPVOID, LPVOID, LPVOID, ULONG, LPVOID];
    _wldap32.ldap_search_ext_sW.restype = ULONG;

    _wldap32.ldap_create_page_controlW.argtypes = [LDAP, ULONG, PBERVAL, BOOL, LPVOID];
    _wldap32.ldap_create_page_controlW.restype = ULONG;

    _wldap32.ldap_parse_resultW.argtypes = [LDAP, LDAPMessage, LPVOID, LPVOID, LPVOID, LPVOID, LPVOID, BOOL];
    _wldap32.ldap_parse_resultW.restype = ULONG;

    _wldap32.ldap_parse_page_controlW.argtypes = [LDAP, LPVOID, LPVOID, LPVOID];
    _wldap32.ldap_parse_page_controlW.restype = ULONG;

    _wldap32.ldap_control_freeW.argtypes = [LPVOID];
    _wldap32.ldap_control_freeW.restype = ULONG;

    _wldap32.ldap_controls_freeW.argtypes = [LPVOID];
    _wldap32.ldap_controls_freeW.restype = ULONG;

    // Modify
    _wldap32.ldap_modify_sW.argtypes = [LDAP, LPCWSTR, LPVOID];
    _wldap32.ldap_modify_sW.restype = ULONG;

    // Error
    _wldap32.LdapGetLastError.argtypes = [];
    _wldap32.LdapGetLastError.restype = ULONG;
  }
  return _wldap32;
}

function advapi32() {
  if (!_advapi32) {
    _advapi32 = new WinDLL("advapi32.dll");
    _advapi32.ConvertSidToStringSidW.argtypes = [LPVOID, LPVOID];
    _advapi32.ConvertSidToStringSidW.restype = BOOL;
  }
  return _advapi32;
}

function ole32() {
  if (!_ole32) {
    _ole32 = new WinDLL("ole32.dll");
    _ole32.StringFromGUID2.argtypes = [LPVOID, LPVOID, INT];
    _ole32.StringFromGUID2.restype = INT;
  }
  return _ole32;
}

function kernel32() {
  if (!_kernel32) {
    _kernel32 = new WinDLL("kernel32.dll");
    _kernel32.LocalFree.argtypes = [HANDLE];
    _kernel32.LocalFree.restype = HANDLE;
  }
  return _kernel32;
}

// ─── Error helper ───────────────────────────────────────────────────

function check(rc, fn) {
  // ULONG return from LDAP calls comes through as BigInt — normalize before
  // comparing (0n !== 0 in JS). LDAP error codes fit in uint32 so Number() is
  // always lossless.
  const code = Number(rc);
  if (code !== LDAP_SUCCESS) {
    const message = readWideString(wldap32().ldap_err2stringW(code));
    const err = new Error(`${fn} failed: ${message ?? "LDAP error"} (0x${code.toString(16)})`);
    err.ldapError = code;
    throw err;
  }
}

// ─── Pointer / memory helpers ───────────────────────────────────────

/**
 * NULL-terminated array of wide strings for the LDAP attr list
 * (Python: (c_wchar_p * (n + 1))(*properties, None)).
 */
function buildAttrList(properties) {
  if (!properties || properties.length === 0) return null;
  return array(c_wchar_p, properties.length + 1)(...properties, null);
}

/** Read a null-terminated wide string from a native pointer address. */
function readWideString(addr) {
  return addr ? wstring_at(addr) : null;
}

/** Copy the data of a berval into a Buffer (Python: string_at(bv_val, bv_len)). */
function readBervalData(bv) {
  const len = Number(bv.bv_len);
  if (!bv.bv_val || len === 0) return Buffer.alloc(0);
  const data = create_string_buffer(len);
  memmove(data, bv.bv_val, len);
  return data.raw;
}

// ─── Value conversion helpers ───────────────────────────────────────

/** Convert a binary SID buffer to its string form (S-1-5-21-…). */
function sidToString(sidBuffer) {
  const api = advapi32();
  const k32 = kernel32();

  const strSid = new c_void_p();
  if (!api.ConvertSidToStringSidW(sidBuffer, byref(strSid)) || !strSid.value) return null;

  const str = wstring_at(strSid.value);
  k32.LocalFree(strSid.value);
  return str;
}

/** Convert a 16-byte GUID buffer to its string form ({XXXXXXXX-…}). */
function guidToString(guidBuffer) {
  if (guidBuffer.length < 16) return null;

  const api = ole32();
  const outBuf = create_unicode_buffer(39); // 38 chars + NUL
  if (api.StringFromGUID2(guidBuffer, outBuf, 39) === 0) return null;
  return outBuf.value;
}

/** Parse LDAP Generalized Time → ISO 8601 string. */
function parseGeneralizedTime(str) {
  if (!str || str.length < 14) return str;
  const y = str.substring(0, 4);
  const m = str.substring(4, 6);
  const d = str.substring(6, 8);
  const H = str.substring(8, 10);
  const M = str.substring(10, 12);
  const S = str.substring(12, 14);
  return `${y}-${m}-${d}T${H}:${M}:${S}Z`;
}

/** Convert a Windows FILETIME (BigInt, 100-ns ticks since 1601-01-01) → ISO date. */
function fileTimeToDate(ft) {
  if (ft === 0n) return "No value set";
  if (ft === 0x7fffffffffffffffn || ft < 0n) return "Never Expires";

  // 11 644 473 600 000 ms difference between 1601 and 1970
  const EPOCH_DIFF = 11644473600000n;
  const ms = ft / 10000n - EPOCH_DIFF;

  try {
    const date = new Date(Number(ms));
    if (isNaN(date.getTime())) return ft.toString();
    return date.toISOString();
  } catch {
    return ft.toString();
  }
}

/**
 * Interpret a raw berval buffer according to the attribute's AD syntax.
 *
 * When the schema cache is loaded (via ensureSchema), uses the attribute's
 * syntax OID from CN=Schema,CN=Configuration — equivalent to ADSI's
 * ADS_SEARCH_COLUMN.dwADsType.
 *
 * - SID (2.5.5.17)           → "S-1-5-21-…"   (via ConvertSidToStringSidW)
 * - objectGUID               → "{XXXXXXXX-…}"  (via StringFromGUID2)
 * - OCTET_STRING (2.5.5.10)  → raw Buffer
 * - NT_SEC_DESC (2.5.5.15)   → raw Buffer
 * - BOOLEAN (2.5.5.8)        → true / false
 * - INTEGER (2.5.5.9)        → number
 * - LARGE_INTEGER (2.5.5.16) → string (or ISO date for known FILETIME attrs)
 * - TIME (2.5.5.11)          → ISO 8601 string
 * - Default (strings)        → UTF-8 decoded string
 */
function interpretValue(attrName, rawBuffer) {
  const lower = attrName.toLowerCase();
  const syntax = _schemaCache?.get(lower);

  // ── GUID: always needs special conversion (schema reports OCTET_STRING) ──
  if (lower === "objectguid") {
    return guidToString(rawBuffer) || rawBuffer.toString("hex");
  }

  // ── SID (2.5.5.17) ──
  if (syntax === AD_SYNTAX.SID || lower === "objectsid") {
    return sidToString(rawBuffer) || rawBuffer.toString("hex");
  }

  // ── Binary blobs ──
  if (syntax === AD_SYNTAX.OCTET_STRING || syntax === AD_SYNTAX.NT_SEC_DESC) {
    return rawBuffer;
  }

  // ── Boolean ──
  if (syntax === AD_SYNTAX.BOOLEAN) {
    return rawBuffer.toString("utf8").replace(/\0+$/, "") === "TRUE";
  }

  // ── Decode as UTF-8 for all remaining types ──
  let str;
  try {
    str = rawBuffer.toString("utf8").replace(/\0+$/, "");
  } catch {
    return rawBuffer.toString("hex");
  }

  // ── Integer ──
  if (syntax === AD_SYNTAX.INTEGER) {
    const n = parseInt(str, 10);
    return isNaN(n) ? str : n;
  }

  // ── Large Integer (may be FILETIME) ──
  if (syntax === AD_SYNTAX.LARGE_INTEGER) {
    if (LARGE_INT_DATE_ATTRIBUTES.has(attrName)) {
      try {
        return fileTimeToDate(BigInt(str));
      } catch {
        return str;
      }
    }
    return str;
  }

  // ── Generalized Time ──
  if (syntax === AD_SYNTAX.TIME) {
    return parseGeneralizedTime(str);
  }

  return str;
}

// ─── LDAP path parser ───────────────────────────────────────────────

/**
 * Parse a base path like "LDAP://server/DC=example,DC=com"
 * or "LDAP://DC=example,DC=com" into { host, baseDn }.
 */
function parseLdapPath(basePath) {
  let raw = basePath;
  if (raw.startsWith("LDAP://")) raw = raw.substring(7);

  let host = null;
  let baseDn = raw;

  // "server.domain.com/DC=…" pattern
  const slash = raw.indexOf("/");
  if (slash !== -1 && !raw.substring(0, slash).includes("=")) {
    host = raw.substring(0, slash);
    baseDn = raw.substring(slash + 1);
  }

  // Derive host from DC components when not specified explicitly
  if (!host) {
    const dcParts = [];
    const re = /DC=([^,]+)/gi;
    let m;
    while ((m = re.exec(baseDn)) !== null) dcParts.push(m[1]);
    if (dcParts.length > 0) host = dcParts.join(".");
  }

  return { host, baseDn };
}

// ─── ParsePathComponents ─────────────────────────────────────────────

/**
 * Extract the OU/CN path components from a distinguished name,
 * excluding the leaf (first RDN) and the DC= tail.
 * Returns the components in root→leaf order (reversed).
 *
 * E.g. "CN=John,OU=Staff,OU=Paris,DC=example,DC=com"
 *   → ["Paris", "Staff"]
 */
export function parsePathComponents(dn) {
  const components = [];

  // Find where DC= components begin
  const dcPos = dn.search(/DC=/i);
  const limit = dcPos === -1 ? dn.length : dcPos;

  let first = true;
  let pos = 0;
  while (pos < limit) {
    const eq = dn.indexOf("=", pos);
    if (eq === -1 || eq >= limit) break;

    const valStart = eq + 1;
    let comma = dn.indexOf(",", valStart);
    if (comma === -1 || comma >= limit) comma = limit;

    if (first) {
      first = false; // skip the leaf RDN
    } else {
      components.push(dn.substring(valStart, comma));
    }

    pos = comma < limit ? comma + 1 : limit;
  }

  components.reverse();
  return components;
}

// ─── Tree building (OUTPUT_TYPE.TREE) ───────────────────────────────

/** Simple string hash (matches std::hash<std::string> in spirit). */
function hashString(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

/**
 * Add _path, title, id metadata to an object for tree display.
 */
function prepareObjectForTree(obj, dn, ouPath) {
  obj._path = ouPath;
  if (obj.title && Array.isArray(obj.title) && obj.title.length > 0) {
    obj.title = obj.title[0];
  }
  if (!obj.title) {
    obj.title = dn;
  }
  if (!obj.id) {
    obj.id = hashString(dn);
  }
}

/**
 * Convert a flat array of LDAP objects into a tree organized by OU path.
 *
 * Intermediate OU nodes: { id, title, _path, children: [] }
 * Leaf objects: { ...attrs, _path, title, id }
 *
 * @param {object[]} flatResults - Flat array from findObjects / query
 * @returns {object[]} Tree structure
 */
export function toTree(flatResults) {
  const tree = [];
  const pathCache = new Map();

  for (const obj of flatResults) {
    const dnArr = obj.distinguishedName;
    if (!dnArr || !Array.isArray(dnArr) || dnArr.length === 0) {
      tree.push(obj);
      continue;
    }

    const dn = dnArr[0];
    const ouPath = parsePathComponents(dn);
    prepareObjectForTree(obj, dn, ouPath);

    let current = tree;
    let pathKey = "";
    const currentPath = [];

    for (const child of ouPath) {
      pathKey += "/" + child;
      currentPath.push(child);

      const cached = pathCache.get(pathKey);
      if (cached) {
        current = cached;
      } else {
        let found = current.find((node) => node.title === child);
        if (!found) {
          found = {
            id: hashString(child),
            title: child,
            _path: [...currentPath],
            children: [],
          };
          current.push(found);
        }
        current = found.children;
        pathCache.set(pathKey, current);
      }
    }

    current.push(obj);
  }

  return tree;
}

// ─── Sorting ────────────────────────────────────────────────────────

/**
 * Sort key: containers (nodes with children/title) sort before leaves.
 */
function extractSortKey(node) {
  if (node.distinguishedName && Array.isArray(node.distinguishedName) && node.distinguishedName.length > 0) {
    return "1" + node.distinguishedName[0];
  }
  if (node.title && typeof node.title === "string") {
    return "0" + node.title;
  }
  return "";
}

/**
 * Sort a flat array of LDAP objects by distinguishedName.
 */
export function sortByDN(array) {
  if (!Array.isArray(array) || array.length <= 1) return array;
  return array.sort((a, b) => extractSortKey(a).localeCompare(extractSortKey(b)));
}

/**
 * Recursively sort a tree (from toTree) — containers first, then leaves,
 * both alphabetically.
 */
export function sortTreeByDN(array) {
  if (!Array.isArray(array) || array.length <= 1) return array;

  for (const node of array) {
    if (node.children && Array.isArray(node.children)) {
      sortTreeByDN(node.children);
    }
  }

  array.sort((a, b) => extractSortKey(a).localeCompare(extractSortKey(b)));
  return array;
}

// ─── Internal: connect + bind helper ────────────────────────────────

/**
 * Open an LDAP connection and authenticate.
 * Returns the LDAP session handle (ld).
 */
function ldapConnect(host, options = {}) {
  const ldap = wldap32();

  // host: plain JS string passes through LPCWSTR argtype via the c_wchar_p
  // keepalive mechanism; Python-ctypes parity.
  const ld = ldap.ldap_initW(host || null, options.port || LDAP_PORT);
  if (!ld) {
    throw new Error(`ldap_initW failed: could not connect to ${host || "default"}`);
  }

  try {
    const version = new c_uint32(LDAP_VERSION3);
    let rc = ldap.ldap_set_optionW(ld, LDAP_OPT_VERSION, byref(version));
    check(rc, "ldap_set_optionW(LDAP_OPT_VERSION)");

    const referrals = new c_uint32(LDAP_OPT_OFF);
    rc = ldap.ldap_set_optionW(ld, LDAP_OPT_REFERRALS, byref(referrals));
    check(rc, "ldap_set_optionW(LDAP_OPT_REFERRALS)");

    // Signing and sealing (Kerberos / NTLM after the NEGOTIATE bind): the
    // session is integrity-protected and encrypted on port 389, as domain
    // controllers that require LDAP signing expect. options.encrypt = false
    // turns it off.
    if (options.encrypt !== false) {
      check(ldap.ldap_set_optionW(ld, LDAP_OPT_SIGN, LDAP_OPT_ON), "ldap_set_optionW(LDAP_OPT_SIGN)");
      check(ldap.ldap_set_optionW(ld, LDAP_OPT_ENCRYPT, LDAP_OPT_ON), "ldap_set_optionW(LDAP_OPT_ENCRYPT)");
    }

    // Connect now, with a timeout: otherwise an unreachable server blocks
    // the bind for the TCP connection timeout.
    const timeout = new LDAP_TIMEVAL(options.timeout ?? DEFAULT_TIMEOUT_SECONDS, 0);
    check(ldap.ldap_connect(ld, byref(timeout)), `ldap_connect(${host || "default server"})`);

    if (options.username && options.password) {
      // SEC_WINNT_AUTH_IDENTITY_W fields are LPCWSTR — assigning strings uses
      // the c_wchar_p struct-field keepalive (Python parity).
      const auth = new SEC_WINNT_AUTH_IDENTITY_W();
      auth.User = options.username;
      auth.UserLength = options.username.length;
      auth.Password = options.password;
      auth.PasswordLength = options.password.length;
      if (options.domain) {
        auth.Domain = options.domain;
        auth.DomainLength = options.domain.length;
      } else {
        auth.Domain = null;
        auth.DomainLength = 0;
      }
      auth.Flags = SEC_WINNT_AUTH_IDENTITY_UNICODE;

      rc = ldap.ldap_bind_sW(ld, null, byref(auth), LDAP_AUTH_NEGOTIATE);
    } else {
      rc = ldap.ldap_bind_sW(ld, null, null, LDAP_AUTH_NEGOTIATE);
    }
    check(rc, "ldap_bind_sW");

    return ld;
  } catch (err) {
    try {
      ldap.ldap_unbind(ld);
    } catch {
      /* ignore */
    }
    throw err;
  }
}

/** NULL-terminated array with a single control pointer (Python: (c_void_p * 2)(control, None)). */
function buildControlsArray(controlPtr) {
  return array(c_void_p, 2)(controlPtr, null);
}

// ─── Schema loader ──────────────────────────────────────────────────

/**
 * Load AD attribute schema so interpretValue can use syntax OIDs
 * instead of hardcoded attribute-name sets.
 *
 * Queries CN=Schema,CN=Configuration,DC=… for all attributeSchema objects,
 * building a Map<lowerAttrName, syntaxOID> cached for the session lifetime.
 *
 * Has a recursion guard: ensureSchema → query → ensureSchema is a no-op
 * on the second call because _loadingSchema is already true.
 */
function ensureSchema(basePath, options) {
  if (_schemaCache || _loadingSchema) return;
  _loadingSchema = true;

  try {
    const { host, baseDn } = parseLdapPath(basePath);
    const dcPart = baseDn.match(/DC=.*/i)?.[0];
    if (!dcPart) return;

    // Same server as the query (an explicit "LDAP://server/..." included).
    const schemaDn = `CN=Schema,CN=Configuration,${dcPart}`;
    const schemaPath = host ? `LDAP://${host}/${schemaDn}` : `LDAP://${schemaDn}`;

    const attrs = query("(objectClass=attributeSchema)", schemaPath, SCOPE.ONELEVEL, ["lDAPDisplayName", "attributeSyntax"], { ...options, maxObjects: -1 });

    _schemaCache = new Map();
    for (const attr of attrs) {
      const name = attr.lDAPDisplayName?.[0];
      const syntax = attr.attributeSyntax?.[0];
      if (name && syntax) {
        _schemaCache.set(name.toLowerCase(), syntax);
      }
    }
  } catch (err) {
    console.warn("Warning: could not load AD schema:", err.message);
  } finally {
    _loadingSchema = false;
  }
}

// ─── Core functions ─────────────────────────────────────────────────

/**
 * Open an LDAP connection, authenticate, and execute a search.
 *
 * @param {string|null} host     - LDAP server hostname (null = auto-detect from baseDn)
 * @param {string}      baseDn   - Search base distinguished name
 * @param {number}      scope    - SCOPE.BASE | SCOPE.ONELEVEL | SCOPE.SUBTREE
 * @param {string}      filter   - LDAP search filter
 * @param {string[]}    properties - Attributes to return (empty = all)
 * @param {object}      [options]
 * @param {number}      [options.port=389]
 * @param {string}      [options.username]
 * @param {string}      [options.password]
 * @param {string}      [options.domain]
 * @returns {{ ld: BigInt, searchResult: BigInt }}
 */
export function queryBegin(host, baseDn, scope, filter, properties, options = {}) {
  const ldap = wldap32();
  const ld = ldapConnect(host, options);

  try {
    const attrList = buildAttrList(properties);
    const resultPtr = new c_void_p();

    // baseDn / filter pass through LPCWSTR argtype as plain strings.
    const rc = ldap.ldap_search_sW(ld, baseDn, scope, filter, attrList, 0, byref(resultPtr));
    if (Number(rc) !== LDAP_SUCCESS && resultPtr.value) ldap.ldap_msgfree(resultPtr.value); // allocated also on failure
    check(rc, "ldap_search_sW");

    return { ld, searchResult: resultPtr.value };
  } catch (err) {
    try {
      ldap.ldap_unbind(ld);
    } catch {
      /* ignore */
    }
    throw err;
  }
}

/**
 * Iterate over search results and build an array of objects.
 *
 * Each result object has attributes as keys, values as arrays (multi-valued).
 * Special handling for objectSid, objectGUID, date/time, and boolean attributes.
 *
 * @param {BigInt}  ld           - LDAP connection handle
 * @param {BigInt}  searchResult - Search result handle from queryBegin
 * @param {number}  [maxObjects=-1] - Max objects to return (-1 = unlimited)
 * @returns {object[]}
 */
export function findObjects(ld, searchResult, maxObjects = -1) {
  const ldap = wldap32();
  const results = [];

  let entry = ldap.ldap_first_entry(ld, searchResult);

  while (entry) {
    const obj = {};

    // ── Distinguished name ──
    const dnPtr = ldap.ldap_get_dnW(ld, entry);
    if (dnPtr) {
      const dn = readWideString(dnPtr);
      if (dn) obj.distinguishedName = [dn];
      ldap.ldap_memfreeW(dnPtr);
    }

    // ── Attribute iteration ──
    const berElem = new c_void_p();
    let attrPtr = ldap.ldap_first_attributeW(ld, entry, byref(berElem));

    while (attrPtr) {
      const attrName = readWideString(attrPtr);
      if (!attrName) {
        attrPtr = ldap.ldap_next_attributeW(ld, entry, berElem.value);
        continue;
      }

      // berval** (NULL-terminated array of berval*), as Python: vals[i].contents
      const vals = ldap.ldap_get_values_lenW(ld, entry, attrName);

      if (vals) {
        const count = Number(ldap.ldap_count_values_len(vals));
        const values = [];

        for (let i = 0; i < count && vals[i]; i++) {
          const rawData = readBervalData(vals[i].contents);
          if (rawData.length > 0) {
            values.push(interpretValue(attrName, rawData));
          }
        }

        if (values.length > 0) {
          obj[attrName] = values;
        }

        ldap.ldap_value_free_len(vals);
      }

      attrPtr = ldap.ldap_next_attributeW(ld, entry, berElem.value);
    }

    // Free BerElement
    if (berElem.value) {
      ldap.ber_free(berElem.value, 0);
    }

    results.push(obj);

    if (maxObjects !== -1 && results.length >= maxObjects) break;

    entry = ldap.ldap_next_entry(ld, entry);
  }

  return results;
}

/**
 * Release search results and close the LDAP connection.
 *
 * @param {BigInt} ld           - LDAP connection handle
 * @param {BigInt} searchResult - Search result handle
 */
export function queryEnd(ld, searchResult) {
  const ldap = wldap32();

  if (searchResult) {
    ldap.ldap_msgfree(searchResult);
  }
  if (ld) {
    ldap.ldap_unbind(ld);
  }
}

// ─── LDAPModW builder ────────────────────────────────────────────────

/**
 * Build a single LDAPModW. Values are a NULL-terminated array of wide strings
 * (omit or empty for DELETE of the entire attribute). Strings and arrays are
 * kept alive by the structure, as Python ctypes `_objects`.
 * @param {number} op     - MOD_OP.ADD | MOD_OP.DELETE | MOD_OP.REPLACE
 * @param {string} attr   - Attribute name
 * @param {string[]} [values]
 * @returns {LDAPModW}
 */
function buildLdapMod(op, attr, values) {
  const vals = values && values.length > 0 ? array(c_wchar_p, values.length + 1)(...values.map(String), null) : null;
  return new LDAPModW(op, attr, vals ? cast(vals, POINTER(c_wchar_p)) : null);
}

/**
 * NULL-terminated array of LDAPModW* for ldap_modify_sW
 * (Python: (POINTER(LDAPModW) * (n + 1))(*map(pointer, mods), None)).
 * @param {Array<{op: number, attr: string, values?: string[]}>} modifications
 */
function buildModsArray(modifications) {
  const mods = modifications.map((m) => pointer(buildLdapMod(m.op, m.attr, m.values)));
  return array(POINTER(LDAPModW), mods.length + 1)(...mods, null);
}

// ─── Modify ──────────────────────────────────────────────────────────

/**
 * Modify attributes of an LDAP object.
 *
 * @param {string} dn            - Distinguished name of the object to modify
 * @param {Array<{op: number, attr: string, values?: string[]}>} modifications
 *   Each element:
 *     - op:     MOD_OP.ADD | MOD_OP.DELETE | MOD_OP.REPLACE
 *     - attr:   Attribute name (e.g. "mail", "telephoneNumber")
 *     - values: Array of string values (omit for DELETE of entire attribute)
 * @param {string} basePath      - "LDAP://DC=example,DC=com" (used for connection)
 * @param {object} [options]     - Same connection options as query()
 */
export function modify(dn, modifications, basePath, options = {}) {
  const ldap = wldap32();
  const { host } = parseLdapPath(basePath);
  const ld = ldapConnect(options.host || host, options);

  try {
    const modsArray = buildModsArray(modifications);

    // dn passes through LPCWSTR argtype as plain JS string.
    const rc = ldap.ldap_modify_sW(ld, dn, modsArray);
    check(rc, "ldap_modify_sW");
  } finally {
    ldap.ldap_unbind(ld);
  }
}

/**
 * High-level query function with automatic paging.
 * Connects, authenticates, and iterates through ALL pages of results.
 *
 * @param {string}   filter      - LDAP filter, e.g. "(objectClass=user)"
 * @param {string}   basePath    - "LDAP://DC=example,DC=com" or "LDAP://server/DC=…"
 * @param {number}   [scope]     - SCOPE.BASE | SCOPE.ONELEVEL | SCOPE.SUBTREE
 * @param {string[]} [properties] - Attributes to return ([] = all)
 * @param {object}   [options]
 * @param {string}   [options.host]       - Override LDAP server hostname
 * @param {number}   [options.port=389]   - LDAP port
 * @param {string}   [options.username]   - Explicit username
 * @param {string}   [options.password]   - Explicit password
 * @param {string}   [options.domain]     - NT domain for NEGOTIATE auth
 * @param {number}   [options.pageSize=1000] - Page size for paged results
 * @param {number}   [options.maxObjects=-1] - Limit results (-1 = unlimited)
 * @param {number}   [options.outputType=OUTPUT_TYPE.FLAT] - FLAT=flat array, TREE=tree by OU path
 * @param {function} [options.onObject] - Callback invoked per-object
 * @returns {object[]} Array (FLAT) or tree (TREE) of LDAP objects
 */
export function query(filter, basePath, scope = SCOPE.SUBTREE, properties = [], options = {}) {
  ensureSchema(basePath, options);

  const ldap = wldap32();
  const { host, baseDn } = parseLdapPath(basePath);
  const pageSize = options.pageSize || 1000;
  const maxObjects = options.maxObjects || -1;

  const ld = ldapConnect(options.host || host, options);

  // Cookie for paging — starts as NULL (empty berval); freed in finally.
  let cookiePtr = null; // PBERVAL: the berval* of the cookie

  try {
    const attrList = buildAttrList(properties);
    const allResults = [];

    // eslint-disable-next-line no-constant-condition
    while (true) {
      // 1. Create page control
      const pageControlPtr = new c_void_p();
      check(ldap.ldap_create_page_controlW(ld, pageSize, cookiePtr, 1, byref(pageControlPtr)), "ldap_create_page_controlW");

      // The page's result, control and returned controls are freed even when
      // a step fails.
      const resultPtr = new c_void_p();
      const returnedControlsPtr = new c_void_p();
      let newCookie = null;
      try {
        // 2. Build server controls array: [pageControl, NULL]
        const serverControls = buildControlsArray(pageControlPtr.value);

        // 3. Paged search — baseDn / filter as plain strings (LPCWSTR).
        const rc = ldap.ldap_search_ext_sW(
          ld,
          baseDn,
          scope,
          filter,
          attrList,
          0, // attrsonly
          serverControls, // server controls
          null, // client controls
          null, // timeout
          0, // sizelimit (0 = server default)
          byref(resultPtr),
        );
        check(rc, "ldap_search_ext_sW");

        // 4. Process this page of results
        const pageResults = findObjects(ld, resultPtr.value, maxObjects === -1 ? -1 : maxObjects - allResults.length);
        allResults.push(...pageResults);

        // 5. Parse server controls from result to get the cookie for next page
        const returnCode = new c_uint32();
        const parsed = ldap.ldap_parse_resultW(ld, resultPtr.value, byref(returnCode), null, null, null, byref(returnedControlsPtr), 0);
        if (Number(parsed) === LDAP_SUCCESS && returnedControlsPtr.value) {
          // 6. Extract cookie from returned controls
          const totalCount = new c_uint32();
          const newCookiePtr = new c_void_p(); // will receive berval*
          if (Number(ldap.ldap_parse_page_controlW(ld, returnedControlsPtr.value, byref(totalCount), byref(newCookiePtr))) === LDAP_SUCCESS) {
            // A POINTER(LDAP_BERVAL) parameter takes a pointer instance, not
            // an integer address (CPython raises ArgumentError): cast it.
            if (newCookiePtr.value) newCookie = cast(newCookiePtr.value, PBERVAL);
          }
        }
      } finally {
        // Free search result (allocated also by a failed search), page control
        // and returned server controls
        if (resultPtr.value) ldap.ldap_msgfree(resultPtr.value);
        ldap.ldap_control_freeW(pageControlPtr.value);
        if (returnedControlsPtr.value) ldap.ldap_controls_freeW(returnedControlsPtr.value);
      }

      // 7. No cookie, or an empty one (bv_len 0): no more pages
      if (!newCookie) break;
      if (!newCookie.contents.bv_len) {
        ldap.ber_bvfree(newCookie);
        break;
      }

      // Free the previous cookie before moving to the next one
      if (cookiePtr) ldap.ber_bvfree(cookiePtr);
      cookiePtr = newCookie;

      // Check maxObjects limit
      if (maxObjects !== -1 && allResults.length >= maxObjects) {
        allResults.length = maxObjects;
        break;
      }
    }

    // ── Output type handling ──
    const outputType = options.outputType ?? OUTPUT_TYPE.FLAT;
    const onObject = typeof options.onObject === "function" ? options.onObject : null;

    if (outputType === OUTPUT_TYPE.TREE) {
      const tree = toTree(allResults);
      sortTreeByDN(tree);

      if (onObject) {
        const walk = (nodes) => {
          for (const node of nodes) {
            onObject(node);
            if (node.children && Array.isArray(node.children)) {
              walk(node.children);
            }
          }
        };
        walk(tree);
      }

      return tree;
    }

    // FLAT mode — flat sorted array
    sortByDN(allResults);

    if (onObject) {
      for (const obj of allResults) {
        onObject(obj);
      }
    }

    return allResults;
  } finally {
    // The last cookie, if the loop exited with one still allocated
    if (cookiePtr) ldap.ber_bvfree(cookiePtr);
    ldap.ldap_unbind(ld);
  }
}

// ─── Ldap — static façade ───────────────────────────────────────────

export class Ldap {
  /**
   * Query an LDAP directory.
   * @see query() for full parameter documentation.
   */
  static query(filter, basePath, scope = SCOPE.SUBTREE, properties = [], options = {}) {
    return query(filter, basePath, scope, properties, options);
  }

  /**
   * Modify attributes of an LDAP object.
   * @see modify() for full parameter documentation.
   */
  static modify(dn, modifications, basePath, options = {}) {
    return modify(dn, modifications, basePath, options);
  }

  /** Release all shared DLL handles. */
  static close() {
    _schemaCache = null;
    if (_wldap32) {
      _wldap32.close();
      _wldap32 = null;
    }
    if (_advapi32) {
      _advapi32.close();
      _advapi32 = null;
    }
    if (_ole32) {
      _ole32.close();
      _ole32 = null;
    }
    if (_kernel32) {
      _kernel32.close();
      _kernel32 = null;
    }
  }
}

export default Ldap;
