import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

export function activate(context: vscode.ExtensionContext) {
    console.log('Congratulations, your extension "cc-helper" is now active!');

    const sendToCCCommand = vscode.commands.registerCommand('ccHelper.sendToCC', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showWarningMessage('CC Helper: 没有活动的编辑器！');
            return;
        }

        const document = editor.document;
        const selection = editor.selection;

        try {
            // 尝试调用官方最新版本的原生 At-Mention 注入（生成完美蓝块）
            await vscode.commands.executeCommand('claude-vscode.insertAtMention');
        } catch (e) {
            try {
                // 兼容旧版命令
                await vscode.commands.executeCommand('claude-code.insertAtMentioned');
            } catch (fallbackError) {
                // 如果官方命令全部失效，使用我们的剪贴板文本兜底方案
                const config = vscode.workspace.getConfiguration('ccHelper');
                let promptTemplate = config.get<string>('promptTemplate') || '${filePath}:${lineRange}';
                if (promptTemplate.includes('Here is the code block')) promptTemplate = '${filePath}:${lineRange}';

                const absolutePath = document.uri.fsPath;
                const startLine = selection.start.line + 1;
                const endLine = selection.end.line + 1;
                const lineRangeStr = selection.isEmpty ? `1-${document.lineCount}` : `${startLine}-${endLine}`;
                const prompt = promptTemplate
                    .replace('${filePath}', absolutePath)
                    .replace('${lineRange}', lineRangeStr)
                    .replace('${code}', document.getText(selection));

                await vscode.env.clipboard.writeText(prompt);
                setTimeout(() => {
                    vscode.commands.executeCommand('editor.action.clipboardPasteAction');
                }, 100);
            }
        }

        // 确保打开并聚焦到聊天框
        try {
            const config = vscode.workspace.getConfiguration('ccHelper');
            const autoFocusPanel = config.get<boolean>('autoFocusPanel') ?? true;
            if (autoFocusPanel) {
                await vscode.commands.executeCommand('claude-vscode.sidebar.open').then(undefined, () => {});
                await vscode.commands.executeCommand(config.get<string>('focusCommand') || 'claude-vscode.focus').then(undefined, () => {});
            }
        } catch (err) {
            vscode.window.showWarningMessage('CC Helper: 已尝试发送，请查看 Claude 面板。');
        }
    });

    const sendFileToCCCommand = vscode.commands.registerCommand('ccHelper.sendFileToCC', async (uri: vscode.Uri) => {
        if (!uri) {
            vscode.window.showWarningMessage('CC Helper: 请先在资源管理器中选中一个文件！');
            return;
        }

        // 打开目标文件
        const document = await vscode.workspace.openTextDocument(uri);
        const editor = await vscode.window.showTextDocument(document);
        
        // 关键修改：不要做全选操作，只将光标放置在最前面（即 Empty Selection）。
        // Claude 扩展在遇到空选中的时候，生成的 @-mention 才是纯净的文件名 `@filename`，而不是带着行号带小尾巴的 `@filename#1-14`
        editor.selection = new vscode.Selection(0, 0, 0, 0);

        // 呼叫原生注入逻辑
        try {
            await vscode.commands.executeCommand('claude-vscode.insertAtMention');
        } catch (e) {
            try {
                await vscode.commands.executeCommand('claude-code.insertAtMentioned');
            } catch (fallbackError) {
                // 剪贴板兜底（仅写文件名）
                const prompt = `${document.uri.fsPath}`;
                await vscode.env.clipboard.writeText(prompt);
                setTimeout(() => {
                    vscode.commands.executeCommand('editor.action.clipboardPasteAction');
                }, 100);
            }
        }

        try {
            const config = vscode.workspace.getConfiguration('ccHelper');
            if (config.get<boolean>('autoFocusPanel') ?? true) {
                await vscode.commands.executeCommand('claude-vscode.sidebar.open').then(undefined, () => {});
                await vscode.commands.executeCommand(config.get<string>('focusCommand') || 'claude-vscode.focus').then(undefined, () => {});
            }
        } catch (err) {}
    });

    context.subscriptions.push(sendToCCCommand, sendFileToCCCommand);
}

export function deactivate() {}
