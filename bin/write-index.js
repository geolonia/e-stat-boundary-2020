#!/usr/bin/env node

// docs/index.json に、ファイルのある市区町村コードの一覧を書く。build.js の最後に呼ばれる。
// CDN は無いファイルに 404 ではなく 403 を返すので、利用側は「ファイルが無い」ことをこの一覧で判断する。

const fs = require('fs')
const path = require('path')

const docs = path.join(path.dirname(__dirname), 'docs')

const listAdmins = () => {
  const admins = []
  for (const pref of fs.readdirSync(docs).sort()) {
    const dir = path.join(docs, pref)
    if (!fs.statSync(dir).isDirectory()) continue
    for (const name of fs.readdirSync(dir).sort()) {
      if (name.endsWith('.json')) admins.push(name.slice(0, -5))
    }
  }
  return admins
}

const writeIndex = () => {
  const admins = listAdmins()
  fs.writeFileSync(path.join(docs, 'index.json'), JSON.stringify({ admins }))
  return admins.length
}

module.exports = { listAdmins, writeIndex }

if (require.main === module) {
  console.log(`wrote index.json with ${writeIndex()} municipalities`)
}
