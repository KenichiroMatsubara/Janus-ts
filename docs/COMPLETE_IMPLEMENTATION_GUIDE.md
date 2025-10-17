# Janus-ts 完全実装ガイド

このドキュメントは、ドキュメント仕様に基づいた完全なJanusインタープリタの実装ガイドです。

## 現在の状態

### ✅ 実装済み
1. **AST定義の拡張** (`src/ast.ts`)
   - 配列型、スタック型
   - swap, call/uncall, push/pop文
   - 単項演算子、スタック述語
   - 左辺値(Lval)の定義

### 🚧 未実装/部分実装
2. **パーサー** (`src/parser.ts`)
   - 基本構造は存在するが、完全な実装が必要
   
3. **評価器** (`src/evaluator.ts`)
   - 順方向実行のみ実装
   - **逆方向実行が未実装** (最重要)

## 実装が必要な核心機能

### 1. パーサーの完全実装

必要な機能:
- ✅ 複数行コメント (`/* */`)
- ✅ すべての演算子 (ビット演算、論理演算、べき乗)
- ✅ 配列宣言と初期化 `int arr[10] = {1,2,3}`
- ✅ スタック宣言 `stack s`
- ✅ swap文 `x <=> y`
- ✅ call/uncall文
- ✅ push/pop文
- ⚠️ local/delocal文 (複雑、後回し可)

### 2. 評価器の逆方向実行 ★最重要★

#### 代入文の逆実行

**順方向:**
```
x += e  →  x = x + e
x -= e  →  x = x - e  
x ^= e  →  x = x ^ e
```

**逆方向:**
```
x += e  →  x = x - e  (逆は減算)
x -= e  →  x = x + e  (逆は加算)
x ^= e  →  x = x ^ e  (XORは自己逆元)
```

実装例:
```typescript
private evalAssign(lval: Lval, op: ModOp, expr: Expr): void {
    const exprValue = this.evalExpr(expr);
    const currentValue = this.getLvalValue(lval);

    let newValue: number;
    if (this.direction === 'forward') {
        switch (op) {
            case '+=': newValue = currentValue + exprValue; break;
            case '-=': newValue = currentValue - exprValue; break;
            case '^=': newValue = currentValue ^ exprValue; break;
        }
    } else { // backward
        switch (op) {
            case '+=': newValue = currentValue - exprValue; break;  // 逆!
            case '-=': newValue = currentValue + exprValue; break;  // 逆!
            case '^=': newValue = currentValue ^ exprValue; break;  // 同じ
        }
    }

    this.setLvalValue(lval, newValue);
}
```

#### if文の逆実行

**Janusのif文の意味論:**
```
if E1 then S1 else S2 fi E2
```

- **順方向:** E1が真なら S1, 偽なら S2 を実行
- **逆方向:** E2が真なら S1, 偽なら S2 を**逆実行**

実装例:
```typescript
private evalIf(stmt: Stmt & { kind: 'if' }): void {
    if (this.direction === 'forward') {
        const condition = this.evalExpr(stmt.entryTest);
        if (condition !== 0) {
            this.evalBlock(stmt.thenBlock);
            // アサーション: 出口条件が真であるべき
            const exitCond = this.evalExpr(stmt.exitTest);
            if (exitCond === 0) {
                throw new Error('if文の出口条件違反: thenブランチ後、E2が偽');
            }
        } else {
            this.evalBlock(stmt.elseBlock);
            // アサーション: 出口条件が偽であるべき
            const exitCond = this.evalExpr(stmt.exitTest);
            if (exitCond !== 0) {
                throw new Error('if文の出口条件違反: elseブランチ後、E2が真');
            }
        }
    } else { // backward
        const condition = this.evalExpr(stmt.exitTest);
        if (condition !== 0) {
            this.evalBlockBackward(stmt.thenBlock);
            const entryCond = this.evalExpr(stmt.entryTest);
            if (entryCond === 0) {
                throw new Error('if文の入口条件違反');
            }
        } else {
            this.evalBlockBackward(stmt.elseBlock);
            const entryCond = this.evalExpr(stmt.entryTest);
            if (entryCond !== 0) {
                throw new Error('if文の入口条件違反');
            }
        }
    }
}

private evalBlockBackward(stmts: Stmt[]): void {
    // 逆順で逆実行
    for (let i = stmts.length - 1; i >= 0; i--) {
        this.evalStmt(stmts[i]);
    }
}
```

#### from文の逆実行

**Janusのfrom文:**
```
from E1 do S1 loop S2 until E2
```

- **順方向:**
  1. E1をアサート(真でなければエラー)
  2. S1を実行
  3. E2が真なら終了
  4. E2が偽なら S2を実行して2に戻る

- **逆方向:**
  1. E2をアサート(真でなければエラー)
  2. S1を逆実行
  3. E1が真なら終了
  4. E1が偽なら S2を逆実行して2に戻る

