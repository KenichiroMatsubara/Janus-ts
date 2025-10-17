# Janus-ts — Project Overview

TypeScriptで実装されたJanus可逆プログラミング言語のインタプリタとデバッガーです。

## 特徴

- 可逆プログラミング: 前進・後退の両方向で決定的に実行可能
- インタラクティブなデバッガー（ステップ実行、後退）
- TypeScript 実装（型安全）

## クイック例

```janus
procedure main()
  int x, y
  x += 5
  y += 3
  x += y
```

このプログラムを逆実行すると、変更を打ち消す操作が適用されます。

## プロジェクト構成

```
Janus-ts/
├── src/           # ソースコード (ast, parser, evaluator, debugger, index)
├── tests/         # サンプルプログラム（successes, fails）
└── docs/          # ドキュメント（言語仕様、実装ガイド等）
```

## デバッガーの使い方

- `step` / `s`: 1ステップ前進
- `back` / `b`: 1ステップ後退
- `continue` / `c`: 継続実行
- `print <var>` / `p <var>`: 変数表示
- `quit` / `q`: 終了

## 参考

- Haskell実装: https://github.com/kirkedal/Jana-JanusInterp
- 言語仕様、実装ガイドは `docs/` を参照
