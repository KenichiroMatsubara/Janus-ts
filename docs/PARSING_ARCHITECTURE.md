# Janus-ts パーサー実装アーキテクチャ

## 概要

Janus-ts では**Yaccなどの生成ツールは使用していません**。**手書き再帰下降パーサー (Recursive Descent Parser)** を実装しています。

## 実装の方針

### 1. **Lexer（字句解析）**

ファイル: `src/parser.ts` の `Lexer` クラス

**特徴:**
- **手書き文字単位の走査**
- 正規表現ではなく、文字ポインタを使用
- トークンストリーム化は行わない（オンデマンド生成）
- マルチラインコメント `/* ... */` と単一行コメント `//` をサポート

**主な処理:**
```typescript
nextToken(): Token {
    this.skipWhitespace();  // スペース、改行をスキップ
    
    if (ch >= '0' && ch <= '9') return this.readNumber();     // 数値
    if ((ch >= 'a' && ch <= 'z') || ...) return this.readIdentifier();  // 識別子
    if ('()[],{}'.includes(ch)) return { type: 'PUNCTUATION' };  // 区切り文字
    if ('+-*/%=...'.includes(ch)) return this.readOperator();  // 演算子
}
```

**トークンの種類:**
```typescript
type TokenType = 
    | 'NUMBER'      // 123, 456
    | 'IDENTIFIER'  // abc, x, procedure_name
    | 'KEYWORD'     // procedure, if, from, int, etc.
    | 'OPERATOR'    // +, -, *, **, &&, etc.
    | 'PUNCTUATION' // ( ) [ ] , { } =
    | 'EOF';
```

### 2. **Parser（構文解析）**

ファイル: `src/parser.ts` の `Parser` クラス

**アーキテクチャ: 再帰下降パーサー**

```
parse() 
  ├── parseProgram()          // プログラム全体
  │    ├── parseProcedure()   // 手続き定義
  │    │    ├── parseParams()      // パラメータリスト
  │    │    ├── parseBody()        // 手続きボディ
  │    │    │    └── parseStmt()   // ステートメント群
  │    │    └── parseLocalVars()   // ローカル変数宣言
  │    │
  │    └── parseMain()        // main 手続き
  │
  └── parseStmt()             // 個別のステートメント
       ├── parseAssign()      // a += b + c
       ├── parseIf()          // if-then-fi
       ├── parseFrom()        // from-loop-until
       ├── parseIterate()     // iterate
       ├── parseLocal()       // local-delocal ブロック
       ├── parseCall()        // call procedure_name(args)
       └── parseUncall()      // uncall procedure_name(args)
```

### 3. **式の構文解析（優先度付き）**

**再帰下降パーサーのプリアット・クライミング使用**

```
parseExpression()           // 最も低い優先度
    ├── parseTernary()      // ? : (将来対応)
    ├── parseLogicalOr()    // ||
    ├── parseLogicalAnd()   // &&
    ├── parseBitwiseOr()    // |
    ├── parseBitwiseXor()   // ^
    ├── parseBitwiseAnd()   // &
    ├── parseComparison()   // ==, !=, <, >, <=, >=
    ├── parseAdditive()     // +, -
    ├── parseMultiplicative() // *, /, %, **
    └── parseUnary()        // -, ~, ! (前置)
        └── parsePrimary()  // 最も高い優先度
             ├── NUMBER literal
             ├── IDENTIFIER (変数)
             ├── array[index] (配列アクセス)
             ├── ( expression )  (括弧)
             ├── nil (スタック空チェック)
             └── stack operations
```

**例: `a + b * c` のパース**
1. `parseExpression()` が `parseAdditive()` を呼び出す
2. `parseAdditive()` は左辺 `a` を取得して、`+` 演算子を検出
3. 右辺として `parseMultiplicative()` を呼び出す（高優先度）
4. 結果：`(a) + ((b) * (c))` ✓

### 4. **型の解析 - 配列サイズが`number | Expr`**

**重要な実装例: 式ベースの配列サイズ**

```typescript
// parseVarDecl() - 変数宣言を解析
private parseVarDecl(): VarDecl {
    const type = this.expect('KEYWORD');  // 'int', 'stack'
    const name = this.expect('IDENTIFIER').value;
    
    if (type.value === 'int') {
        return { kind: 'int', name };
    }
    
    if (this.match('[')) {
        // ★ 重要: 数値だけでなく、式全体をサポート
        // 例: int arr[10], int arr[n+1], int arr[2*m]
        const sizeExpr = this.parseExpression();  // <- 式をパース
        this.expect(']');
        return { kind: 'array', name, size: sizeExpr };
    }
    
    // ... スタック処理
}
```

この設計により、以下がすべてサポートされる：
- `int arr[10]`        ← 数値リテラル
- `int arr[n+1]`       ← 式ベースサイズ
- `int arr[m*rounds]`  ← 複雑な式

### 5. **制御フロー - BNF文法**

Janus言語の主要なステートメント:

```bnf
Program ::= (Procedure)* Main

Procedure ::= 'procedure' IDENT '(' Params ')' Body

Body ::= LocalDeclBlock* Statement*

LocalDeclBlock ::= 'local' VarDecl+ 'delocal' (VarDecl|ModStmt)+

Statement ::= 
    | Assignment            // x += expr  or  x[i] <=> y[j]
    | IfStatement          // if cond then ... fi cond
    | FromStatement        // from i = expr loop ... until expr
    | IterateStatement     // iterate proc(...) ... end proc(...)
    | CallStatement        // call proc(args)
    | UncallStatement      // uncall proc(args)
    | ShowStatement        // show(x)
    | SkipStatement        // skip (no-op)

Assignment ::= Lval ('+=' | '-=' | '^=' | '<=>') Expr

Lval ::= IDENT | IDENT '[' Expr ']'    // 左値：変数または配列要素

Expr ::= ... (優先度付き二項演算式)
```

## モジュール構成

### `src/lexer.ts` → `src/parser.ts` の流れ

```
入力テキスト (Janus ソースコード)
    ↓
┌─────────────────────────────────┐
│  Lexer.nextToken()              │  (字句解析)
│  - 文字を読む                   │
│  - トークンを生成               │
└─────────────────────────────────┘
    ↓ (トークンストリーム)
┌─────────────────────────────────┐
│  Parser.parse()                 │  (構文解析)
│  - 再帰下降パーサー             │
│  - AST を構築                   │
│  - 検証実施                     │
└─────────────────────────────────┘
    ↓ (AST)
┌─────────────────────────────────┐
│  AST (Abstract Syntax Tree)     │
│  - Program                      │
│  - Procedure[]                  │
│  - Statement[]                  │
│  - Expr (nested structure)      │
└─────────────────────────────────┘
    ↓
┌─────────────────────────────────┐
│  Evaluator.runProgram()         │  (実行)
│  - 前進実行                     │
│  - 後進実行                     │
└─────────────────────────────────┘
    ↓
    結果出力
```

## 主要メソッド

### Lexer クラス

| メソッド | 役割 | 例 |
|---------|------|-----|
| `nextToken()` | 次のトークンを取得 | `+`, `100`, `procedure` |
| `readNumber()` | 数値を読み込み | `123` → `{type: 'NUMBER', value: '123'}` |
| `readIdentifier()` | 識別子を読み込み | `abc` → `{type: 'IDENTIFIER', value: 'abc'}` |
| `readOperator()` | 演算子を読み込み | `**`, `^^` (複文字対応) |
| `skipWhitespace()` | 空白・改行をスキップ | スペース、タブ、改行 |
| `skipComment()` | コメントをスキップ | `//...` と `/* ... */` |

### Parser クラス

| メソッド | 役割 | 戻り値 |
|---------|------|-------|
| `parse()` | プログラムをパース | `Program` |
| `parseProgram()` | プログラム全体を解析 | `Program` |
| `parseProcedure()` | 手続きを解析 | `Procedure` |
| `parseStmt()` | ステートメントを解析 | `Stmt` |
| `parseExpression()` | 式を解析 | `Expr` |
| `parseVarDecl()` | 変数宣言を解析 | `VarDecl` |
| `match(keyword)` | キーワードにマッチするか確認 | `boolean` |
| `expect(type)` | 指定トークンを期待 | `Token` (失敗時例外) |
| `peek()` | 現在のトークンを見る | `Token` |

## 実装の利点

✅ **Yaccを使わない理由:**
1. **言語仕様が頻繁に変更される** → BNF生成ファイルより手書きが柔軟
2. **デバッグが簡単** → エラー箇所を直接確認できる
3. **外部依存がない** → TypeScript標準のみで動作
4. **小規模言語向き** → Janus言語は比較的シンプル

✅ **再帰下降パーサーの利点:**
1. **実装が直感的** → BNFから直接コードに変換可能
2. **エラーハンドリングが柔軟** → キメの細かい復旧可能
3. **パフォーマンス良好** → 単純な言語では十分
4. **拡張性** → 新機能追加が容易

## 例: `local int l[m+rounds]` のパース流

```
入力: "local int l[m+rounds]"

Lexer.nextToken() → 'local', 'int', 'l', '[', 'm', '+', 'rounds', ']'

Parser.parseLocal()
    ├── expect('local')
    ├── parseVarDecl()
    │   ├── expect('int')
    │   ├── name = 'l'
    │   └── parseExpression()  ← ここで m+rounds を解析
    │       ├── parseAdditive()
    │       │   ├── parsePrimary() → 'm' (IDENTIFIER)
    │       │   ├── '+' operator
    │       │   └── parsePrimary() → 'rounds' (IDENTIFIER)
    │       └── 返す: BinaryOp('+', Var('m'), Var('rounds'))
    └── VarDecl {
        kind: 'array',
        name: 'l',
        size: { kind: 'binary-op', op: '+', left: {...}, right: {...} }
    }

実行時（Evaluator.evalLocal()）:
    ├── arraySize = typeof decl.size === 'number' ? decl.size : this.evalExpr(decl.size)
    └── store.set('l', new Array(arraySize).fill(0))
```

## 既知の制限事項

❌ **未実装:**
- 結合子構文 (`+a`, `*n` など)
- ユーザー定義演算子
- ジェネリック型
- 型推論

🚧 **作業中:**
- スタック操作の完全サポート
- nil値のセマンティクス完成
- 逆実行時の正確な値復元

## まとめ

Janus-ts のパーサーは、**シンプルながら実用的な手書き再帰下降パーサー**です。
Yacや Bison のような生成ツールを使用せず、TypeScript で直接実装することで、
**柔軟性、デバッグ性、拡張性のバランスの取れた設計**を実現しています。

