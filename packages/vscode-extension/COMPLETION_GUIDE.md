# コード補完機能ガイド

Janus VS Code拡張機能のコード補完（IntelliSense）機能の詳細説明

---

## 📋 実装済み機能

### 1. **プロシージャ補完**
- **トリガー**: `call ` または `uncall ` の直後、または通常の入力
- **表示内容**:
  - プロシージャ名
  - パラメータリスト（型と名前）
  - ドキュメント（Markdownフォーマット）
- **例**:
  ```janus
  call sim█
       ^^^
       ├─ simple_add(int a, int b)
       └─ simple_multiply(int x, int n)
  ```

### 2. **変数補完**
- **対象変数**:
  - ✅ **パラメータ変数**: プロシージャの引数
  - ✅ **ローカル変数**: `local`文で宣言された変数
  - ✅ **ループ変数**: `iterate`文のループカウンタ
- **表示内容**:
  - 変数名
  - 型情報（`int`, `stack`, `int[10]`など）
  - スコープ情報（`parameter`, `local`, `loop`）
- **例**:
  ```janus
  procedure example(int count, int total)
      int result
      result += cou█
                ^^^
                └─ count (int - parameter)
  ```

### 3. **キーワード補完**
- **対象キーワード**:
  ```
  procedure, int, stack, if, then, else, fi,
  from, do, loop, until, call, uncall,
  local, delocal, skip, show, iterate, by, to, end,
  nil, push, pop, size
  ```
- **表示**: キーワード名と "Janus keyword" のラベル

---

## 🎯 補完の優先順位

補完アイテムは文脈に応じて優先順位が変わります:

### **通常のコンテキスト**
| 順位 | 種類 | sortText |
|------|------|----------|
| 1位 | 変数 | `1_変数名` |
| 2位 | キーワード | `2_キーワード` |
| 3位 | プロシージャ | `3_プロシージャ名` |

**例**: `res` と入力すると:
1. `result` (変数)
2. `procedure` (キーワード)
3. `reset_values` (プロシージャ)

### **`call`/`uncall` の直後**
| 順位 | 種類 | sortText |
|------|------|----------|
| 1位 | プロシージャ | `0_プロシージャ名` |
| 2位 | 変数 | `4_変数名` |
| 3位 | キーワード | `5_キーワード` |

**例**: `call a` と入力すると:
1. `add`, `accumulate` (プロシージャ)
2. `amount` (変数 - 通常は使わない)
3. `and` (キーワード - 無意味)

---

## 🔧 実装の詳細

### **変数抽出のロジック**

1. **プロシージャのパラメータ**:
   ```typescript
   for (const param of procedure.params) {
       variables.push({
           name: param.name,
           type: param.type,
           scope: 'parameter'
       });
   }
   ```

2. **ローカル変数**:
   ```typescript
   for (const localVar of procedure.localVars) {
       variables.push({
           name: localVar.name,
           type: this.varDeclToType(localVar),
           scope: 'local'
       });
   }
   ```

3. **iterate文のループ変数**:
   ```typescript
   if (stmt.kind === 'iterate') {
       variables.push({
           name: stmt.varName,
           type: { kind: 'int' },
           scope: 'loop'
       });
   }
   ```

4. **local文内の変数（再帰的探索）**:
   ```typescript
   if (stmt.kind === 'local') {
       for (const decl of stmt.decls) {
           variables.push({ name: decl.name, ... });
       }
       this.extractVariablesFromStatements(stmt.body, variables);
   }
   ```

### **トリガー文字**

補完が自動的にトリガーされる文字:
- ` ` (スペース) - `call ` の後にプロシージャを表示
- `(` (開き括弧) - 関数呼び出し時
- `.` (ドット) - 将来的な拡張用

登録コード:
```typescript
context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
        janusSelector,
        new JanusCompletionProvider(),
        ' ', '(', '.'  // トリガー文字
    )
);
```

---

## 📊 補完アイテムの例

