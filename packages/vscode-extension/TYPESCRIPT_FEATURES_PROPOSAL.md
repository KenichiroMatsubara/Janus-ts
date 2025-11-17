# TypeScript標準拡張機能の提案（参考メモ）

> **Note**: これらは「あったらいいな」程度の機能メモです。実装優先度は低めです。

Janus VS Code拡張機能に追加できそうな、TypeScript標準拡張機能にある便利な機能の一覧です。

---

## 📝 現在実装済み

| 機能 | ショートカット | 説明 |
|------|---------------|------|
| ✅ 定義ジャンプ | `F12` / `Ctrl+Click` | プロシージャ定義に移動 |
| ✅ 参照検索 | `Shift+F12` | 全参照箇所を表示 |
| ✅ シンボル検索 | `Ctrl+Shift+O` | ファイル内のシンボル一覧 |
| ✅ ホバー情報 | マウスオーバー | 型情報表示 |
| ✅ コード補完 | `Ctrl+Space` | キーワード・プロシージャ名・変数名 |
| ✅ リネーム | `F2` | シンボルの一括変更 |
| ✅ シンタックスハイライト | - | 色分け表示 |
| ✅ 診断（エラー検出） | - | リアルタイム構文チェック |

---

## 💡 将来的に実装できそうな機能（メモ）

### 署名ヘルプ (Signature Help)
- **ショートカット**: `Ctrl+Shift+Space`
- **説明**: 関数呼び出し時に引数の型とヒントを表示
- **API**: `SignatureHelpProvider`

### フォーマッター (Document Formatting)
- **ショートカット**: `Shift+Alt+F`
- **説明**: コードを自動整形（インデント、スペースなど）
- **API**: `DocumentFormattingEditProvider`, `DocumentRangeFormattingEditProvider`

### コードアクション (Code Actions)
- **ショートカット**: `Ctrl+.`
- **説明**: クイックフィックス、リファクタリングの提案
- **API**: `CodeActionProvider`

### コールヒエラルキー (Call Hierarchy)
- **ショートカット**: `Shift+Alt+H`
- **説明**: プロシージャがどこから呼ばれているか、何を呼んでいるかを階層表示
- **API**: `CallHierarchyProvider`

### インレイヒント (Inlay Hints)
- **説明**: エディタ内に型ヒントやパラメータ名を表示
- **API**: `InlayHintsProvider`

### セマンティックハイライト (Semantic Highlighting)
- **説明**: 意味に基づいた色分け（変数、プロシージャ、キーワードで異なる色）
- **API**: `DocumentSemanticTokensProvider`

### 折りたたみ範囲 (Folding Range)
- **説明**: プロシージャやif文を折りたたみ
- **API**: `FoldingRangeProvider`

### 選択範囲拡張 (Selection Range)
- **ショートカット**: `Shift+Alt+→` / `Shift+Alt+←`
- **説明**: 選択範囲をスマートに拡大/縮小
- **API**: `SelectionRangeProvider`

---

## 🔧 Janus特有の機能アイデア

### 可逆性チェッカー (Reversibility Checker)
- **説明**: プログラムが可逆かどうかを静的解析
- **例**: `x += 10` と `x -= 10` が対応しているか

### 実行トレース可視化 (Execution Trace)
- **説明**: デバッグ時に順方向・逆方向の実行履歴を表示

### スタック可視化 (Stack Visualizer)
- **説明**: スタック操作を視覚的に表示

---

## 📚 参考リンク

