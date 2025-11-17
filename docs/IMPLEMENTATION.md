# Janus-ts 実装ドキュメント

Janus可逆プログラミング言語のTypeScript実装に関する総合ドキュメント

## 目次

- [プロジェクト概要](#プロジェクト概要)
- [アーキテクチャ](#アーキテクチャ)
- [パーサー実装](#パーサー実装)
- [評価器実装](#評価器実装)
- [デバッグ機能](#デバッグ機能)
- [開発ガイド](#開発ガイド)

---

## プロジェクト概要

TypeScriptで実装されたJanus可逆プログラミング言語のインタープリタとデバッガーです。

### 特徴

- **可逆プログラミング**: 前進・後退の両方向で決定的に実行可能
- **デバッグサポート**: ステップ実行、逆実行、ブレークポイント
- **型安全**: TypeScriptによる堅牢な実装
- **モノレポ構成**: コアとVSCode拡張機能を分離

### クイック例

```janus
procedure main()
  int x, y
  x += 5
  y += 3
  x += y
```

このプログラムを逆実行すると、変更を打ち消す操作が適用されます。

---

## アーキテクチャ

### モノレポ構造

```
Janus-ts/
├── packages/
│   ├── core/                    # インタープリタ本体
│   │   ├── src/
│   │   │   ├── ast.ts          # AST定義
│   │   │   ├── parser.ts       # パーサー
│   │   │   ├── evaluator.ts   # 評価器
│   │   │   ├── debug-evaluator.ts  # デバッグ評価器
│   │   │   ├── debugger.ts     # CLIデバッガー
│   │   │   └── index.ts        # エントリーポイント
│   │   ├── tests/              # テストプログラム
│   │   └── package.json
│   │
│   └── vscode-extension/       # VSCode拡張機能
│       ├── src/
│       │   ├── extension.ts    # 拡張機能エントリーポイント
│       │   ├── debugAdapter.ts # デバッグアダプター
│       │   └── debugSession.ts # デバッグセッション
│       └── package.json
│
├── docs/                        # ドキュメント
│   ├── LANGUAGE_SPEC.md        # 言語仕様
│   ├── IMPLEMENTATION.md       # 実装ドキュメント (このファイル)
│   ├── DEBUGGER_DESIGN.md      # デバッガー設計
│   └── MONOREPO_STRUCTURE.md   # モノレポ構造
│
└── package.json                 # ルート設定 (workspaces)
```

### 主要コンポーネント

#### 1. AST (抽象構文木)

**ファイル**: `packages/core/src/ast.ts`

**式 (Expr)**:
- `NumberLiteral`: 数値リテラル
- `Variable`: 変数参照
- `BinaryOp`: 二項演算 (+, -, *, /, %, **, &&, ||, <, >, =, !=)
- `UnaryOp`: 単項演算 (!, ~)

**文 (Stmt)**:
- `Assignment`: 代入 (+=, -=, ^=)
- `Swap`: 交換 (<=>)
- `If`: 条件分岐 (if-then-else-fi)
- `From`: ループ (from-do-loop-until)
- `Call`: 手続き呼び出し
- `Uncall`: 手続き逆呼び出し
- `Push`: スタックプッシュ
- `Pop`: スタックポップ

**プログラム構造**:
- `Procedure`: 手続き定義
- `Program`: プログラム全体

#### 2. パーサー

**ファイル**: `packages/core/src/parser.ts`

手書き再帰下降パーサーを実装。Yaccなどのジェネレーターは不使用。

**主要クラス**:

##### Lexer (字句解析)

トークンをオンデマンドで生成：

```typescript
class Lexer {
    nextToken(): Token
    skipWhitespace(): void
    readNumber(): Token
    readIdentifier(): Token
    readOperator(): Token
}
```

**トークン種別**:
```typescript
type TokenType = 
    | 'NUMBER'      // 123, 456
    | 'IDENTIFIER'  // abc, x, procedure_name
    | 'KEYWORD'     // procedure, if, from, int, etc.
    | 'OPERATOR'    // +, -, *, **, &&, etc.
    | 'PUNCTUATION' // ( ) [ ] , { } =
    | 'EOF'
```

##### Parser (構文解析)

再帰下降方式で構文解析：

```typescript
class Parser {
    parseProgram(): Program
    parseProcedure(): Procedure
    parseStatement(): Stmt
    parseExpression(): Expr
    parsePrimary(): Expr
}
```

**パース順序**:
```
parseProgram()
  └── parseProcedure()
        └── parseStatement()
              ├── parseIf()
              ├── parseFrom()
              ├── parseAssignment()
              ├── parseSwap()
              ├── parseCall()
              └── parsePush/Pop()
                    └── parseExpression()
                          ├── parseLogicalOr()
                          ├── parseLogicalAnd()
                          ├── parseComparison()
                          ├── parseAdditive()
                          ├── parseMultiplicative()
                          ├── parseExponential()
                          └── parsePrimary()
```

**演算子優先順位** (高い → 低い):
1. `**` (べき乗)
2. `*`, `/`, `%` (乗除算)
3. `+`, `-` (加減算)
4. `<`, `>`, `=`, `!=` (比較)
5. `&&` (論理積)
6. `||` (論理和)

#### 3. 評価器

**ファイル**: `packages/core/src/evaluator.ts`

Janusプログラムを実行するエンジン。

**主要クラス**:

```typescript
class Evaluator {
    // 実行
    execute(procedureName: string, direction: Direction = 'forward'): void
    
    // ステップ実行
    stepForward(): boolean
    stepBackward(): boolean
    
    // 文の評価
    evalStmt(stmt: Stmt, direction: Direction): void
    
    // 式の評価
    evalExpr(expr: Expr): number
    
    // 変数管理
    setVar(name: string, value: number): void
    getVar(name: string): number
}
```

**ストア (変数管理)**:
```typescript
type Store = Map<string, number | number[]>
type VarTypeInfo = { name: string; type: 'int' | 'intarray'; size?: number }
```

**スコープ管理**:
- グローバルスコープ
- 手続きごとのローカルスコープ
- スコープスタック

**方向 (Direction)**:
```typescript
type Direction = 'forward' | 'backward'
```

順方向・逆方向の実行を同じコードで処理。

#### 4. デバッグ評価器

**ファイル**: `packages/core/src/debug-evaluator.ts`

デバッグ機能を提供する拡張評価器。

**主要機能**:

##### ブレークポイント管理

```typescript
interface BreakpointInfo {
    id: string
    line: number
    direction: 'forward' | 'backward' | 'both'
    enabled: boolean
    hitCount?: number
}

class BreakpointManager {
    addBreakpoint(line: number, direction: BreakpointDirection): void
    removeBreakpoint(line: number): void
    shouldBreak(line: number, direction: Direction): boolean
    getBreakpoints(): BreakpointInfo[]
}
```

##### 実行履歴

```typescript
interface ExecutionHistoryEntry {
    store: Store
    varTypes: Map<string, VarTypeInfo>
    scopeStack: Scope[]
    stmtIndex: number
    line: number
    procedure: string
    direction: Direction
    callStack: CallStackEntry[]
    timestamp: number
}

class ExecutionHistory {
    push(entry: ExecutionHistoryEntry): void
    pop(): ExecutionHistoryEntry | null
    clear(): void
}
```

##### デバッグ実行

```typescript
class DebugEvaluator extends Evaluator {
    // ステップ実行
    debugStepForward(): DebugExecutionState
    debugStepBackward(): DebugExecutionState
    
    // 継続実行
    debugContinue(): DebugExecutionState
    debugReverseContinue(): DebugExecutionState
    
    // ブレークポイント
    setBreakpoint(line: number, direction: BreakpointDirection): void
    removeBreakpoint(line: number): void
    
    // 状態取得
    getExecutionState(): DebugExecutionState
    getVariable(name: string): StoreValue | undefined
    getScopes(): ScopeInfo[]
}
```

---

## パーサー実装

### 字句解析 (Lexer)

**手書き実装**の特徴:
- 正規表現不使用
- 文字単位の走査
- オンデマンド生成
- コメント処理

**コメントサポート**:
```janus
// 単一行コメント

/* 
 * マルチライン
 * コメント
 */
```

**数値の読み取り**:
```typescript
readNumber(): Token {
    let num = '';
    while (this.currentChar && /[0-9]/.test(this.currentChar)) {
        num += this.currentChar;
        this.advance();
    }
    return { type: 'NUMBER', value: parseInt(num) };
}
```

**識別子の読み取り**:
```typescript
readIdentifier(): Token {
    let id = '';
    while (this.currentChar && /[a-zA-Z0-9_]/.test(this.currentChar)) {
        id += this.currentChar;
        this.advance();
    }
    
    // キーワードチェック
    if (KEYWORDS.includes(id)) {
        return { type: 'KEYWORD', value: id };
    }
    
    return { type: 'IDENTIFIER', value: id };
}
```

### 構文解析 (Parser)

**再帰下降パーサー**の実装パターン:

#### 式のパース

優先順位を考慮した再帰構造:

```typescript
parseExpression(): Expr {
    return this.parseLogicalOr();
}

parseLogicalOr(): Expr {
    let left = this.parseLogicalAnd();
    while (this.match('||')) {
        const op = this.previous().value;
        const right = this.parseLogicalAnd();
        left = { type: 'BinaryOp', left, op, right };
    }
    return left;
}

parseLogicalAnd(): Expr {
    let left = this.parseComparison();
    while (this.match('&&')) {
        const op = this.previous().value;
        const right = this.parseComparison();
        left = { type: 'BinaryOp', left, op, right };
    }
    return left;
}

// ... 以下同様
```

#### 文のパース

```typescript
parseStatement(): Stmt {
    const token = this.peek();
    
    if (token.value === 'if') return this.parseIf();
    if (token.value === 'from') return this.parseFrom();
    if (token.value === 'call') return this.parseCall();
    if (token.value === 'uncall') return this.parseUncall();
    if (token.value === 'push') return this.parsePush();
    if (token.value === 'pop') return this.parsePop();
    
    // 代入またはスワップ
    return this.parseAssignmentOrSwap();
}
```

#### エラー処理

```typescript
expect(type: TokenType, value?: string): Token {
    const token = this.peek();
    if (token.type !== type || (value && token.value !== value)) {
        throw new Error(`Expected ${value || type}, got ${token.value}`);
    }
    return this.advance();
}
```

---

## 評価器実装

### 順方向・逆方向の実行

**統一的な処理**:

```typescript
evalStmt(stmt: Stmt, direction: Direction): void {
    switch (stmt.type) {
        case 'Assignment':
            this.evalAssignment(stmt, direction);
            break;
        case 'If':
            this.evalIf(stmt, direction);
            break;
        case 'From':
            this.evalFrom(stmt, direction);
            break;
        // ...
    }
}
```

**代入の逆実行**:
```typescript
evalAssignment(stmt: Assignment, direction: Direction): void {
    const value = this.evalExpr(stmt.rhs);
    const current = this.getVar(stmt.lhs);
    
    if (direction === 'forward') {
        switch (stmt.op) {
            case '+=': this.setVar(stmt.lhs, current + value); break;
            case '-=': this.setVar(stmt.lhs, current - value); break;
            case '^=': this.setVar(stmt.lhs, current ^ value); break;
        }
    } else {
        // 逆方向: 演算を反転
        switch (stmt.op) {
            case '+=': this.setVar(stmt.lhs, current - value); break;
            case '-=': this.setVar(stmt.lhs, current + value); break;
            case '^=': this.setVar(stmt.lhs, current ^ value); break;  // XORは自己逆
        }
    }
}
```

### 条件分岐の可逆性

```typescript
evalIf(stmt: If, direction: Direction): void {
    const condition = this.evalExpr(stmt.condition);
    const assertion = this.evalExpr(stmt.assertion);
    
    if (direction === 'forward') {
        if (condition) {
            this.evalStmts(stmt.thenBranch, 'forward');
        } else {
            this.evalStmts(stmt.elseBranch, 'forward');
        }
        // アサーション検証
        if (this.evalExpr(stmt.assertion) !== assertion) {
            throw new Error('Assertion failed');
        }
    } else {
        // 逆実行: アサーションを先に検証
        if (this.evalExpr(stmt.assertion) !== assertion) {
            throw new Error('Assertion failed in reverse');
        }
        if (condition) {
            this.evalStmts(stmt.thenBranch, 'backward');
        } else {
            this.evalStmts(stmt.elseBranch, 'backward');
        }
    }
}
```

### ループの可逆性

```typescript
evalFrom(stmt: From, direction: Direction): void {
    if (direction === 'forward') {
        // from アサーション
        if (!this.evalExpr(stmt.fromAssertion)) {
            throw new Error('From assertion failed');
        }
        
        // do 部分を実行
        this.evalStmts(stmt.doBlock, 'forward');
        
        // loop-until
        while (!this.evalExpr(stmt.untilCondition)) {
            this.evalStmts(stmt.loopBlock, 'forward');
            this.evalStmts(stmt.doBlock, 'forward');
        }
    } else {
        // 逆実行
        while (!this.evalExpr(stmt.untilCondition)) {
            this.evalStmts(stmt.doBlock, 'backward');
            this.evalStmts(stmt.loopBlock, 'backward');
        }
        
        this.evalStmts(stmt.doBlock, 'backward');
        
        if (!this.evalExpr(stmt.fromAssertion)) {
            throw new Error('From assertion failed in reverse');
        }
    }
}
```

---

## デバッグ機能

詳細は [DEBUGGER_DESIGN.md](./DEBUGGER_DESIGN.md) を参照。

### CLIデバッガー

**ファイル**: `packages/core/src/debugger.ts`

**コマンド**:
- `step` / `s`: 1ステップ前進
- `back` / `b`: 1ステップ後退
- `continue` / `c`: 継続実行
- `break <line>`: ブレークポイント設定
- `print <var>` / `p <var>`: 変数表示
- `stack`: スタック表示
- `quit` / `q`: 終了

### VSCode拡張機能

**ファイル**: `packages/vscode-extension/`

**機能**:
- 3種類のブレークポイント (順実行用/逆実行用/両方向)
- ステップ実行 (前進/後退)
- 変数インスペクション
- コールスタック表示

---

## 開発ガイド

### セットアップ

```bash
# リポジトリをクローン
git clone <repository-url>
cd Janus-ts

# 依存関係をインストール
npm install

# ビルド
npm run build
```

### ビルドとテスト

```bash
# 全体をビルド
npm run build

# コアのみビルド
npm run build:core

# テスト実行
npm run test:core
```

### 開発ワークフロー

1. **機能追加**:
   - `packages/core/src/` でコア機能を実装
   - `packages/vscode-extension/src/` でUI機能を実装

2. **テスト**:
   - `packages/core/tests/` にテストプログラムを追加
   - ビルドして実行確認

3. **ドキュメント更新**:
   - 言語仕様変更: `docs/LANGUAGE_SPEC.md`
   - 実装変更: `docs/IMPLEMENTATION.md` (このファイル)

### コーディング規約

- TypeScriptの型を積極的に活用
- 関数は小さく、責任を明確に
- エラーメッセージは分かりやすく
- コメントは「なぜ」を説明

### トラブルシューティング

#### ビルドエラー

```bash
# クリーンビルド
npm run clean
npm run build
```

#### テスト失敗

```bash
# タイムアウト付きで全テスト実行
npm run test:all-timeout -w @janus-ts/core
```

---

## 参考資料

- [Janus言語仕様](./LANGUAGE_SPEC.md)
- [デバッガー設計](./DEBUGGER_DESIGN.md)
- [モノレポ構造](./MONOREPO_STRUCTURE.md)
- [Haskell実装](https://github.com/kirkedal/Jana-JanusInterp)
