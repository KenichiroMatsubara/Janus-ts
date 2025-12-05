# Janus言語仕様

可逆プログラミング言語Janusの完全な言語仕様です。

## 参考文献

**Tetsuo Yokoyama**  
"Reversible Computation and Reversible Programming Languages"  
*Electronic Notes in Theoretical Computer Science*, Volume 253, Issue 6, pp. 71-81, 2010  
DOI: [10.1016/j.entcs.2010.02.007](https://doi.org/10.1016/j.entcs.2010.02.007)

---

## 言語の概要

Janusは前進・後退の両方向で決定的に実行できる高水準可逆言語です。

**基本特性:**
- **型**: 任意精度整数、整数スタック、一次元配列
- **初期化**: 変数・配列要素は0、スタックは空(nil)
- **真偽**: 非ゼロが真、0が偽
- **可逆性**: すべての文・手続きが前進・後退両方向に実行可能

**注**: 参考実装(Standard ML版)はLargeWord(任意精度整数)を使用しています。JavaScript実装ではBigIntを使用します。

---

## 構文定義 (BNF)

```bnf
prog ::= p*                              プログラム

p ::= procedure q(t x, ...) s            手続き定義
    | procedure main() v* s              mainエントリポイント

v ::= int x                              整数変数宣言
    | int x[n]                           配列宣言
    | int x[n] = {c, ...}                配列宣言(初期値付き)
    | stack x                            スタック宣言

t ::= int | int[] | stack                型

l ::= x | x[e]                           左辺値 (Lval)

s ::= l ⊕= e                             修正代入
    | l <=> l                            スワップ
    | s ; s                              順次実行
    | if e then s else s fi e            可逆条件分岐
    | from e do s loop s until e         可逆ループ
    | iterate int x = e by e to e s end  イテレーション
    | call q(e, ...)                     手続き呼び出し
    | uncall q(e, ...)                   逆手続き呼び出し
    | local v s delocal v                局所変数
    | push(l, x) | pop(l, x)             スタック操作
    | skip                               空文

⊕ ::= + | - | ^                          可逆演算子

e ::= c | x | x[e]                       式
    | e binop e | unop e                 演算
    | size(x)                            配列サイズ
    | top(x) | empty(x)                  スタック述語

binop ::= + | - | * | / | % | **         算術演算子
        | & | | | ^                      ビット演算子
        | && | ||                        論理演算子
        | < | > | = | != | <= | >=       比較演算子

unop ::= ! | -                           単項演算子

c ::= [0-9]+                             整数リテラル
x ::= [a-zA-Z_][a-zA-Z0-9_]*             識別子
n ::= [0-9]+                             配列サイズ(定数)
```

---

## 字句規則

### 予約語

```
procedure  main  int  stack
if  then  else  fi
from  do  loop  until
iterate  by  to  end
call  uncall
local  delocal  ancilla  constant
push  pop  top  empty  size
skip  assert
show  print  printf  error
```

### コメント

```janus
// 行末までの単行コメント
/* 複数行コメント */
```

**注意**: 複数行コメントのネストは**サポートされていません**

### 演算子と記号

```
+=  -=  ^=  <=>  **
+  -  *  /  %
&  |  ^  &&  ||  !
<  >  =  !=  <=  >=
(  )  [  ]  {  }  ,  ;
```

### 識別子

- 先頭: `[a-zA-Z_]`
- 以降: `[a-zA-Z0-9_]*`
- 予約語は識別子として使用不可

---

### 演算子の優先順位

**高い↑**

1. `[]`, `top()`, `empty()`, `size()` (配列・スタック関数)
2. `!`, `~` (単項演算子 - 論理否定、ビット否定)
3. `**` (べき乗)
4. `*`, `/`, `%` (乗除算・剰余)
5. `+`, `-` (加減算)
6. `<<`, `>>` (シフト演算)
7. `&` (ビットAND)
8. `^` (ビットXOR)
9. `|` (ビットOR)
10. `<`, `>`, `=`, `!=`, `<=`, `>=` (比較)
11. `&&` (論理AND)
12. `||` (論理OR)

**低い↓**

**結合性**: 
- べき乗 `**`: 右結合 (例: `2**3**2 = 2**(3**2) = 512`)
- その他: 左結合

**注意**: 論理演算子は短絡評価を**行わない** (すべての項を評価)

### 算術演算子の詳細

- `+`, `-`, `*`: 標準的な演算
- `/`: 整数除算 (切り捨て)
- `%`: 剰余演算 (modulo)
- `**`: べき乗 (例: `2**3 = 8`)
- `~`: 値の否定 (符号反転)

### ビット演算子の詳細

- `<<`: 左シフト (固定ビット幅では左ローテート)
- `>>`: 右シフト (固定ビット幅では右ローテート)
- `&`: ビットごとのAND
- `|`: ビットごとのOR
- `^`: ビットごとのXOR
- `!`: 論理否定

---

## 配列仕様

### 宣言と初期化

```janus
procedure main()
  int arr[10]         // 10要素の配列、すべて0で初期化
  int arr2[5] = {1,2,3,4,5}  // 初期値指定
  int arr3[3] = {7}   // {7,0,0}と同じ
```

- **初期化**: デフォルトはすべて0、初期値配列で指定可能
- **インデックス**: 0から始まる
- **境界チェック**: 実行時にチェック必須
- **サイズ**: 定数式のみ(変数は不可)
- **多次元**: サポート外(1次元配列のみ)

### アクセス

```janus
arr[i] += 5      // 読み書き可能
x += arr[0] * 2  // 式中で使用可能
```

### size関数

配列の長さを取得:

```janus
int arr[10]
x += size(arr)   // x += 10

---

## 手続き定義とパラメータ

### 手続き定義

```janus
procedure name(type arg1, type arg2, ...)
  // 本体
```

**基本特性:**
- 手続きはプログラム全体で定義（ローカルスコープなし）
- `main()` 手続きが必須エントリポイント
- 手続き内の局所変数は `local-delocal` で宣言

### パラメータ渡し

**参照渡し (Reference Passing)**:
- **対象**: 変数または配列要素
- **セマンティクス**: パラメータ内での変更が呼び出し元に反映される
- **例**:
  ```janus
  procedure swap(int x, int y)
    x <=> y
  
  procedure main()
    int a = 5
    int b = 10
    call swap(a, b)  // a と b の値が交換される
  ```

**値渡し (Value Passing)**:
- **対象**: リテラルまたは一般的な式
- **セマンティクス**: パラメータ内での変更は呼び出し元に反映されない（読み取り専用）
- **例**:
  ```janus
  call f(5)       // 値渡し
  call f(x + 1)   // 値渡し
  call f(y)       // 参照渡し（yは変数）
  ```

**区別の規則**:
- 左辺値 (`var` または `array[expr]`): **参照渡し**
- その他の式 (リテラル、`binop`, `unop` など): **値渡し**

### パラメータの型

```janus
procedure process(int x)           // 整数パラメータ
procedure manipulate(int[] arr)    // 配列パラメータ
procedure use_stack(stack s)       // スタックパラメータ
```

**配列パラメータの注意:**
- 配列パラメータは参照渡し（呼び出し元の配列そのもの）
- パラメータ定義では `int[]` だが、配列のサイズは実行時に決定される

---

## スコープとライフタイム

### 変数スコープ

- **ローカル変数**: 手続き内でのみ有効
- **パラメータ**: 手続き内でローカル変数として扱う
- **グローバル変数**: なし

### 名前の制約

- 同一スコープ内で同名の変数宣言は禁止
- パラメータ名と局所変数名の重複も禁止

---

## 可逆制御構造

### 条件分岐 (if … fi)

**完全形:**
```janus
if e1 then s1 else s2 fi e2
```

**else省略形:**
```janus
if e1 then s1 fi e2
```

**意味論:**
- **前進実行**: 
  - e1が真の場合: s1を実行し、その後e2も真でなければならない
  - e1が偽の場合: s2を実行し(else省略時はskip)、その後e2も偽でなければならない
- **後退実行**: 
  - e2が真の場合: s1を逆実行し、その後e1も真でなければならない
  - e2が偽の場合: s2を逆実行し(else省略時はskip)、その後e1も偽でなければならない
- **可逆性**: 入口・出口条件により双方向で決定的

**重要**: e1とe2の組み合わせにより、どちらのブランチを通ったかが一意に決まる

### ループ (from … loop … until)

**完全形:**
```janus
from e1 do s1 loop s2 until e2
```

**do省略形:**
```janus
from e1 loop s2 until e2
```

**loop省略形:**
```janus
from e1 do s1 until e2
```

**意味論（前進実行）:**
1. **エントリ条件**: `e1` を評価し、**真でなければループに入らない**（アサートではない）
2. **doブロック**: `s1` を実行（do省略時はskip）
3. **終了判定**: `e2` を評価
   - **真ならループを終了**
   - **偽なら次へ**
4. **loopブロック**: `s2` を実行（loop省略時はskip）
5. **エントリ条件の再確認（アサーション）**: `e1` を評価し、**偽であることをアサート**
   - **真ならエラー（可逆性違反）**: 初回エントリ時に `e1` が真だった場合、それ以降は常に偽でなければならない。これが真になると逆実行時のループ回数が変わってしまい可逆性が失われる
   - プログラムを停止し、変数の状態を出力
6. **ステップ2に戻る**（doブロックを再実行）

**意味論（後退実行）:**
1. **終了条件の確認**: `e2` を評価
   - **真ならループから脱出**（逆実行開始時点）
   - **偽ならループ内処理を続ける**
2. **loopブロック逆実行**: `s2` を逆実行
3. **エントリ条件の再確認**: `e1` を評価
   - **偽であることを確認**（前進実行と対称）
   - **真ならループから脱出**（初回エントリ地点に到達）
4. **doブロック逆実行**: `s1` を逆実行
5. **終了判定**: `e2` を評価し、偽であることを確認
6. **ステップ2に戻る**

**可逆性の保証:**
- **前進**: エントリ時に `e1` が真 → それ以降のループ内では `e1` は常に偽
- **後退**: 終了時に `e2` が真 → 逆実行中は `e2` が偽、`e1` の真偽でループ継続を判定
- この対称性により双方向で決定的な実行が保証される

**例:**
```janus
// x = 0, y = 0 から開始
from y = 0    // 初回のみ真
do
    y += 1
loop
    x += 1
    y += 1
until y = 5   // y = 5 で終了
// この時点で x = 4, y = 5
// ループ回数: 4回（do→loop→do→loop→do→loop→do→loop→do で終了）
// 2回目以降の loop 終了時、y != 0 なので e1 は偽（正常）
```

---

### イテレーション (iterate)

**構文:**
```janus
iterate int i = start by step to end
  body
end
```

**意味論:**
- **前進実行**:
  1. ループカウンタ`i`を`start`で初期化
  2. `step > 0`の場合: `i <= end`の間、bodyを実行して`i += step`
  3. `step < 0`の場合: `i >= end`の間、bodyを実行して`i += step`
  4. ループ終了後、カウンタを削除

- **後退実行**:
  1. ループカウンタ`i`を`end`で初期化
  2. `step > 0`の場合: `i >= start`の間、`i -= step`してbodyを逆実行
  3. `step < 0`の場合: `i <= start`の間、`i -= step`してbodyを逆実行
  4. ループ終了後、カウンタを削除

**例:**
```janus
// 配列の初期化
iterate int i = 0 by 1 to 15
  arr[i] += i * 2
end

// 逆順イテレーション
iterate int i = 10 by -1 to 0
  process(arr[i])
end
```

**制約:**
- `step`は0であってはならない
- ループカウンタ`i`はループ内でのみ有効
- body内でカウンタの値を変更してはならない

---

## 代入の可逆性

### 修正代入

```janus
x ⊕= e    where ⊕ ∈ {+, -, ^}
```

**制約**: 右辺`e`に左辺変数`x`を含めない

**演算子の逆操作:**
- `x += e` ⟷ `x -= e`
- `x -= e` ⟷ `x += e`
- `x ^= e` ⟷ `x ^= e` (XORは自己逆元)

### スワップ

```janus
x <=> y
arr[i] <=> arr[j]
x <=> arr[i]
```

**左辺値 (Lval)**:
- **変数**: `x`, `y` など識別子
- **配列要素**: `arr[expr]` （インデックスは任意の式）

**意味論:**
- 2つの左辺値の内容を交換
- 両者の型が一致する必要がある（両方とも整数）

**例:**
```janus
x <=> y           // 変数同士のスワップ
arr[0] <=> arr[9] // 配列要素同士のスワップ
x <=> arr[i]      // 変数と配列要素のスワップ
```

自己逆元: `(x <=> y)^-1 = (x <=> y)`

**実装**: スワップはXOR演算3回で実装可能:
```
x ^= y
y ^= x
x ^= y
```

---

## 局所変数 (Local Variables)

### local-delocal

一時的な変数を導入し、使用後に元の値に戻すことを保証:

```janus
local int temp = 0
  temp += x
  x += y
  y += temp
delocal int temp = x - y
```

- **local**: 変数を宣言し初期値を設定
- **delocal**: 変数が指定した値に戻っていることをアサート後、解放
- **可逆性**: delocalの式は変数の最終的な値と一致必須

### ancilla

スコープ全体で使用可能な補助変数(初期値に戻す必要あり):

```janus
ancilla int tmp = 0
// tmpは以降のすべての文で使用可能
// 終了時にtmp = 0であることが保証される必要がある
```

`ancilla`は以下の糖衣構文:
```janus
local int tmp = 0
  // ... すべての文 ...
delocal int tmp = 0
```

### constant

変更不可の定数:

```janus
constant int LIMIT = 100
// LIMITは読み取り専用
```

---

## スタック操作

### Push/Pop

```janus
push(value, stack)  // valueをスタックに移動、valueは0になる
pop(value, stack)   // スタックトップをvalueへ (valueは事前に0必須)
```

**可逆性**: `push`と`pop`は互いに逆操作

**述語:**
- `empty(s)`: スタックが空なら真
- `top(s)`: スタックトップを返す (変更しない)

**実行セマンティクス:**

```
push(x, s):
  前進: s := x :: s; x := 0
  後退: x := head(s); s := tail(s)

pop(x, s):
  前進: assert x = 0; x := head(s); s := tail(s)
  後退: s := x :: s; x := 0
```

---

## 手続き呼び出し

### Call/Uncall

```janus
call procedure_name(args...)
uncall procedure_name(args...)
```

- **call**: 手続き本体を前進実行
- **uncall**: 手続き本体を後退実行

**引数の渡し方**:
- **変数・配列要素**: 参照渡し（手続き内での変更が呼び出し元に反映される）
- **式・リテラル**: 値渡し（読み取り専用、手続き内での変更は呼び出し元に反映されない）

**例**:
```janus
call rotate_left(x, 16)        // x は参照渡し、16 は値渡し
call process(arr[i], y + 1)    // arr[i] は参照渡し、y + 1 は値渡し
```

**制約**: 同一変数の重複渡し禁止

**可逆性**:
```
call p ; uncall p ≡ skip
uncall p ; call p ≡ skip
```

---

## 形式的セマンティクス

### 環境とストア

**環境** σ: 変数名 → 値/スタック の写像

- `σ(x)`: 変数`x`の値
- `σ[x ↦ v]`: 変数`x`を値`v`に更新した新しい環境

### 文の実行

文 `s` の実行を `⟦s⟧: Env → Env` で表す

**修正代入:**
```
⟦x += e⟧(σ) = σ[x ↦ σ(x) + ⟦e⟧(σ)]
⟦x -= e⟧(σ) = σ[x ↦ σ(x) - ⟦e⟧(σ)]
⟦x ^= e⟧(σ) = σ[x ↦ σ(x) ⊕ ⟦e⟧(σ)]  (⊕はXOR)
```

**スワップ:**
```
⟦x <=> y⟧(σ) = σ[x ↦ σ(y), y ↦ σ(x)]
```

**順次実行:**
```
⟦s1 ; s2⟧(σ) = ⟦s2⟧(⟦s1⟧(σ))
```

**条件分岐:**
```
⟦if e1 then s1 else s2 fi e2⟧(σ) =
  if ⟦e1⟧(σ) ≠ 0 then
    let σ' = ⟦s1⟧(σ)
    assert ⟦e2⟧(σ') ≠ 0
    σ'
  else
    let σ' = ⟦s2⟧(σ)
    assert ⟦e2⟧(σ') = 0
    σ'

省略形:
⟦if e1 then s1 fi e2⟧(σ) = ⟦if e1 then s1 else skip fi e2⟧(σ)
```

**ループ:**
```
⟦from e1 do s1 loop s2 until e2⟧(σ) =
  assert ⟦e1⟧(σ) ≠ 0
  let σ' = ⟦s1⟧(σ)
  while ⟦e2⟧(σ') = 0 do
    σ' := ⟦s1⟧(⟦s2⟧(σ'))
  σ'

省略形:
⟦from e1 do s1 until e2⟧(σ) = ⟦from e1 do s1 loop skip until e2⟧(σ)
⟦from e1 loop s2 until e2⟧(σ) = ⟦from e1 do skip loop s2 until e2⟧(σ)
```

### 逆実行

任意の文 `s` に対して、その逆文 `s^-1` が存在:

```
⟦s^-1⟧(⟦s⟧(σ)) = σ  (すべての環境σに対して)
```

**逆実行規則:**
- `(x += e)^-1 = x -= e`
- `(x -= e)^-1 = x += e`
- `(x ^= e)^-1 = x ^= e`
- `(x <=> y)^-1 = x <=> y`
- `(s1 ; s2)^-1 = s2^-1 ; s1^-1`
- `(if e1 then s1 else s2 fi e2)^-1 = if e2 then s1^-1 else s2^-1 fi e1`
- `(from e1 do s1 loop s2 until e2)^-1 = from e2 do s1^-1 loop s2^-1 until e1`
- `(call p)^-1 = uncall p`
- `(uncall p)^-1 = call p`
- `(push(x,s))^-1 = pop(x,s)`
- `(pop(x,s))^-1 = push(x,s)`
- `(local d1 s delocal d2)^-1 = local d2 s^-1 delocal d1`
- `(skip)^-1 = skip`
- `(assert e)^-1 = assert e`

---

## 型システム

### 基本型

**標準型:**
- `int`: 任意精度整数 (JavaScriptのBigIntを使用)
- `stack`: 整数のスタック (リスト構造)
- `int[]`: 整数の配列

**実装による拡張:**
- Standard ML版: LargeWord.word (任意精度符号なし整数)
- JavaScript版: BigInt (任意精度符号付き整数)

**注**: 言語仕様文書では「32ビット符号付き整数」と記載されることがありますが、参考実装は任意精度整数を使用しています。

### 型規則

**式の型付け:**
```
x: int ⊢ x: int
⊢ c: int  (cは整数リテラル)
e1: int, e2: int ⊢ e1 binop e2: int
s: stack ⊢ top(s): int
s: stack ⊢ empty(s): int  (真偽値も整数)
arr: int[], i: int ⊢ arr[i]: int
```

**文の型検査:**
- 修正代入: `x: int, e: int ⊢ x += e`
- スワップ: `x: T, y: T ⊢ x <=> y` (同じ型T)
- スタック操作: `x: int, s: stack ⊢ push(x, s)`

---

## 実装ガイド

### インタープリタの構成要素

1. **字句解析器 (Lexer)**
   - トークンの認識
   - コメントの除去
   - 予約語の識別

2. **構文解析器 (Parser)**
   - BNFに基づくパーサー構築
   - 演算子優先順位の処理
   - AST構築

3. **評価器 (Evaluator)**
   - 環境管理 (変数の値を保持)
   - 前進実行の実装
   - 後退実行の実装 (逆実行規則に基づく)

4. **デバッガ (オプション)**
   - ステップ実行
   - ブレークポイント
   - 環境の表示

### AST構造例

```typescript
type Expr = 
  | { kind: 'Num', value: number }
  | { kind: 'Var', name: string }
  | { kind: 'BinOp', op: string, left: Expr, right: Expr }
  | { kind: 'ArrayAccess', array: string, index: Expr }
  | { kind: 'Top', stack: string }
  | { kind: 'Empty', stack: string }

type Stmt =
  | { kind: 'ModAssign', var: string, op: '+'|'-'|'^', expr: Expr }
  | { kind: 'Swap', left: string, right: string }
  | { kind: 'Seq', stmts: Stmt[] }
  | { kind: 'If', cond1: Expr, then: Stmt, else: Stmt, cond2: Expr }
  | { kind: 'From', entry: Expr, body: Stmt, loop: Stmt, exit: Expr }
  | { kind: 'Call', name: string, args: string[] }
  | { kind: 'Uncall', name: string, args: string[] }
  | { kind: 'Push', value: string, stack: string }
  | { kind: 'Pop', value: string, stack: string }
  | { kind: 'Skip' }
```

### 評価器の実装ポイント

**環境の表現:**
```typescript
type Value = number | number[] // スタックは配列として表現
type Environment = Map<string, Value>
```

**修正代入の実装:**
```typescript
function evalModAssign(env: Environment, var: string, op: string, expr: Expr) {
  const val = evalExpr(env, expr)
  const current = env.get(var) as number
  
  if (op === '+') env.set(var, current + val)
  if (op === '-') env.set(var, current - val)
  if (op === '^') env.set(var, current ^ val)
}
```

**逆実行の実装:**
```typescript
function invertStmt(stmt: Stmt): Stmt {
  switch (stmt.kind) {
    case 'ModAssign':
      // += ↔ -=, ^= は自己逆元
      const newOp = stmt.op === '+' ? '-' : (stmt.op === '-' ? '+' : '^')
      return { ...stmt, op: newOp }
    case 'Seq':
      // 逆順で各文を反転
      return { kind: 'Seq', stmts: stmt.stmts.reverse().map(invertStmt) }
    case 'If':
      // 条件式を交換、本体を反転
      return {
        kind: 'If',
        cond1: stmt.cond2,
        then: invertStmt(stmt.then),
        else: invertStmt(stmt.else),
        cond2: stmt.cond1
      }
    // 他のケースも同様...
  }
}
```

---

## プログラミング例

```janus
procedure fib(int x1, int x2, int n)
  if n=0 then
    x1 += 1
    x2 += 1
  else
    n -= 1
    call fib(x1, x2, n)
    x1 += x2
    x1 <=> x2
  fi x1=x2
```

### 配列の反転

```janus
procedure reverse(int arr[], int n)
  int i, j
  j += n - 1
  
  from i < j do
    arr[i] <=> arr[j]
    i += 1
    j -= 1
  loop skip
  until i >= j

procedure main()
  int arr[5] = {1,2,3,4,5}
  int n
  n += 5
  call reverse(arr, n)
  show arr[0], arr[1], arr[2], arr[3], arr[4]
```

### 最大公約数 (GCD)

```janus
procedure gcd(int a, int b)
  from b != 0 do
    b <=> a
    b %= a
  loop skip
  until b = 0

procedure main()
  int a, b
  a += 48
  b += 18
  call gcd(a, b)
  show a  // 6
```

### スタック操作の例

```janus
procedure main()
  int x, y
  stack s
  
  x += 10
  push(x, s)      // sに10を追加、xは0になる
  
  x += 20
  push(x, s)      // sに20を追加
  
  pop(y, s)       // yに20が入る
  show y          // 20
```

---

## デバッグ機能

### 出力文

```janus
show x, y, z        // 変数の値を出力
print "Hello"       // 文字列を出力
printf "x=%d, y=%d", x, y  // フォーマット出力
```

### エラー文

```janus
error "Invalid input"  // エラーメッセージを出力して終了
```

### アサーション

```janus
assert x > 0  // 条件が偽ならエラー
```

**注意**: これらのデバッグ文は可逆的ではないため、プログラムの論理には影響しません。出力やエラーは逆実行時には無視されます。

---

## エラーハンドリング

### エラーの種類と検出タイミング

#### 静的エラー (パース時/検証時)

1. **構文エラー**
   - 不正なトークン配列
   - 括弧の不一致
   - 予約語の誤用

2. **可逆性違反**
   ```janus
   x += x + 1        // NG: 右辺に左辺変数
   x += y; y += 1    // OK: 異なる変数
   ```

3. **型エラー**
   ```janus
   int x
   stack s
   x <=> s           // NG: 型が異なる
   push(s, x)        // NG: 引数の順序が逆
   ```

4. **スコープエラー**
   ```janus
   procedure foo()
     int x
     int x           // NG: 変数の重複宣言
   ```

#### 実行時エラー

1. **アサーション失敗**
   ```janus
   if x > 0 then
     x -= 1
   else
     skip
   fi x > 0          // x=1のとき失敗 (実行後x=0なのにx>0を期待)
   ```

2. **ゼロチェック失敗**
   ```janus
   x += 5
   pop(x, s)         // NG: xが0でない
   ```

3. **スタックアンダーフロー**
   ```janus
   stack s
   pop(x, s)         // NG: 空スタックからpop
   ```

4. **配列境界外アクセス**
   ```janus
   int arr[10]
   arr[15] += 1      // NG: インデックス範囲外
   ```

5. **整数オーバーフロー**
   ```janus
   x += 2147483647
   x += 1            // オーバーフロー
   ```

### エラーメッセージの要件

実装時には以下の情報を含めること:

- **行番号と列番号**
- **エラーの種類**
- **エラー箇所のコンテキスト**
- **期待された動作**

例:
```
Error at line 15, column 8:
  x += x + 1
       ^
Reversibility violation: Left-hand side variable 'x' appears in right-hand side expression
```

---

## テストケース例

### 正常実行

```janus
// 最大公約数 (GCD)
procedure gcd(int a, int b)
  from b != 0 do
    b <=> a
    b %= a
  loop skip
  until b = 0
```

### エラーケース

```janus
// 可逆性違反
procedure bad1(int x)
  x += x          // エラー: 右辺にxが出現

// アサーション失敗
procedure bad2(int x)
  if x > 0 then
    x += 1
  else
    skip
  fi x = 0        // エラー: 実行後x>0なのにx=0を要求

// ゼロチェック失敗
procedure bad3(int x, stack s)
  x += 1
  pop(x, s)       // エラー: xが0でない
```

---

## 学習リソース

- [Janus GitHub (Haskell実装)](https://github.com/kirkedal/Jana-JanusInterp)
- [Reversible Computing Community](https://www.reversible-computation.org/)
- オリジナル論文: Yokoyama, T. (2010)
