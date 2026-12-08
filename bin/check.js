#!/usr/bin/env node

// docs の JSON ファイルが公開している形式に合っているかを確かめる。合わなければ終了コード 1 で終わる。

const path = require('path')
const fs = require('fs')
const { listAdmins } = require('./write-index')

const docs = path.join(path.dirname(__dirname), 'docs')
const errors = []
let files = 0
let features = 0

// 都道府県 47、市区町村のファイル数は 2020 年の国勢調査の時点の数で固定する（増減したら検査で気づく）
const EXPECTED_PREFECTURES = 47
const EXPECTED_FILES = 1897
const HCODES = new Set(['8101', '8154'])

const isPosition = (p) =>
  Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
  p[0] >= 122 && p[0] <= 154.5 && p[1] >= 20 && p[1] <= 46

// リングの始点と終点が同じ座標か（GeoJSON の Polygon の要件）
const isClosed = (ring) =>
  Array.isArray(ring) && ring.length >= 4 && ring.every(isPosition) &&
  ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]

const checkFile = (file, pref, json) => {
  if (json === null || typeof json !== 'object' || json.type !== 'FeatureCollection' || !Array.isArray(json.features) || json.features.length === 0) {
    errors.push(`${file}: not a non-empty FeatureCollection`)
    return
  }
  for (const feature of json.features) {
    const g = feature?.geometry
    if (feature?.type !== 'Feature' || !g || g.type !== 'Polygon' || !Array.isArray(g.coordinates) || g.coordinates.length === 0) {
      errors.push(`${file}: every feature must be a Polygon`)
      return
    }
    if (!g.coordinates.every(isClosed)) {
      errors.push(`${file}: every ring must have 4+ positions within Japan and be closed`)
      return
    }
    const p = feature.properties
    const keys = Object.keys(p || {}).sort().join(',')
    if (keys !== 'HCODE,KEY_CODE,S_NAME') {
      errors.push(`${file}: properties must be KEY_CODE, S_NAME and HCODE (${keys})`)
      return
    }
    if (typeof p.KEY_CODE !== 'string' || !/^\d+$/.test(p.KEY_CODE) || !p.KEY_CODE.startsWith(pref)) {
      errors.push(`${file}: KEY_CODE must be digits starting with ${pref} (${p.KEY_CODE})`)
      return
    }
    if (!HCODES.has(p.HCODE)) {
      errors.push(`${file}: HCODE must be 8101 or 8154 (${p.HCODE})`)
      return
    }
    // 文字コードを読み違えると U+FFFD（置換文字）が入る
    if (p.S_NAME !== null && (typeof p.S_NAME !== 'string' || p.S_NAME.includes('�'))) {
      errors.push(`${file}: S_NAME must be a correctly decoded string or null`)
      return
    }
    features++
  }
}

let prefectures = 0
for (const pref of fs.readdirSync(docs).sort()) {
  const dir = path.join(docs, pref)
  if (!fs.statSync(dir).isDirectory()) continue
  prefectures++
  if (!/^(0[1-9]|[1-3]\d|4[0-7])$/.test(pref)) errors.push(`${pref}: directory name is not a prefecture code (01-47)`)
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.json')) continue
    files++
    const file = `${pref}/${name}`
    const code = name.slice(0, -5)
    if (!/^\d{5}$/.test(code) || !code.startsWith(pref)) errors.push(`${file}: file name is not a municipality code of prefecture ${pref}`)
    let json
    try {
      json = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))
    } catch (e) {
      errors.push(`${file}: invalid JSON (${e.message})`)
      continue
    }
    checkFile(file, pref, json)
  }
}

// index.json はファイルの一覧と過不足なく一致すること
try {
  const index = JSON.parse(fs.readFileSync(path.join(docs, 'index.json'), 'utf8'))
  const keys = Object.keys(index).sort().join(',')
  if (keys !== 'admins') errors.push(`index.json: keys must be exactly admins, found ${keys}`)
  if (JSON.stringify(index.admins) !== JSON.stringify(listAdmins())) errors.push('index.json: admins does not match the files in docs/ (run node bin/write-index.js)')
} catch (e) {
  errors.push(`index.json: ${e.message}`)
}

if (prefectures !== EXPECTED_PREFECTURES) errors.push(`expected ${EXPECTED_PREFECTURES} prefectures, found ${prefectures}`)
if (files !== EXPECTED_FILES) errors.push(`expected ${EXPECTED_FILES} files, found ${files}`)
console.log(`checked ${files} files, ${features} polygons (${prefectures} prefectures)`)
if (errors.length) {
  for (const e of errors.slice(0, 50)) console.error(e)
  console.error(`${errors.length} errors`)
  process.exit(1)
}
