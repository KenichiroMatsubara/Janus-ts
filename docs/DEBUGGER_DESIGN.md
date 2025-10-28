# Janusデバッガー設計

## 概要

Janus言語の可逆計算の特性を活かしたデバッガーを実装します。通常のデバッガー機能に加えて、**逆方向実行**と**3種類のブレークポイント**をサポートします。

## 主要機能

### 1. ステップ実行

#### 順方向ステップ実行（標準）
- **Step Over (F10)**: 次の文を実行（関数呼び出しをスキップ）
- **Step Into (F11)**: 次の文を実行（関数内部に入る）
- **Step Out (Shift+F11)**: 現在の関数から抜ける
- **Continue (F5)**: 次のブレークポイントまで実行

#### 逆方向ステップ実行（Janus特有）
- **Step Back**: 1ステップ戻る
- **Reverse Continue**: 逆方向に前のブレークポイントまで実行

### 2. ブレークポイント

Janusの可逆性を考慮して、3種類のブレークポイントを提供します。

#### 順実行用ブレークポイント（赤）🔴
- 順方向実行時のみ停止
- 通常のデバッグに使用
- 視覚表現: 赤い丸

#### 逆実行用ブレークポイント（青）🔵
- 逆方向実行時のみ停止
- 逆実行デバッグに使用
- 視覚表現: 青い丸

#### 両方向ブレークポイント（黄色）🟡
- 順方向・逆方向どちらの実行でも停止
- 重要なポイントに設定
- 視覚表現: 黄色い丸

#### ブレークポイントの切り替え

エディタ上で行番号の左側をクリックすることで、以下のサイクルで切り替わります：

```
なし → 赤（順実行用） → 青（逆実行用） → 黄色（両方向） → なし
```

### 3. 変数インスペクション

#### スコープ
- **Local Variables**: ローカル変数
- **Global Variables**: グローバル変数  
- **Stack**: スタック内容

#### 表示内容
- 変数名
- 現在の値
- 型情報（int/intarray）
- スタック要素

#### Watch式
- 任意の変数や式を監視
- スタックの特定要素の監視

### 4. コールスタック

- 現在の手続き名
- 呼び出し元の手続き
- 各フレームの行番号
- クリックでフレーム移動

### 5. 実行履歴

デバッグ評価器が実行履歴を保持：

- 各ステップの状態スナップショット
- 変数の値
- スタックの状態
- 実行方向（forward/backward）
- 呼び出しスタック

逆実行時はこの履歴から状態を復元します。

## アーキテクチャ

### コンポーネント構成

```
VSCode UI
    ↓ (DAP)
JanusDebugAdapter
    ↓
DebugEvaluator (packages/core)
    ↓
Evaluator (packages/core)
```

### packages/core/debug-evaluator.ts

**役割**: デバッグ実行の中核

**主要クラス**:

#### BreakpointManager
```typescript
class BreakpointManager {
    // ブレークポイントの追加
    addBreakpoint(line: number, direction: 'forward' | 'backward' | 'both'): void
    
    // ブレークポイントの削除
    removeBreakpoint(line: number): void
    
    // ブレークポイント判定
    shouldBreak(line: number, direction: Direction): boolean
    
    // 全ブレークポイント取得
    getBreakpoints(): BreakpointInfo[]
}
```

#### ExecutionHistory
```typescript
class ExecutionHistory {
    // 履歴の記録
    push(entry: ExecutionHistoryEntry): void
    
    // 履歴から戻る
    pop(): ExecutionHistoryEntry | null
    
    // 履歴のクリア
    clear(): void
}
```

#### DebugEvaluator
```typescript
class DebugEvaluator extends Evaluator {
    // ステップ実行（前進）
    debugStepForward(): DebugExecutionState
    
    // ステップ実行（後退）
    debugStepBackward(): DebugExecutionState
    
    // 継続実行（前進）
    debugContinue(): DebugExecutionState
    
    // 継続実行（後退）
    debugReverseContinue(): DebugExecutionState
    
    // ブレークポイント設定
    setBreakpoint(line: number, direction: BreakpointDirection): void
    
    // 実行状態取得
    getExecutionState(): DebugExecutionState
    
    // 変数の値取得
    getVariable(name: string): StoreValue | undefined
}
```

### packages/vscode-extension/debugAdapter.ts

**役割**: DAPプロトコルとDebugEvaluatorの橋渡し

**主要メソッド**:

#### 初期化
- `initializeRequest()`: デバッガー機能の宣言
- `launchRequest()`: デバッグセッション開始
- `attachRequest()`: 実行中のプログラムにアタッチ

#### ブレークポイント
- `setBreakPointsRequest()`: ブレークポイント設定
- カスタムプロパティで方向を指定

