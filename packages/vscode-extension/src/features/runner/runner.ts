import * as vscode from 'vscode';
import * as path from 'path';
import { parseJanus, Evaluator } from '@janus-ts/core';

/**
 * Janus言語のランナー機能
 * 右上の再生ボタンで通常実行
 */
export class JanusRunner {
    private outputChannel: vscode.OutputChannel;
    private statusBarItem: vscode.StatusBarItem;
    private enabled: boolean = true;

    constructor() {
        this.outputChannel = vscode.window.createOutputChannel('Janus Runner');
        this.statusBarItem = vscode.window.createStatusBarItem(
            vscode.StatusBarAlignment.Right,
            100
        );
        this.statusBarItem.text = '$(play) Run Janus';
        this.statusBarItem.command = 'janus.run';
        this.statusBarItem.tooltip = 'Run Janus Program';
    }

    /**
     * ランナー機能を有効化
     */
    activate(context: vscode.ExtensionContext): void {
        // 設定から有効/無効を読み取る
        this.updateEnabledState();

        // コマンド登録: 通常実行
        const runCommand = vscode.commands.registerCommand('janus.run', () => {
            this.runCurrentFile();
        });

        // コマンド登録: 出力をクリア
        const clearCommand = vscode.commands.registerCommand('janus.clearOutput', () => {
            this.outputChannel.clear();
        });

        // エディタ変更時にステータスバーの表示を更新
        const editorChangeDisposable = vscode.window.onDidChangeActiveTextEditor(editor => {
            this.updateStatusBar(editor);
        });

        // 設定変更時の更新
        const configChangeDisposable = vscode.workspace.onDidChangeConfiguration(e => {
            if (e.affectsConfiguration('janus.runner.enabled')) {
                this.updateEnabledState();
                this.updateStatusBar(vscode.window.activeTextEditor);
            }
        });

        context.subscriptions.push(
            runCommand,
            clearCommand,
            this.outputChannel,
            this.statusBarItem,
            editorChangeDisposable,
            configChangeDisposable
        );

        // 初期表示
        this.updateStatusBar(vscode.window.activeTextEditor);
    }

    /**
     * 設定から有効/無効状態を更新
     */
    private updateEnabledState(): void {
        const config = vscode.workspace.getConfiguration('janus');
        this.enabled = config.get('runner.enabled', true);
    }

    /**
     * ステータスバーの表示を更新
     */
    private updateStatusBar(editor: vscode.TextEditor | undefined): void {
        if (this.enabled && editor && editor.document.languageId === 'janus') {
            this.statusBarItem.show();
        } else {
            this.statusBarItem.hide();
        }
    }

    /**
     * 現在のファイルを実行
     */
    private async runCurrentFile(): Promise<void> {
        if (!this.enabled) {
            vscode.window.showWarningMessage('Janus Runner is disabled in settings');
            return;
        }

        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showWarningMessage('No active editor');
            return;
        }

        if (editor.document.languageId !== 'janus') {
            vscode.window.showWarningMessage('Not a Janus file');
            return;
        }

        // 未保存の変更があれば保存
        if (editor.document.isDirty) {
            const saved = await editor.document.save();
            if (!saved) {
                vscode.window.showErrorMessage('Failed to save file');
                return;
            }
        }

        const filePath = editor.document.uri.fsPath;
        const fileName = path.basename(filePath);
        const text = editor.document.getText();

        this.outputChannel.clear();
        this.outputChannel.show(true);

        try {
            // パース
            const program = parseJanus(text);

            // 実行
            const evaluator = new Evaluator(program);
            const startTime = Date.now();
            
            evaluator.runProgram();
            
            const endTime = Date.now();
            const duration = endTime - startTime;

            // 結果を出力（シンプルに）
            const result = evaluator.printStore();
            this.outputChannel.appendLine(result);
            this.outputChannel.appendLine(`\n(${duration}ms)`);
            
            vscode.window.showInformationMessage(`Executed in ${duration}ms`);
        } catch (error: any) {
            const message = error.message || String(error);
            this.outputChannel.appendLine(`Error: ${message}`);
            
            vscode.window.showErrorMessage(`Execution failed: ${message}`);
        }
    }

    /**
     * 破棄
     */
    dispose(): void {
        this.outputChannel.dispose();
        this.statusBarItem.dispose();
    }
}

/**
 * CodeLens Provider for Run button
 */
export class JanusRunCodeLensProvider implements vscode.CodeLensProvider {
    private enabled: boolean = true;

    constructor() {
        this.updateEnabledState();
    }

    /**
     * 設定から有効/無効状態を更新
     */
    updateEnabledState(): void {
        const config = vscode.workspace.getConfiguration('janus');
        this.enabled = config.get('runner.codeLens.enabled', true);
    }

    provideCodeLenses(
        document: vscode.TextDocument,
        token: vscode.CancellationToken
    ): vscode.CodeLens[] | Thenable<vscode.CodeLens[]> {
        if (!this.enabled || document.languageId !== 'janus') {
            return [];
        }

        const codeLenses: vscode.CodeLens[] = [];

        // ファイルの先頭に "Run" ボタンを追加
        const topOfDocument = new vscode.Range(0, 0, 0, 0);
        
        codeLenses.push(
            new vscode.CodeLens(topOfDocument, {
                title: '▶ Run',
                command: 'janus.run',
                tooltip: 'Run this Janus program'
            })
        );

        codeLenses.push(
            new vscode.CodeLens(topOfDocument, {
                title: '🐛 Debug',
                command: 'janus.debug',
                tooltip: 'Debug this Janus program'
            })
        );

        return codeLenses;
    }
}
