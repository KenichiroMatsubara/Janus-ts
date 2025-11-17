import * as vscode from 'vscode';
import { documentManager } from '../../utils/documentManager';

/**
 * Janus言語のリネーム機能
 * F2でプロシージャ・変数名を一括リネーム
 */
export class JanusRenameProvider implements vscode.RenameProvider {
    provideRenameEdits(
        document: vscode.TextDocument,
        position: vscode.Position,
        newName: string,
        token: vscode.CancellationToken
    ): vscode.ProviderResult<vscode.WorkspaceEdit> {
        // カーソル位置の単語を取得
        const wordRange = document.getWordRangeAtPosition(position);
        if (!wordRange) {
            return null;
        }

        const oldName = document.getText(wordRange);
        const edit = new vscode.WorkspaceEdit();

        // ドキュメント全体から旧名を検索して置換
        const text = document.getText();
        const regex = new RegExp(`\\b${oldName}\\b`, 'g');
        let match: RegExpExecArray | null;

        while ((match = regex.exec(text)) !== null) {
            const startPos = document.positionAt(match.index);
            const endPos = document.positionAt(match.index + oldName.length);
            const range = new vscode.Range(startPos, endPos);
            edit.replace(document.uri, range, newName);
        }

        return edit;
    }

    prepareRename(
        document: vscode.TextDocument,
        position: vscode.Position,
        token: vscode.CancellationToken
    ): vscode.ProviderResult<vscode.Range | { range: vscode.Range; placeholder: string }> {
        const wordRange = document.getWordRangeAtPosition(position);
        if (!wordRange) {
            throw new vscode.FileSystemError('No identifier found');
        }

        const word = document.getText(wordRange);
        return {
            range: wordRange,
            placeholder: word
        };
    }
}
