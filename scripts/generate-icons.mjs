#!/usr/bin/env node
/**
 * Rasterises the Sathi logo into every icon the PWA manifest needs.
 *
 *   pnpm icons
 *
 * Source of truth: public/logo.svg. Outputs:
 *   public/pwa-64x64.png
 *   public/pwa-192x192.png
 *   public/pwa-512x512.png
 *   public/maskable-icon-512x512.png  (safe-zone padded, opaque background)
 *   public/apple-touch-icon-180x180.png
 *   public/favicon.ico                (32x32 PNG payload in an ICO container)
 */
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

import sharp from 'sharp'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const publicDir = path.join(root, 'public')
const logoSvg = await readFile(path.join(publicDir, 'logo.svg'))

const BG = { r: 69, g: 52, b: 196, alpha: 1 }

/** Renders the logo at `size`, optionally padding it inside a safe zone. */
async function render(size, { maskable = false } = {}) {
  if (!maskable) {
    return sharp(logoSvg, { density: 512 }).resize(size, size).png().toBuffer()
  }

  // Maskable icons must keep their content within a 40% radius safe zone.
  const inset = Math.round(size * 0.16)
  const inner = size - inset * 2
  const glyph = await sharp(logoSvg, { density: 512 }).resize(inner, inner).png().toBuffer()

  return sharp({
    create: { width: size, height: size, channels: 4, background: BG },
  })
    .composite([{ input: glyph, top: inset, left: inset }])
    .png()
    .toBuffer()
}

const targets = [
  ['pwa-64x64.png', 64],
  ['pwa-192x192.png', 192],
  ['pwa-512x512.png', 512],
  ['apple-touch-icon-180x180.png', 180],
]

for (const [name, size] of targets) {
  const buffer = await render(size)
  await writeFile(path.join(publicDir, name), buffer)
  console.log(`  ✓ ${name} (${size}×${size})`)
}

const maskable = await render(512, { maskable: true })
await writeFile(path.join(publicDir, 'maskable-icon-512x512.png'), maskable)
console.log('  ✓ maskable-icon-512x512.png')

// ---- favicon.ico (single 32×32 PNG-compressed entry) ----------------------
const png32 = await render(32)
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0) // reserved
header.writeUInt16LE(1, 2) // type: icon
header.writeUInt16LE(1, 4) // image count

const entry = Buffer.alloc(16)
entry.writeUInt8(32, 0) // width
entry.writeUInt8(32, 1) // height
entry.writeUInt8(0, 2) // palette count
entry.writeUInt8(0, 3) // reserved
entry.writeUInt16LE(1, 4) // color planes
entry.writeUInt16LE(32, 6) // bits per pixel
entry.writeUInt32LE(png32.length, 8) // payload size
entry.writeUInt32LE(6 + 16, 12) // payload offset

await writeFile(path.join(publicDir, 'favicon.ico'), Buffer.concat([header, entry, png32]))
console.log('  ✓ favicon.ico (32×32)')

console.log('\nIcons written to public/')
