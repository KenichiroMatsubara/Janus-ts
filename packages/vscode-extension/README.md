# @janus-ts/vscode-extension

Janus可逆プログラミング言語のための統合開発環境拡張機能

## 📖 目次

- [概要](#概要)
- [機能](#機能)
- [クイックスタート](#クイックスタート)
- [デバッガー機能](#デバッガー機能)
- [実行機能](#実行機能)
- [診断機能](#診断機能)
- [設定](#設定)
- [インストール](#インストール)
- [トラブルシューティング](#トラブルシューティング)

## 概要

この拡張機能は、Janus言語のプログラムをVSCode上で開発するための包括的なツールセットを提供します:

- 🐛 **可逆デバッガー** - 順方向/逆方向の実行が可能なデバッグ環境
- 🔍 **リアルタイム診断** - 構文エラーの自動検出と表示
- ▶ **ワンクリック実行** - GUI操作でプログラムを実行
- 🎯 **CodeLens統合** - ファイル上部に実行/デバッグボタンを表示

## 機能

### 1. 🐛 可逆実行デバッガー

Janus言語の可逆性を活かした独自のデバッグ機能:

#### 基本実行制御
- **順方向ステップ実行** (F10): 通常のステップ実行
- **逆方向ステップ実行**: 実行履歴を遡って1ステップ戻る
- **Step Into** (F11): プロシージャに入る
- **Step Out** (Shift+F11): プロシージャから出る
- **Continue** (F5): 次のブレークポイントまで実行
- **Pause** (F6): Continue実行中に一時停止
- **Reverse Continue** (Shift+F5): 前のブレークポイントまで逆実行

#### 変数監視
- **ローカル変数**: 現在のスコープの変数を表示
- **グローバル変数**: プログラム全体の変数を表示
- **配列の展開**: 配列をクリックで展開 → `[0]`, `[1]`, `[2]` ... を表示
- **Watch式**: カスタム式の監視

#### コールスタック
- プロシージャ呼び出しの階層表示
- 各フレームへの移動
- 再帰呼び出しの追跡

#### 3種類のブレークポイント

1. **順実行用ブレークポイント (赤🔴)**
   - 順方向実行時のみ停止

2. **逆実行用ブレークポイント (青🔵)**
   - 逆方向実行時のみ停止

3. **両方向ブレークポイント (黄色🟡)**
   - 順方向・逆方向どちらでも停止

**切り替え方法**: 行番号の左側を繰り返しクリック
```
なし → 赤 → 青 → 黄色 → なし
```

### 2. 🔍 リアルタイム診断

タイプすると自動的に構文チェック:

- **自動検出**: ファイル保存時やテキスト変更時にチェック
- **視覚的フィードバック**: エラー箇所に赤い波線を表示
- **詳細情報**: マウスホバーでエラー内容を表示
- **問題パネル**: `Ctrl+Shift+M` ですべてのエラーを一覧表示

### 3. ▶ ランナー（実行機能）

ワンクリックでプログラムを実行:

- **専用出力チャンネル**: 「Janus Runner」に結果を表示
- **実行時間計測**: プログラムの実行時間を測定
- **ステータスバーボタン**: 右下の「▶ Run Janus」ボタン
- **右上ボタン**: エディタ右上の▶ボタン

### 4. 🎯 CodeLens統合

ファイル上部に便利なボタンを表示:

```
▶ Run    🐛 Debug

procedure main
    int x
    x += 10
```

## クイックスタート

### 🚀 5分で始める

#### 1. ファイルを開く
`.ja` 拡張子のJanusファイルを開きます。

#### 2. プログラムを実行
以下のいずれかの方法で実行:
- ファイル上部の **「▶ Run」** ボタンをクリック
- 右下の **「▶ Run Janus」** ボタンをクリック
- エディタ右上の **▶** ボタンをクリック

#### 3. デバッグ実行
1. ブレークポイントを設定（行番号の左をクリック）
2. ファイル上部の **「🐛 Debug」** ボタンをクリック
3. デバッグコマンドで実行を制御:
   - `F5`: Continue
   - `F10`: Step Over
   - `F11`: Step Into
   - `Shift+F11`: Step Out

#### 4. 構文エラーの確認
タイプすると自動的にチェックされ、エラーがあれば赤い波線が表示されます。

### 📝 サンプルプログラム

#### 基本の実行
```janus
procedure main
    int x
    int y
    
    x += 10
    y += 20
    x += y
```

**実行結果:**
```
x = 30
y = 20
```

#### 配列の使用
```janus
procedure main
    int arr[5]
    int i
    
    from i = 0
    do
        arr[i] += i * 10
        i += 1
    loop i < 5
    until i = 5
```

**デバッグで確認:**
- `arr` をクリックで展開
- `[0] = 0`, `[1] = 10`, `[2] = 20`, ...

#### プロシージャの呼び出し
```janus
procedure double(int x)
    x += x

procedure main
    int num
    num += 5
    call double(num)
```

**デバッグで確認:**
- ブレークポイントを `call double(num)` に設定
- `F11` (Step Into) で `double` プロシージャに入る
- `Shift+F11` (Step Out) で `main` に戻る

## デバッガー機能

### デバッグの開始

#### 方法1: CodeLens（推奨）
1. `.ja` ファイルを開く
2. ブレークポイントを設定
3. ファイル上部の **「🐛 Debug」** ボタンをクリック

#### 方法2: F5キー
1. `.ja` ファイルを開く
2. **F5** キーを押す

### デバッグコマンド

| キー | コマンド | 説明 |
|------|---------|------|
| F5 | Continue | 次のブレークポイントまで実行 |
| F6 | Pause | Continue中に一時停止 |
| F10 | Step Over | 次の行へ進む |
| F11 | Step Into | プロシージャに入る |
| Shift+F11 | Step Out | プロシージャから出る |
| Shift+F5 | Reverse Continue | 逆方向に実行 |

### 変数の確認

左側の「変数」パネルで:

- **Local変数**: 現在のスコープの変数
- **Global変数**: グローバル変数
- **配列**: クリックで展開 → `[0]`, `[1]`, `[2]` ... を表示

**配列の例:**
```
▼ Local
  ▼ arr: Array(5)
      [0]: 100
      [1]: 200
      [2]: 300
      [3]: 400
      [4]: 500
    x: 10
```

## 実行機能

### 実行方法

#### 方法1: CodeLens（推奨）
1. `.ja` ファイルを開く
2. ファイル上部の **「▶ Run」** ボタンをクリック

#### 方法2: ステータスバー
1. `.ja` ファイルを開く
2. 右下の **「▶ Run Janus」** ボタンをクリック

#### 方法3: 右上の再生ボタン
1. `.ja` ファイルを開く
2. エディタ右上の **▶** ボタンをクリック

#### 方法4: コマンドパレット
1. `Ctrl+Shift+P` でコマンドパレットを開く
2. 「Janus: Run Janus Program」を選択

### 実行結果の確認

実行結果は「**Janus Runner**」出力チャンネルに表示されます:

```
=== Program Output ===
x = 30
y = 20
======================
Execution time: 1.234 ms
```

## 診断機能

### 自動構文チェック

タイプすると自動的にチェックされ、エラーがあれば:

1. **赤い波線** がエラー箇所に表示される
2. マウスをホバーすると **エラー詳細** が表示される
3. 「問題」パネル（`Ctrl+Shift+M`）にもリスト表示

### エラーの例

```janus
procedure main
    int x
    x += 10
    y += 20  // ← エラー: 'y' is not declared
```

エラーメッセージ:
```
Variable 'y' is not declared
```

## 設定

### ワークスペース設定（推奨）

プロジェクトルートに `.vscode/settings.json` を作成:

```json
{
  "janus.debugger.enabled": true,
  "janus.diagnostics.enabled": true,
  "janus.runner.enabled": true,
  "janus.runner.codeLens.enabled": true
}
```

### 設定項目

| 設定項目 | デフォルト | 説明 |
|---------|----------|------|
| `janus.debugger.enabled` | `true` | デバッガー機能の有効/無効 |
| `janus.diagnostics.enabled` | `true` | リアルタイム構文チェック |
| `janus.runner.enabled` | `true` | ステータスバーの実行ボタン |
| `janus.runner.codeLens.enabled` | `true` | ファイル上部の実行/デバッグボタン |

### 機能のオン/オフ

各機能は独立して有効/無効を切り替え可能:

#### すべて有効（デフォルト）
```json
{
  "janus.debugger.enabled": true,
  "janus.diagnostics.enabled": true,
  "janus.runner.enabled": true,
  "janus.runner.codeLens.enabled": true
}
```

#### デバッグのみ有効
```json
{
  "janus.debugger.enabled": true,
  "janus.diagnostics.enabled": false,
  "janus.runner.enabled": false,
  "janus.runner.codeLens.enabled": false
}
```

#### 診断のみ有効（構文チェックだけ）
```json
{
  "janus.debugger.enabled": false,
  "janus.diagnostics.enabled": true,
  "janus.runner.enabled": false,
  "janus.runner.codeLens.enabled": false
}
```

#### 実行のみ有効
```json
{
  "janus.debugger.enabled": false,
  "janus.diagnostics.enabled": false,
  "janus.runner.enabled": true,
  "janus.runner.codeLens.enabled": true
}
```

### 他のプロジェクトへの影響

すべての設定は `resource` スコープのため、ワークスペースごとに設定可能:

- ✅ **このワークスペースのみ有効**: `.vscode/settings.json` に設定
- ✅ **このワークスペースのみ無効**: `.vscode/settings.json` に `false` を設定
- ⚠️ **グローバルに有効**: VS Codeの設定画面で設定（非推奨）

**推奨される構成:**
```
プロジェクトA/
  .vscode/
    settings.json   ← Janus機能を有効化
  *.ja

プロジェクトB/
  .vscode/
    settings.json   ← Janus機能を無効化（または設定なし）
  *.py
```

## インストール

### 開発中の拡張機能として使用

1. このリポジトリをクローン
2. 依存関係をインストール:
   ```bash
   npm install
   ```
3. ビルド:
   ```bash
   npm run build
   ```
4. F5キーを押してExtension Development Hostを起動

### VSCode Marketplaceから (将来的に)

```
ext install janus-ts.janus-debugger
```

## 使い方

1. Janusファイル (`.ja`) をVSCodeで開く
2. F5キーを押すか、デバッグビューから「Launch Janus Program」を選択
3. ブレークポイントを設定してデバッグ開始

### デバッグコントロール

- **Continue (F5)**: 次のブレークポイントまで実行
- **Step Over (F10)**: 次の文を実行
- **Step Into (F11)**: 関数内部に入る
- **Step Out (Shift+F11)**: 関数から抜ける

```bash
cd packages/vscode-extension
npm install
npm run build
```

VS Codeで `F5` を押して拡張機能開発ホストを起動

## トラブルシューティング

### 診断が動作しない
- `janus.diagnostics.enabled` が `true` か確認
- ファイルの言語モードが `Janus` になっているか確認
- 拡張機能をリロード (`Ctrl+Shift+P` → "Reload Window")

### 実行ボタンが表示されない
- `janus.runner.enabled` が `true` か確認
- `janus.runner.codeLens.enabled` が `true` か確認
- Janusファイル (`.ja`) を開いているか確認

### デバッガーが起動しない
- `janus.debugger.enabled` が `true` か確認
- `launch.json` の設定を確認
- 拡張機能が正しくビルドされているか確認

### 配列が展開できない
- `variablesReference` が正しく設定されているか確認
- `indexedVariables` が配列長になっているか確認
- Handlesが正しく機能しているか確認

### Pauseボタンが表示されない
- `supportsPauseRequest: true` が設定されているか確認
- 拡張機能を再ロード

## 💡 Tips

### Tip 1: ショートカットキーを覚える
- `F5`: デバッグ開始/Continue
- `F10`: Step Over
- `F11`: Step Into
- `Ctrl+Shift+P`: コマンドパレット

### Tip 2: 出力チャンネルを確認
- 実行結果は「Janus Runner」チャンネルに表示
- デバッグログは「Janus Debug」チャンネルに表示

### Tip 3: ワークスペース設定を活用
- プロジェクトごとに機能を切り替え可能
- 他のプロジェクトに影響なし

## 📚 関連ドキュメント

- [TESTING_GUIDE.md](../../TESTING_GUIDE.md) - 全機能のテスト手順
- [DEBUG_FEATURE_ANALYSIS.md](../../DEBUG_FEATURE_ANALYSIS.md) - 全32機能の詳細分析
- [LANGUAGE_SPEC.md](../../docs/LANGUAGE_SPEC.md) - Janus言語の仕様

## 📝 launch.json の設定

`.vscode/launch.json` の例:

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "type": "janus",
      "request": "launch",
      "name": "Debug Janus Program",
      "program": "${file}",
      "stopOnEntry": true
    }
  ]
}
```

## 開発

### ビルド

```bash
npm run build
```

### Watch モード

```bash
npm run watch
```

### パッケージ化

```bash
npm run package
```

## ライセンス

MIT
