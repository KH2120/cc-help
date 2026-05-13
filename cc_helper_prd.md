# Claude Code Helper (CC Helper) - VS Code 插件产品需求文档 (PRD)

## 1. 项目背景与目标

### 1.1 痛点分析
[Claude Code for VS Code](https://anthropic.com) 是 Anthropic 官方推出的集成开发环境（IDE）插件。它把极具代表性的 Agentic AI 能力嵌入到 VS Code 的侧边栏和编辑流程中。但是在日常重度使用中，开发者仍然面临以下两个核心痛点：
1. **上下文发送不精准、不便捷**：
   - 当开发者想要对当前文件的**特定代码段**（例如某函数的第 10 到 50 行）进行重构或咨询时，在官方插件面板中必须手动输入文件名，或使用 `@` 提及并手动解释行号，极易出错且步骤繁琐。
   - 官方插件目前未提供“一键将选中的‘绝对路径 + 行数范围 + 代码片段’作为精准上下文发送至其聊天框（Chat Panel）”的快捷操作。
2. **代码修改后的 Review（差异比对）不够直观**：
   - Claude Code 在获得授权后，会直接在磁盘上修改多个本地文件。
   - 修改完成后，用户往往需要手动通过 Git 状态去一个一个寻找被修改的文件进行对比，或者重新打开文件进行人眼排查，缺乏一个“一键比对前后差异 (Diff) 并快速 Review”的闭环体验。

### 1.2 项目目标
开发一款名为 **Claude Code Helper (CC Helper)** 的 VS Code 插件，作为 Claude Code 的“黄金搭档”。其核心目标是：
- **一键精准发送**：允许用户通过右键菜单或快捷键（如 `Ctrl + L`），将当前选中的代码块（或当前文件）的“绝对路径 + 行数范围 + 代码片段”一键直达 Claude Code 正在运行的终端中。
- **一键比对 Review**：在 Claude 完成代码修改后，支持一键打开原生的 Side-by-Side 差异对比（Diff）视图，方便用户进行安全的代码 Review，并快速确认或撤销。

---

## 2. 核心功能设计 (Functional Specifications)

本插件包含两大核心功能模块：**上下文精准发送 (Context Sender)** 与 **智能代码比对 (Code Reviewer)**。

```mermaid
graph TD
    A[用户在编辑器中选中代码] --> B{触发方式}
    B -->|右键菜单 / Ctrl + L| C[CC Helper 插件]
    
    C --> D[功能 1: 上下文发送]
    C --> E[功能 2: 代码比对/Review]
    
    D --> D1[获取绝对路径+行范围]
    D --> D2[自动备份当前文件版本]
    D --> D3[唤起/聚焦 Claude Code 官方插件面板]
    D --> D4[格式化 Prompt 写入剪贴板/触发 API 注入]
    
    E --> E1{项目类型判断}
    E1 -->|Git 仓库| E2[调用 Git 差异视图 git.openChange]
    E1 -->|非 Git 仓库| E3[调用 vscode.diff 比较备份与当前文件]
```

### 2.1 上下文精准发送 (Context Sender)
允许开发者极速将选中的代码和位置信息告知 Claude Code。

#### 2.1.1 触发入口
1. **右键菜单栏**：在编辑器代码区域右键，菜单栏中新增 `Send to CC (发送至 Claude Code)`。
2. **快捷键**：当编辑器处于聚焦状态时，按下 `Ctrl + L`（Windows/Linux）或 `Cmd + L`（Mac）。

#### 2.1.2 逻辑处理流程
1. **获取上下文数据**：
   - 提取当前活动编辑器的**文件绝对路径**（如 `d:\Desktop\cc-help\src\main.js`）。
   - 提取当前选中的**行号范围**（1-indexed，例如 `10-25` 行）。若未选中任何代码，则默认行范围为整张文件。
   - 提取**选中的代码内容**（Selected Text）。
2. **触发本地文件快照备份**：
   - 在发送代码前，插件静默将该文件的当前版本备份。
   - 备份目的：作为修改后的 Diff 比对基准。备份可存放在内存缓存，或项目根目录下的临时文件夹中（如 `.vscode/.cc_backup/`，自动加入 `.gitignore`）。
3. **对接 Claude Code for VS Code 插件面板**：
   - 本插件不采用通用的终端遍历方式，而是**深度对接官方的 Claude Code for VS Code 插件面板**：
     - **方案 A（原生命令对接）**：运行时动态检索官方插件（Extension ID 为 `anthropic.claude-code` 或相关标识）注册的内部命令（如 `claude.chat.addContext` 或 `claude.addSelection`），若存在则直接调用其 API 传入当前文件的 `Uri`、起始行与截止行。
     - **方案 B（剪贴板中转与面板聚焦 - 强力兜底）**：自动将格式化后的路径信息与选中代码写入系统剪贴板，然后执行官方插件的面板聚焦命令（如 `workbench.view.extension.claude-code` 或 `claude.chat.focus`），使光标停留在 Claude Code 的输入框中，用户只需按下粘贴键（`Ctrl + V` 或 `Cmd + V`）即可瞬间录入。
   - **智能构建 Prompt 并发送**：
     - 格式化文本模板将“绝对路径+行号范围”作为第一优先级（例如：`d:\Desktop\cc-help\src\main.js:10-20`），确保 Claude Code 能根据绝对路径百分百定位到工作区文件。发送形式分为两种模式（用户可配置）：
       - **模式 1（高可读性代码注入）**：直接把代码段和绝对路径打包好，准备输入给 Claude，防止它因为路径找不到而无法定位：
         ```text
         Please analyze/refactor this code block from the file [绝对路径] at lines [起始行]-[结束行]:
         ```
         （后接选中的代码内容，由用户一键粘贴并追加自然语言要求）。
       - **模式 2（纯路径及定位指令）**：发送纯绝对路径+行范围，让 Claude 自行使用它的 Agent `Read` 工具读取，节省输入带宽：
         ```text
         Read lines [起始行]-[结束行] of [绝对路径] and wait for my next prompt.
         ```

---

### 2.2 智能代码比对与 Review (Code Reviewer)
为用户提供 Claude 修改代码后，安全、直观的前后对比及 Review 流程。

#### 2.2.1 触发入口
1. **右键菜单栏**：编辑器右键，新增 `Review CC Changes (比对 Claude 修改)`。
2. **快捷键**：按下 `Ctrl + Shift + L`（Windows/Linux）或 `Cmd + Shift + L`（Mac）。
3. **状态栏按钮 (Status Bar)**：在 VS Code 底部状态栏提供一个 `CC Diff 🔍` 的微动按钮，点击后可以快速查看自上一次发送以来所有被修改过的文件。

#### 2.2.2 逻辑处理流程（双模式自适应）
插件会根据当前项目是否为 Git 仓库，自动选择最优雅的比对方式：

| 项目状态 | 比对方案 | 实现机制 | 优势 |
| :--- | :--- | :--- | :--- |
| **Git 仓库项目** (推荐) | **Git Native Diff 模式** | 直接调用 VS Code 的内置 Git 插件命令 `git.openChange` 或 `git.openChangeDiff` 对比当前文件。 | 1. 界面与 VS Code 完美结合，可以直接在 Diff 界面中点击 `✓` (暂存) 或撤销修改。<br>2. 极度轻量，无需本地临时备份。 |
| **非 Git 项目** / **未提交代码** | **Local Cache Diff 模式** | 1. 使用发送前插件备份在 `.vscode/.cc_backup/` 文件夹中的历史快照。<br>2. 通过 `vscode.diff` 命令对比“备份文件 (Left)”与“当前磁盘文件 (Right)”。 | 1. 即使没有使用 Git，也能精准还原 Claude 修改前的状态。<br>2. 适合沙盒开发或临时性大面积重构。 |

---

## 3. 用户配置与设置 (Settings & Schema)

插件应提供灵活的自定义配置项（在 `package.json` 的 `contributes.configuration` 中定义）：

| 配置项 (Configuration ID) | 类型 | 默认值 | 描述 |
| :--- | :--- | :--- | :--- |
| `ccHelper.focusCommand` | `string` | `"claude-code.focus"` | 激活官方 Claude Code 插件面板的命令 ID，若官方版本有更新，用户可在设置中自行微调。 |
| `ccHelper.promptTemplate` | `string` | `"Here is the code block from ${filePath}:${lineRange} :\n\n\`\`\`\n${code}\n\`\`\`\n\nPlease help me analyze and optimize this code:"` | 发送给 Claude Code 的提示词模板。支持占位符：`${filePath}`（绝对路径）, `${lineRange}`（如 10-20）, `${code}`（选中的文本）。 |
| `ccHelper.autoFocusPanel` | `boolean` | `true` | 发送完上下文后，是否自动唤起并聚焦 Claude Code 插件面板，以便用户粘贴和直接对话。 |
| `ccHelper.backupStrategy` | `enum` | `"smart"` | 备份策略。可选值：`"always"`（发送时无条件备份整个文件）、`"smart"`（若属于 Git 仓库且无未提交修改则跳过，否则备份）、`"never"`（从不备份）。 |

---

## 4. 技术实现可行性分析与核心 VS Code API

经过预先的技术调研，VS Code 提供了极为丰富的原生 API，可以完美实现上述需求。以下是实现这些功能所需的核心 API、关键方法和代码蓝图。

### 4.1 获取当前编辑器及选中行
利用 `vscode.window.activeTextEditor` 获取活动文件路径、选中内容及行范围：

```typescript
import * as vscode from 'vscode';

export function getSelectionContext() {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        vscode.window.showWarningMessage('没有活动的编辑器！');
        return null;
    }

    const document = editor.document;
    const selection = editor.selection;
    
    // 1. 获取绝对路径 (fsPath)
    const absolutePath = document.uri.fsPath;
    
    // 2. 获取起止行号 (注意：VS Code API 里的 line 是从 0 开始的，转成用户习惯的 1-indexed)
    const startLine = selection.start.line + 1;
    const endLine = selection.end.line + 1;
    
    // 3. 获取选中的文本
    const selectedText = document.getText(selection);
    
    // 4. 计算行号范围字符串
    const lineRangeStr = selection.isEmpty ? "全文件" : `${startLine}-${endLine}`;

    return {
        absolutePath,
        startLine,
        endLine,
        lineRangeStr,
        selectedText,
        documentUri: document.uri
    };
}
```

### 4.2 对接 Claude Code for VS Code 插件面板
通过调用官方 Claude Code 插件聚焦命令，结合剪贴板和潜在的原生上下文命令接口：

```typescript
export async function sendContextToClaudeCodeExtension(prompt: string, autoFocus: boolean = true) {
    // 1. 将格式化的路径+代码内容写入系统剪贴板 (Clipboard)
    await vscode.env.clipboard.writeText(prompt);

    // 2. 检索并优先调用官方可能导出的上下文注入命令 (如有)
    // 官方面板对应的 View Container ID 或是其聚焦命令
    const claudeFocusCommand = vscode.workspace.getConfiguration('ccHelper').get('focusCommand') as string || 'claude-code.focus';
    
    try {
        if (autoFocus) {
            // 3. 唤起并聚焦官方插件聊天框视图
            await vscode.commands.executeCommand(claudeFocusCommand);
        }
        vscode.window.showInformationMessage('🎯 上下文已完美复制并聚焦！按下 Ctrl+V 即可发送至 Claude Code for VS Code。');
    } catch (err) {
        // 如果自定义聚焦命令失败，则采用标准侧边栏聚焦兜底
        try {
            await vscode.commands.executeCommand('workbench.view.extension.claude-code');
        } catch (innerErr) {
            vscode.window.showWarningMessage('已成功复制绝对路径和行范围！请点击侧边栏的 Claude 按钮并粘贴。');
        }
    }
}
```

### 4.3 差异比对 (Diff) 实现

#### 4.3.1 Git 模式：调用 `git.openChange`
如果当前项目由 Git 托管，可以直接调用 Git 插件原生暴露的 API：

```typescript
export async function openGitDiff(uri: vscode.Uri) {
    try {
        // 调用原生 Git 的比对功能，这比我们自己手写 diff 更加好用和原生
        await vscode.commands.executeCommand('git.openChange', uri);
    } catch (err) {
        vscode.window.showErrorMessage('无法打开 Git Diff：当前文件可能没有改动，或不在 Git 仓库中。');
    }
}
```

#### 4.3.2 备份模式：调用 `vscode.diff`
如果不是 Git 项目，或者需要比对本次发送前的状态，我们通过备份机制进行比对：

```typescript
import * as fs from 'fs';
import * as path from 'path';

// 发送前备份
export async function backupActiveFile(uri: vscode.Uri, content: string): Promise<vscode.Uri> {
    const tempDir = path.join(vscode.workspace.workspaceFolders?.[0].uri.fsPath || '', '.vscode', '.cc_backup');
    if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
    }
    
    // 混淆文件名或以时间戳命名，确保唯一性
    const fileName = path.basename(uri.fsPath);
    const backupFilePath = path.join(tempDir, `before_${Date.now()}_${fileName}`);
    
    fs.writeFileSync(backupFilePath, content, 'utf8');
    return vscode.Uri.file(backupFilePath);
}

// 触发 Diff 视图
export async function openLocalDiff(backupUri: vscode.Uri, currentUri: vscode.Uri) {
    const backupFileName = path.basename(backupUri.fsPath).split('_').slice(2).join('_'); // 还原文件名
    const title = `CC Review: ${backupFileName} (修改前 ↔ 修改后)`;
    
    await vscode.commands.executeCommand('vscode.diff', backupUri, currentUri, title);
}
```

---

## 5. 交互设计与用户体验 (UX / UI Flow)

1. **零学习成本的极速发送**：
   - 开发者双击选中需要重构的函数，按下 `Ctrl + L`。
   - 右侧（或侧边栏）的 Claude Code for VS Code 官方聊天面板自动唤起并获得输入焦点。
   - 精准的文件绝对路径、行范围和代码早已在系统剪贴板备好，开发者只需按下 `Ctrl + V`（或 `Cmd + V`）粘贴，并追加敲下回车，即可开启极速重构。
2. **可视化的 Review 保证安全性**：
   - Claude 插件完成其在磁盘文件上的修改。
   - 开发者按下 `Ctrl + Shift + L`。
   - 编辑器区域立刻弹出一个原生的 Side-by-Side 分栏 Diff 视图，清晰呈现修改了哪些行、删除了什么。
   - 在 Git 模式下，开发者觉得没问题，直接在 Diff 页面右上角点一个 “+” 号将其 Stage，完成了完美、安全的闭环。

---

## 6. 开发里程碑规划 (Milestones)

### Phase 1: 核心上下文发送器开发 (Week 1)
- [ ] 创建 VS Code 扩展骨架（使用 `yo code` TypeScript 模板）。
- [ ] 注册 `ccHelper.sendToCC` 命令，并绑定右键菜单及快捷键 `Ctrl+L`。
- [ ] 实现编辑器文本选中、行范围读取、绝对路径获取逻辑。
- [ ] 实现深度对接 Claude Code 官方插件面板、聚焦面板及剪贴板/原生 API 注入上下文的机制。

### Phase 2: 双模式代码 Review系统开发 (Week 2)
- [ ] 注册 `ccHelper.reviewChanges` 命令，并绑定快捷键 `Ctrl+Shift+L`。
- [ ] 实现本地静默备份逻辑，自动维护 `.vscode/.cc_backup` 目录。
- [ ] 结合 VS Code Git API，实现对 `git.openChange` 命令的调用封装。
- [ ] 实现针对非 Git 项目的自定义双 Uri 文件调用 `vscode.diff`。

### Phase 3: 设置项、图标、上架与优化 (Week 3)
- [ ] 丰富配置项：支持用户自定义 Prompt 模板、备份策略、以及终端名称。
- [ ] 增加状态栏（Status Bar）快捷入口，提供一键比对的直观按钮。
- [ ] 在 `package.json` 中定义好合理的快捷键冲突解决优先级。
- [ ] 编写全面的 README 英文与中文说明文档，制作 GIF 动画演示，打包成 `.vsix` 文件，或发布至 Marketplace。
