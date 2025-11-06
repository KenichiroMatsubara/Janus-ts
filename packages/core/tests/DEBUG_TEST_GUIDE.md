# Janusデバッガー機能テストガイド

## テストファイル: `debug_features_test.ja`

このファイルはJanusデバッガーの全機能をテストするために設計されています。

## テスト項目

### 1. スマートステップイン機能
- **目的**: ブレークポイントが設置されているプロシージャにのみステップインする
- **テスト手順**:
  1. `simple_add`プロシージャの11行目にブレークポイントを設置
  2. `simple_multiply`プロシージャにはブレークポイントを設置しない
  3. デバッグを開始し、mainの69行目まで実行
  4. `call simple_add(a, b)`でステップオーバー(F10)を実行
  5. **期待される動作**: `simple_add`内部にステップインし、11行目で停止
  6. mainの72行目まで実行
  7. `call simple_multiply(result, 3)`でステップオーバー(F10)を実行
  8. **期待される動作**: `simple_multiply`内部にステップインせず、呼び出しが完了

**デバッグコンソールで確認できるログ**:
```
[DEBUG] Stepping into procedure 'simple_add' (has breakpoints)
[DEBUG] Skipping procedure 'simple_multiply' (no breakpoints)
```

### 2. if文のテスト
- **目的**: if文のentry test / exit testが正しく評価されることを確認
- **テスト手順**:
  1. `conditional_op`プロシージャの27行目にブレークポイントを設置
  2. mainの77行目で`call conditional_op(result)`を実行
  3. **期待される動作**: 
     - entry testが評価され、thenブランチに入る
     - 27行目で停止
     - 終了時にexit testが評価され、正しく通過

**デバッグコンソールで確認できるログ**:
```
[DEBUG] Stepping into procedure 'conditional_op' (has breakpoints)
[DEBUG] if statement: entry test = true, taking then branch
[DEBUG] if statement: exit test = true, expected true, passed: true
```

### 3. local文のテスト
- **目的**: local文でスコープが正しく作成され、exit時の検証が行われることを確認
- **テスト手順**:
  1. `with_local`プロシージャの39行目にブレークポイントを設置
  2. mainの81行目で`call with_local(result)`を実行
  3. **期待される動作**:
     - local変数`temp`が初期化される
     - 39行目で停止
     - 終了時にtempの値が検証される(15であることを確認)

**デバッグコンソールで確認できるログ**:
```
[DEBUG] Stepping into procedure 'with_local' (has breakpoints)
[DEBUG] local statement: entering scope with 1 variables
[DEBUG] local statement: exiting scope, validating 1 variables
```

### 4. from文のテスト
- **目的**: from文のdo/loopフェーズとexit testが正しく動作することを確認
- **テスト手順**:
  1. `nested_ops`プロシージャの53行目にブレークポイントを設置
  2. mainの85行目で`call nested_ops(result)`を実行
  3. **期待される動作**:
     - entry testが評価される
     - ifのthenブランチに入る
     - local文でyが作成される
     - from文のdoブロックが実行される
     - loopブロックが繰り返し実行される
     - 53行目で複数回停止(ループの各反復で)
     - exit test (y = 0)が真になるまでループ

**デバッグコンソールで確認できるログ**:
```
[DEBUG] Stepping into procedure 'nested_ops' (has breakpoints)
[DEBUG] if statement: entry test = true, taking then branch
[DEBUG] local statement: entering scope with 1 variables
[DEBUG] from statement: entry test = true
[DEBUG] from statement: exit test = false, continuing loop
[DEBUG] from statement: exit test = false, continuing loop
...
[DEBUG] from statement: exit test = true, exiting loop
[DEBUG] local statement: exiting scope, validating 1 variables
[DEBUG] if statement: exit test = true, expected true, passed: true
```

## ブレークポイント推奨設定

最小限のテストを行う場合、以下の行にブレークポイントを設置してください:

- 11行目: `simple_add`内の`a += b`
- 27行目: `conditional_op`内のthenブランチの`value += 10`
- 39行目: `with_local`内の`result += temp`
- 53行目: `nested_ops`内のfromループの`y -= 1`

## 実行結果

プログラムが正常に完了すると、以下の値が表示されます:
```
a = 8
b = 5
result = 31
```

## デバッグコンソールのログ構成

すべてのログは`[DEBUG]`プレフィックスで始まり、以下の情報を提供します:

1. **プロシージャ呼び出し**: 
   - `Stepping into procedure 'name' (has breakpoints)` - ステップイン
   - `Skipping procedure 'name' (no breakpoints)` - スキップ
   - `Exiting procedure 'name'` - 終了

2. **if文**:
   - `if statement: entry test = true/false, taking then/else branch`
   - `if statement: exit test = true/false, expected true/false, passed: true/false`

3. **local文**:
   - `local statement: entering scope with N variables`
   - `local statement: exiting scope, validating N variables`

4. **from文**:
   - `from statement: entry test = true/false`
   - `from statement: exit test = true/false, exiting/continuing loop`

これらのログにより、デバッガーの動作を詳細に追跡できます。
