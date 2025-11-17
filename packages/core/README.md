# @janus-ts/core

Janus可逆プログラミング言語のインタープリタ本体

## 概要

このパッケージはJanus言語のパーサー、評価器、デバッグ評価器を提供します。

## 機能

- **パーサー**: Janusコードを抽象構文木(AST)に変換
- **評価器**: 順方向・逆方向の実行をサポート
- **デバッグ評価器**: ステップ実行、ブレークポイント、状態インスペクション

## インストール

```bash
npm install @janus-ts/core
```

## 使用方法

### コマンドライン

```bash
node dist/index.js <program.ja>
```

### プログラムから使用

```typescript
import { Parser, Evaluator } from '@janus-ts/core';
import { readFileSync } from 'fs';

// プログラムを読み込み
const source = readFileSync('program.ja', 'utf-8');

// パース
const parser = new Parser(source);
const program = parser.parseProgram();

// 実行
const evaluator = new Evaluator(program);
evaluator.execute('main');
```

### デバッグ実行

```typescript
import { DebugEvaluator } from '@janus-ts/core';

const debugEval = new DebugEvaluator(program);

// ブレークポイント設定
debugEval.setBreakpoint(10, 'forward');

// ステップ実行
const state = debugEval.debugStepForward();
console.log('Current line:', state.line);
console.log('Variables:', state.variables);
```

## ビルド

```bash
npm run build
```

## テスト

```bash
npm run test:fibonacci
npm run test:all-timeout
```
