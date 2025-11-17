# Janus-ts モノレポ構造設計

## 概要

Janus-tsプロジェクトをモノレポ構造に変更し、インタープリタ本体とVSCode拡張機能を分離します。

## ディレクトリ構造

```
Janus-ts/
├── package.json                    # ルートのworkspace設定
├── tsconfig.json                   # 共通のTypeScript設定
├── README.md                       # プロジェクト全体のREADME
├── docs/                           # 共通ドキュメント
│   ├── LANGUAGE_SPEC.md
│   ├── DEBUGGER_DESIGN.md          # デバッガー設計
│   └── ...
├── packages/
│   ├── core/                       # Janusインタープリタ本体
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── src/
│   │   │   ├── ast.ts
│   │   │   ├── parser.ts
│   │   │   ├── evaluator.ts
│   │   │   ├── debug-evaluator.ts  # デバッグ機能
│   │   │   └── index.ts
│   │   ├── dist/                   # ビルド出力
│   │   └── tests/
│   │       ├── successes/
│   │       ├── fails/
│   │       └── debug_test.ja
│   │
│   └── vscode-extension/           # VSCode拡張機能
│       ├── package.json            # 拡張機能のマニフェスト
│       ├── tsconfig.json
│       ├── src/
│       │   ├── extension.ts        # 拡張機能エントリーポイント
│       │   ├── debugAdapter.ts     # デバッグアダプタープロトコル実装
│       │   └── debugSession.ts     # デバッグセッション管理
│       ├── dist/
│       └── README.md               # 拡張機能の使い方
```

## パッケージの役割

### packages/core/

**役割**: Janusインタープリタの本体

**主な機能**:
- パーサー（字句解析、構文解析）
- 評価器（順実行・逆実行）
- デバッグ評価器（ステップ実行、状態管理）
- AST定義
- コマンドラインインターフェース

**公開API**:
- `Parser` - Janusコードをパース
- `Evaluator` - 通常実行
- `DebugEvaluator` - デバッグ実行（ステップ、ブレークポイント）
- AST型定義

**依存関係**:
- 外部依存なし（純粋なTypeScript実装）

### packages/vscode-extension/

**役割**: VSCode用デバッガー拡張機能

**主な機能**:
- デバッグアダプタープロトコル(DAP)実装
- VSCode UIとの連携
- ブレークポイント管理（3種類）
- ステップ実行制御（順方向・逆方向）
- 変数インスペクション
- スタックトレース表示

**依存関係**:
- `@janus-ts/core` (packages/core)
- `@vscode/debugadapter`
- `@vscode/debugprotocol`

## デバッガー機能の設計

### ブレークポイントの種類

1. **順実行用ブレークポイント（赤）**
   - 順方向実行時のみ停止
   - `direction: 'forward'`

2. **逆実行用ブレークポイント（青）**
   - 逆方向実行時のみ停止
   - `direction: 'backward'`

3. **両方向ブレークポイント（黄色）**
   - 順方向・逆方向どちらでも停止
   - `direction: 'both'`

### 操作ボタン

標準のVSCodeデバッガーに加えて以下を追加：

- **Step Back**: 1ステップ逆実行
- **Reverse Continue**: 逆方向に前のブレークポイントまで実行

### 実装方針

1. **packages/core/debug-evaluator.ts**で既に実装済みの機能：
   - ステップ実行（前後）
   - 実行履歴管理
   - 状態スナップショット
   - ブレークポイント管理

2. **packages/vscode-extension/**で実装する機能：
   - DAPプロトコルのハンドリング
   - VSCode UIとの通信
   - ブレークポイントの視覚的表現
   - 変数ビューの更新

## ビルドとテスト

### ビルド

```bash
# 全体をビルド
npm run build

# 個別ビルド
npm run build:core
npm run build:extension
```

### テスト

```bash
# 全体をテスト
npm test

# 個別テスト
npm run test:core
npm run test:extension
```

### 開発

```bash
# 全体を監視モードでビルド
npm run watch

# VSCode拡張機能の開発
cd packages/vscode-extension
code .
# F5キーでExtension Development Hostを起動
```

## マイグレーション手順

1. ルートのpackage.jsonをworkspaces設定に変更
2. packages/core/を作成し、既存コードを移動
3. packages/vscode-extension/を作成
4. 各パッケージの依存関係を設定
5. ビルドスクリプトを更新
6. テストが通ることを確認

## npm workspaces設定

ルートのpackage.jsonに以下を追加：

```json
{
  "name": "janus-ts",
  "private": true,
  "workspaces": [
    "packages/*"
  ],
  "scripts": {
    "build": "npm run build --workspaces",
    "build:core": "npm run build -w @janus-ts/core",
    "build:extension": "npm run build -w @janus-ts/vscode-extension",
    "test": "npm test --workspaces",
    "watch": "npm run watch --workspaces --if-present"
  }
}
```

## パッケージ名

- **core**: `@janus-ts/core`
- **vscode-extension**: `@janus-ts/vscode-extension`
