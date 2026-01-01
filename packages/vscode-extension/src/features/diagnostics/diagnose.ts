import * as vscode from 'vscode';
import { parseSource, getBackend } from '../../utils/backendFactory';

/**
 * Janus言語の診断機能（構文エラー検出）
 * リアルタイムで構文エラーをリアルタイムで表示
 */
export class JanusDiagnostics {
    private diagnosticCollection: vscode.DiagnosticCollection;
    private enabled: boolean = true;

    constructor() {
        this.diagnosticCollection = vscode.languages.createDiagnosticCollection('janus');
    }

    /**
     * 診断機能を有効化
     */
    activate(context: vscode.ExtensionContext): void {
        // 設定から有効/無効を読み取る
        this.updateEnabledState();

        // アクティブエディタの診断
        if (vscode.window.activeTextEditor) {
            this.diagnoseDocument(vscode.window.activeTextEditor.document);
        }

        // エディタ変更時の診断
        context.subscriptions.push(
            vscode.window.onDidChangeActiveTextEditor(editor => {
                if (editor && this.enabled) {
                    this.diagnoseDocument(editor.document);
                }
            })
        );

        // ドキュメント変更時の診断
        context.subscriptions.push(
            vscode.workspace.onDidChangeTextDocument(event => {
                if (this.enabled && event.document.languageId === 'janus') {
                    this.diagnoseDocument(event.document);
                }
            })
        );

        // ドキュメントを閉じたら診断をクリア
        context.subscriptions.push(
            vscode.workspace.onDidCloseTextDocument(document => {
                this.diagnosticCollection.delete(document.uri);
            })
        );

        // 設定変更時の更新
        context.subscriptions.push(
            vscode.workspace.onDidChangeConfiguration(e => {
                if (e.affectsConfiguration('janus.diagnostics.enabled') ||
                    e.affectsConfiguration('janus.debugger.backend')) {
                    this.updateEnabledState();
                    if (this.enabled && vscode.window.activeTextEditor) {
                        this.diagnoseDocument(vscode.window.activeTextEditor.document);
                    } else if (!this.enabled) {
                        this.diagnosticCollection.clear();
                    }
                }
            })
        );

        context.subscriptions.push(this.diagnosticCollection);
    }

    /**
     * 設定から有効/無効状態を更新
     */
    private updateEnabledState(): void {
        const config = vscode.workspace.getConfiguration('janus');
        this.enabled = config.get('diagnostics.enabled', true);
    }

    /**
     * ドキュメントを診断
     */
    private diagnoseDocument(document: vscode.TextDocument): void {
        // Janusファイル以外は無視
        if (document.languageId !== 'janus') {
            return;
        }

        // 診断が無効なら何もしない
        if (!this.enabled) {
            return;
        }

        const diagnostics: vscode.Diagnostic[] = [];

        try {
            // バックエンド設定に応じたパーサーでパース
            const text = document.getText();
            parseSource(text);

            // パース成功 - 診断をクリア
            this.diagnosticCollection.set(document.uri, []);
        } catch (error: any) {
            // パースエラー - 診断を作成
            const diagnostic = this.createDiagnosticFromError(error, document);
            if (diagnostic) {
                diagnostics.push(diagnostic);
            }

            this.diagnosticCollection.set(document.uri, diagnostics);
        }
    }

    /**
     * エラーから診断情報を作成
     */
    private createDiagnosticFromError(
        error: any,
        document: vscode.TextDocument
    ): vscode.Diagnostic | null {
        // エラーメッセージを取得
        const message = error.message || String(error);

        // 行番号を抽出（エラーメッセージから "line X" を探す）
        const lineMatch = message.match(/line[:\s]+(\d+)/i);
        const columnMatch = message.match(/column[:\s]+(\d+)/i);

        let line = 0;
        let column = 0;

        if (lineMatch) {
            line = Math.max(0, parseInt(lineMatch[1], 10) - 1); // 0-indexed
        }

        if (columnMatch) {
            column = Math.max(0, parseInt(columnMatch[1], 10) - 1); // 0-indexed
        }

        // 範囲を決定
        let range: vscode.Range;

        if (line < document.lineCount) {
            const lineText = document.lineAt(line).text;
            const lineLength = lineText.length;

            // カラム位置が有効ならそこから、なければ行全体
            if (column < lineLength) {
                // 単語の終わりまでを範囲とする
                let endColumn = column + 1;
                while (endColumn < lineLength && /\w/.test(lineText[endColumn])) {
                    endColumn++;
                }
                range = new vscode.Range(line, column, line, endColumn);
            } else {
                // 行全体を範囲とする
                range = new vscode.Range(line, 0, line, lineLength);
            }
        } else {
            // ドキュメントの最後の行
            const lastLine = Math.max(0, document.lineCount - 1);
            const lastLineLength = document.lineAt(lastLine).text.length;
            range = new vscode.Range(lastLine, 0, lastLine, lastLineLength);
        }

        // 診断を作成
        const diagnostic = new vscode.Diagnostic(
            range,
            message,
            vscode.DiagnosticSeverity.Error
        );

        diagnostic.source = 'Janus';

        return diagnostic;
    }

    /**
     * 診断をクリア
     */
    clear(): void {
        this.diagnosticCollection.clear();
    }

    /**
     * 破棄
     */
    dispose(): void {
        this.diagnosticCollection.dispose();
    }
}
