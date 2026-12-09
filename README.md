# Memoel（名文ノート）

気に入った文章を保存して読み返す、自分用のWebアプリ（PWA）。
GitHub Pages で公開し、データは自分の Google スプレッドシートに入る。AIなしで動く。

## ファイル

| ファイル | 役割 |
|---|---|
| index.html | 画面 |
| style.css | 見た目（色・文字の大きさは先頭の `:root` で変える） |
| app.js | 動き（項目は先頭の `FIELDS` で決める） |
| sw.js | 電波がなくても開けるようにする。ファイルを直したら `CACHE` の数字を上げる |
| manifest.webmanifest | ホーム画面に追加・Androidの「共有」の行き先 |
| fonts/ | Noto Sans JP（ライセンスは OFL.txt） |
| gas/Code.gs | Google Apps Script のコード（スプレッドシート側に貼る。ここに置いてあるのは控え） |

Apps Script のURLと合言葉はファイルに書かない。アプリの「設定」で入れ、端末の中にだけ保存される。

## 項目を足す

1. `app.js` の `FIELDS` に1行足す（例: `{ key: 'author', label: '著者', short: '著者', type: 'text' },`）
2. スプレッドシート「notes」シートの1行目、右端に `author` の列を足す
3. `sw.js` の `CACHE` の数字を上げて、GitHub に上げ直す

## 外から文章を送る（注釈リーダーなどから）

このアプリのURLに、項目を付けて開くと、入力済みの画面が開く。

```
https://<ユーザー名>.github.io/meibun-note/?text=文章&source=出典&page=12&tags=タグ1,タグ2&memo=メモ
```

JavaScript から開く例:

```js
const base = 'https://<ユーザー名>.github.io/meibun-note/';
window.open(base + '?' + new URLSearchParams({ text, source, page }));
```

`FIELDS` にある key ならどれでも渡せる。Androidの「共有」は `title`（→出典）、`text`（→文章）、`url`（→メモ）で届く。

## Apps Script のコードを直したとき

「デプロイ → デプロイを管理 → 鉛筆 → バージョン: 新しいバージョン → デプロイ」。
こうすると URL が変わらない（「新しいデプロイ」だと URL が変わる）。
