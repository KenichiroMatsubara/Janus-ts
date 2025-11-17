import * as vscode from 'vscode';
import { documentManager } from '../../utils/documentManager';
import { formatJanusType } from '../../utils/typeFormatter';
import { Procedure, Stmt, VarDecl, JanusType } from '@janus-ts/core';

/**
 * 変数情報
 */
interface VariableInfo {
    name: string;
    type: JanusType;
    scope: 'parameter' | 'local' | 'loop';
}

/**
 * Janus言語のコード補完プロバイダー
 * キーワード、プロシージャ名、変数名の補完
 */
export class JanusCompletionProvider implements vscode.CompletionItemProvider {
    private keywords = [
        'procedure', 'int', 'stack', 'if', 'then', 'else', 'fi',
        'from', 'do', 'loop', 'until', 'call', 'uncall',
        'local', 'delocal', 'skip', 'show', 'iterate', 'by', 'to', 'end',
        'nil', 'push', 'pop', 'size'
    ];

    /**
     * プロシージャから変数を抽出
     */
    private extractVariables(procedure: Procedure | null): VariableInfo[] {
        if (!procedure) {
            return [];
        }

        const variables: VariableInfo[] = [];

        // パラメータを追加
        for (const param of procedure.params) {
            variables.push({
                name: param.name,
                type: param.type,
                scope: 'parameter'
            });
        }

        // ローカル変数を追加
        for (const localVar of procedure.localVars) {
            variables.push({
                name: localVar.name,
                type: this.varDeclToType(localVar),
                scope: 'local'
            });
        }

        // 文から変数を抽出（iterate文など）
        this.extractVariablesFromStatements(procedure.body, variables);

        return variables;
    }

    /**
     * VarDeclをJanusTypeに変換
     */
    private varDeclToType(decl: VarDecl): JanusType {
        if (decl.kind === 'int') {
            return { kind: 'int' };
        } else if (decl.kind === 'stack') {
            return { kind: 'stack' };
        } else if (decl.kind === 'array') {
            return { kind: 'array', size: decl.size };
        }
        return { kind: 'int' };
    }

    /**
     * 文のリストから変数を抽出（iterate文のループ変数など）
     */
    private extractVariablesFromStatements(stmts: Stmt[], variables: VariableInfo[]): void {
        for (const stmt of stmts) {
            if (stmt.kind === 'iterate') {
                // iterate文のループ変数を追加
                variables.push({
                    name: stmt.varName,
                    type: { kind: 'int' },
                    scope: 'loop'
                });
            } else if (stmt.kind === 'local') {
                // local文内の変数を追加
                for (const decl of stmt.decls) {
                    variables.push({
                        name: decl.name,
                        type: this.varDeclToType(decl),
                        scope: 'local'
                    });
                }
                // local文のbodyを再帰的に探索
                this.extractVariablesFromStatements(stmt.body, variables);
            } else if (stmt.kind === 'if') {
                // if文のthen/elseブロックを探索
                this.extractVariablesFromStatements(stmt.thenBlock, variables);
                this.extractVariablesFromStatements(stmt.elseBlock, variables);
            } else if (stmt.kind === 'from') {
                // from文のdo/loopブロックを探索
                this.extractVariablesFromStatements(stmt.doBlock, variables);
                this.extractVariablesFromStatements(stmt.loopBlock, variables);
            }
        }
    }

    /**
     * 現在の行番号に基づいて、カーソルがどのプロシージャ内にいるかを特定
     */
    private findCurrentProcedure(program: any, lineNumber: number): Procedure | null {
        // まずmainプロシージャをチェック
        // TODO: 実際のプロシージャの行番号を使用する実装が必要
        // 現時点では全プロシージャから変数を抽出
        return null;
    }

    provideCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position,
        token: vscode.CancellationToken,
        context: vscode.CompletionContext
    ): vscode.ProviderResult<vscode.CompletionItem[] | vscode.CompletionList> {
        const completions: vscode.CompletionItem[] = [];

        // 現在の行を取得
        const lineText = document.lineAt(position.line).text;
        const textBeforeCursor = lineText.substring(0, position.character);

        // call/uncallの直後かチェック
        const callMatch = /\b(call|uncall)\s+(\w*)$/.exec(textBeforeCursor);
        const isAfterCall = callMatch !== null;

        // プロシージャ名補完
        const program = documentManager.parseDocument(document);
        
        // パースが失敗してもプロシージャ名を抽出（正規表現ベース）
        let robustProcs: Array<{ name: string; params: Array<{ type: string; name: string }> }> = [];
        if (!program) {
            robustProcs = documentManager.extractProceduresRobust(document);
        }
        
        if (program) {
            // 変数補完を追加
            const allVariables: VariableInfo[] = [];
            
            // mainプロシージャの変数
            const mainVars = this.extractVariables(program.main);
            allVariables.push(...mainVars);
            
            // 他のプロシージャの変数（パラメータのみを追加する簡易実装）
            for (const proc of program.procedures) {
                for (const param of proc.params) {
                    allVariables.push({
                        name: param.name,
                        type: param.type,
                        scope: 'parameter'
                    });
                }
            }
            
            // 変数補完アイテムを作成
            for (const variable of allVariables) {
                const item = new vscode.CompletionItem(
                    variable.name,
                    vscode.CompletionItemKind.Variable
                );
                
                item.detail = `${formatJanusType(variable.type)} (${variable.scope})`;
                item.documentation = new vscode.MarkdownString(
                    `変数 \`${variable.name}\`: ${formatJanusType(variable.type)}`
                );
                
                // call/uncallの後では変数の優先度を下げる
                if (isAfterCall) {
                    item.sortText = `4_${variable.name}`;
                } else {
                    item.sortText = `1_${variable.name}`;
                }
                
                completions.push(item);
            }
            
            // プロシージャ名補完
            for (const proc of program.procedures) {
                const item = new vscode.CompletionItem(
                    proc.name, 
                    isAfterCall ? vscode.CompletionItemKind.Function : vscode.CompletionItemKind.Method
                );
                
                const params = proc.params
                    .map(p => `${formatJanusType(p.type)} ${p.name}`)
                    .join(', ');
                
                item.detail = `procedure(${params})`;
                item.documentation = new vscode.MarkdownString(
                    `\`\`\`janus\nprocedure ${proc.name}(${params})\n\`\`\``
                );
                
                // call/uncallの後では高い優先度
                if (isAfterCall) {
                    item.sortText = `0_${proc.name}`;
                } else {
                    item.sortText = `3_${proc.name}`;
                }
                
                completions.push(item);
            }
        } else if (robustProcs.length > 0) {
            // パースが失敗した場合は正規表現ベースの抽出結果を使用
            for (const proc of robustProcs) {
                
                const item = new vscode.CompletionItem(
                    proc.name,
                    isAfterCall ? vscode.CompletionItemKind.Function : vscode.CompletionItemKind.Method
                );
                
                const params = proc.params
                    .map(p => `${p.type} ${p.name}`)
                    .join(', ');
                
                item.detail = `procedure(${params})`;
                item.documentation = new vscode.MarkdownString(
                    `\`\`\`janus\nprocedure ${proc.name}(${params})\n\`\`\``
                );
                
                // call/uncallの後では高い優先度
                if (isAfterCall) {
                    item.sortText = `0_${proc.name}`;
                } else {
                    item.sortText = `3_${proc.name}`;
                }
                
                completions.push(item);
            }
        }

        // キーワード補完（call/uncallの後では優先度を下げる）
        for (const keyword of this.keywords) {
            const item = new vscode.CompletionItem(keyword, vscode.CompletionItemKind.Keyword);
            item.detail = 'Janus keyword';
            item.sortText = isAfterCall ? `5_${keyword}` : `2_${keyword}`;
            completions.push(item);
        }

        return completions;
    }
}