#### 実行制御
- `continueRequest()`: 継続実行（順方向）
- `reverseContinueRequest()`: 継続実行（逆方向）
- `nextRequest()`: ステップオーバー（順方向）
- `stepBackRequest()`: ステップバック（逆方向）
- `stepInRequest()`: ステップイン
- `stepOutRequest()`: ステップアウト
- `pauseRequest()`: 一時停止

#### 状態問い合わせ
- `threadsRequest()`: スレッド一覧
- `stackTraceRequest()`: スタックトレース
- `scopesRequest()`: スコープ一覧
- `variablesRequest()`: 変数一覧
- `evaluateRequest()`: 式の評価

### packages/vscode-extension/extension.ts

**役割**: VSCode拡張機能のエントリーポイント

**機能**:
- デバッグ設定プロバイダーの登録
- デバッグアダプターファクトリの登録
- コマンドの登録（必要に応じて）

## VSCode拡張機能マニフェスト

### package.json の主要部分

```json
{
  "name": "janus-debugger",
  "displayName": "Janus Debugger",
  "description": "Debugger for Janus reversible programming language",
  "version": "0.1.0",
  "engines": {
    "vscode": "^1.80.0"
  },
  "categories": ["Debuggers"],
  "activationEvents": ["onDebug"],
  "main": "./dist/extension.js",
  "contributes": {
    "breakpoints": [
      {
        "language": "janus"
      }
    ],
    "debuggers": [
      {
        "type": "janus",
        "label": "Janus Debug",
        "program": "./dist/debugAdapter.js",
        "runtime": "node",
        "configurationAttributes": {
          "launch": {
            "required": ["program"],
            "properties": {
              "program": {
                "type": "string",
                "description": "Path to Janus program file (.ja)"
              },
              "stopOnEntry": {
                "type": "boolean",
                "description": "Automatically stop after launch",
                "default": true
              }
            }
          }
        },
        "initialConfigurations": [
          {
            "type": "janus",
            "request": "launch",
            "name": "Launch Janus Program",
            "program": "${file}",
            "stopOnEntry": true
          }
        ]
      }
    ]
  }
}
```

## ユーザーエクスペリエンス

### デバッグの開始

1. Janusファイル（.ja）を開く
2. F5キーを押す、または「Run and Debug」ビューから「Launch Janus Program」を選択
3. プログラムの最初でブレーク（stopOnEntry: true の場合）

### ブレークポイントの設定

1. エディタの行番号の左側をクリック
2. 1回目: 赤いブレークポイント（順実行用）
3. 2回目: 青いブレークポイント（逆実行用）
4. 3回目: 黄色いブレークポイント（両方向）
5. 4回目: ブレークポイント削除

### 実行制御

デバッグツールバーのボタン：
- ▶ Continue (F5)
- ⏭ Step Over (F10)
- ⏬ Step Into (F11)
- ⏫ Step Out (Shift+F11)
- 🔄 Restart (Ctrl+Shift+F5)
- ⏹ Stop (Shift+F5)
- **◀ Step Back** (カスタムボタン)
- **⏮ Reverse Continue** (カスタムボタン)

### 変数の確認

1. 「VARIABLES」ビューで現在の変数を確認
2. Watch式で特定の変数を監視
3. ホバーで変数の値をクイック表示

### スタックの確認

1. 「CALL STACK」ビューでスタックトレースを確認
2. フレームをクリックして該当箇所に移動

## 技術的な考慮事項

### 実行履歴のメモリ管理

実行履歴は状態のスナップショットを保持するため、メモリ使用量が増加します。

**対策**:
- 履歴の最大サイズを制限（デフォルト: 10000ステップ）
- 設定で調整可能
- 必要に応じて古い履歴を破棄

### パフォーマンス

状態のスナップショットはディープコピーが必要です。

**最適化**:
- 構造化複製アルゴリズム使用
- 差分のみを記録する方式も検討可能

### エラーハンドリング

- パース エラー: デバッグ開始前に検出
- 実行時エラー: エラー位置で停止
- 逆実行不可能な状態: 適切なメッセージ表示

## 実装フェーズ

### Phase 1: 基本構造
- ✅ packages/core/debug-evaluator.ts（実装済み）
- モノレポ構造の構築
- packages/vscode-extension/ の初期化

### Phase 2: デバッグアダプター
- debugAdapter.ts の実装
- 基本的なDAP機能（launch, step, continue）
- ブレークポイント管理

### Phase 3: 逆実行機能
- Step Back の実装
- Reverse Continue の実装
- 実行履歴の統合

### Phase 4: UI拡張
- カスタムボタンの追加
- ブレークポイントの色分け
- 設定画面

### Phase 5: テストと改善
- E2Eテスト
- パフォーマンス最適化
- ドキュメント整備

## 参考資料

- [VSCode Debug Adapter Protocol](https://microsoft.github.io/debug-adapter-protocol/)
- [VSCode Extension API - Debuggers](https://code.visualstudio.com/api/extension-guides/debugger-extension)
- [Mock Debug Example](https://github.com/microsoft/vscode-mock-debug)
