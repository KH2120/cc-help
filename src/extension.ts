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

        const currentUri = editor.document.uri;

        try {
            // 通过构建 git scheme 格式的 URI 对比内置的 Git HEAD
            const gitUri = currentUri.with({
                scheme: 'git',
                path: currentUri.path,
                query: JSON.stringify({
                    path: currentUri.fsPath,
                    ref: '~'
                })
            });
            const title = `Diff: ${path.basename(currentUri.fsPath)} (Git ↔ Current)`;
            await vscode.commands.executeCommand('vscode.diff', gitUri, currentUri, title);
        } catch (err) {
            // 如果不在 Git 仓库，或者出错，使用备份文件（Local Cache Diff 回退模式）
            const workspaceFolders = vscode.workspace.workspaceFolders;
            if (!workspaceFolders) {
                vscode.window.showErrorMessage('CC Helper: 未找到工作区，无法比对。');
                return;
            }

            const tempDir = path.join(workspaceFolders[0].uri.fsPath, '.vscode', '.cc_backup');
            if (!fs.existsSync(tempDir)) {
                vscode.window.showErrorMessage('CC Helper: 没有找到本地快照备份文件。');
                return;
            }

            const fileName = path.basename(currentUri.fsPath);
            const files = fs.readdirSync(tempDir).filter((f: string) => f.endsWith(`_${fileName}`));
            if (files.length === 0) {
                vscode.window.showInformationMessage('CC Helper: 此文件没有历史备份。');
                return;
            }

            // 获取最新备份
            files.sort();
            const latestBackup = files[files.length - 1];
            const backupUri = vscode.Uri.file(path.join(tempDir, latestBackup));

            const title = `CC Review: ${fileName} (修改前 ↔ 修改后)`;
            await vscode.commands.executeCommand('vscode.diff', backupUri, currentUri, title);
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
