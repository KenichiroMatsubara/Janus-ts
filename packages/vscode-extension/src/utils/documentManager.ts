import * as vscode from 'vscode';
import { parseJanus } from '@janus-ts/core';
import { Program, Procedure } from '@janus-ts/core/dist/ast';

/**
 * Janusドキュメントの解析結果をキャッシュ
 */
export class JanusDocumentManager {
    private cache = new Map<string, { version: number; program: Program | null }>();

    /**
     * ドキュメントをパースしてプログラムを取得
     */
    parseDocument(document: vscode.TextDocument): Program | null {
        const uri = document.uri.toString();
        const version = document.version;

        // キャッシュチェック
        const cached = this.cache.get(uri);
        if (cached && cached.version === version) {
            return cached.program;
        }

        // パース
        try {
            const text = document.getText();
            const program = parseJanus(text);
            this.cache.set(uri, { version, program });
            return program;
        } catch (error) {
            // パースエラーの場合はnull
            this.cache.set(uri, { version, program: null });
            return null;
        }
    }

    /**
     * プロシージャ定義を検索
     */
    findProcedure(program: Program, name: string): Procedure | undefined {
        return program.procedures.find(p => p.name === name);
    }

    /**
     * ドキュメント内の全プロシージャ名を取得
     */
    getAllProcedureNames(program: Program): string[] {
        return program.procedures.map(p => p.name);
    }

    /**
     * パースエラーに強いプロシージャ抽出
     * 正規表現でプロシージャ定義を直接抽出
     */
    extractProceduresRobust(document: vscode.TextDocument): Array<{ name: string; params: Array<{ type: string; name: string }> }> {
        const text = document.getText();
        const procedures: Array<{ name: string; params: Array<{ type: string; name: string }> }> = [];
        
        // procedure name(type param1, type param2) の形式にマッチ
        const procRegex = /procedure\s+(\w+)\s*\(([^)]*)\)/g;
        
        let match;
        while ((match = procRegex.exec(text)) !== null) {
            const name = match[1];
            const paramsStr = match[2].trim();
            
            const params: Array<{ type: string; name: string }> = [];
            if (paramsStr) {
                // パラメータをパース: "int a, stack b, int[10] c"
                const paramParts = paramsStr.split(',').map(p => p.trim());
                for (const part of paramParts) {
                    // "int a" または "int[10] a" または "stack s" の形式
                    const paramMatch = /^((?:int|stack|bool)(?:\[\d+\])?)\s+(\w+)$/.exec(part);
                    if (paramMatch) {
                        params.push({
                            type: paramMatch[1],
                            name: paramMatch[2]
                        });
                    }
                }
            }
            
            procedures.push({ name, params });
        }
        
        return procedures;
    }

    /**
     * キャッシュをクリア
     */
    clear(uri?: vscode.Uri): void {
        if (uri) {
            this.cache.delete(uri.toString());
        } else {
            this.cache.clear();
        }
    }
}

// シングルトンインスタンス
export const documentManager = new JanusDocumentManager();
