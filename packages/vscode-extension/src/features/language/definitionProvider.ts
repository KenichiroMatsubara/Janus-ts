import * as vscode from 'vscode';
import { documentManager } from '../../utils/documentManager';

/**
 * Janus言語の定義ジャンプ機能
 * Ctrl+クリックでプロシージャ定義にジャンプ
 */
export class JanusDefinitionProvider implements vscode.DefinitionProvider {
    provideDefinition(
        document: vscode.TextDocument,
        position: vscode.Position,
        token: vscode.CancellationToken
    ): vscode.ProviderResult<vscode.Definition> {
        // パース
        const program = documentManager.parseDocument(document);
        if (!program) {
            return null;
        }

        // カーソル位置の単語を取得
        const wordRange = document.getWordRangeAtPosition(position);
        if (!wordRange) {
            return null;
        }

        const word = document.getText(wordRange);

        // プロシージャ定義を検索
        const procedure = documentManager.findProcedure(program, word);
        if (!procedure) {
            return null;
        }

        // ドキュメントのテキストからprocedure宣言の位置を検索
        const text = document.getText();
        const regex = new RegExp(`\\bprocedure\\s+${word}\\b`, 'g');
        const match = regex.exec(text);
        
        if (!match) {
            return null;
        }

        const matchPosition = document.positionAt(match.index);
        const defLocation = new vscode.Location(document.uri, matchPosition);

        return defLocation;
    }
}
