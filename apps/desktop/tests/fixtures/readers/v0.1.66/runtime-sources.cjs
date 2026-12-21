// Reader snapshot runtime-sources.cjs: apps/desktop/src/shared/runtime-sources.ts at v0.1.66 (c62a45f24d99917060c5bd2e002b23ed8ce6c652),
// bundled by scripts/release/snapshot-readers.mjs with vite 6.4.6 in library mode (CommonJS, node:* imports only).
// Generated from the tag: never edit; rerun the recipe. Provenance: runtime-sources.provenance.json.
"use strict";
Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
const SHA256_RE = /^[a-f0-9]{64}$/;
function isRealSha256(value) {
  return SHA256_RE.test(value);
}
function isHttpsUrl(value) {
  return /^https:\/\//i.test(value.trim());
}
const OS_KEYS = ["win", "mac", "linux"];
const PLAIN_FILE_NAME = /^[A-Za-z0-9._-]{1,128}$/;
const KIT_PLATFORMS = ["win-x64", "mac-arm64", "linux-x64"];
function isKitPlatform(value) {
  return typeof value === "string" && KIT_PLATFORMS.includes(value);
}
function isObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function isUnsafeDrivePath(p) {
  return p.includes("..") || /^[\\/]/.test(p) || /^[A-Za-z]:/.test(p);
}
function validateSourceBundle(raw, prefix, errors) {
  if (raw === void 0) return void 0;
  if (!isObject(raw)) {
    errors.push(`"${prefix}" must be a mapping (dir + files) when present`);
    return null;
  }
  let ok = true;
  const dirRaw = raw["dir"];
  if (typeof dirRaw !== "string" || dirRaw.trim() === "") {
    errors.push(`"${prefix}.dir" is required and must be a non-empty string`);
    ok = false;
  } else if (isUnsafeDrivePath(dirRaw.trim())) {
    errors.push(`"${prefix}.dir" must be a drive-relative path with no "..", leading slash, or drive letter`);
    ok = false;
  }
  const recipeUrlRaw = raw["recipe_url"];
  if (recipeUrlRaw !== void 0 && (typeof recipeUrlRaw !== "string" || !isHttpsUrl(recipeUrlRaw))) {
    errors.push(`"${prefix}.recipe_url" must be an https:// URL when present`);
    ok = false;
  }
  const recipeCommitRaw = raw["recipe_commit"];
  if (recipeCommitRaw !== void 0 && (typeof recipeCommitRaw !== "string" || recipeCommitRaw.trim() === "")) {
    errors.push(`"${prefix}.recipe_commit" must be a non-empty string when present`);
    ok = false;
  }
  const filesRaw = raw["files"];
  const files = [];
  if (!Array.isArray(filesRaw) || filesRaw.length === 0) {
    errors.push(`"${prefix}.files" is required and must be a non-empty list`);
    ok = false;
  } else {
    const names = /* @__PURE__ */ new Set();
    filesRaw.forEach((f, i) => {
      const where = `${prefix}.files[${i}]`;
      if (!isObject(f)) {
        errors.push(`"${where}" must be a mapping`);
        ok = false;
        return;
      }
      let entryOk = true;
      const text = (key) => {
        const v = f[key];
        if (typeof v !== "string" || v.trim() === "") {
          errors.push(`"${where}.${key}" is required and must be a non-empty string`);
          entryOk = false;
          return "";
        }
        return v.trim();
      };
      const component = text("component");
      const version = text("version");
      const license = text("license");
      const name = f["name"];
      if (typeof name !== "string" || !PLAIN_FILE_NAME.test(name) || name === "." || name === "..") {
        errors.push(`"${where}.name" must be a plain filename with no path separator`);
        entryOk = false;
      } else if (name.toLowerCase() === "sources.md") {
        errors.push(`"${where}.name" must not be SOURCES.md — the record file is generated, not a pinned archive`);
        entryOk = false;
      } else if (names.has(name)) {
        errors.push(`"${prefix}.files" must not list the same archive twice`);
        entryOk = false;
      } else names.add(name);
      const sha = f["sha256"];
      if (typeof sha !== "string" || !isRealSha256(sha)) {
        errors.push(
          `"${where}.sha256" must be a real lower-case SHA-256 — a placeholder cannot discharge a corresponding-source duty`
        );
        entryOk = false;
      }
      const url = f["url"];
      if (typeof url !== "string" || !isHttpsUrl(url)) {
        errors.push(`"${where}.url" is required and must be an https:// URL`);
        entryOk = false;
      }
      const size = f["size_bytes"];
      let sizeBytes;
      if (size !== void 0) {
        if (typeof size !== "number" || !Number.isInteger(size) || size <= 0) {
          errors.push(`"${where}.size_bytes" must be a positive integer when present`);
          entryOk = false;
        } else sizeBytes = size;
      }
      if (!entryOk) {
        ok = false;
        return;
      }
      files.push({
        component,
        version,
        license,
        name,
        sha256: sha.toLowerCase(),
        url: url.trim(),
        ...sizeBytes !== void 0 ? { sizeBytes } : {}
      });
    });
  }
  if (!ok) return null;
  return {
    dir: dirRaw.trim(),
    files,
    ...typeof recipeUrlRaw === "string" ? { recipeUrl: recipeUrlRaw.trim() } : {},
    ...typeof recipeCommitRaw === "string" ? { recipeCommit: recipeCommitRaw.trim() } : {}
  };
}
function validateFamily(block, prefix, errors) {
  const version = block["version"];
  if (typeof version !== "string" || version.trim() === "") {
    errors.push(`"${prefix}.version" is required and must be a non-empty string`);
  }
  const optionalRaw = block["optional"];
  let optional;
  if (optionalRaw !== void 0) {
    if (typeof optionalRaw !== "boolean") {
      errors.push(`"${prefix}.optional" must be true or false when present`);
    } else optional = optionalRaw;
  }
  const executablesRaw = block["executables"];
  const executables = [];
  if (executablesRaw !== void 0) {
    if (!Array.isArray(executablesRaw) || executablesRaw.length === 0) {
      errors.push(`"${prefix}.executables" must be a non-empty list of unique names when present`);
    } else {
      executablesRaw.forEach((e, i) => {
        if (typeof e !== "string" || !PLAIN_FILE_NAME.test(e) || e === "." || e === ".." || /\.(exe|dll)$/i.test(e)) {
          errors.push(
            `"${prefix}.executables[${i}]" must be a plain executable base name with no path separator or extension`
          );
          return;
        }
        if (executables.includes(e)) {
          errors.push(`"${prefix}.executables" must be a non-empty list of unique names when present`);
          return;
        }
        executables.push(e);
      });
    }
  }
  const sourceBundle = validateSourceBundle(block["source_bundle"], `${prefix}.source_bundle`, errors);
  const buildsRaw = block["builds"];
  const builds = [];
  if (!Array.isArray(buildsRaw) || buildsRaw.length === 0) {
    errors.push(`"${prefix}.builds" is required and must be a non-empty list`);
  } else {
    buildsRaw.forEach((b, i) => {
      const where = `${prefix}.builds[${i}]`;
      if (!isObject(b)) {
        errors.push(`${where} must be a mapping`);
        return;
      }
      const osRaw = b["os"];
      if (typeof osRaw !== "string" || !OS_KEYS.includes(osRaw)) {
        errors.push(`${where}.os must be one of: ${OS_KEYS.join(", ")}`);
      }
      const arch = b["arch"];
      if (typeof arch !== "string" || arch.trim() === "") {
        errors.push(`${where}.arch is required and must be a non-empty string`);
      }
      const backend = b["backend"];
      if (typeof backend !== "string" || backend.trim() === "") {
        errors.push(`${where}.backend is required and must be a non-empty string`);
      }
      const url = b["url"];
      if (typeof url !== "string" || !isHttpsUrl(url)) {
        errors.push(`${where}.url is required and must be an https:// URL`);
      }
      const shaRaw = b["sha256"];
      if (typeof shaRaw !== "string" || shaRaw.trim() === "") {
        errors.push(`${where}.sha256 is required and must be a string (hash or placeholder)`);
      }
      const extractTo = b["extract_to"];
      if (typeof extractTo !== "string" || extractTo.trim() === "") {
        errors.push(`${where}.extract_to is required and must be a non-empty string`);
      } else if (isUnsafeDrivePath(extractTo.trim())) {
        errors.push(`${where}.extract_to must be a drive-relative path with no "..", leading slash, or drive letter`);
      }
      const runtimeFilesRaw = b["runtime_files"];
      let runtimeFiles;
      let runtimeFilesOk = true;
      if (runtimeFilesRaw !== void 0) {
        if (!Array.isArray(runtimeFilesRaw)) {
          errors.push(`${where}.runtime_files must be a list of plain filenames when present`);
          runtimeFilesOk = false;
        } else {
          const seenFiles = /* @__PURE__ */ new Set();
          runtimeFiles = [];
          runtimeFilesRaw.forEach((f, j) => {
            if (typeof f !== "string" || !PLAIN_FILE_NAME.test(f) || f === "." || f === "..") {
              errors.push(`${where}.runtime_files[${j}] must be a plain filename`);
              runtimeFilesOk = false;
              return;
            }
            if (seenFiles.has(f) || executables.includes(f) || executables.some((e) => `${e}.exe` === f)) {
              errors.push(`${where}.runtime_files[${j}] duplicates another required file`);
              runtimeFilesOk = false;
              return;
            }
            seenFiles.add(f);
            runtimeFiles.push(f);
          });
        }
      }
      const sizeRaw = b["size_bytes"];
      const sizeBytes = typeof sizeRaw === "number" && Number.isInteger(sizeRaw) && sizeRaw > 0 ? sizeRaw : void 0;
      if (typeof osRaw === "string" && OS_KEYS.includes(osRaw) && typeof arch === "string" && typeof backend === "string" && typeof url === "string" && typeof shaRaw === "string" && typeof extractTo === "string" && !isUnsafeDrivePath(extractTo.trim()) && runtimeFilesOk) {
        builds.push({
          os: osRaw,
          arch: arch.trim(),
          backend: backend.trim(),
          url: url.trim(),
          sha256: shaRaw.trim().toLowerCase(),
          extractTo: extractTo.trim(),
          ...runtimeFiles && runtimeFiles.length > 0 ? { runtimeFiles } : {},
          ...sizeBytes !== void 0 ? { sizeBytes } : {}
        });
      }
    });
  }
  const seen = /* @__PURE__ */ new Set();
  for (const b of builds) {
    const key = `${b.os}/${b.arch}/${b.backend}`;
    if (seen.has(key)) {
      errors.push(`duplicate ${prefix} build for (${key}) — (os, arch, backend) must be unique`);
    }
    seen.add(key);
  }
  if (typeof version !== "string" || version.trim() === "" || builds.length === 0) return null;
  return {
    version: version.trim(),
    builds,
    ...optional !== void 0 ? { optional } : {},
    ...executables.length > 0 ? { executables } : {},
    ...sourceBundle ? { sourceBundle } : {}
  };
}
function validateOcrFamily(block, errors) {
  const version = block["version"];
  if (typeof version !== "string" || version.trim() === "") {
    errors.push('"ocr.version" is required and must be a non-empty string');
  }
  const filesRaw = block["files"];
  const files = [];
  if (!Array.isArray(filesRaw) || filesRaw.length === 0) {
    errors.push('"ocr.files" is required and must be a non-empty list');
  } else {
    filesRaw.forEach((f, i) => {
      const where = `ocr.files[${i}]`;
      if (!isObject(f)) {
        errors.push(`${where} must be a mapping`);
        return;
      }
      const lang = f["lang"];
      if (typeof lang !== "string" || !/^[a-z_]{3,}$/i.test(lang.trim())) {
        errors.push(`${where}.lang must be a traineddata language code (e.g. deu)`);
      }
      const url = f["url"];
      if (typeof url !== "string" || !isHttpsUrl(url)) {
        errors.push(`${where}.url is required and must be an https:// URL`);
      }
      const sha = f["sha256"];
      if (typeof sha !== "string" || sha.trim() === "") {
        errors.push(`${where}.sha256 is required and must be a string (hash or placeholder)`);
      }
      const dest = f["dest"];
      if (typeof dest !== "string" || dest.trim() === "" || isUnsafeDrivePath(dest.trim())) {
        errors.push(`${where}.dest must be a drive-relative path with no "..", leading slash, or drive letter`);
      }
      if (typeof lang === "string" && typeof url === "string" && typeof sha === "string" && typeof dest === "string" && !isUnsafeDrivePath(dest.trim())) {
        files.push({
          lang: lang.trim().toLowerCase(),
          url: url.trim(),
          sha256: sha.trim().toLowerCase(),
          dest: dest.trim()
        });
      }
    });
  }
  const seen = /* @__PURE__ */ new Set();
  for (const f of files) {
    if (seen.has(f.lang)) errors.push(`duplicate ocr file for language "${f.lang}"`);
    seen.add(f.lang);
  }
  if (typeof version !== "string" || version.trim() === "" || files.length === 0) return null;
  return { version: version.trim(), files };
}
function validateRuntimeSources(raw) {
  const errors = [];
  if (!isObject(raw)) {
    return { ok: false, errors: ["runtime-sources must be a YAML mapping"] };
  }
  const llama = raw["llama_cpp"];
  if (!isObject(llama)) {
    return { ok: false, errors: ['"llama_cpp" block is required (version + builds)'] };
  }
  const sources = validateFamily(llama, "llama_cpp", errors);
  let whisper = null;
  const whisperRaw = raw["whisper_cpp"];
  if (whisperRaw !== void 0) {
    if (!isObject(whisperRaw)) {
      errors.push('"whisper_cpp" must be a mapping (version + builds) when present');
    } else {
      whisper = validateFamily(whisperRaw, "whisper_cpp", errors);
    }
  }
  let ocr = null;
  const ocrRaw = raw["ocr"];
  if (ocrRaw !== void 0) {
    if (!isObject(ocrRaw)) {
      errors.push('"ocr" must be a mapping (version + files) when present');
    } else {
      ocr = validateOcrFamily(ocrRaw, errors);
    }
  }
  let kiwix = null;
  const kiwixRaw = raw["kiwix_tools"];
  if (kiwixRaw !== void 0) {
    if (!isObject(kiwixRaw)) {
      errors.push('"kiwix_tools" must be a mapping (version + builds) when present');
    } else {
      kiwix = validateFamily(kiwixRaw, "kiwix_tools", errors);
    }
  }
  if (errors.length > 0 || !sources) {
    return { ok: false, errors };
  }
  const families = { llama_cpp: sources };
  if (whisper) families.whisper_cpp = whisper;
  if (kiwix) families.kiwix_tools = kiwix;
  return {
    ok: true,
    errors: [],
    sources,
    families,
    ...whisper ? { whisper } : {},
    ...ocr ? { ocr } : {}
  };
}
exports.KIT_PLATFORMS = KIT_PLATFORMS;
exports.isKitPlatform = isKitPlatform;
exports.validateRuntimeSources = validateRuntimeSources;