実装例:
```typescript
private evalFrom(stmt: Stmt & { kind: 'from' }): void {
    if (this.direction === 'forward') {
        // エントリ条件のアサーション
        const entryCond = this.evalExpr(stmt.entryTest);
        if (entryCond === 0) {
            throw new Error('from文のエントリ条件が偽');
        }

        // doブロックを実行
        this.evalBlock(stmt.doBlock);

        // ループ
        while (true) {
            const exitCond = this.evalExpr(stmt.exitTest);
            if (exitCond !== 0) break;  // 終了条件が真なら終了

            this.evalBlock(stmt.loopBlock);
            this.evalBlock(stmt.doBlock);
        }
    } else { // backward
        // 出口条件のアサーション
        const exitCond = this.evalExpr(stmt.exitTest);
        if (exitCond === 0) {
            throw new Error('from文の出口条件が偽');
        }

        // doブロックを逆実行
        this.evalBlockBackward(stmt.doBlock);

        // ループ(逆順)
        while (true) {
            const entryCond = this.evalExpr(stmt.entryTest);
            if (entryCond !== 0) break;  // 入口条件が真なら終了

            this.evalBlockBackward(stmt.loopBlock);
            this.evalBlockBackward(stmt.doBlock);
        }
    }
}
```

### 3. スワップ文

```typescript
private evalSwap(lval1: Lval, lval2: Lval): void {
    const val1 = this.getLvalValue(lval1);
    const val2 = this.getLvalValue(lval2);
    this.setLvalValue(lval1, val2);
    this.setLvalValue(lval2, val1);
    // スワップは自己逆元なので、順方向も逆方向も同じ操作
}
```

### 4. スタックと配列のサポート

#### 値の型定義

```typescript
type Value = 
    | { kind: 'int', value: number }
    | { kind: 'array', values: number[] }
    | { kind: 'stack', items: number[] };  // スタックは配列として実装

type Store = Map<string, Value>;
```

#### 配列操作

```typescript
private getLvalValue(lval: Lval): number {
    if (lval.kind === 'var') {
        const val = this.store.get(lval.name);
        if (val?.kind === 'int') return val.value;
        throw new Error(`変数 ${lval.name} は整数ではありません`);
    } else {  // array
        const val = this.store.get(lval.name);
        if (val?.kind !== 'array') {
            throw new Error(`${lval.name} は配列ではありません`);
        }
        const index = this.evalExpr(lval.index);
        if (index < 0 || index >= val.values.length) {
            throw new Error(`配列インデックスが範囲外: ${index}`);
        }
        return val.values[index];
    }
}
```

#### スタック操作

```typescript
private evalPush(value: Lval, stackName: string): void {
    const val = this.getLvalValue(value);
    const stack = this.store.get(stackName);
    if (stack?.kind !== 'stack') {
        throw new Error(`${stackName} はスタックではありません`);
    }
    
    if (this.direction === 'forward') {
        stack.items.push(val);  // push
    } else {
        stack.items.pop();  // 逆方向ではpop
    }
}

private evalPop(value: Lval, stackName: string): void {
    const stack = this.store.get(stackName);
    if (stack?.kind !== 'stack') {
        throw new Error(`${stackName} はスタックではありません`);
    }
    
    if (this.direction === 'forward') {
        if (stack.items.length === 0) {
            throw new Error('スタックが空です');
        }
        const val = stack.items.pop()!;
        this.setLvalValue(value, val);
    } else {  // backward
        const val = this.getLvalValue(value);
        stack.items.push(val);  // 逆方向ではpush
    }
}
```

### 5. 手続き呼び出し

```typescript
private evalCall(name: string, args: Lval[]): void {
    const proc = this.findProcedure(name);
    if (!proc) {
        throw new Error(`手続き ${name} が見つかりません`);
    }

    // パラメータ値を取得
    const argValues = args.map(arg => this.getLvalValue(arg));

    // 新しいスコープを作成
    const savedStore = new Map(this.store);
    
    // パラメータを設定
    proc.params.forEach((param, i) => {
        this.store.set(param.name, { kind: 'int', value: argValues[i] });
    });

    // ローカル変数を初期化
    proc.localVars.forEach(decl => {
        if (decl.kind === 'int') {
            this.store.set(decl.name, { kind: 'int', value: 0 });
        } else if (decl.kind === 'stack') {
            this.store.set(decl.name, { kind: 'stack', items: [] });
        }
    });

    // 本体を実行
    this.evalBlock(proc.body);

    // パラメータの値を戻す
    proc.params.forEach((param, i) => {
        const val = this.store.get(param.name);
        if (val?.kind === 'int') {
            this.setLvalValue(args[i], val.value);
        }
    });

    // スコープを復元
    this.store = savedStore;
}

private evalUncall(name: string, args: Lval[]): void {
    // 逆実行
    const savedDirection = this.direction;
    this.direction = this.direction === 'forward' ? 'backward' : 'forward';
    this.evalCall(name, args);
    this.direction = savedDirection;
}
```

## 実装の優先順位

1. **最優先:** 逆方向実行(if文、from文、代入文)
2. **高:** スワップ、配列アクセス
3. **中:** スタック操作(push/pop)
4. **低:** 手続き呼び出し(call/uncall)
5. **後回し:** local/delocal文

## テスト戦略

実装の各段階で以下のテストを実行:

1. **swap.ja** - 基本的なスワップ
2. **simple_add.ja** - 単純な加算
3. **fibonacci.ja** - 手続き呼び出しとif文
4. **逆方向実行テスト** - 各プログラムを逆実行

## 参考資料

- `docs/LANGUAGE_SPEC.md` - 言語仕様
- `docs/IMPLEMENTATION_GUIDE.md` - 実装ガイド
- `docs/HASKELL_REFERENCE.md` - Haskell実装の参考
- `rule.md` - 可逆計算の原理

## 次のステップ

1. parser.tsを破損から修復
2. evaluator.tsに逆方向実行を実装
3. 値システムを拡張(int/array/stack)
4. テストを実行して検証
