# MathLive in Editor Mode

[English](README.md) · **简体中文**

[MathLive](https://github.com/arnog/mathlive) 让你在 Obsidian 的实时预览里直接编辑公式。输入分式、上下标或矩阵时就能看到排版效果，笔记里保存的仍是 LaTeX。

适用于 Obsidian 1.12.7 及以上版本。

[在 Obsidian 中安装](https://obsidian.md/plugins?id=mathlive-in-editor-mode) · [显示模式](#显示模式) · [快捷输入](#快捷输入) · [更新日志](CHANGELOG.md)

![在 Obsidian 的实时预览中编辑块公式](assets/block-equation.gif)

## 显示模式

行内公式（`$…$`）和块公式（`$$…$$`）可以分别设置显示模式。

| 模式 | 显示效果 |
| --- | --- |
| 按需显示（默认） | 平时显示 Obsidian 预览。点击公式或将光标移入 LaTeX 源码时，MathLive 公式框才会出现。 |
| 始终显示 | 同时显示 Obsidian 预览和 MathLive 公式框。 |
| 仅显示 MathLive | 隐藏 Obsidian 预览，只保留 MathLive 公式框。 |
| Obsidian 默认 | 使用 Obsidian 自带的公式预览和源码编辑功能。 |

升级会保留原有设置。旧版的「全部隐藏」仅对原先使用该模式的用户可见，切换后即不再显示。

### 公式框位置

行内公式框默认显示在公式左侧。「按需显示」还支持两种实验性布局。**下方**会在公式下面留出编辑空间，**悬浮**则覆盖部分正文，不改变段落排版。两种布局都能跟随段落折行，不会在笔记中插入换行。

![深色模式下，行内公式的编辑框显示在正文下方](assets/inline-below.gif)

块公式可以靠行首对齐或居中。对齐方式只影响 MathLive 公式框，不影响 Obsidian 预览。

快速滚动时，尚未加载的公式框会暂时显示为三个点，仍可点击编辑。开发版在「始终显示」模式下会先显示静态预览，进入公式后再加载编辑器。含 `\placeholder` 的公式会保留可编辑的空框。

## 快捷输入

快捷输入能把一段简短的文字展开成 LaTeX 模板，行内公式和块公式都支持。模板中的 `#?` 代表一个空位，<kbd>Tab</kbd> 可以在空位之间跳转。

![自定义缩写 qfr 展开为带有分子和分母两个空位的分式](assets/fraction-shortcut.gif)

设置页支持三类自定义规则。

| 类型 | 用途 | 示例 |
| --- | --- | --- |
| 宏 | 定义 LaTeX 命令 | `\RR` 代表 `\mathbb{R}` |
| 快捷输入 | 输入文字时自动展开 | `qfr` 展开为 `\frac{#?}{#?}` |
| 快捷键 | 用组合键执行操作 | `Ctrl+Alt+A` 选中整个公式 |

试用区里的公式和 LaTeX 源码双向同步。规则会自动保存，测试公式不会写入笔记。自定义缩写和内置缩写之间的前缀冲突也会在设置页标出。

<details>
<summary>MathJax 宏同步</summary>

默认情况下，自定义宏只在 MathLive 中生效。开启「同步宏到 MathJax」后，当前库的所有笔记都能在 Obsidian 预览里使用这些宏，未填的 `\placeholder{}` 也会显示为方框。已有的 MathJax 命令优先。

同步只从 MathLive 到 MathJax，不修改笔记。关闭同步后，插件只撤销自己添加且未被替换的定义。「复制为 MathJax 定义」可将宏导出为 `\newcommand`，方便分享笔记。

同步支持纯英文字母组成的宏名。定义可以是字符串，也可以是包含 `def` 的对象。可选的 `args` 表示参数个数，取值为 0 到 9。

</details>

<details>
<summary>JSON5 源码</summary>

简单规则可以在表格和源码之间切换。表格中使用单个反斜杠，JSON5 字符串中需要写成两个。编辑表格会将该组规则保存为格式化的 JSON。带注释、嵌套对象或命令参数的规则只在源码中编辑，以免丢失信息。

</details>

## 编辑与导航

MathLive 默认在输入时同步更新笔记，也可以等到离开公式框时再写入。公式旁的 `</>` 按钮可直接选中 LaTeX 源码。

块公式默认保留公式与两端 `$$` 之间的空格、缩进和换行。MathLive 仍可能改写公式内部的排版和注释。

方向键可以在正文和公式之间移动光标。<kbd>Esc</kbd> 可取消本次编辑。菜单、LaTeX 命令输入和输入法选词会优先响应这个按键。

命令面板提供「切换 MathLive 公式框」和「切换按需编辑模式」。前者控制所有公式框的显示，后者分别切换已启用的行内公式和块公式的编辑模式。

触屏设备支持 MathLive 键盘和系统键盘（实验性），也可以关闭自动弹出。菜单和键盘按钮可分别为行内公式和块公式设置。

## 已知限制

- 渲染后的 Callout 内不支持点击公式编辑。用退格键清空其中的公式时可能会丢失焦点。[复现步骤](tests/issue-9.md)
- 行内公式框放在右侧时，偶尔会失去焦点或无法及时刷新预览。
- 部分手机和平板上的触屏输入还不稳定。

## 界面语言

开发版跟随 Obsidian 的语言设置，支持英语、简体中文、繁体中文、日语、韩语、德语、西班牙语、法语和希伯来语。其他语言使用英文界面。

## 开发

环境配置和发布流程见[贡献指南](CONTRIBUTING.md)。运行 `pnpm run check` 进行本地检查。[测试指南](tests/README.md) 介绍了如何在隔离的 Obsidian 库里回放操作、测量性能和检查外观。

<details>
<summary>非公开接口与升级检查</summary>

部分功能依赖 Obsidian、CodeMirror 和 MathJax 的内部实现。

- `src/mathjax-sync.ts` 的宏同步使用 MathJax 内部的 TeX 处理器、`new-Command` 映射、`Token.Macro` 和 `BaseMethods.Macro`。注册前会检查接口是否可用。如果不可用，仍可手动复制宏定义。
- `src/mathlive-input-sync.ts` 会为右侧行内公式框和引用行（含 Callout）里的块公式框临时设置 CodeMirror 的私有属性 `EditorView.inputState.composing`，帮助正在编辑的公式框在更新时保持挂载。公开的 `EditorView.composing` 只读。插件会先检查私有状态是否存在，每次事务结束后恢复之前的值，失焦后恢复初始值。
- `src/setting.ts` 中的**设置快捷键**通过 `app.setting`、`openTabById()`、`activeTab`、`activeTab.headerComponent.components` 和 `activeTab.updateHotkeyVisibility()` 打开并筛选 Obsidian 快捷键页面。搜索框定位依赖标题栏组件的顺序。如果按钮失效，请打开 **设置 → 快捷键**，搜索**切换 MathLive 公式框**。

插件使用 MathLive 公开的方法和事件，也依赖可能随版本变化的 DOM 结构和 CSS 选择器。

升级后，请在 Obsidian 内检查连续输入、焦点保持、在 Callout 中编辑公式、将光标移到块公式同一行后面的文字、菜单选择和关闭、预览更新，以及**设置快捷键**。构建成功无法验证这些交互。

</details>

[MIT 许可证](LICENSE) · [反馈问题](https://github.com/MizarZh/mathlive-in-editor-mode/issues)
