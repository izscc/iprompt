# AGY iPrompt (`agy-iprompt`)

面向 Antigravity 的实时 Prompt 关键词匹配与输入历史助手插件，借鉴 `agy-powertools` 的 Sidecar + CDP 注入架构并采用完全独立的命名空间与 DOM 标记，与 `agy-powertools` 零冲突共存。

## 核心功能

- **输入框上方 3 槽动态预览**：输入文字时实时检索 Prompt 库（支持标题/关键词/标签/正文加权 + 中文全拼与首字母匹配 + 使用热度动态提权），严格单行三槽展示，悬停浮层查看全文，超过 3 条支持右侧 `+N` 翻页与展开列表。
- **灵活填入与撤销兜底**：左键点击或 `Alt+1/2/3`（可自定义）整段替换当前输入并支持一键撤销还原；`Shift+点击` 或单条配置支持末尾换行追加。
- **输入框历史记录 + 收藏置顶**：三槽右侧常驻「历史」按钮，自动记录每次发送的内容并去重，支持按「全部 / ★ 已收藏 / 当前项目」筛选、一键回填、点击星标置顶永不淘汰，以及一键转为正式 Prompt。
- **完整三标签工作台**：从左侧边栏 `iPrompt` 入口或输入框右上角齿轮图标打开，支持 Prompt 库手动编辑（含关键词/标签 Chip 与实时匹配沙盒测试）、输入历史管理，以及 **JSON / Markdown / CSV 导入（含差异预览与自动备份）和导出**。

## 安装与卸载

要求：Node.js >= 22.13。

```bash
# 克隆仓库并安装插件到 ~/.gemini/config/plugins/agy-iprompt/
git clone https://github.com/izscc/iprompt.git
cd iprompt
bash install.sh

# 运行单元测试
npm test

# 卸载插件（默认保留用户 Prompt 与历史数据）
bash uninstall.sh

# 彻底卸载并删除本地数据
bash uninstall.sh --purge-data
```

## 数据目录

所有 Prompt、历史记录、设置与自动备份均以原子写入方式保存在：

`~/.gemini/antigravity/plugin_data/agy-iprompt/`
