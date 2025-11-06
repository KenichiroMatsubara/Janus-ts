# Janusデバッガー機能テストガイド

## テストファイル: `debug_features_test.ja`

このファイルはJanusデバッガーの全機能をテストするために設計されています。

## テスト項目

### 1. スマートステップイン機能
- **目的**: ブレークポイントが設置されているプロシージャにのみステップインする
- **テスト手順**:
  1. **すべての推奨ブレークポイント**を設置(12, 18, 28, 38, 52行目)
  2. デバッグを開始し、ステップ実行を行う
  3. **期待される動作**: 各プロシージャ内部にステップインし、ブレークポイントで停止

**デバッグコンソールで確認できるログ**:
```
[DEBUG] Breakpoint set at line 12 (direction: both)
[DEBUG] Breakpoint set at line 18 (direction: both)
[DEBUG] Breakpoint set at line 28 (direction: both)
[DEBUG] Breakpoint set at line 38 (direction: both)
[DEBUG] Breakpoint set at line 52 (direction: both)
[DEBUG] Checking breakpoints in procedure 'simple_add', current breakpoints: [12, 18, 28, 38, 52]
[DEBUG] Found breakpoint at line 12 in procedure 'simple_add'
[DEBUG] Stepping into procedure 'simple_add' (has breakpoints)
```

**注意**: ブレークポイントを設置しないプロシージャは自動的にスキップされます。

### 2. if文のテスト
- **目的**: if文のentry test / exit testが正しく評価されることを確認
- **テスト手順**:
  1. `conditional_op`プロシージャの**28行目**にブレークポイントを設置
  2. `call conditional_op(result)`を実行
  3. **期待される動作**: 
     - entry testが評価され、thenブランチに入る
     - 28行目で停止
     - 終了時にexit testが評価され、正しく通過

**デバッグコンソールで確認できるログ**:
```
[DEBUG] Checking breakpoints in procedure 'conditional_op', current breakpoints: [12, 18, 28, 38, 52]
[DEBUG] Found breakpoint at line 28 in procedure 'conditional_op'
[DEBUG] Stepping into procedure 'conditional_op' (has breakpoints)
[DEBUG] if statement: entry test = true, taking then branch
[DEBUG] if statement: exit test = true, expected true, passed: true
```

### 3. local文のテスト
- **目的**: local文でスコープが正しく作成され、exit時の検証が行われることを確認
- **テスト手順**:
  1. `with_local`プロシージャの**38行目**にブレークポイントを設置
  2. `call with_local(result)`を実行
  3. **期待される動作**:
     - local変数`temp`が初期化される
     - 38行目で停止
     - 終了時にtempの値が検証される(15であることを確認)

**デバッグコンソールで確認できるログ**:
```
[DEBUG] Checking breakpoints in procedure 'with_local', current breakpoints: [12, 18, 28, 38, 52]
[DEBUG] Found breakpoint at line 38 in procedure 'with_local'
[DEBUG] Stepping into procedure 'with_local' (has breakpoints)
[DEBUG] local statement: entering scope with 1 variables
[DEBUG] local statement: exiting scope, validating 1 variables
```

### 4. from文のテスト (simple_multiply)
- **目的**: from文のdo/loopフェーズとexit testが正しく動作することを確認
- **テスト手順**:
  1. `simple_multiply`プロシージャの**18行目**にブレークポイントを設置
  2. `call simple_multiply(result, 3)`を実行
  3. **期待される動作**:
     - entry testが評価される
     - from文のdoブロックが実行される
     - loopブロックが繰り返し実行される
     - 18行目で複数回停止(ループの各反復で)
     - exit test (n = 0)が真になるまでループ

**デバッグコンソールで確認できるログ**:
```
[DEBUG] Checking breakpoints in procedure 'simple_multiply', current breakpoints: [12, 18, 28, 38, 52]
[DEBUG] Found breakpoint at line 18 in procedure 'simple_multiply'
[DEBUG] Stepping into procedure 'simple_multiply' (has breakpoints)
[DEBUG] from statement: entry test = true
[DEBUG] from statement: exit test = false, continuing loop
[DEBUG] from statement: exit test = false, continuing loop
[DEBUG] from statement: exit test = true, exiting loop
```

### 5. ネストした構造のテスト (nested_ops)
- **目的**: if + local + from の複雑なネスト構造が正しく動作することを確認
- **テスト手順**:
  1. `nested_ops`プロシージャの**52行目**にブレークポイントを設置
  2. `call nested_ops(result)`を実行
  3. **期待される動作**:
     - ifのthenブランチに入る
     - local文でyが作成される
     - from文が実行される
     - 52行目で複数回停止

**デバッグコンソールで確認できるログ**:
```
[DEBUG] Checking breakpoints in procedure 'nested_ops', current breakpoints: [12, 18, 28, 38, 52]
[DEBUG] Found breakpoint at line 52 in procedure 'nested_ops'
[DEBUG] Stepping into procedure 'nested_ops' (has breakpoints)
[DEBUG] if statement: entry test = true, taking then branch
[DEBUG] local statement: entering scope with 1 variables
[DEBUG] from statement: entry test = true
[DEBUG] from statement: exit test = false, continuing loop
...
[DEBUG] from statement: exit test = true, exiting loop
[DEBUG] local statement: exiting scope, validating 1 variables
[DEBUG] if statement: exit test = true, expected true, passed: true
```

## ブレークポイント推奨設定

テストを行う場合、以下の行にブレークポイントを設置してください(★マークの行):

- **12行目**: `simple_add`内の`a += b`
- **18行目**: `simple_multiply`内の`x += x` (fromループ内)
- **28行目**: `conditional_op`内のthenブランチの`value += 10`
- **38行目**: `with_local`内の`temp += 5`
- **52行目**: `nested_ops`内のfromループの`x += 1`

**重要**: すべての行にブレークポイントを設置すると、スマートステップイン機能が正しく動作します。
ブレークポイントがない場合、そのプロシージャはスキップされます。

**注意**: デバッグを開始する前に、すべてのブレークポイントを設置してください。
複数のファイルのブレークポイントは保持されます。

## 実行結果

プログラムが正常に完了すると、以下の値が表示されます:
```
a = 8
b = 5
result = 41
```

計算の流れ:
- a = 3 + 5 = 8 (simple_add)
- result = 2 * 2^3 = 16 (simple_multiply: 3回ループで倍化)
- result = 16 + 10 = 26 (conditional_op: value > 5なのでthenブランチ)
- result = 26 + 15 = 41 (with_local: temp=15をresultに加算)
- result = 41 (nested_ops: result > 0なのでresult回ループしてresult増加)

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
