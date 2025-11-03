import * as vscode from 'vscode';
import { JanusDebugAdapterDescriptorFactory } from './debugAdapter';

export function activate(context: vscode.ExtensionContext) {
    console.log('Janus debugger extension activated (forward-only mode)');
    
    const factory = new JanusDebugAdapterDescriptorFactory();
    const disposable = vscode.debug.registerDebugAdapterDescriptorFactory('janus', factory);
    context.subscriptions.push(disposable);
    
    console.log('Janus debug adapter registered successfully');
}

export function deactivate() {
    console.log('Janus debugger extension deactivated');
}
