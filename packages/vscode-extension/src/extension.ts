import * as vscode from 'vscode';
import { JanusDebugAdapterDescriptorFactory } from './debugAdapter';

export function activate(context: vscode.ExtensionContext) {
    const factory = new JanusDebugAdapterDescriptorFactory();
    const disposable = vscode.debug.registerDebugAdapterDescriptorFactory('janus', factory);
    context.subscriptions.push(disposable);
}

export function deactivate() {
}