- [VS Code API - Language Extensions](https://code.visualstudio.com/api/language-extensions/overview)
- [Language Server Protocol](https://microsoft.github.io/language-server-protocol/)
- [TypeScript Language Features](https://code.visualstudio.com/docs/languages/typescript)

- **例**:
  ```
  main
  ├─ call add()
  └─ call multiply()
      └─ call add()
  ```
- **実装**: `CallHierarchyProvider`
- **優先度**: ⭐⭐⭐⭐

### 5. **型階層 (Type Hierarchy)**
- **ショートカット**: なし（デフォルト）
- **説明**: 型の継承関係を表示（Janusは単純な型システムなので優先度低）
- **実装**: `TypeHierarchyProvider`
- **優先度**: ⭐

---

## 🔧 実装推奨機能（中優先度）

### 6. **フォーマッター (Document Formatting)**
- **ショートカット**: `Shift+Alt+F`
- **説明**: コードを自動整形（インデント、スペースなど）
- **例**:
  ```janus
  // Before
  procedure main()
  int x
      x+=10
  
  // After
  procedure main()
      int x
      x += 10
  ```
- **実装**: `DocumentFormattingEditProvider`, `DocumentRangeFormattingEditProvider`
- **優先度**: ⭐⭐⭐⭐

### 7. **ブレッドクラム (Breadcrumbs)**
- **説明**: エディタ上部に現在の位置（プロシージャ名など）を表示
- **実装**: シンボルプロバイダーが実装済みなら自動対応
- **優先度**: ⭐⭐⭐

### 8. **コードアクション (Code Actions)**
- **ショートカット**: `Ctrl+.`
- **説明**: クイックフィックス、リファクタリングの提案
- **例**:
  - 未使用変数の削除
  - `+=` を `-=` に変更（可逆性）
  - プロシージャの抽出
- **実装**: `CodeActionProvider`
- **優先度**: ⭐⭐⭐⭐

### 9. **インレイヒント (Inlay Hints)**
- **説明**: エディタ内に型ヒントやパラメータ名を表示
- **例**:
  ```janus
  call add(10, 20)
           ↑a  ↑b  ← パラメータ名を薄く表示
  ```
- **実装**: `InlayHintsProvider`
- **優先度**: ⭐⭐⭐

### 10. **セマンティックハイライト (Semantic Highlighting)**
- **説明**: 意味に基づいた色分け（変数、プロシージャ、キーワードで異なる色）
- **実装**: `DocumentSemanticTokensProvider`
- **優先度**: ⭐⭐⭐

---

## 💡 実装推奨機能（低優先度）

### 11. **宣言へ移動 (Go to Declaration)**
- **ショートカット**: なし
- **説明**: 定義ジャンプと似ているが、宣言と定義が分かれる言語向け
- **実装**: `DeclarationProvider`
- **優先度**: ⭐（Janusでは定義ジャンプと同じ）

### 12. **リンクプロバイダー (Document Link)**
- **説明**: コメント内のURLをクリック可能にする
- **実装**: `DocumentLinkProvider`
- **優先度**: ⭐

### 13. **カラープロバイダー (Color Provider)**
- **説明**: カラーコードをプレビュー表示（Janusには無関係）
- **実装**: `DocumentColorProvider`
- **優先度**: ⭐

### 14. **折りたたみ範囲 (Folding Range)**
- **説明**: プロシージャやif文を折りたたみ
- **実装**: `FoldingRangeProvider`
- **優先度**: ⭐⭐

### 15. **選択範囲拡張 (Selection Range)**
- **ショートカット**: `Shift+Alt+→` / `Shift+Alt+←`
- **説明**: 選択範囲をスマートに拡大/縮小
- **実装**: `SelectionRangeProvider`
- **優先度**: ⭐⭐

---

## 🚀 独自機能の提案（Janus特有）

### 16. **可逆性チェック (Reversibility Checker)**
- **説明**: プログラムが可逆かどうかを静的解析
- **例**:
  - `x += 10` と `x -= 10` が対応しているか
  - `^=` が正しく使われているか
- **優先度**: ⭐⭐⭐⭐⭐

### 17. **実行トレース可視化 (Execution Trace)**
- **説明**: デバッグ時に順方向・逆方向の実行履歴を表示
- **優先度**: ⭐⭐⭐⭐

### 18. **逆実行プレビュー (Reverse Execution Preview)**
- **説明**: コード上でホバーすると、その行を逆実行した時の変数値を予測表示
- **優先度**: ⭐⭐⭐

---

## 📊 実装優先度まとめ

| 優先度 | 機能 | 理由 |
|--------|------|------|
| 最高 | 署名ヘルプ | プロシージャ呼び出しで引数を確認しやすくなる |
| 最高 | コードアクション | リファクタリングとクイックフィックス |
| 最高 | 可逆性チェック | Janus特有の重要機能 |
| 高 | コールヒエラルキー | プロシージャ呼び出し関係を把握 |
| 高 | フォーマッター | コードの可読性向上 |
| 高 | インレイヒント | パラメータ名をインラインで確認 |
| 中 | セマンティックハイライト | より詳細な色分け |
| 中 | 折りたたみ範囲 | 大きなファイルの見通しを改善 |
| 低 | その他 | あれば便利だが必須ではない |

---

## 🛠 実装時の注意点

1. **パフォーマンス**: パース結果をキャッシュ（`documentManager`で実装済み）
2. **エラーハンドリング**: パースエラー時も部分的に機能を提供
3. **ユーザー設定**: 各機能を無効化できるオプションを提供
4. **テスト**: 各機能に対するユニットテストを作成

---

## 📚 参考リンク

- [VS Code API - Language Extensions](https://code.visualstudio.com/api/language-extensions/overview)
- [Language Server Protocol](https://microsoft.github.io/language-server-protocol/)
- [TypeScript Language Features](https://code.visualstudio.com/docs/languages/typescript)
