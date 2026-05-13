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
        
        // 备份文件（对应功能 2）
        await backupActiveFile(document.uri, document.getText());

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
            vscode.window.showInformationMessage('🎯 上下文已完美发送并聚焦！');
        } catch (err) {
            vscode.window.showWarningMessage('CC Helper: 已尝试发送，请查看 Claude 面板。');
        }
    });

    const reviewChangesCommand = vscode.commands.registerCommand('ccHelper.reviewChanges', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showWarningMessage('CC Helper: 没有活动的编辑器！无法进行代码比对。');
            return;
        }

        // 调用 VS Code 内置的“行内差异对比 (Inline Dirty Diff)”实现一块一块（Block-by-block）的 Review
        // 在这种模式下，代码会弹出行内卡片，用户可以只撤销（Reject）自己不喜欢的差异块，保留想要的。
        try {
            await vscode.commands.executeCommand('editor.action.dirtydiff.next');
            vscode.window.showInformationMessage('🔍 已进入块级 Review 模式：请在行内视图中【接受(跳过)】或【回退(Reject)】修改。');
        } catch (e) {
            vscode.window.showWarningMessage('无法开启块级 Review，请确保项目在 Git 仓库中且有未提交改动。');
        }
    });

    context.subscriptions.push(sendToCCCommand, reviewChangesCommand);

    const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    statusBarItem.command = 'ccHelper.reviewChanges';
    statusBarItem.text = '$(diff-multiple) CC Diff 🔍';
    statusBarItem.tooltip = 'Review Claude Code 修改 (CC Helper)';
    statusBarItem.show();
    context.subscriptions.push(statusBarItem);
}

// 备份当前活动文件版本（供非 Git 项目或精确 Review 使用）
async function backupActiveFile(uri: vscode.Uri, content: string): Promise<vscode.Uri | null> {
    const config = vscode.workspace.getConfiguration('ccHelper');
    const strategy = config.get<string>('backupStrategy') || 'smart';
    if (strategy === 'never') return null;

    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders) return null;

    const tempDir = path.join(workspaceFolders[0].uri.fsPath, '.vscode', '.cc_backup');
    if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
    }
    
    const fileName = path.basename(uri.fsPath);
    const backupFilePath = path.join(tempDir, `before_${Date.now()}_${fileName}`);
    
    fs.writeFileSync(backupFilePath, content, 'utf8');
    return vscode.Uri.file(backupFilePath);
}

export function deactivate() {}
