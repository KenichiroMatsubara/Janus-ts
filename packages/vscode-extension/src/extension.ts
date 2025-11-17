import * as vscode from 'vscode';
import { JanusDebugAdapterDescriptorFactory } from './features/debugger/debugAdapter';
import { JanusDiagnostics } from './features/diagnostics/diagnose';
import { JanusRunner, JanusRunCodeLensProvider } from './features/runner/runner';
import { JanusDefinitionProvider } from './features/language/definitionProvider';
import { JanusReferenceProvider } from './features/language/referenceProvider';
import { JanusDocumentSymbolProvider } from './features/language/symbolProvider';
import { JanusHoverProvider } from './features/language/hoverProvider';
import { JanusCompletionProvider } from './features/language/completionProvider';
import { JanusRenameProvider } from './features/language/renameProvider';

/**
 * 拡張機能の有効化
 * VS CodeがJanusファイルを開いたときに呼ばれる
 */
export function activate(context: vscode.ExtensionContext) {
    console.log('Janus extension is now active');

    // Janus言語セレクタ
    const janusSelector: vscode.DocumentSelector = { language: 'janus', scheme: 'file' };

    // 設定の初期化を確認
    const config = vscode.workspace.getConfiguration('janus');
    
    // 1. デバッガー機能
    const debugEnabled = config.get('debugger.enabled', true);
    if (debugEnabled) {
        const factory = new JanusDebugAdapterDescriptorFactory();
        const debugDisposable = vscode.debug.registerDebugAdapterDescriptorFactory('janus', factory);
        context.subscriptions.push(debugDisposable);
        console.log('  ✓ Debugger registered');
    }

    // 2. 診断機能（構文チェック）
    const diagnosticsEnabled = config.get('diagnostics.enabled', true);
    if (diagnosticsEnabled) {
        const diagnostics = new JanusDiagnostics();
        diagnostics.activate(context);
        console.log('  ✓ Diagnostics enabled');
    }

    // 3. ランナー機能（実行ボタン）
    const runnerEnabled = config.get('runner.enabled', true);
    if (runnerEnabled) {
        const runner = new JanusRunner();
        runner.activate(context);
        console.log('  ✓ Runner enabled');
    }

    // 4. CodeLens（ファイル上部の実行/デバッグボタン）
    const codeLensEnabled = config.get('runner.codeLens.enabled', true);
    if (codeLensEnabled) {
        const codeLensProvider = new JanusRunCodeLensProvider();
        const codeLensDisposable = vscode.languages.registerCodeLensProvider(
            janusSelector,
            codeLensProvider
        );
        context.subscriptions.push(codeLensDisposable);
        
        // 設定変更時にCodeLensを更新
        const configDisposable = vscode.workspace.onDidChangeConfiguration(e => {
            if (e.affectsConfiguration('janus.runner.codeLens.enabled')) {
                codeLensProvider.updateEnabledState();
            }
        });
        context.subscriptions.push(configDisposable);
        
        console.log('  ✓ CodeLens enabled');
    }

    // 5. Language Server機能

    // 5.1 定義ジャンプ (Ctrl+Click, F12)
    context.subscriptions.push(
        vscode.languages.registerDefinitionProvider(janusSelector, new JanusDefinitionProvider())
    );
    console.log('  ✓ Definition provider registered');

    // 5.2 参照検索 (Shift+F12)
    context.subscriptions.push(
        vscode.languages.registerReferenceProvider(janusSelector, new JanusReferenceProvider())
    );
    console.log('  ✓ Reference provider registered');

    // 5.3 シンボルプロバイダー (アウトライン, Ctrl+Shift+O)
    context.subscriptions.push(
        vscode.languages.registerDocumentSymbolProvider(janusSelector, new JanusDocumentSymbolProvider())
    );
    console.log('  ✓ Symbol provider registered');

    // 5.4 ホバー情報
    context.subscriptions.push(
        vscode.languages.registerHoverProvider(janusSelector, new JanusHoverProvider())
    );
    console.log('  ✓ Hover provider registered');

    // 5.5 コード補完 (Ctrl+Space)
    context.subscriptions.push(
        vscode.languages.registerCompletionItemProvider(
            janusSelector, 
            new JanusCompletionProvider(),
            ' ', // スペースで補完をトリガー（call の後など）
            '(', // 開き括弧で補完をトリガー
            '.'  // ドット（将来の拡張用）
        )
    );
    console.log('  ✓ Completion provider registered');

    // 5.6 リネーム (F2)
    context.subscriptions.push(
        vscode.languages.registerRenameProvider(janusSelector, new JanusRenameProvider())
    );
    console.log('  ✓ Rename provider registered');

    // 6. デバッグ起動コマンド（CodeLensから呼ばれる）
    const debugCommand = vscode.commands.registerCommand('janus.debug', async () => {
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

        // デバッグ起動
        const workspaceFolder = vscode.workspace.getWorkspaceFolder(editor.document.uri);
        await vscode.debug.startDebugging(workspaceFolder, {
            type: 'janus',
            request: 'launch',
            name: 'Debug Janus',
            program: editor.document.uri.fsPath
        });
    });
    context.subscriptions.push(debugCommand);

    console.log('Janus extension activated successfully!');
}

/**
 * 拡張機能の無効化
 */
export function deactivate() {
    console.log('Janus extension is now deactivated');
}