### **変数の補完アイテム**
```typescript
const item = new vscode.CompletionItem(
    'counter',  // 変数名
    vscode.CompletionItemKind.Variable
);
item.detail = 'int (loop)';  // 型とスコープ
item.documentation = new vscode.MarkdownString(
    '変数 `counter`: int'
);
item.sortText = '1_counter';  // 優先度
```

**VS Code上での表示**:
```
counter
int (loop)
───────────────
変数 counter: int
```

### **プロシージャの補完アイテム**
```typescript
const item = new vscode.CompletionItem(
    'simple_add',
    vscode.CompletionItemKind.Function
);
item.detail = 'procedure(int a, int b)';
item.documentation = new vscode.MarkdownString(
    '```janus\nprocedure simple_add(int a, int b)\n```'
);
item.sortText = '0_simple_add';  // call直後は最優先
```

**VS Code上での表示**:
```
simple_add
procedure(int a, int b)
───────────────────────
procedure simple_add(int a, int b)
```

---

## 🐛 デバッグログ

開発時、デバッグコンソール（`Ctrl+Shift+I`）に以下のログが出力されます:

```
[Completion] Line text: call simple_
[Completion] Text before cursor: call simple_
[Completion] Position: 10 14
[Completion] Is after call/uncall: true
[Completion] Call keyword: call
[Completion] Partial word: simple_
[Completion] Program parsed: OK
[Completion] Main procedure variables: 3
[Completion] Adding variable: a int parameter
[Completion] Adding variable: b int parameter
[Completion] Adding variable: result int local
[Completion] Variables added: 3
[Completion] Procedures count: 5
[Completion] Adding procedure: simple_add
[Completion] Adding procedure: simple_multiply
[Completion] Total completions: 28
```

---

## 📝 使用例

### **例1: 変数名の補完**
```janus
procedure calculate(int x, int y)
    int result
    result += █
              ^
              ├─ x (int - parameter)
              ├─ y (int - parameter)
              └─ result (int - local)
```

### **例2: プロシージャ呼び出し**
```janus
procedure main()
    call █
         ^
         ├─ simple_add
         ├─ simple_multiply
         └─ conditional_op
```

### **例3: iterate文のループ変数**
```janus
procedure loop_example()
    int total
    iterate i by 1 to 10
        total += █
                 ^
                 ├─ i (int - loop)      ← iterate変数
                 └─ total (int - local)
    end
```

### **例4: local文内の変数**
```janus
procedure with_local()
    local int temp = 0
        temp += █
                ^
                └─ temp (int - local)  ← local変数
    delocal int temp = temp
```

---

## 🔮 今後の改善案

### **1. スコープの正確な判定**
現在の実装では全プロシージャの変数を表示していますが、将来的には:
- カーソル位置に基づいて現在のプロシージャを特定
- そのプロシージャ内の変数のみを表示
- ネストしたlocal文のスコープを考慮

### **2. 型ベースのフィルタリング**
```janus
push 10 stack█
            ^
            └─ stackのみ表示（int変数は除外）
```

### **3. スニペット補完**
```janus
if█
^^
└─ if [condition]
   then
       [statements]
   else
       [statements]
   fi [condition]
```

### **4. コンテキストアウェア補完**
```janus
// 式のコンテキスト
x += █        ← 変数、定数を優先

// 文のコンテキスト
call█         ← プロシージャのみ表示
```

---

## 🛠 トラブルシューティング

### **Q: 変数が表示されない**
1. ファイルが正しくパースされているか確認
2. デバッグコンソールで `[Completion] Variables added` を確認
3. 変数が宣言されているプロシージャを確認

### **Q: 優先順位がおかしい**
- `sortText` の値を確認（数字が小さいほど優先度が高い）
- `call`/`uncall` の直後かどうかを確認

### **Q: トリガーされない**
- トリガー文字（` `, `(`, `.`）が登録されているか確認
- `extension.ts` の `registerCompletionItemProvider` を確認

---

## 📚 参考情報

- **VS Code API**: [CompletionItemProvider](https://code.visualstudio.com/api/references/vscode-api#CompletionItemProvider)
- **実装ファイル**: `src/features/language/completionProvider.ts`
- **型定義**: `@janus-ts/core/ast.ts`
