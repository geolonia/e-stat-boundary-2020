# e-stat-boundary-2020

e-Stat が公開している「令和2年国勢調査 小地域（町丁・字等別）境界データ」を、市区町村ごとの GeoJSON にして配信します。町丁・字の範囲を地図に描くためのデータです。

## 使い方

```
https://cdn.geolonia.com/e-stat-boundary-2020/<都道府県コード>/<市区町村コード>.json
```

- 都道府県コードは 2 桁（`13`）、市区町村コードは 5 桁（`13106`）です。
- 中身は `FeatureCollection` で、各 Feature は `Polygon` です。
- `properties` は次の 3 つです。値は e-Stat のものをそのまま使っています。

| 名前 | 内容 |
|---|---|
| `KEY_CODE` | 区域のコード。国勢調査の小地域集計の表と結び付けるときのキー |
| `S_NAME` | 町丁・字の名前（例: `上野公園`、`上野七丁目`）。名前の無い区域は空文字 `""` |
| `HCODE` | `8101` は町丁・字、`8154` は水面調査区 |

飛び地のように複数の部分からなる区域は、同じ `properties` を持つ `Polygon` が複数並びます。

ファイルのある市区町村コードの一覧は `index.json` にあります。2020年10月1日より後にできた市区町村など、ファイルの無いコードを取得すると、CDN は 404 ではなく 403 を返します。ファイルがあるかどうかは、この一覧で判断してください。

```
https://cdn.geolonia.com/e-stat-boundary-2020/index.json
{"admins":["01100","01101",...]}
```

例: 東京都台東区

```
https://cdn.geolonia.com/e-stat-boundary-2020/13/13106.json
```

## データについて

- 2020 年 10 月 1 日時点の国勢調査の区域です。その後の町名の変更や区画整理、市町村の合併は反映していません。
- 地図に描く用途向けに形を間引き、座標を小数 5 桁（約 1 m）に丸めています。隣り合う区域の境界は同じように間引くので、区域の間に隙間はできません。区域は 1 つも消していません。
- 面積や人口などの属性は含めていません。必要なら `KEY_CODE` で e-Stat の統計表と結び付けてください。

## 作り方

GDAL は不要です。Node.js 22 と `unzip`、`curl` を使います。

```sh
npm install
npm run download   # e-Stat から 47 都道府県のアーカイブを data/shape/ に取得
npm run build      # docs/ を作り直す
npm test           # docs/ の形式を検査
```

- `scripts/download.sh` は、アーカイブごとの md5、大きさ、中のファイルの日付を `data/shape/MANIFEST.md5` に書きます。e-Stat は `Last-Modified` を返さないので、中のファイルの日付が公開日の手がかりになります（47 都道府県とも 2022-06-23）。
- `bin/build.js` は、47 のアーカイブの列と測地系がすべて同じこと、区域の数が 232,019 であることを確かめてから書き出します。どれかが違えば止まります。
- 間引きの度合いは環境変数 `SIMPLIFY`（既定 `10%`）で変えられます。

`master` の `docs/` に変更が入ると、GitHub Actions が cdn.geolonia.com に配信します。

## ライセンス

- `docs/` のデータ: CC BY 4.0。出典と加工の内容は [LICENSE-DATA](LICENSE-DATA) にあります。

  出典：「令和2年国勢調査 小地域（町丁・字等別）境界データ」（政府統計の総合窓口(e-Stat) https://www.e-stat.go.jp/ ）を加工して作成

- コード: MIT。[LICENSE](LICENSE) を見てください。
