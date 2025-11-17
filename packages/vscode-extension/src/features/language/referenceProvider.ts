import * as vscode from 'vscode';
import { documentManager } from '../../utils/documentManager';

/**
 * Janus言語の参照検索機能
 * プロシージャ・変数の全使用箇所を検索
 */
export class JanusReferenceProvider implements vscode.ReferenceProvider {
    provideReferences(
        document: vscode.TextDocument,
        position: vscode.Position,
        context: vscode.ReferenceContext,
        token: vscode.CancellationToken
    ): vscode.ProviderResult<vscode.Location[]> {
        // カーソル位置の単語を取得
        const wordRange = document.getWordRangeAtPosition(position);
        if (!wordRange) {
            return null;
        }

        const word = document.getText(wordRange);
        const locations: vscode.Location[] = [];

        // ドキュメント全体から単語を検索
        const text = document.getText();
        const regex = new RegExp(`\\b${word}\\b`, 'g');
        let match: RegExpExecArray | null;

        while ((match = regex.exec(text)) !== null) {
            const startPos = document.positionAt(match.index);
            const endPos = document.positionAt(match.index + word.length);
            const range = new vscode.Range(startPos, endPos);
            locations.push(new vscode.Location(document.uri, range));
        }

        return locations;
    }
}
