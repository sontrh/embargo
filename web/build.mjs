#!/usr/bin/env node
// Builds the site into dist/. Run `forge build` first: the practice uses the compiled contract.
import { build } from "esbuild";
import fs from "node:fs";

const here = (path) => new URL(path, import.meta.url).pathname;
const artifact = (name, file = name) => JSON.parse(fs.readFileSync(here(`../out/${file}.sol/${name}.json`)));
fs.writeFileSync(here("contracts.json"), JSON.stringify({ embargo: artifact("Embargo").bytecode.object, playMoney: artifact("PlayMoney", "Money").deployedBytecode.object }));

fs.rmSync(here("../dist"), { recursive: true, force: true });
await build({
  entryPoints: ["main.js", "practice-worker.js", "book-worker.js"].map(here).filter(fs.existsSync), outdir: here("../dist"), bundle: true, splitting: true, format: "esm",
  minify: true, target: "es2022", chunkNames: "code/[name]-[hash]", define: { global: "globalThis" }, logLevel: "warning",
  plugins: [{
    // A test can point the site at a local chain: NETWORKS=file.json
    name: "networks",
    setup: ({ onLoad }) => process.env.NETWORKS && onLoad({ filter: /networks\.json$/ }, () => ({ contents: fs.readFileSync(process.env.NETWORKS, "utf8"), loader: "json" })),
  }],
});
for (const file of ["index.html", "style.css", "logo.svg", "card.jpg", "fonts"]) fs.cpSync(here(file), here(`../dist/${file}`), { recursive: true });
