#!/usr/bin/env node

// data/shape/ の都道府県ごとのアーカイブ（scripts/download.sh で取得）から、
// 市区町村ごとのファイル docs/<都道府県コード>/<市区町村コード>.json と、その一覧 docs/index.json を作る。
//
// - 形は間引く。mapshaper は隣り合う区域が共有する境界を同じように間引くので、区域の間に隙間はできない。
//   keep-shapes で、間引いても区域（Feature）は消さない。
// - 座標は小数 5 桁（約 1 m）に丸める。
// - 残す属性は KEY_CODE（統計表と結び付けるキー）、S_NAME（町丁・字の名前）、HCODE（8101 は町丁・字、
//   8154 は水面調査区）だけ。値は変えない。
// - 飛び地などで 1 つの区域が複数の Polygon になるときは、同じ属性の Polygon Feature を並べる。

const fs = require('fs')
const os = require('os')
const path = require('path')
const mapshaper = require('mapshaper')
const { writeIndex } = require('./write-index')

const root = path.dirname(__dirname)
const shapeDir = path.join(root, 'data', 'shape')
const docs = path.join(root, 'docs')
const { execFileSync } = require('child_process')
const SIMPLIFY = process.env.SIMPLIFY || '10%'

// 47 のアーカイブが 1 つのデータセットであることを確かめる値（移植元の検証と同じ）。
// 1 つの都道府県だけ列や測地系や件数が違っても、46 は黙って動いてしまうため。
const EXPECTED_ARCHIVES = 47
const EXPECTED_RECORDS = 232019
const FIELDS = [
  'KEY_CODE', 'PREF', 'CITY', 'S_AREA', 'PREF_NAME', 'CITY_NAME', 'S_NAME',
  'KIGO_E', 'HCODE', 'AREA', 'PERIMETER', 'R2KAxx', 'R2KAxx_ID', 'KIHON1',
  'DUMMY1', 'KIHON2', 'KEYCODE1', 'KEYCODE2', 'AREA_MAX_F', 'KIGO_D',
  'N_KEN', 'N_CITY', 'KIGO_I', 'KBSUM', 'JINKO', 'SETAI', 'X_CODE',
  'Y_CODE', 'KCODE1',
].sort().join(',')

const isEmpty = (g) => !g || g.coordinates.length === 0

// 区域を見分けるキー。KEY_CODE だけでは、飛び地などで同じ値の区域が複数ある
const idOf = (p) => `${p.KEY_CODE}|${p.AREA}`

const toPolygons = (feature) => {
  const g = feature.geometry
  const polygons = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]
  const { KEY_CODE, S_NAME, HCODE } = feature.properties
  return polygons.map((coordinates) => ({
    type: 'Feature',
    properties: { KEY_CODE, S_NAME, HCODE: String(HCODE) },
    geometry: { type: 'Polygon', coordinates },
  }))
}

const prjOf = (zip) => execFileSync('unzip', ['-p', zip, '*.prj'], { encoding: 'utf8' })

// 間引いて丸めると潰れてしまう細い区域は、間引く前の形（座標は同じく小数 5 桁）を使う
const unsimplified = async (zip, ids, tmp) => {
  const out = path.join(tmp, 'unsimplified.json')
  await mapshaper.runCommands([
    '-i', JSON.stringify(zip),
    '-filter', JSON.stringify(`${JSON.stringify([...ids])}.includes(KEY_CODE + '|' + AREA)`),
    '-o', JSON.stringify(out), 'format=geojson', 'precision=0.00001',
  ].join(' '))
  const geometries = new Map()
  for (const f of JSON.parse(fs.readFileSync(out, 'utf8')).features) {
    if (isEmpty(f.geometry)) throw new Error(`${zip}: ${f.properties.KEY_CODE} has no shape even before simplifying`)
    geometries.set(idOf(f.properties), f.geometry)
  }
  fs.rmSync(out)
  return geometries
}

const buildPrefecture = async (zip) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'e-stat-boundary-'))
  try {
    await mapshaper.runCommands([
      '-i', JSON.stringify(zip),
      '-each', '"admin=PREF+CITY"',
      '-simplify', SIMPLIFY, 'keep-shapes',
      '-split', 'admin',
      '-o', JSON.stringify(tmp + path.sep), 'format=geojson', 'precision=0.00001',
    ].join(' '))
    const outputs = fs.readdirSync(tmp).map((name) => ({ name, json: JSON.parse(fs.readFileSync(path.join(tmp, name), 'utf8')) }))
    const collapsed = new Set(outputs.flatMap(({ json }) => json.features.filter((f) => isEmpty(f.geometry)).map((f) => idOf(f.properties))))
    const fallback = collapsed.size ? await unsimplified(zip, collapsed, tmp) : new Map()
    let count = 0
    let records = 0
    for (const { name, json } of outputs) {
      for (const f of json.features) {
        if (!isEmpty(f.geometry)) continue
        f.geometry = fallback.get(idOf(f.properties))
        if (!f.geometry) throw new Error(`${zip}: no shape for ${f.properties.KEY_CODE}`)
        console.log(`  ${f.properties.KEY_CODE} ${f.properties.S_NAME}: kept unsimplified (collapsed when simplified)`)
      }
      records += json.features.length
      for (const f of json.features) {
        const fields = Object.keys(f.properties).filter((k) => k !== 'admin').sort().join(',')
        if (fields !== FIELDS) throw new Error(`${zip}: unexpected columns ${fields}`)
      }
      const admin = json.features[0]?.properties.PREF + json.features[0]?.properties.CITY
      if (!/^\d{5}$/.test(admin)) throw new Error(`${zip}: unexpected PREF+CITY in ${name}`)
      const dir = path.join(docs, admin.slice(0, 2))
      fs.mkdirSync(dir, { recursive: true })
      const out = { type: 'FeatureCollection', features: json.features.flatMap(toPolygons) }
      const file = path.join(dir, `${admin}.json`)
      // 同じ市区町村が 2 つのファイルに分かれて出てきたら、上書きせずに止める
      if (fs.existsSync(file)) throw new Error(`${zip}: ${admin} appeared twice`)
      fs.writeFileSync(file, JSON.stringify(out))
      count++
    }
    return { count, records }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

const main = async () => {
  const zips = fs.readdirSync(shapeDir).filter((n) => n.endsWith('.zip')).sort()
  if (zips.length === 0) throw new Error('no archives in data/shape; run scripts/download.sh first')
  if (zips.length !== EXPECTED_ARCHIVES) throw new Error(`expected ${EXPECTED_ARCHIVES} archives, found ${zips.length}`)
  const prjs = new Set(zips.map((z) => prjOf(path.join(shapeDir, z))))
  if (prjs.size !== 1) throw new Error(`the archives do not agree on their datum: ${[...prjs].join(' / ')}`)
  fs.rmSync(docs, { recursive: true, force: true })
  let total = 0
  let records = 0
  for (const z of zips) {
    const r = await buildPrefecture(path.join(shapeDir, z))
    console.log(`${z}: ${r.count} municipalities, ${r.records} areas`)
    total += r.count
    records += r.records
  }
  // keep-shapes で区域は消えないはず。1 つでも消えたら止める
  if (records !== EXPECTED_RECORDS) throw new Error(`expected ${EXPECTED_RECORDS} areas, wrote ${records}`)
  writeIndex()
  console.log(`wrote ${total} files and index.json, ${records} areas, from ${zips.length} archives`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
