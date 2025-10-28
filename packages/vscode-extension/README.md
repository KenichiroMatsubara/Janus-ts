# @janus-ts/vscode-extension

Janus可逆プログラミング言語用のVSCodeデバッガー拡張機能

## 概要

この拡張機能は、Janus言語のプログラムをVSCode上でデバッグするための機能を提供します。

## 特徴

### 可逆実行デバッグ

Janus言語の可逆性を活かした独自のデバッグ機能：

- **順方向ステップ実行**: 通常のステップ実行
- **逆方向ステップ実行**: 実行履歴を遡って1ステップ戻る
- **逆方向継続実行**: 前のブレークポイントまで逆実行

### 3種類のブレークポイント

1. **順実行用ブレークポイント (赤🔴)**
   - 順方向実行時のみ停止

2. **逆実行用ブレークポイント (青🔵)**
   - 逆方向実行時のみ停止

3. **両方向ブレークポイント (黄色🟡)**
   - 順方向・逆方向どちらでも停止

ブレークポイントの切り替え：行番号の左側を繰り返しクリック
```
なし → 赤 → 青 → 黄色 → なし
```

### 変数インスペクション

- ローカル変数の表示
- グローバル変数の表示
- スタック内容の表示
- Watch式のサポート

### コールスタック

- 手続き呼び出しの階層表示
- 各フレームへの移動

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
- **Step Back**: 1ステップ戻る (カスタムボタン)
- **Reverse Continue**: 前のブレークポイントまで逆実行 (カスタムボタン)

## 設定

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

## ライセンス

MIT
