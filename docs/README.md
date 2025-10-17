# ドキュメント構成

このディレクトリには、Janus-tsプロジェクトの詳細なドキュメントが含まれています。

## 📄 ファイル一覧

### [LANGUAGE_SPEC.md](./LANGUAGE_SPEC.md)
**Janus言語の完全な仕様書**

- BNF構文定義
- 可逆制御構造の詳細
- 代入・スワップの可逆性
- スタック操作
- 手続き呼び出し
- プログラミング例
- エラーの種類

**対象読者**: Janus言語を学びたい方、言語仕様を確認したい方

### [IMPLEMENTATION_GUIDE.md](./IMPLEMENTATION_GUIDE.md)
**TypeScript実装の開発ガイド**

- ファイル構造の説明
- 主要モジュールの解説
- 開発タスクの優先順位
- テスト方法
- Haskell実装との対応

**対象読者**: プロジェクトに貢献したい開発者、実装の詳細を知りたい方

### [HASKELL_REFERENCE.md](./HASKELL_REFERENCE.md)
**Haskell版Janus実装の詳細解説**

- リポジトリ構成
- 主要モジュールの詳細 (Ast, Parser, Eval, Types, etc.)
- 実装の特徴 (モナド変換子、型システム、エイリアス解析)
- 使用例とビルド方法
- TypeScript実装との対応表

**対象読者**: 元のHaskell実装を理解したい方、高度な実装技術を学びたい開発者

---

## 📖 読む順序

1. **初心者**: 
   - まず[../README.md](../README.md)でプロジェクト概要を把握
   - [LANGUAGE_SPEC.md](./LANGUAGE_SPEC.md)で言語の基礎を学ぶ

2. **開発者**:
   - [IMPLEMENTATION_GUIDE.md](./IMPLEMENTATION_GUIDE.md)で実装の詳細を理解
   - [HASKELL_REFERENCE.md](./HASKELL_REFERENCE.md)で元実装の構造を学ぶ
   - ソースコード(`src/`)を読む

3. **言語設計者・研究者**:
   - [LANGUAGE_SPEC.md](./LANGUAGE_SPEC.md)の操作的意味論を確認
   - [HASKELL_REFERENCE.md](./HASKELL_REFERENCE.md)で実装技法を研究
   - 参考文献の論文を読む

---

## 🔗 外部リソース

- [Janus公式リポジトリ (Haskell)](https://github.com/kirkedal/Jana-JanusInterp)
- [可逆計算コミュニティ](https://www.reversible-computation.org/)
- [原論文 (Yokoyama, 2010)](https://doi.org/10.1016/j.entcs.2010.02.007)
