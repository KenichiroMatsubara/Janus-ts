# Janus-ts

TypeScriptで実装された**Janus可逆プログラミング言語**のインタープリタとデバッガーです。

## 🎯 特徴

- ✅ **可逆プログラミング**: すべての計算が可逆的
- ✅ **双方向実行**: 前進・後退どちらの方向にも実行可能
- ✅ **デバッグサポート**: ステップ実行、逆実行、ブレークポイント
- ✅ **VSCode拡張機能**: 可逆デバッガーUI
- ✅ **TypeScript実装**: 型安全な実装
- ✅ **モノレポ構成**: コアと拡張機能を分離

Haskell版の[Jana-JanusInterp](https://github.com/kirkedal/Jana-JanusInterp)をベースにしています。

## � パッケージ構成

このプロジェクトはモノレポ構造を採用しています：

- **[@janus-ts/core](packages/core/)**: インタープリタ本体
- **[@janus-ts/vscode-extension](packages/vscode-extension/)**: VSCode拡張機能

## 🚀 クイックスタート

### セットアップ

```bash
# 依存関係のインストール
npm install

# 全体をビルド
npm run build

# コアのみビルド
npm run build:core
```

### プログラムの実行

```bash
# packages/core のディレクトリに移動
cd packages/core

# サンプルプログラムを実行
node dist/index.js tests/successes/fibonacci.ja
node dist/index.js tests/successes/TEAX.ja
```

### VSCodeデバッガーの使用

1. VSCodeで`packages/vscode-extension`を開く
2. F5キーでExtension Development Hostを起動
3. Janusファイル(`.ja`)を開く
4. F5キーでデバッグ開始

## 📖 ドキュメント

詳細なドキュメントは`docs/`ディレクトリにあります：

- **[LANGUAGE_SPEC.md](docs/LANGUAGE_SPEC.md)**: Janus言語仕様
- **[IMPLEMENTATION.md](docs/IMPLEMENTATION.md)**: 実装の詳細
- **[DEBUGGER_DESIGN.md](docs/DEBUGGER_DESIGN.md)**: デバッガー設計
- **[MONOREPO_STRUCTURE.md](docs/MONOREPO_STRUCTURE.md)**: モノレポ構造
- **[HASKELL_REFERENCE.md](docs/HASKELL_REFERENCE.md)**: Haskell実装リファレンス
- **[SPEC_DEVIATIONS.md](docs/SPEC_DEVIATIONS.md)**: 仕様からの逸脱

## 💡 Janus言語の例

### 基本的な可逆計算

```janus
procedure main()
  int x, y
  x += 5    // x = 5
  y += 3    // y = 3
  x += y    // x = 8
```

**逆実行**すると：

```
x -= y    // x = 5
y -= 3    // y = 0
x -= 5    // x = 0
```

### フィボナッチ数列

```janus
procedure fib(int n, int x, int y)
  if n = 0 then
    x += 1
  else
    n -= 1
    call fib(n, x, y)
    x += y
    x <=> y
  fi n = 0
```

### 主要構文

| 構文 | 説明 |
|------|------|
| `x += e` | 修正代入 (加算) |
| `x -= e` | 修正代入 (減算) |
| `x ^= e` | 修正代入 (XOR) |
| `x <=> y` | スワップ |
| `if e1 then ... else ... fi e2` | 可逆条件分岐 |
| `from e1 do ... loop ... until e2` | 可逆ループ |
| `call proc(...)` | 手続き呼び出し |
| `uncall proc(...)` | 逆手続き呼び出し |
| `push(s, e)` | スタックプッシュ |
| `pop(s, x)` | スタックポップ |

## 🎮 CLIデバッガーの使い方

```bash
cd packages/core
node dist/debugger.js tests/debug_test.ja
```

**コマンド**:
- `step` / `s`: 1ステップ前進
- `back` / `b`: 1ステップ後退
- `continue` / `c`: 継続実行
- `break <line>`: ブレークポイント設定
- `print <var>` / `p <var>`: 変数表示
- `stack`: スタック表示
- `quit` / `q`: 終了

## 🔧 開発

### テスト実行

```bash
# 全体のテスト
npm test

# 個別テスト
npm run test:core
```

### ビルド（Watch モード）

```bash
npm run watch
```

### クリーンビルド

```bash
npm run clean
npm run build
```

## 📜 ライセンス

MIT

## 🙏 謝辞

このプロジェクトは[Jana-JanusInterp](https://github.com/kirkedal/Jana-JanusInterp)のHaskell実装を参考にしています。

npm run debug tests/successes/fibonacci.ja
```

### デバッガーコマンド

| コマンド | 短縮 | 説明 |
|----------|------|------|
| `step` | `s` | 1ステップ前進 |
| `back` | `b` | 1ステップ後退 |
| `continue` | `c` | 継続実行 |
| `print <var>` | `p <var>` | 変数表示 |
| `quit` | `q` | 終了 |

## 📚 ドキュメント

- [言語仕様](./docs/LANGUAGE_SPEC.md) - Janus言語の完全な仕様
- [実装ガイド](./docs/IMPLEMENTATION_GUIDE.md) - 開発者向けガイド

## � 参考リソース

- [Janus (Haskell実装)](https://github.com/kirkedal/Jana-JanusInterp)
- [Reversible Computing Community](https://www.reversible-computation.org/)
- [論文] Yokoyama, T. "Reversible Computation and Reversible Programming Languages" (2010)

## � ライセンス

MIT License

## 🤝 貢献

Issue、Pull Requestを歓迎します！
