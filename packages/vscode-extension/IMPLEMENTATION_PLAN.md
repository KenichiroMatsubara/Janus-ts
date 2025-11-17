# Janus VSCodeデバッガー実装方針

## 概要
Janus言語の可逆実行デバッガーをVSCode拡張機能として実装する。
段階的アプローチにより、最小限の機能から始めて段階的に拡張する。

## 段階的実装計画

### 第1段階: MVP (最小機能製品) ✅ 完了
**目的**: 卒論提出に必要な最小限の機能を実装

**機能**:
- ✅ 標準的なVSCodeブレークポイントUI（赤い丸）
- ✅ 順方向ステップ実行 (Step Over)
- ✅ 逆方向ステップ実行 (Step Back)
- ✅ 順方向継続実行 (Continue)
- ✅ 逆方向継続実行 (Reverse Continue)
- ✅ 変数監視 (Local/Global)
- ✅ スタックトレース表示

**設計思想**:
- ブレークポイントは順方向・逆方向を区別しない（両方向で有効）
- VSCodeの標準的なデバッグUIを最大限活用
- シンプルな実装で確実に動作することを優先

**実装ファイル**:
- `extension.ts` - 拡張機能エントリーポイント
- `debugAdapter.ts` - Debug Adapter Protocol実装
- `debugSession.ts` - デバッグセッション管理

**利点**:
- 実装が簡潔
- VSCodeの標準UIで直感的
- 順方向・逆方向どちらのステップ実行も可能
- ブレークポイントでの停止も可能
- 卒論として十分な機能性

---

### 第2段階: 高度なブレークポイントUI（完成版への移行） ← 現在ここ
**目的**: より直感的な順方向/逆方向ブレークポイントの区別

**機能**:
- 二重ガターシステム
  - **左ガター（水色）**: 逆方向ブレークポイント
  - **右ガター（赤色）**: 順方向ブレークポイント（VSCode標準位置）
- それぞれ独立してクリック可能
- ホバー時に薄い丸を表示
- クリックでブレークポイント設定/解除

**技術要件**:
- VSCode WebView API（ガター左側のカスタム表示）
- TextEditorDecorationType（デコレーション）
- カスタムエディタデコレーション

**実装方針**:
- 左側（行番号の左）にTextEditorDecorationで水色の丸を表示
- 右側はVSCode標準のブレークポイント（赤丸）を使用
- 内部では`forwardBreakpoints`と`backwardBreakpoints`を分離管理
- デバッグアダプターでどちらのブレークポイントかを判定

**実装タイミング**:
- 第1段階完成後 ✅
- 現在実装中 ← **ここ**

---

## 現在の状態: 第2段階実装中

### 完了事項（第1段階）
- ✅ 基本的なデバッグアダプター構造
- ✅ 順方向ステップ実行
- ✅ 逆方向ステップ実行
- ✅ 変数監視
- ✅ スタックトレース
- ✅ ブレークポイント管理（順逆共通）

### 実装中（第2段階）
- 🔧 二重ガターシステム
- 🔧 順方向/逆方向ブレークポイント分離
- 🔧 カスタムデコレーション
- 🔧 サイドバービュー（順実行/逆実行BP一覧）

---

## 技術スタック

### Core
- TypeScript
- @janus-ts/core (パーサー、評価器)

### VSCode Extension
- VSCode Extension API
- Debug Adapter Protocol
- @vscode/debugadapter
- @vscode/debugprotocol
- TextEditorDecorationType（ガター左のカスタム表示）

### デバッグ評価器
- DebugEvaluator (順方向・逆方向実行)
- ExecutionHistory (実行履歴管理)
- BreakpointManager (順方向/逆方向BP分離管理)

---

## アーキテクチャ

```
VSCode UI
    ↓
Debug Adapter (debugAdapter.ts)
    ↓
Debug Session (debugSession.ts)
    ↓
Debug Evaluator (@janus-ts/core)
    ↓
Janus Program Execution
```

---

## 開発ガイドライン

1. **MVP完成 → 完成版への段階的移行**
2. シンプルで理解しやすいコードを書く
3. VSCodeの標準的なデバッグUIを最大限活用
4. 段階的に機能を追加（一度に全てを実装しない）
5. 各機能の動作確認を丁寧に行う

---

## デバッグ方法

1. `packages/vscode-extension`で**F5**を押す
2. 拡張機能開発ホストが起動
3. `.ja`ファイルを開く
4. **F5**でデバッグ開始
5. デバッグコントロール:
   - **F10**: Step Over (順方向)
   - **Shift+F11**: Step Back (逆方向)
   - **F5**: Continue (順方向)
   - **Shift+F5**: Stop

---

最終更新: 2025年11月10日
