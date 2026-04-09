#!/usr/bin/env node

import fs from "fs";
import path from "path";
import { parseEnvFile, mergeSections } from "../parser.js";
import {
  generateConfigJS,
  generateDTS,
  generateEnvExample,
} from "../generator.js";

// ─── COLORS ──────────────────────────────────────────────────────────────────

const c = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
  gray: "\x1b[90m",
};

const log = {
  info: (msg) => console.log(`${c.cyan}ℹ${c.reset}  ${msg}`),
  success: (msg) => console.log(`${c.green}✔${c.reset}  ${msg}`),
  warn: (msg) => console.log(`${c.yellow}⚠${c.reset}  ${msg}`),
  error: (msg) => console.error(`${c.red}✖${c.reset}  ${msg}`),
  section: (msg) => console.log(`\n${c.bold}${msg}${c.reset}`),
  dim: (msg) => console.log(`${c.gray}   ${msg}${c.reset}`),
};

// ─── HELPERS ─────────────────────────────────────────────────────────────────

function detectModuleType() {
  const pkgPath = path.resolve("package.json");
  if (!fs.existsSync(pkgPath)) return "cjs";
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
  return pkg.type === "module" ? "esm" : "cjs";
}

function write(filePath, content) {
  fs.writeFileSync(filePath, content, "utf-8");
  log.success(`Written  ${c.cyan}${filePath}${c.reset}`);
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const cmd = args.find((a) => !a.startsWith("--")) || "generate";
  const flags = {
    outDir: args.find((a) => a.startsWith("--out="))?.split("=")[1] || ".",
    env: args.find((a) => a.startsWith("--env="))?.split("=")[1] || null,
    noTypes: args.includes("--no-types"),
    noExample: args.includes("--no-example"),
    validate: args.includes("--validate"),
    keyCase:
      args.find((a) => a.startsWith("--key-case="))?.split("=")[1] || "as-is",
  };
  return { cmd, flags };
}

// ─── COMMANDS ────────────────────────────────────────────────────────────────

function cmdGenerate(flags) {
  log.section("env-config-gen");

  // 1. detect module type
  const moduleType = detectModuleType();
  log.info(
    `Module type : ${c.bold}${moduleType === "esm" ? 'ESM (type: "module")' : "CJS (CommonJS)"}${c.reset}`,
  );

  // 2. detect NODE_ENV
  const nodeEnv = flags.env || process.env.NODE_ENV || "development";
  log.info(`NODE_ENV    : ${c.bold}${nodeEnv}${c.reset}`);

  // 3. load .env (base)
  const basePath = path.resolve(".env");
  if (!fs.existsSync(basePath)) {
    log.error(`No .env file found at ${basePath}`);
    process.exit(1);
  }

  let sections = parseEnvFile(basePath);
  log.info(`Loaded      : ${c.cyan}.env${c.reset}`);

  // 4. load .env.<nodeEnv> override if it exists
  const overridePath = path.resolve(`.env.${nodeEnv}`);
  if (fs.existsSync(overridePath)) {
    const overrideSections = parseEnvFile(overridePath);
    sections = mergeSections(sections, overrideSections);
    log.info(
      `Merged      : ${c.cyan}.env.${nodeEnv}${c.reset} ${c.gray}(overrides applied)${c.reset}`,
    );
  } else {
    log.warn(
      `No ${c.cyan}.env.${nodeEnv}${c.reset} found — using base .env only`,
    );
  }

  const totalVars = sections.reduce((n, s) => n + s.entries.length, 0);
  log.dim(
    `${totalVars} variables across ${sections.filter((s) => s.comment).length} sections`,
  );

  // 5. validate required vars (no empty values)
  if (flags.validate) {
    cmdValidate(sections);
  }

  const outDir = path.resolve(flags.outDir);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  console.log("");

  // 6. generate config.js
  const configJS = generateConfigJS(sections, moduleType, flags.keyCase);
  write(path.join(outDir, "config.js"), configJS);

  // 7. generate config.d.ts
  if (!flags.noTypes) {
    const dts = generateDTS(sections, flags.keyCase);
    write(path.join(outDir, "config.d.ts"), dts);
  }

  // 8. generate .env.example
  if (!flags.noExample) {
    const example = generateEnvExample(sections);
    write(path.join(outDir, ".env.example"), example);
  }

  console.log("");
  log.success(`Done!`);

  if (moduleType === "esm") {
    log.dim(
      `import { port, mongodbUri } from './${flags.outDir === "." ? "" : flags.outDir + "/"}config.js';`,
    );
  } else {
    log.dim(
      `const { port, mongodbUri } = require('./${flags.outDir === "." ? "" : flags.outDir + "/"}config');`,
    );
  }
}

function cmdValidate(sections) {
  log.section("Validating env vars...");

  const missing = [];
  for (const section of sections) {
    for (const { key, value } of section.entries) {
      if (!value || value.trim() === "") {
        missing.push(key);
      }
    }
  }

  if (missing.length === 0) {
    log.success("All env vars are set");
  } else {
    log.error(`Missing or empty env vars:`);
    missing.forEach((k) => console.log(`   ${c.red}✖${c.reset} ${k}`));
    process.exit(1);
  }
}

function cmdHelp() {
  console.log(`
${c.bold}env-config-gen${c.reset} — Generate config.js + config.d.ts + .env.example from .env

${c.bold}Usage:${c.reset}
  npx env-config-gen ${c.cyan}[command]${c.reset} ${c.gray}[options]${c.reset}

${c.bold}Commands:${c.reset}
  ${c.cyan}generate${c.reset}          Generate config.js, config.d.ts, .env.example  ${c.gray}(default)${c.reset}
  ${c.cyan}validate${c.reset}          Check all vars in .env are set (not empty)
  ${c.cyan}help${c.reset}              Show this help

${c.bold}Options:${c.reset}
  ${c.cyan}--out=<dir>${c.reset}       Output directory                 ${c.gray}default: .${c.reset}
  ${c.cyan}--env=<name>${c.reset}      Override NODE_ENV                ${c.gray}default: development${c.reset}
  ${c.cyan}--key-case=<style>${c.reset} Key transformation style         ${c.gray}default: camel${c.reset}
                      ${c.gray}as-is, camel, pascal, snake, upper, lower${c.reset}
  ${c.cyan}--validate${c.reset}        Also validate while generating
  ${c.cyan}--no-types${c.reset}        Skip config.d.ts generation
  ${c.cyan}--no-example${c.reset}      Skip .env.example generation

${c.bold}Examples:${c.reset}
  npx env-config-gen
  npx env-config-gen --out=src/config
  npx env-config-gen --env=production --validate
  npx env-config-gen --no-types --no-example

${c.bold}Multi-env:${c.reset}
  Reads ${c.cyan}.env${c.reset} as base, then merges ${c.cyan}.env.<NODE_ENV>${c.reset} on top.
  e.g.  .env + .env.production  →  production config.js
`);
}

// ─── MAIN ────────────────────────────────────────────────────────────────────

const { cmd, flags } = parseArgs(process.argv);

switch (cmd) {
  case "generate":
    cmdGenerate(flags);
    break;
  case "validate": {
    const sections = parseEnvFile(path.resolve(".env"));
    cmdValidate(sections);
    break;
  }
  case "help":
  case "--help":
  case "-h":
    cmdHelp();
    break;
  default:
    log.error(`Unknown command: ${cmd}`);
    cmdHelp();
    process.exit(1);
}
