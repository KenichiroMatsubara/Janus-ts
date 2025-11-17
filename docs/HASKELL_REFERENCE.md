# Haskell版Janus実装 (Jana-JanusInterp) リポジトリ解説

このドキュメントは、Haskell実装のJanusインタプリタ「Jana」の詳細な構造と実装を解説します。

**リポジトリ**: [kirkedal/Jana-JanusInterp](https://github.com/kirkedal/Jana-JanusInterp)

---

## 📁 リポジトリ構成

```
Jana-JanusInterp/
├── src/
│   ├── Main.hs              # エントリポイント (CLI)
│   ├── Jana/
│   │   ├── Ast.hs           # 抽象構文木の定義
│   │   ├── Parser.hs        # パーサー実装
│   │   ├── Eval.hs          # 評価器 (実行エンジン)
│   │   ├── Types.hs         # 型・値・環境の定義
│   │   ├── Error.hs         # エラー処理
│   │   ├── Format.hs        # フォーマット・表示
│   │   ├── Invert.hs        # プログラム反転
│   │   ├── JanusToC.hs      # C++コード生成
│   │   ├── Debug.hs         # デバッガー機能
│   │   └── Aliases.hs       # エイリアス管理
│   └── RevTM/               # Reversible Turing Machine関連
├── examples/                # サンプルプログラム
├── tests/                   # テストケース
└── Makefile                # ビルド設定
```

---

## 🔧 主要モジュール詳細

### 1. Main.hs - エントリポイント

**役割**: CLI引数の解析、実行モードの選択

**主要機能:**
```haskell
-- コマンドライン引数の解析
parseArgs :: IO (Maybe ([String], Options))

-- オプション構造
data Options = Options
  { timeOut :: Int                -- タイムアウト秒数
  , invert :: Bool                -- プログラム反転フラグ
  , ast :: Bool                   -- AST表示フラグ
  , cCode :: Bool                 -- C++コード生成フラグ
  , header :: Maybe String        -- C++ヘッダファイル
  , evalOpts :: EvalOptions }     -- 評価オプション
```

**実行モード:**
- 通常実行: `jana program.ja`
- プログラム反転: `jana -i program.ja`
- AST表示: `jana -a program.ja`
- C++コード生成: `jana -c program.ja`
- デバッガーモード: `jana -d program.ja`

---

### 2. Jana/Ast.hs - AST定義

**役割**: Janusプログラムの構文木を表現

**主要型定義:**

#### 型システム
```haskell
data Type
  = Int IntType SourcePos    -- 整数型 (i8, i16, i32, i64, u8, u16, u32, u64)
  | Stack SourcePos          -- スタック型
  | BoolT SourcePos          -- 真偽値型

data IntType
  = I8 | I16 | I32 | I64     -- 符号付き整数
  | U8 | U16 | U32 | U64     -- 符号なし整数
  | Unbound                   -- 型推論用
```

#### 式 (Expression)
```haskell
data Expr
  = Number Integer SourcePos
  | Boolean Bool SourcePos
  | LV Lval                        -- 左辺値
  | UnaryOp UnaryOp Expr          -- 単項演算
  | BinOp BinOp Expr Expr         -- 二項演算
  | Empty Ident SourcePos         -- スタックが空か
  | Top Ident SourcePos           -- スタックのトップ
  | ArrayE [Expr] SourcePos       -- 配列リテラル
  | Nil SourcePos                 -- 空スタック
```

#### 文 (Statement)
```haskell
data Stmt
  = Assign ModOp Lval Expr SourcePos        -- 修正代入 (+=, -=, ^=)
  | Swap Lval Lval SourcePos                -- スワップ (<=>)
  | If Expr [Stmt] [Stmt] Expr SourcePos    -- 条件分岐
  | From Expr [Stmt] [Stmt] Expr SourcePos  -- ループ
  | Call Ident [Expr] SourcePos             -- 呼び出し
  | Uncall Ident [Expr] SourcePos           -- 逆呼び出し
  | Push Ident Ident SourcePos              -- スタックpush
  | Pop Ident Ident SourcePos               -- スタックpop
  | Local LocalDecl [Stmt] LocalDecl SourcePos  -- 局所変数
```

#### プログラム構造
```haskell
data Program = Program (Maybe ProcMain) [Proc]

data ProcMain = ProcMain [Vdecl] [Stmt] SourcePos

data Proc = Proc
  { procname :: Ident
  , params :: [Vdecl]
  , body :: [Stmt] }
```

---

### 3. Jana/Parser.hs - パーサー

**役割**: Janusソースコードを構文解析してASTを生成

**使用ライブラリ**: Parsec (パーサコンビネータ)

**主要関数:**

#### プログラムパース
```haskell
parseProgram :: String -> String -> Either JanaError Program

program :: Parser Program
program = do
  whiteSpace
  (mains, procs) <- liftM partitionEithers (many genProcedure)
  eof
  case mains of
    []  -> return $ Program Nothing procs
    [m] -> return $ Program (Just m) procs
```

#### 文のパース
```haskell
statement :: Parser Stmt
statement =   assignStmt    -- x += e
          <|> swapStmt      -- x <=> y
          <|> ifStmt        -- if ... then ... else ... fi ...
          <|> fromStmt      -- from ... do ... loop ... until ...
          <|> callStmt      -- call proc(...)
          <|> uncallStmt    -- uncall proc(...)
          <|> pushStmt      -- push(x, s)
          <|> popStmt       -- pop(x, s)
          <|> localStmt     -- local ... delocal ...
```

#### 式のパース (演算子優先順位)
```haskell
binOperators :: [[Operator String Int Identity Expr]]
binOperators = 
  [ [ notChain, cast ]           -- ! ~, (type)
  , [ binop "**" Exp ]           -- べき乗
  , [ binop "*" Mul, ... ]       -- 乗除
  , [ binop "+" Add, ... ]       -- 加減
  , [ binop "&" And, ... ]       -- ビット演算
  , [ binop "&&" LAnd, ... ]     -- 論理演算
  , [ binop "<" LT, ... ]        -- 比較
  ]
```

**予約語:**
```haskell
reservedNames = 
  [ "procedure", "int", "stack", "bool"
  , "if", "then", "else", "fi"
  , "from", "do", "loop", "until"
  , "push", "pop", "call", "uncall"
  , "local", "delocal", "skip"
  , "true", "false", "nil"
  , "i8", "i16", "i32", "i64"
  , "u8", "u16", "u32", "u64"
  ]
```

---

### 4. Jana/Eval.hs - 評価器 (実行エンジン)

**役割**: ASTを実行し、可逆的な計算を実現

**評価モナド:**
```haskell
newtype Eval a = E { 
  runE :: StateT EvalState 
          (ReaderT EvalEnv 
           (ExceptT JanaError IO)) a 
}

-- 評価環境
data EvalEnv = EE
  { procEnv :: ProcEnv          -- 手続き環境
  , evalOptions :: EvalOptions  -- 実行オプション
  , aliases :: AliasSet }       -- エイリアス情報

-- 評価状態
data EvalState = ES
  { breakPoints :: BreakPoints          -- ブレークポイント
  , forwardExecution :: Bool            -- 前進実行フラグ
  , userForwardExecution :: Bool        -- ユーザー指定方向
  , stepDebugging :: Bool               -- ステップデバッグ
  , store :: Store }                    -- 変数ストア
```

**主要評価関数:**

#### メイン実行
```haskell
runProgram :: String -> Program -> EvalOptions -> IO ()

evalMain :: ProcMain -> Eval ()
evalMain (ProcMain vdecls mainbody _) = do
  mapM_ initBinding vdecls    -- 変数初期化
  evalStmts mainbody          -- 本体実行
```

#### 文の評価
```haskell
evalStmt :: Stmt -> Eval ()

-- 代入 (前進・後退)
evalStmt (Assign op lval expr pos) = do
  val <- evalExpr expr
  performModAssignment op lval val

-- If文 (前進)
evalStmt (If e1 s1 s2 e2 pos) = do
  cond <- evalExpr e1
  if truthy cond
    then evalStmts s1 >> assertTrue e2
    else evalStmts s2 >> assertFalse e2

-- From文 (前進)
evalStmt (From e1 s1 s2 e2 pos) = do
  assertTrue e1
  loop
  where
    loop = do
      evalStmts s1
      cond <- evalExpr e2
      unless (truthy cond) $ evalStmts s2 >> loop
```

#### 式の評価
```haskell
evalExpr :: IntType -> Maybe Lval -> Expr -> Eval Value

-- 二項演算
evalExpr itype lv (BinOp op e1 e2) = do
  x <- evalExpr itype lv e1
  y <- evalExpr itype lv e2
  performOperation op x y

-- スタック操作
evalExpr _ lv (Top idnt pos) = do
  stack <- unpackStack pos =<< getVar idnt
  case stack of
    (x:_) -> return $ JInt x
    []    -> return nil
```

#### 可逆性の実現

**修正代入の逆実行:**
```haskell
-- x += e の逆実行は x -= e
-- x -= e の逆実行は x += e
-- x ^= e の逆実行は x ^= e (XORは自己逆元)

performModOperation :: ModOp -> Value -> Value -> Eval Value
performModOperation AddEq a b = performOperation Add a b
performModOperation SubEq a b = performOperation Sub a b
performModOperation XorEq a b = performOperation Xor a b
```

---

### 5. Jana/Types.hs - 型・値・環境

**役割**: 実行時の値、ストア、環境の定義

**値の表現:**
```haskell
data Value
  = JInt IntValue      -- 整数値 (型付き)
  | JStack Stack       -- スタック
  | JBool Bool         -- 真偽値
  | JArray Array       -- 配列

data IntValue
  = Int8 Int8
  | Int16 Int16
  | Int32 Int32
  | Int64 Int64
  | UInt8 Word8
  | UInt16 Word16
  | UInt32 Word32
  | UInt64 Word64
```

**ストア (変数環境):**
```haskell
type Store = Map.Map String StoreEntry

data StoreEntry
  = IntEntry IntValue DeclType      -- 整数変数
  | StackEntry Stack DeclType       -- スタック変数
  | BoolEntry Bool DeclType         -- 真偽値変数
  | ArrayEntry Array DeclType       -- 配列

-- ストア操作
getVar :: Ident -> Eval Value
setVar :: Ident -> Value -> Eval ()
bindVar :: DeclType -> Ident -> Value -> Eval ()
unbindVar :: Ident -> Eval ()
```

**モジュラ算術:**
```haskell
data ModEval
  = None              -- モジュラ演算なし
  | ModPow2 Int       -- 2^n モジュラ
  | ModPrime Int      -- 素数モジュラ

performOperation :: BinOp -> Value -> Value -> Eval Value
-- モジュラ演算オプションに応じて計算
```

---

### 6. Jana/Invert.hs - プログラム反転

**役割**: Janusプログラムの逆プログラムを生成

**主要関数:**
```haskell
invertProgram :: Program -> Program
invertProgram (Program main procs) =
  Program (invertMain main) (map invertProc procs)

invertProc :: Proc -> Proc
invertProc (Proc name params body) =
  Proc name params (invertStmts body)

invertStmts :: [Stmt] -> [Stmt]
invertStmts = reverse . map invertStmt
```

**文の反転規則:**
```haskell
invertStmt :: Stmt -> Stmt

-- 代入の反転 (演算子を逆にする)
invertStmt (Assign AddEq lv e p) = Assign SubEq lv e p
invertStmt (Assign SubEq lv e p) = Assign AddEq lv e p
invertStmt (Assign XorEq lv e p) = Assign XorEq lv e p  -- 自己逆元

-- スワップの反転 (自己逆元)
invertStmt (Swap lv1 lv2 p) = Swap lv1 lv2 p

-- If文の反転 (条件を入れ替え、本体を逆実行)
invertStmt (If e1 s1 s2 e2 p) =
  If e2 (invertStmts s1) (invertStmts s2) e1 p

-- From文の反転 (条件を入れ替え、本体を逆実行)
invertStmt (From e1 s1 s2 e2 p) =
  From e2 (invertStmts s1) (invertStmts s2) e1 p

-- Call/Uncallの反転
invertStmt (Call name args p) = Uncall name args p
invertStmt (Uncall name args p) = Call name args p

-- Push/Popの反転
invertStmt (Push x s p) = Pop x s p
invertStmt (Pop x s p) = Push x s p
```

---

### 7. Jana/Debug.hs - デバッガー

**役割**: インタラクティブデバッグ機能

**デバッガーコマンド:**
```haskell
parseDBCommand :: SourcePos -> [String] -> Eval ()

-- ブレークポイント管理
parseDBCommand pos ("a":n)      = addBreakPoint (read n)
parseDBCommand pos ("d":n)      = removeBreakPoint (read n)

-- 実行制御
parseDBCommand _ ["s"]          = step forward
parseDBCommand _ ["b"]          = executeBackward
parseDBCommand _ ["n"]          = next
parseDBCommand _ ["c"]          = continue

-- 状態表示
parseDBCommand _ ["p"]          = printStore
parseDBCommand _ ("print":vars) = printVars vars
parseDBCommand _ ["where"]      = showPosition
```

**ブレークポイント:**
```haskell
type BreakPoints = [Int]  -- 行番号のリスト

addBreakPoint :: Int -> Eval ()
removeBreakPoint :: Int -> Eval ()
checkLine :: Int -> Eval ()  -- ブレークポイントチェック
```

---

### 8. Jana/JanusToC.hs - C++コード生成

**役割**: JanusプログラムをC++に変換

**主要関数:**
```haskell
formatProgram :: Maybe String -> Program -> Doc

-- 手続きの変換
formatProc :: Proc -> [Doc]
formatProc proc =
  [ formatProcForward proc   -- 前進バージョン
  , formatProcReverse proc   -- 後退バージョン
  ]

-- 文の変換
formatStmt :: Stmt -> Doc
formatStmt (Assign op lval expr _) =
  formatLval lval <+> formatModOp op <+> formatExpr expr <> semi

formatStmt (If e1 s1 s2 e2 _) =
  text "if" <> parens (formatExpr e1) <+> lbrace
  $+$ nest 4 (vcat $ map formatStmt s1)
  $+$ rbrace <+> text "else" <+> lbrace
  $+$ nest 4 (vcat $ map formatStmt s2)
  $+$ rbrace
```

---

## 🎯 実装の特徴

### 1. モナド変換子スタック

評価はモナド変換子を組み合わせて実現:
```haskell
Eval = StateT (状態)
     + ReaderT (環境)
     + ExceptT (エラー)
     + IO (入出力)
```

### 2. 位置情報の保持

すべてのAST ノードに`SourcePos`を保持:
```haskell
data SourcePos  -- Parsecから提供
  = SourcePos String !Line !Column

-- エラーメッセージに位置情報を含める
throwJanaError :: SourcePos -> Message -> Eval a
```

### 3. 型システム

多様な整数型をサポート:
- 符号付き: `i8`, `i16`, `i32`, `i64`
- 符号なし: `u8`, `u16`, `u32`, `u64`
- 動的: `stack`, `bool`

### 4. エイリアス解析

配列とスタックのエイリアシングを検出:
```haskell
-- 同じ配列への複数参照を防止
checkAlias :: Maybe Lval -> Ident -> Eval ()
```

---

## 🔬 使用例

### ビルド
```bash
cd src/
make           # 通常ビルド
make optimized # 最適化ビルド
```

### 実行
```bash
# 通常実行
./Main ../examples/fibonacci.ja

# デバッガー付き実行
./Main -d ../examples/swap.ja

# プログラム反転
./Main -i ../examples/fibonacci.ja

# C++コード生成
./Main -c ../examples/fibonacci.ja

# モジュラ算術 (32ビット)
./Main -m32 ../examples/crypto.ja
```

---

## 📊 TypeScript実装との対応

| Haskell | TypeScript | 説明 |
|---------|-----------|------|
| `Jana/Ast.hs` | `ast.ts` | AST定義 |
| `Jana/Parser.hs` | `parser.ts` | パーサー |
| `Jana/Eval.hs` | `evaluator.ts` | 評価器 |
| `Jana/Types.hs` | `ast.ts` (一部) | 型定義 |
| `Main.hs` | `index.ts`, `debugger.ts` | CLI/デバッガー |
| `Jana/Debug.hs` | `debugger.ts` | デバッガー機能 |

**主な違い:**
- **Haskell**: モナドベース、純粋関数型、強力な型システム
- **TypeScript**: クラス・オブジェクトベース、命令型スタイル、動的型付けの側面

---

## 🔗 参考リソース

- [リポジトリ](https://github.com/kirkedal/Jana-JanusInterp)
- [Haskell Parsec](https://hackage.haskell.org/package/parsec)
- [モナド変換子](https://en.wikibooks.org/wiki/Haskell/Monad_transformers)
- [Janus言語論文](https://doi.org/10.1016/j.entcs.2010.02.007)
