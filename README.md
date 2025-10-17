# Janus-ts

TypeScriptで実装された**Janus可逆プログラミング言語**のインタプリタとデバッガーです。

## 🎯 特徴

- ✅ **可逆プログラミング**: すべての計算が可逆的
- ✅ **双方向実行**: 前進・後退どちらの方向にも実行可能
- ✅ **インタラクティブデバッガー**: ステップ実行で動作を確認
- ✅ **TypeScript実装**: 型安全な実装

Haskell版の[Jana-JanusInterp](https://github.com/kirkedal/Jana-JanusInterp)をベースにしています

## 🚀 クイックスタート

```bash
# Janus-ts

このリポジトリのルート `README.md` はローカル環境構築と基本的な実行手順のみに特化しています。
詳しいプロジェクト概要、言語仕様、実装ガイド、例はすべて `docs/` 配下にまとめられています。

## 前提

- Node.js (推奨: 18 以上)
- npm

## セットアップ (PowerShell)

```powershell
# 依存のインストール
npm install

# コンパイル
npm run build

# サンプルプログラムをデバッグ実行（ソースマップ有効）
```

# 開発モード
npm run dev
```
x -= y    // x = 5
y -= 3    // y = 0
x -= 5    // x = 0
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

## 📁 プロジェクト構造

```
Janus-ts/
├── src/
│   ├── ast.ts         # AST定義
│   ├── parser.ts      # パーサー
│   ├── evaluator.ts   # 評価器
│   ├── debugger.ts    # デバッガー
│   └── index.ts       # エントリポイント
├── tests/
│   ├── successes/     # 動作するサンプル
│   └── fails/         # エラーケース
└── docs/              # ドキュメント
    ├── LANGUAGE_SPEC.md        # 言語仕様
    └── IMPLEMENTATION_GUIDE.md # 実装ガイド
```

## 🎮 デバッガーの使い方

```bash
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
