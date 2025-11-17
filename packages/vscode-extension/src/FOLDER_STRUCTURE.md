# VS Code拡張機能 フォルダ構成

## 📁 ディレクトリ構造

```
src/
├── extension.ts                    # エントリーポイント（全機能を統合）
│
├── features/                       # 機能別フォルダ
│   ├── debugger/                   # 🐛 デバッガー機能
│   │   ├── debugAdapter.ts         #   - デバッグアダプター（DAP実装）
│   │   └── debugSession.ts         #   - デバッグセッション管理
│   │
│   ├── diagnostics/                # 🔍 診断機能
│   │   └── diagnose.ts             #   - リアルタイム構文チェック
│   │
│   ├── runner/                     # ▶ ランナー機能
│   │   └── runner.ts               #   - プログラム実行とCodeLens
│   │
│   └── language/                   # 📝 Language Server機能
│       ├── definitionProvider.ts   #   - 定義ジャンプ (Ctrl+Click, F12)
│       ├── referenceProvider.ts    #   - 参照検索 (Shift+F12)
│       ├── symbolProvider.ts       #   - シンボル/アウトライン (Ctrl+Shift+O)
│       ├── hoverProvider.ts        #   - ホバー情報
│       ├── completionProvider.ts   #   - コード補完 (Ctrl+Space)
│       └── renameProvider.ts       #   - リネーム (F2)
│
└── utils/                          # 🛠 共通ユーティリティ
    ├── documentManager.ts          #   - ドキュメント解析・キャッシュ
    └── typeFormatter.ts            #   - 型情報のフォーマット
```

## 🎯 各機能の役割

### Debugger（デバッガー）
- **debugAdapter.ts**: Debug Adapter Protocol (DAP) の実装
  - ブレークポイント管理
  - ステップ実行（前進/後退）
  - 変数監視
  - コールスタック表示
- **debugSession.ts**: Janusプログラムの実行管理

### Diagnostics（診断）
- **diagnose.ts**: 構文エラーのリアルタイム検出
  - ファイル保存時・編集時に自動チェック
  - エラー位置と詳細メッセージを表示

### Runner（ランナー）
- **runner.ts**: プログラム実行機能
  - ステータスバーの実行ボタン
  - ファイル上部のCodeLens（Run/Debugボタン）
  - 実行結果の出力チャンネル表示

### Language（言語サポート）
- **definitionProvider.ts**: 定義ジャンプ
  - Ctrl+クリック または F12 でプロシージャ定義に移動
- **referenceProvider.ts**: 参照検索
  - Shift+F12 で全参照箇所を一覧表示
- **symbolProvider.ts**: シンボルプロバイダー
  - アウトライン表示（サイドバー）
  - Ctrl+Shift+O でシンボル検索
- **hoverProvider.ts**: ホバー情報
  - プロシージャにマウスオーバーで型情報表示
  - パラメータとローカル変数の情報
- **completionProvider.ts**: コード補完
  - キーワード補完
  - プロシージャ名補完（call/uncallの後で優先）
- **renameProvider.ts**: リネーム
  - F2 で変数・プロシージャ名を一括変更

### Utils（ユーティリティ）
- **documentManager.ts**: ドキュメント管理
  - パース結果のキャッシュ
  - プロシージャ検索
- **typeFormatter.ts**: 型フォーマット
  - Janus型を人間が読める文字列に変換
  - `{ kind: 'int' }` → `"int"`

## 🔧 設定

各機能は独立して有効/無効を切り替え可能：

```json
{
  "janus.debugger.enabled": true,
  "janus.diagnostics.enabled": true,
  "janus.runner.enabled": true,
  "janus.runner.codeLens.enabled": true
}
```

Language Server機能は常に有効です。

## 📦 ビルド

```bash
npm run build    # TypeScriptをコンパイル
npm run watch    # ファイル変更を監視して自動ビルド
```

## 🚀 開発

拡張機能をテストするには：
1. VS Codeでこのフォルダを開く
2. F5キーを押して拡張機能開発ホストを起動
3. `.ja`ファイルを開いて機能をテスト
