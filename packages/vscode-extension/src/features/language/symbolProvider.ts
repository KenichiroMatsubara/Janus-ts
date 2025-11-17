import * as vscode from 'vscode';
import { documentManager } from '../../utils/documentManager';

/**
 * Janus言語のシンボルプロバイダー
 * アウトライン表示とCtrl+Shift+Oでのシンボル検索
 */
export class JanusDocumentSymbolProvider implements vscode.DocumentSymbolProvider {
    provideDocumentSymbols(
        document: vscode.TextDocument,
        token: vscode.CancellationToken
    ): vscode.ProviderResult<vscode.SymbolInformation[] | vscode.DocumentSymbol[]> {
        // パース
        const program = documentManager.parseDocument(document);
        if (!program) {
            return [];
        }

        const symbols: vscode.DocumentSymbol[] = [];
        const text = document.getText();

        // 各プロシージャをシンボルとして追加
        for (const procedure of program.procedures) {
            // procedure宣言の位置を検索
            const regex = new RegExp(`\\bprocedure\\s+${procedure.name}\\b`, 'g');
            const match = regex.exec(text);

            if (match) {
                const startPos = document.positionAt(match.index);
                
                // プロシージャの終了位置を推定（次のprocedureまたはファイル末尾）
                let endIndex = text.length;
                const nextProcRegex = /\bprocedure\s+\w+/g;
                nextProcRegex.lastIndex = match.index + match[0].length;
                const nextMatch = nextProcRegex.exec(text);
                if (nextMatch) {
                    endIndex = nextMatch.index;
                }

                const endPos = document.positionAt(endIndex);
                const range = new vscode.Range(startPos, endPos);
                const selectionRange = new vscode.Range(
                    startPos,
                    document.positionAt(match.index + match[0].length)
                );

                const symbol = new vscode.DocumentSymbol(
                    procedure.name,
                    `(${procedure.params.map(p => `${p.type} ${p.name}`).join(', ')})`,
                    vscode.SymbolKind.Function,
                    range,
                    selectionRange
                );

                symbols.push(symbol);
            }
        }

        return symbols;
    }
}
