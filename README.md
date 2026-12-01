# Machiban（マチバン）— 無料の順番待ち・整理券発券アプリ

**https://github30.github.io/opus55-wait/** ｜ [English](https://github30.github.io/opus55-wait/en/) ｜ [简体中文](https://github30.github.io/opus55-wait/zh/) ｜ [한국어](https://github30.github.io/opus55-wait/ko/) ｜ [Tiếng Việt](https://github30.github.io/opus55-wait/vi/)

飲食店・市役所・病院などで使える、登録不要・無料の順番待ち（整理券発券・呼び出し）Webアプリです。
回転寿司チェーンの受付機、役所の発券機、病院の呼び出しモニター、スマホで待ち状況を確認できる順番待ちサービスなどを参考に、よく使われる機能をひとつのPWAにまとめました。

![呼び出しモニター](src/static/img/screenshot-wide.png)

## 主な機能

| 画面 | URL | できること |
| --- | --- | --- |
| 受付機 | `#/kiosk` | お客様がタッチで整理券を発券（席・用件 → 人数 → お名前（任意））。QRコード・印刷・30秒で自動リセット・5言語ボタン・長押しで終了 |
| スタッフ管理 | `#/staff` | 次を呼ぶ（区分別）、個別呼出、再呼出、案内済/完了、不在、列に戻す、取消、編集、手動発券、受付停止、履歴、集計（時間帯別・平均待ち）、CSV出力、設定 |
| 呼び出しモニター | `#/display` | 大きな番号表示、チャイム＋音声読み上げ（5言語）、新着ポップアップ、待ち番号一覧、待ち状況QR、画面スリープ防止 |
| 待ち状況 | `#/status` | 呼び出し中の番号、区分ごとの待ち組数・目安時間、番号検索、ネット受付（任意） |
| 整理券 | `#/ticket/<id>` | あと何組・目安時間、「まもなく」通知、呼び出し時の音・振動・通知、キャンセル |

- **業種プリセット**: 飲食店（テーブル/カウンター/どちらでも＋人数）、役所（A/B/C の区分別番号＋窓口）、病院（初診/再診＋診察室・会計）、シンプル
- **待ち時間予測**: 当日の実際の呼び出し間隔から学習（設定値とブレンド）
- **ローカルモード**: 1台でオフライン動作。同じ端末の別ウィンドウ（受付機＋モニターなど）と BroadcastChannel で同期
- **クラウド同期（任意）**: Cloudflare Workers + Durable Objects（WebSocket）で複数端末・お客様のスマホとリアルタイム同期
- **PWA**: `display: fullscreen`、オフラインキャッシュ、インストール、更新通知、Wake Lock、全画面ボタン
- **ライト/ダーク/端末設定**、**日本語・English・中文・한국어・Tiếng Việt**（ドロップダウン＋受付機の言語ボタン）
- **アクセシビリティ**: キーボード操作・フォーカス維持・スクリーンリーダー向けライブリージョン・WCAG コントラスト・`prefers-reduced-motion`・狭い画面でのリフロー
- **SEO / AEO / GEO / LLMO**: 言語別の静的HTML、hreflang（x-default）、canonical、OGP/Twitter（言語別画像）、JSON-LD（WebSite・WebApplication・HowTo・FAQPage）、sitemap.xml、robots.txt（AIクローラー許可）、llms.txt / llms-full.txt

## 構成

```
src/
  page.js           言語別 index.html のテンプレート（LP・メタ・JSON-LD・CSP）
  css/app.css       デザイントークン（light-dark()）とUI
  js/core.js        キューのロジック（ブラウザとWorkerで共通・入力検証もここ）
  js/store.js       LocalStore / CloudStore
  js/app.js         ルーター・テーマ・言語・全画面・SW登録
  js/views/*.js     各画面（遅延読み込み）
  i18n/*.json       5言語の辞書
  sw.js             Service Worker
worker/             Cloudflare Worker + Durable Object（同期API）
scripts/            build / serve / lighthouse / gen-assets
test/               ユニットテスト（node:test）
```

### クラウド同期のセキュリティモデル

| 役割 | 持っているもの | できること |
| --- | --- | --- |
| スタッフ（admin） | 管理キー | すべての操作・名前やメモを含む全データ |
| 受付機（kiosk） | 受付機キー | 発券のみ。表示用データ（名前なし）だけを受信。スタッフ画面は開けない |
| 閲覧者（viewer） | ルームIDのみ | 表示用データの閲覧、自分の整理券の秘密IDでのキャンセル、（許可時のみ）ネット受付 |

- ルームID（10文字）は公開情報（モニターのQRに表示）。閲覧者・受付機には**名前・メモ・整理券ID・PINを除いた**データだけを送ります。
- キーはサーバーに SHA-256 ハッシュだけを保存。キー付きリンクを開くと端末に保存し、URLからは即座に削除します。別ルームのリンクで接続先を上書きするときは確認します。漏えい時は「リンクを再発行」でキーを作り直せます。
- 受付機をスタッフ画面に戻すときは、任意のPIN（ローカルモード／管理端末）で保護できます。
- 乱用対策: ルーム作成のレート制限、ネット受付のIP単位・ルーム単位の上限、WebSocket の IP単位・ルーム単位の接続上限と hello タイムアウト、リクエストサイズ上限（ストリーミングで計測）、メッセージ流量制限。
- 30日間使われないルームはアラームで自動削除。日付の切り替えもアラームで深夜0時に実行。

> **注意:** GitHub Pages の `github30.github.io` は同じアカウントの他の Pages サイトと同一オリジンです。同じオリジン上の別サイトからは localStorage（管理キーなど）が読めてしまうため、本番運用では独自ドメインでの配信を推奨します。`robots.txt` / `llms.txt` もサブパスに置かれるため、検索エンジンにはサイトマップを Search Console から送信してください。

## 開発

```bash
npm ci
npm test              # ユニットテスト（キューのロジック・辞書の整合性）
npm run build         # dist/ に出力
npm run serve         # http://localhost:4173/opus55-wait/
npm run assets        # アイコン・OGP画像・スクリーンショット生成（Playwright）
npx lighthouse ...    # または node scripts/lighthouse.mjs（LIGHTHOUSE_BIN / CHROME_PATH を指定）
```

### Worker のデプロイ

```bash
cd worker
npx wrangler deploy   # CLOUDFLARE_API_TOKEN（または API キー）を環境変数で指定
```

`wrangler.toml` の `ALLOWED_ORIGINS` に公開URLのオリジンを設定してください（独自ドメインを使う場合は追加）。API のURLを変える場合は `MACHIBAN_API=https://... npm run build`。

### GitHub Pages

`.github/workflows/pages.yml` がテスト → ビルド → `actions/deploy-pages` でデプロイします（リポジトリの Pages のソースは「GitHub Actions」）。

## 品質チェック

- Lighthouse 13（モバイル／デスクトップ、全5言語）: Performance・Accessibility・Best Practices・SEO すべて 100
- 敵対的レビュー（セキュリティ／ロジック・同期／UX・a11y・PWA・SEO の3観点）で見つかった問題を修正し、回帰テストを追加済み

## ライセンス

MIT

---

## English

**Machiban** is a free, account-free queue management web app for restaurants, city offices and clinics: a ticket kiosk, a staff console, a call display with chime and text-to-speech, and a customer status/ticket page with QR codes. It runs offline on a single device or syncs in real time across devices through an optional Cloudflare Worker (Durable Objects + WebSockets). Five languages (ja/en/zh/ko/vi), light/dark theme, installable full-screen PWA, and SEO/answer-engine metadata (hreflang, JSON-LD, llms.txt).
