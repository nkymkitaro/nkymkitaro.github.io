# LiteRT.js(Google、Apache License 2.0)

- 元: npm `@litertjs/core` 2.6.0 https://www.npmjs.com/package/@litertjs/core
- `litert.min.js`: `dist/index.js` を esbuild で1つのファイルにまとめたもの(`--bundle --minify --format=iife --global-name=LiteRTjs`)
- `litert_wasm_internal.*`: ふつうの端末用。`litert_wasm_compat_internal.*`: relaxed SIMD がない端末用(どちらを読むかは自動)
- 使う所: `lab/js/pose-net.js`(ケンソク！の骨格)
