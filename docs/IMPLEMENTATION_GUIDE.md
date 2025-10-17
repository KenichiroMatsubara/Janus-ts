# Janus-ts 実装ガイド

TypeScript実装の構造と開発タスクガイドです。

---

## ファイル構造

```
src/
├── ast.ts         # 抽象構文木の型定義
├── parser.ts      # パーサー (構文解析)
├── evaluator.ts   # 評価器 (実行エンジン)
├── debugger.ts    # デバッガーUI
└── index.ts       # エントリポイント
```

---

## 主要モジュール

### ast.ts - AST定義

**式 (Expr):**
- `NumberLiteral`, `Variable`, `BinaryOp`, `UnaryOp`

**文 (Stmt):**
- `Assignment` (+=, -=, ^=)
- `Swap` (<=>)
- `If` (if-then-else-fi)
- `From` (from-do-loop-until)
- `Call`, `Uncall`
- `Push`, `Pop`

**プログラム:**
- `Procedure`, `Program`

### parser.ts - パーサー

**主要関数:**
- `parseProgram(source: string): Program`
- `parseStatement(): Stmt`
- `parseExpression(): Expr`

**TODO:**
- [ ] エラー位置情報の追加
- [ ] より詳細なエラーメッセージ

### evaluator.ts - 評価器

**実行環境:**
- `Store`: 変数から値へのマッピング
- `Direction`: 'forward' | 'backward'

**主要関数:**
- `evaluate(program: Program, direction: Direction): Store`
- `evalStmt(stmt: Stmt, store: Store, direction: Direction): Store`
- `evalExpr(expr: Expr, store: Store): number`

**逆実行の実装:**
```typescript
function evalStmt(stmt: Stmt, store: Store, direction: Direction) {
  if (direction === 'backward') {
    // 文の種類に応じて逆操作を実行
    if (stmt.type === 'Assignment') {
      return evalAssignmentReverse(stmt, store);
    }
    // ...
  }
}
```

### debugger.ts - デバッガー

**機能:**
- ステップ実行 (前進・後退)
- ブレークポイント
- 変数の状態表示

**コマンド:**
- `step` / `s`: 1ステップ前進
- `back` / `b`: 1ステップ後退
- `continue` / `c`: 継続実行
- `print <var>` / `p <var>`: 変数表示
- `quit` / `q`: 終了

---

## 開発タスク (優先順位順)

### P1: エラー処理の改善

- [ ] 位置情報をASTに追加
- [ ] 詳細なエラーメッセージ
- [ ] スタックトレース

### P2: 完全な構文サポート

- [ ] 局所変数 (local-delocal)
- [ ] 配列アクセス
- [ ] スタック述語 (empty, top)

### P3: デバッガー機能拡張

- [ ] ブレークポイント設定
- [ ] ウォッチ式
- [ ] 実行履歴の保存

### P4: 最適化

- [ ] 実行速度の改善
- [ ] メモリ使用量の削減

---

## テスト

```bash
# サンプルプログラムの実行
npm run debug tests/successes/swap.ja
npm run debug tests/successes/fibonacci.ja

# ビルド
npm run build

# 開発モード (watch)
npm run dev
```

---

## 参考: Haskell実装との対応

| Haskell | TypeScript | 説明 |
|---------|-----------|------|
| `Jana/Parser.hs` | `parser.ts` | パーサー |
| `Jana/Eval.hs` | `evaluator.ts` | 評価器 |
| `Jana/Types.hs` | `ast.ts` | 型定義 |
| `Main.hs` | `index.ts`, `debugger.ts` | CLI/デバッガー |

**主な違い:**
- Haskell版: モナドベース、純粋関数型
- TypeScript版: クラス・オブジェクトベース、命令型スタイル

---

## 次のステップ

1. `tests/fails/if_example.ja` が動くようにする
2. より複雑な例を追加
3. ドキュメントの充実
4. Web版デバッガーの実装 (将来)
