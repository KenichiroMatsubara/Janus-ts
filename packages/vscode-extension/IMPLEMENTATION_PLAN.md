# Janus VSCodeデバッガー実装方針

## 概要
Janus言語の可逆実行デバッガーをVSCode拡張機能として実装する。
段階的アプローチにより、最小限の機能から始めて段階的に拡張する。

## 段階的実装計画

### 第1段階: MVP (最小機能製品) ✅ 目標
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

### 第2段階: 高度なブレークポイントUI（将来の拡張）
**目的**: より直感的な順方向/逆方向ブレークポイントの区別

**機能**:
- WebViewベースのカスタムガター実装
- 2列のブレークポイント設置領域
  - 左列（青色）: 逆方向ブレークポイント
  - 右列（赤色）: 順方向ブレークポイント
- ホバー時に薄い丸を表示
- クリックでブレークポイント設定/解除

**技術要件**:
- VSCode WebView API
- カスタムエディタデコレーション
- TextEditorDecorationType

**実装タイミング**:
- 第1段階完成後
- 卒論提出後の機能拡張として

---

## 現在の状態: 第1段階実装中

### 完了事項
- ✅ 基本的なデバッグアダプター構造
- ✅ 順方向ステップ実行
- ✅ 変数監視
- ✅ スタックトレース

### 実装予定
- [ ] 逆方向ステップ実行 (Step Back)
- [ ] 逆方向継続実行 (Reverse Continue)
- [ ] 実行履歴の管理
- [ ] 状態のスナップショット/復元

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

### デバッグ評価器
- DebugEvaluator (順方向実行)
- ExecutionHistory (実行履歴管理)
- BreakpointManager (ブレークポイント管理)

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

1. **第1段階を完成させることを最優先**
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
   - **Shift+F11**: Step Back (逆方向) ※実装予定
   - **F5**: Continue (順方向)
   - **Shift+F5**: Stop

---

最終更新: 2025年11月3日
