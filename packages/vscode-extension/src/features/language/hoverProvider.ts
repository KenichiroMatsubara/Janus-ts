import * as vscode from 'vscode';
import { documentManager } from '../../utils/documentManager';
import { formatJanusType } from '../../utils/typeFormatter';

/**
 * Janus言語のホバー情報プロバイダー
 * プロシージャにマウスオーバーで型情報を表示
 */
export class JanusHoverProvider implements vscode.HoverProvider {
    provideHover(
        document: vscode.TextDocument,
        position: vscode.Position,
        token: vscode.CancellationToken
    ): vscode.ProviderResult<vscode.Hover> {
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

        // プロシージャ情報を検索
        const procedure = documentManager.findProcedure(program, word);
        if (procedure) {
            const params = procedure.params
                .map(p => `${formatJanusType(p.type)} ${p.name}`)
                .join(', ');
            
            const locals = procedure.localVars
                .map(v => {
                    if (v.kind === 'int') {
                        return `int ${v.name}`;
                    } else if (v.kind === 'array') {
                        return `int ${v.name}[...]`;
                    } else {
                        return `stack ${v.name}`;
                    }
                })
                .join('\n  ');

            const markdown = new vscode.MarkdownString();
            markdown.appendCodeblock(`procedure ${procedure.name}(${params})`, 'janus');
            
            if (locals) {
                markdown.appendMarkdown('\n\n**Local Variables:**\n\n');
                markdown.appendCodeblock(locals, 'janus');
            }

            return new vscode.Hover(markdown);
        }

        return null;
    }
}
